from __future__ import annotations

import json
import math
import sqlite3
from contextlib import contextmanager
from datetime import datetime

from movielist.config import DB_PATH


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@contextmanager
def db_connection():
    connection = sqlite3.connect(DB_PATH, timeout=8)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


MEDIA_ITEMS_COLUMNS = (
    "id, title, category, status, poster_url, year, genres, overview, verdict, rating, "
    "rewatch_count, watched_date, notes, current_season, current_episode, total_seasons, "
    "total_episodes, seasons_data, runtime_minutes, external_source, external_id, "
    "playback_time, playback_duration, playback_progress, created_at, updated_at"
)

CREATE_MEDIA_ITEMS_SQL = """
    CREATE TABLE IF NOT EXISTS media_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        category TEXT NOT NULL CHECK(category IN ('movie', 'show', 'anime_show', 'anime_movie')),
        status TEXT NOT NULL CHECK(status IN ('plan_to_watch', 'watching', 'completed', 'none')),
        poster_url TEXT,
        year INTEGER,
        genres TEXT NOT NULL DEFAULT '[]',
        overview TEXT,
        verdict TEXT CHECK(verdict IN ('perfection', 'go_for_it', 'timepass', 'skip_it') OR verdict IS NULL),
        rating REAL,
        rewatch_count INTEGER NOT NULL DEFAULT 0,
        watched_date TEXT,
        notes TEXT,
        current_season INTEGER NOT NULL DEFAULT 1,
        current_episode INTEGER NOT NULL DEFAULT 0,
        total_seasons INTEGER NOT NULL DEFAULT 1,
        total_episodes INTEGER NOT NULL DEFAULT 1,
        seasons_data TEXT NOT NULL DEFAULT '[]',
        runtime_minutes INTEGER NOT NULL DEFAULT 0,
        external_source TEXT,
        external_id TEXT,
        playback_time REAL NOT NULL DEFAULT 0,
        playback_duration REAL NOT NULL DEFAULT 0,
        playback_progress REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
"""


def migrate_status_check(connection: sqlite3.Connection) -> None:
    """Allow the 'none' status (clear watch mark) on databases made before it existed."""
    row = connection.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='media_items'"
    ).fetchone()
    if not row or "'none'" in (row[0] or ""):
        return
    connection.execute("ALTER TABLE media_items RENAME TO media_items_legacy")
    connection.execute(CREATE_MEDIA_ITEMS_SQL)
    connection.execute(
        f"INSERT INTO media_items ({MEDIA_ITEMS_COLUMNS}) SELECT {MEDIA_ITEMS_COLUMNS} FROM media_items_legacy"
    )
    connection.execute("DROP TABLE media_items_legacy")


def initialize_database() -> None:
    with db_connection() as connection:
        connection.executescript(
            """
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            """
        )
        connection.execute(CREATE_MEDIA_ITEMS_SQL)
        connection.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        existing_cols = {
            row["name"]
            for row in connection.execute("PRAGMA table_info(media_items)").fetchall()
        }
        for col_name, col_def in (
            ("playback_time", "REAL NOT NULL DEFAULT 0"),
            ("playback_duration", "REAL NOT NULL DEFAULT 0"),
            ("playback_progress", "REAL NOT NULL DEFAULT 0"),
        ):
            if col_name not in existing_cols:
                connection.execute(f"ALTER TABLE media_items ADD COLUMN {col_name} {col_def}")
        migrate_status_check(connection)
        connection.execute("CREATE INDEX IF NOT EXISTS idx_media_category ON media_items(category)")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_media_status ON media_items(status)")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_media_external ON media_items(external_source, external_id)")


def decode_json(value: str | None, default):
    if not value:
        return default
    try:
        return json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return default


def row_to_item(row: sqlite3.Row) -> dict:
    item = dict(row)
    item["genres"] = decode_json(item.get("genres"), [])
    item["seasons_data"] = decode_json(item.get("seasons_data"), [])
    return item


def get_item(connection: sqlite3.Connection, item_id: int) -> dict | None:
    row = connection.execute("SELECT * FROM media_items WHERE id = ?", (item_id,)).fetchone()
    return row_to_item(row) if row else None


