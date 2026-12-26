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
def db_connection(*, write=False):
    connection = sqlite3.connect(DB_PATH, timeout=8)
    connection.row_factory = sqlite3.Row
    try:
        if write:
            connection.execute("BEGIN IMMEDIATE")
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
    "playback_time, playback_duration, playback_progress, episode_playback, created_at, updated_at"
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
        episode_playback TEXT NOT NULL DEFAULT '{}',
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
            ("episode_playback", "TEXT NOT NULL DEFAULT '{}'"),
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
    item["episode_playback"] = decode_json(item.get("episode_playback"), {})
    return item


SERIES = ("show", "anime_show")
PLAYBACK_FIELDS = ("playback_time", "playback_duration", "playback_progress")


def playback_number(value, limit=None):
    try:
        number = float(value or 0)
    except (TypeError, ValueError, OverflowError):
        return 0
    if not math.isfinite(number) or number < 0:
        return 0
    return round(min(number, limit) if limit is not None else number, 2)


def playback_values(item):
    return [playback_number(item.get(key), 100 if key == "playback_progress" else None)
            for key in PLAYBACK_FIELDS]


def episode_playback(item):
    saved = {
        key: playback_values(value) for key, value in item["episode_playback"].items()
        if isinstance(value, dict) and isinstance(key, str) and len(key) <= 24
    } if isinstance(item.get("episode_playback"), dict) else {}
    legacy_key = f'{item["current_season"]}:{max(1, item["current_episode"])}'
    if item["category"] in SERIES and item["playback_time"]:
        saved.setdefault(legacy_key, playback_values(item))
    return {key: dict(zip(PLAYBACK_FIELDS, values)) for key, values in saved.items()}


def update_episode_pointer(item, season, episode):
    saved = episode_playback(item)
    key = f"{season}:{max(1, episode)}"
    source = saved.get(key, {}) if item["category"] in SERIES else item
    return (*playback_values(source), json.dumps(saved))


def watched_numbers(season):
    if isinstance(season.get("watched_numbers"), list):
        return {number for number in season["watched_numbers"]
                if isinstance(number, int) and 1 <= number <= season["total_episodes"]}
    return set(range(1, min(season["watched_episodes"], season["total_episodes"]) + 1))


def set_watched_numbers(season, numbers):
    season["watched_numbers"] = sorted(numbers)
    season["watched_episodes"] = len(numbers)


def set_watched_count(season, count):
    numbers = watched_numbers(season)
    if count < len(numbers):
        numbers = set(sorted(numbers)[:count])
    elif count > len(numbers):
        for number in range(1, season["total_episodes"] + 1):
            numbers.add(number)
            if len(numbers) == count:
                break
    set_watched_numbers(season, numbers)


def next_unwatched(seasons):
    return next((s for s in seasons if s["watched_episodes"] < s["total_episodes"]), None)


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


def create_item(connection: sqlite3.Connection, payload: dict, *, restoring=False) -> dict:
    title = str(payload.get("title") or "").strip()
    category = payload.get("category") or ""
    if not title:
        raise ApiError(400, "Title is required")
    if category not in ("movie", "anime_movie", *SERIES):
        raise ApiError(400, "Select a valid category")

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
    elif status == "completed" and not restoring:
        seasons = [dict(s) for s in seasons]
        for season in seasons:
            set_watched_count(season, int(season["total_episodes"]))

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
    item_id = connection.execute("SELECT last_insert_rowid()").fetchone()[0]
    if restoring:
        stored = get_item(connection, item_id)
        restored = {**stored, **dict(zip(PLAYBACK_FIELDS, playback_values(payload))),
                    "episode_playback": payload.get("episode_playback")}
        connection.execute(
            """UPDATE media_items SET playback_time=?, playback_duration=?, playback_progress=?,
               episode_playback=?, created_at=COALESCE(?, created_at), updated_at=COALESCE(?, updated_at)
               WHERE id=?""",
            (*playback_values(restored), json.dumps(episode_playback(restored)),
             payload.get("created_at"), payload.get("updated_at"), item_id),
        )
    return get_item(connection, item_id)