def list_items(connection: sqlite3.Connection, query: dict) -> list[dict]:
    sql = "SELECT * FROM media_items WHERE 1=1"
    params: list = []
    category = query.get("category")
    status = query.get("status")
    verdict = query.get("verdict")
    search = query.get("q")

    if category and category != "all":
        sql += " AND category = ?"
        params.append(category)
    if status and status != "all":
        if status == "not_watchlist":
            sql += " AND status != 'plan_to_watch'"
        else:
            sql += " AND status = ?"
            params.append(status)
    if verdict and verdict != "all":
        if verdict == "unrated":
            sql += " AND verdict IS NULL"
        else:
            sql += " AND verdict = ?"
            params.append(verdict)
    if search and search.strip():
        sql += " AND (LOWER(title) LIKE ? OR LOWER(genres) LIKE ?)"
        needle = "%" + search.strip().lower() + "%"
        params.extend((needle, needle))

    sort = query.get("sort")
    order = {
        "rating": "ORDER BY COALESCE(rating, -1) DESC, updated_at DESC",
        "verdict": """ORDER BY CASE verdict
            WHEN 'perfection' THEN 1 WHEN 'go_for_it' THEN 2
            WHEN 'timepass' THEN 3 WHEN 'skip_it' THEN 4 ELSE 5 END,
            COALESCE(rating, -1) DESC, updated_at DESC""",
        "year": "ORDER BY COALESCE(year, 0) DESC, title ASC",
        "title": "ORDER BY LOWER(title) ASC",
    }.get(sort, "ORDER BY updated_at DESC, id DESC")
    rows = connection.execute(sql + " " + order, params).fetchall()
    items = [row_to_item(row) for row in rows]
    genre = query.get("genre")
    if genre and genre.strip().lower() != "all":
        target = genre.strip().lower()
        items = [item for item in items if any(g.lower() == target for g in item["genres"])]
    return items