def import_items(connection, payload, *, preview=False):
    if not isinstance(payload, list):
        raise ApiError(400, "Import must be an array of items")

    def identity(item):
        source, external_id = item.get("external_source"), item.get("external_id")
        title = str(item.get("title") or "").strip().casefold()
        return ((str(source), str(external_id)) if source and external_id else None,
                (title, str(item.get("category")), str(item.get("year") or "")))

    external = set()
    manual = set()
    names = set()
    for item in list_items(connection, {}):
        ref, name = identity(item)
        names.add(name)
        (external if ref else manual).add(ref or name)

    counts = {"imported": 0, "duplicates": 0, "invalid": 0}
    for item in payload:
        if not isinstance(item, dict):
            counts["invalid"] += 1
            continue
        ref, name = identity(item)
        if (ref and (ref in external or name in manual)) or (not ref and name in names):
            counts["duplicates"] += 1
            continue
        connection.execute("SAVEPOINT backup_item")
        try:
            create_item(connection, item, restoring=True)
        except (ApiError, sqlite3.IntegrityError, sqlite3.ProgrammingError, AttributeError, TypeError, ValueError, OverflowError):
            connection.execute("ROLLBACK TO backup_item")
            counts["invalid"] += 1
        else:
            counts["imported"] += 1
            if preview:
                connection.execute("ROLLBACK TO backup_item")
            names.add(name)
            (external if ref else manual).add(ref or name)
        finally:
            connection.execute("RELEASE backup_item")
    return counts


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
    year = payload.get("year", existing["year"])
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

    progress_change = payload.get("season_progress")
    if isinstance(progress_change, dict):
        seasons = [dict(s) for s in seasons]
        season = next((s for s in seasons if s["season"] == progress_change.get("season")), None)
        watched = progress_change.get("watched")
        if season is None or not isinstance(watched, int) or not 0 <= watched <= season["total_episodes"]:
            raise ApiError(400, "Invalid episode count")
        set_watched_count(season, watched)

    if seasons:
        total_seasons = len(seasons)
        total_episodes = max(1, sum(int(s.get("total_episodes", 0)) for s in seasons))
        if "seasons_data" not in payload and progress_change is None:
            if payload.get("status") == "completed":
                for season in seasons:
                    set_watched_count(season, season["total_episodes"])
            elif payload.get("status") == "none" and existing["status"] != "none":
                for season in seasons:
                    set_watched_numbers(season, set())
                current_season, current_episode = seasons[0]["season"], 1
        elif "status" not in payload and seasons != existing["seasons_data"]:
            if next_unwatched(seasons) is None:
                status = "completed"
            elif status == "completed" or any(s["watched_episodes"] for s in seasons):
                status = "watching"
    if status == "completed" and existing["status"] != "completed" and "watched_date" not in payload:
        watched_date = datetime.now().strftime("%Y-%m-%d")
    elif status == "none" and existing["status"] == "completed" and "watched_date" not in payload:
        watched_date = None
    playback = update_episode_pointer(existing, current_season, current_episode)
    connection.execute(
        """UPDATE media_items SET title=?, category=?, status=?, poster_url=?, year=?, genres=?,
        overview=?, verdict=?, rating=?, rewatch_count=?, watched_date=?, notes=?,
        current_season=?, current_episode=?, total_seasons=?, total_episodes=?, seasons_data=?,
        runtime_minutes=?, playback_time=?, playback_duration=?, playback_progress=?, episode_playback=?,
        updated_at=datetime('now') WHERE id=?""",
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
            *playback,
            item_id,
        ),
    )
    return get_item(connection, item_id)