def create_item(connection: sqlite3.Connection, payload: dict) -> dict:
    title = str(payload.get("title") or "").strip()
    category = payload.get("category") or ""
    if not title:
        raise ApiError(400, "Title is required")

    status = payload.get("status") or "completed"
    total_seasons = max(1, int(payload.get("total_seasons") or 1))
    total_episodes = max(1, int(payload.get("total_episodes") or 1))
    seasons = payload.get("seasons_data") or []

    if not seasons and category in ("show", "anime_show"):
        per_season = max(1, total_episodes // total_seasons)
        for season in range(1, total_seasons + 1):
            episodes = (
                max(1, total_episodes - per_season * (total_seasons - 1))
                if season == total_seasons
                else per_season
            )
            seasons.append(
                {
                    "season": season,
                    "name": "Season " + str(season),
                    "watched_episodes": episodes if status == "completed" else 0,
                    "total_episodes": episodes,
                }
            )
    elif status == "completed":
        seasons = [dict(s, watched_episodes=s.get("total_episodes", 1)) for s in seasons]

    current_season = payload.get("current_season")
    if current_season is None:
        current_season = total_seasons if status == "completed" else 1
    current_episode = payload.get("current_episode")
    if current_episode is None:
        current_episode = (
            seasons[-1].get("total_episodes", total_episodes)
            if status == "completed" and seasons
            else total_episodes if status == "completed" else 0
        )

    values = (
        title,
        category,
        status,
        payload.get("poster_url"),
        payload.get("year"),
        json.dumps(payload.get("genres") or [], ensure_ascii=False),
        payload.get("overview"),
        payload.get("verdict"),
        payload.get("rating"),
        payload.get("rewatch_count") or 0,
        payload.get("watched_date"),
        payload.get("notes"),
        current_season,
        current_episode,
        total_seasons,
        total_episodes,
        json.dumps(seasons, ensure_ascii=False),
        payload.get("runtime_minutes") or 0,
        payload.get("external_source"),
        payload.get("external_id"),
    )
    connection.execute(
        """INSERT INTO media_items (
            title, category, status, poster_url, year, genres, overview, verdict, rating,
            rewatch_count, watched_date, notes, current_season, current_episode, total_seasons,
            total_episodes, seasons_data, runtime_minutes, external_source, external_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        values,
    )
    return get_item(connection, connection.execute("SELECT last_insert_rowid()").fetchone()[0])


def update_item(connection: sqlite3.Connection, item_id: int, payload: dict) -> dict | None:
    existing = get_item(connection, item_id)
    if existing is None:
        return None

    def keep_if_missing(key: str, old):
        value = payload.get(key)
        return old if key not in payload or value is None else value

    title = keep_if_missing("title", existing["title"])
    category = keep_if_missing("category", existing["category"])
    status = keep_if_missing("status", existing["status"])
    poster = keep_if_missing("poster_url", existing["poster_url"])
    year = keep_if_missing("year", existing["year"])
    genres = keep_if_missing("genres", existing["genres"])
    overview = keep_if_missing("overview", existing["overview"])
    verdict = payload["verdict"] if "verdict" in payload else existing["verdict"]
    rating = payload["rating"] if "rating" in payload else existing["rating"]
    rewatch_count = keep_if_missing("rewatch_count", existing["rewatch_count"])
    watched_date = payload["watched_date"] if "watched_date" in payload else existing["watched_date"]
    notes = payload["notes"] if "notes" in payload else existing["notes"]
    current_season = keep_if_missing("current_season", existing["current_season"])
    current_episode = keep_if_missing("current_episode", existing["current_episode"])
    total_seasons = max(1, int(keep_if_missing("total_seasons", existing["total_seasons"])))
    total_episodes = max(1, int(keep_if_missing("total_episodes", existing["total_episodes"])))
    seasons = (
        payload.get("seasons_data")
        if payload.get("seasons_data") is not None
        else existing["seasons_data"]
    )
    runtime = keep_if_missing("runtime_minutes", existing["runtime_minutes"])

    if seasons:
        total_seasons = len(seasons)
        total_episodes = max(1, sum(int(s.get("total_episodes", 0)) for s in seasons))
        if (
            status == "completed"
            and payload.get("status") == "completed"
            and existing["status"] != "completed"
        ):
            seasons = [dict(s, watched_episodes=s.get("total_episodes", 1)) for s in seasons]
            current_season = seasons[-1]["season"]
            current_episode = seasons[-1]["total_episodes"]

    connection.execute(
        """UPDATE media_items SET title=?, category=?, status=?, poster_url=?, year=?, genres=?,
        overview=?, verdict=?, rating=?, rewatch_count=?, watched_date=?, notes=?,
        current_season=?, current_episode=?, total_seasons=?, total_episodes=?, seasons_data=?,
        runtime_minutes=?, updated_at=datetime('now') WHERE id=?""",
        (
            title,
            category,
            status,
            poster,
            year,
            json.dumps(genres, ensure_ascii=False),
            overview,
            verdict,
            rating,
            rewatch_count,
            watched_date,
            notes,
            current_season,
            current_episode,
            total_seasons,
            total_episodes,
            json.dumps(seasons, ensure_ascii=False),
            runtime,
            item_id,
        ),
    )
    return get_item(connection, item_id)


def save_playback_progress(connection: sqlite3.Connection, item_id: int, payload: dict) -> dict | None:
    """Persist CineLite playback progress and sync episode/status state."""
    item = get_item(connection, item_id)
    if item is None:
        return None

    try:
        current_time = max(0.0, float(payload.get("current_time") or 0))
    except (TypeError, ValueError):
        current_time = 0.0
    try:
        duration = max(0.0, float(payload.get("duration") or 0))
    except (TypeError, ValueError):
        duration = 0.0
    try:
        progress = max(0.0, min(100.0, float(payload.get("progress") or 0)))
    except (TypeError, ValueError):
        progress = 0.0
    completed = bool(payload.get("completed"))

    status = item["status"]
    watched_date = item["watched_date"]
    if status == "plan_to_watch" and current_time > 5:
        status = "watching"

    current_season = item["current_season"]
    current_episode = item["current_episode"]
    seasons = item["seasons_data"]
    is_show = item["category"] in ("show", "anime_show")

    if is_show:
        raw_season = payload.get("season")
        raw_episode = payload.get("episode")
        try:
            ep_num = int(raw_episode) if raw_episode is not None else None
        except (TypeError, ValueError):
            ep_num = None
        try:
            season_num = int(raw_season) if raw_season is not None else current_season
        except (TypeError, ValueError):
            season_num = current_season

        if ep_num is not None and ep_num >= 1:
            current_season = max(1, season_num or 1)
            current_episode = ep_num
            if seasons and (completed or progress >= 90):
                for s in seasons:
                    if s.get("season") == current_season:
                        total_ep = int(s.get("total_episodes") or ep_num)
                        s["watched_episodes"] = max(int(s.get("watched_episodes") or 0), min(total_ep, ep_num))
                        break
    elif completed or progress >= 92:
        status = "completed"
        if not watched_date:
            watched_date = datetime.now().strftime("%Y-%m-%d")

    connection.execute(
        """UPDATE media_items
        SET playback_time=?, playback_duration=?, playback_progress=?, status=?, watched_date=?,
            current_season=?, current_episode=?, seasons_data=?, updated_at=datetime('now')
        WHERE id=?""",
        (
            round(current_time, 2),
            round(duration, 2),
            round(progress, 2),
            status,
            watched_date,
            current_season,
            current_episode,
            json.dumps(seasons, ensure_ascii=False),
            item_id,
        ),
    )
    return get_item(connection, item_id)


def step_episode(connection: sqlite3.Connection, item_id: int, delta: int) -> dict | None:
    item = get_item(connection, item_id)
    if item is None:
        return None
    seasons = item["seasons_data"]
    if not seasons:
        seasons = [
            {
                "season": 1,
                "name": "Season 1",
                "watched_episodes": item["current_episode"],
                "total_episodes": max(1, item["total_episodes"]),
            }
        ]

    if delta > 0:
        for _ in range(delta):
            index = next((i for i, s in enumerate(seasons) if s["season"] == item["current_season"]), 0)
            if seasons[index]["watched_episodes"] < seasons[index]["total_episodes"]:
                seasons[index]["watched_episodes"] += 1
                item["current_episode"] = seasons[index]["watched_episodes"]
            elif index + 1 < len(seasons):
                index += 1
                item["current_season"] = seasons[index]["season"]
                if seasons[index]["watched_episodes"] == 0:
                    seasons[index]["watched_episodes"] = 1
                item["current_episode"] = seasons[index]["watched_episodes"]
    elif delta < 0:
        for _ in range(-delta):
            index = next((i for i, s in enumerate(seasons) if s["season"] == item["current_season"]), 0)
            if seasons[index]["watched_episodes"] > 0:
                seasons[index]["watched_episodes"] -= 1
                item["current_episode"] = seasons[index]["watched_episodes"]
                if item["current_episode"] == 0 and index > 0:
                    index -= 1
                    item["current_season"] = seasons[index]["season"]
                    item["current_episode"] = seasons[index]["watched_episodes"]
            elif index > 0:
                index -= 1
                item["current_season"] = seasons[index]["season"]
                if seasons[index]["watched_episodes"] > 0:
                    seasons[index]["watched_episodes"] -= 1
                item["current_episode"] = seasons[index]["watched_episodes"]

    watched = sum(int(s["watched_episodes"]) for s in seasons)
    total = sum(int(s["total_episodes"]) for s in seasons)
    status = "plan_to_watch" if watched <= 0 else "completed" if total > 0 and watched >= total else "watching"
    connection.execute(
        """UPDATE media_items SET status=?, current_season=?, current_episode=?, seasons_data=?,
        updated_at=datetime('now') WHERE id=?""",
        (status, item["current_season"], item["current_episode"], json.dumps(seasons, ensure_ascii=False), item_id),
    )
    return get_item(connection, item_id)


def get_stats(connection: sqlite3.Connection, items: list[dict] | None = None) -> dict:
    if items is None:
        items = list_items(connection, {})
    stats = {
        "movies_count": 0,
        "shows_count": 0,
        "anime_shows_count": 0,
        "anime_movies_count": 0,
        "watchlist_count": 0,
        "watching_count": 0,
        "total_episodes_watched": 0,
        "estimated_hours": 0.0,
        "average_rating": None,
        "verdicts": {"perfection": 0, "go_for_it": 0, "timepass": 0, "skip_it": 0, "unrated": 0},
    }
    total_minutes = 0
    ratings: list[float] = []
    for item in items:
        if item["status"] == "plan_to_watch":
            stats["watchlist_count"] += 1
            continue
        if item["status"] == "watching":
            stats["watching_count"] += 1
        is_unwatched = item["status"] == "none"
        category_key = {
            "movie": "movies_count",
            "show": "shows_count",
            "anime_show": "anime_shows_count",
            "anime_movie": "anime_movies_count",
        }.get(item["category"])
        if category_key:
            stats[category_key] += 1

        if item["category"] in ("show", "anime_show"):
            episodes = (
                sum(int(s["watched_episodes"]) for s in item["seasons_data"])
                if item["seasons_data"]
                else item["current_episode"]
            )
            if not is_unwatched:
                stats["total_episodes_watched"] += episodes
                episode_minutes = item["runtime_minutes"] or (24 if item["category"] == "anime_show" else 42)
                total_minutes += episodes * episode_minutes * (1 + item["rewatch_count"])
        elif not is_unwatched:
            total_minutes += (item["runtime_minutes"] or 115) * (1 + item["rewatch_count"])

        if item["rating"] is not None:
            ratings.append(float(item["rating"]))
        verdict = item["verdict"] if item["verdict"] in ("perfection", "go_for_it", "timepass", "skip_it") else "unrated"
        stats["verdicts"][verdict] += 1

    stats["estimated_hours"] = math.floor(total_minutes / 6 + 0.5) / 10
    if ratings:
        stats["average_rating"] = math.floor(sum(ratings) / len(ratings) * 10 + 0.5) / 10
    return stats