def save_playback_progress(connection: sqlite3.Connection, item_id: int, payload: dict) -> dict | None:
    """Persist reported playback progress and sync episode or movie status."""
    item = get_item(connection, item_id)
    if item is None:
        return None

    current_time = playback_number(payload.get("current_time"))
    duration = playback_number(payload.get("duration"))
    progress = playback_number(payload.get("progress"), 100)
    completed = bool(payload.get("completed"))

    status = item["status"]
    watched_date = item["watched_date"]
    if status in ("none", "plan_to_watch") and current_time > 5:
        status = "watching"

    current_season = item["current_season"]
    current_episode = item["current_episode"]
    seasons = item["seasons_data"]
    is_show = item["category"] in ("show", "anime_show")

    saved = episode_playback(item)
    if is_show:
        try:
            current_season = int(payload.get("season") or current_season)
            current_episode = max(1, int(payload.get("episode") or current_episode))
        except (TypeError, ValueError, OverflowError):
            raise ApiError(400, "Invalid season or episode")
        if current_season < 1:
            raise ApiError(400, "Invalid season or episode")
        active = next((s for s in seasons if s["season"] == current_season), None)
        if seasons and (active is None or current_episode > active["total_episodes"]):
            raise ApiError(400, "Episode is outside the season")
        saved[f"{current_season}:{current_episode}"] = dict(zip(PLAYBACK_FIELDS, (current_time, duration, progress)))
        if active and (completed or progress >= 90):
            set_watched_numbers(active, watched_numbers(active) | {current_episode})
            if next_unwatched(seasons) is None:
                status = "completed"
    elif completed or progress >= 92:
        status = "completed"

    if status == "completed" and not watched_date:
        watched_date = datetime.now().strftime("%Y-%m-%d")

    connection.execute(
        """UPDATE media_items
        SET playback_time=?, playback_duration=?, playback_progress=?, status=?, watched_date=?,
            current_season=?, current_episode=?, seasons_data=?, episode_playback=?, updated_at=datetime('now')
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
            json.dumps(saved),
            item_id,
        ),
    )
    return get_item(connection, item_id)


def step_episode(connection: sqlite3.Connection, item_id: int, delta: int) -> dict | None:
    item = get_item(connection, item_id)
    if item is None:
        return None
    playback = episode_playback(item)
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

    for _ in range(min(abs(delta), sum(s["total_episodes"] for s in seasons))):
        season = next_unwatched(seasons) if delta > 0 else next(
            (s for s in reversed(seasons) if s["watched_episodes"] > 0), None
        )
        if season is None:
            break
        numbers = watched_numbers(season)
        if delta > 0:
            number = next(n for n in range(1, season["total_episodes"] + 1) if n not in numbers)
            numbers.add(number)
        else:
            numbers.remove(max(numbers))
        set_watched_numbers(season, numbers)
    season = next_unwatched(seasons) or seasons[-1]
    numbers = watched_numbers(season)
    item["current_season"] = season["season"]
    item["current_episode"] = next(
        (n for n in range(1, season["total_episodes"] + 1) if n not in numbers), season["total_episodes"]
    )

    watched = sum(int(s["watched_episodes"]) for s in seasons)
    total = sum(int(s["total_episodes"]) for s in seasons)
    status = "plan_to_watch" if watched <= 0 else "completed" if total > 0 and watched >= total else "watching"
    original = {**item, "episode_playback": playback, "playback_time": 0}
    values = update_episode_pointer(original, item["current_season"], item["current_episode"])
    connection.execute(
        """UPDATE media_items SET status=?, current_season=?, current_episode=?, seasons_data=?,
        playback_time=?, playback_duration=?, playback_progress=?, episode_playback=?,
        updated_at=datetime('now') WHERE id=?""",
        (status, item["current_season"], item["current_episode"], json.dumps(seasons), *values, item_id),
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
            if item["status"] == "completed":
                total_minutes += (item["runtime_minutes"] or 115) * (1 + item["rewatch_count"])
            else:
                total_minutes += item["playback_time"] / 60

        if item["rating"] is not None:
            ratings.append(float(item["rating"]))
        verdict = item["verdict"] if item["verdict"] in ("perfection", "go_for_it", "timepass", "skip_it") else "unrated"
        stats["verdicts"][verdict] += 1

    stats["estimated_hours"] = math.floor(total_minutes / 6 + 0.5) / 10
    if ratings:
        stats["average_rating"] = math.floor(sum(ratings) / len(ratings) * 10 + 0.5) / 10
    return stats
