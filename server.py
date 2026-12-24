#!/usr/bin/env python3
"""MovieList's dependency-free Python server."""

from __future__ import annotations

import argparse
import copy
import gzip
import hashlib
import json
import math
import mimetypes
import os
import re
import sqlite3
import threading
import time
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
STATIC_DIR = ROOT / "static"
DB_PATH = ROOT / "movielist.db"
HTTP_TIMEOUT_SECONDS = 8
SEARCH_HTTP_TIMEOUT_SECONDS = 3
METADATA_HTTP_TIMEOUT_SECONDS = 5
USER_AGENT = "MovieListLocalApp/0.1"
SEARCH_CACHE_TTL_SECONDS = 300
SEARCH_EMPTY_CACHE_TTL_SECONDS = 45
SEARCH_CACHE_MAX_ENTRIES = 128
SEARCH_CACHE_LOCK = threading.Lock()
SEARCH_CACHE: dict[tuple[str, str, str, int], tuple[float, list[dict], bool, bool]] = {}
POSTER_CACHE_LOCK = threading.Lock()
POSTER_CACHE: dict[tuple[str, str], tuple[float, str | None]] = {}


def load_dotenv() -> None:
    env_path = ROOT / ".env"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        os.environ.setdefault(name.strip(), value)


load_dotenv()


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


TMDB_GENRES = {
    28: "Action",
    12: "Adventure",
    16: "Animation",
    35: "Comedy",
    80: "Crime",
    99: "Documentary",
    18: "Drama",
    10751: "Family",
    14: "Fantasy",
    36: "History",
    27: "Horror",
    10402: "Music",
    9648: "Mystery",
    10749: "Romance",
    878: "Sci-Fi",
    10770: "TV Movie",
    53: "Thriller",
    10752: "War",
    37: "Western",
    10759: "Action & Adventure",
    10762: "Kids",
    10763: "News",
    10764: "Reality",
    10765: "Sci-Fi & Fantasy",
    10766: "Soap",
    10767: "Talk",
    10768: "War & Politics",
}


def request_json(
    url: str,
    params: list[tuple[str, str]] | None = None,
    timeout: int = HTTP_TIMEOUT_SECONDS,
):
    if params:
        separator = "&" if "?" in url else "?"
        url += separator + urlencode(params)
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError):
        return None


def parse_year(value) -> int | None:
    if not isinstance(value, str) or len(value) < 4:
        return None
    try:
        return int(value[:4])
    except ValueError:
        return None


def normalize_page(value) -> int:
    try:
        page = int(value)
    except (TypeError, ValueError):
        page = 1
    return max(1, min(500, page))


def tmdb_result(item: dict, media_kind: str) -> dict:
    source = "tmdb_movie" if media_kind == "movie" else "tmdb_tv"
    date = item.get("release_date") if media_kind == "movie" else item.get("first_air_date")
    return {
        "external_source": source,
        "external_id": str(item.get("id", "")),
        "title": item.get("title") or item.get("name") or "Untitled",
        "category": media_kind,
        "poster_url": (
            "https://image.tmdb.org/t/p/w500" + item["poster_path"]
            if item.get("poster_path")
            else None
        ),
        "year": parse_year(date),
        "genres": [TMDB_GENRES[g] for g in item.get("genre_ids", []) if g in TMDB_GENRES],
        "overview": item.get("overview"),
        "total_seasons": 1,
        "total_episodes": 1,
        "runtime_minutes": 0,
        "already_in_library": None,
    }


def tmdb_search_kind(api_key: str, query: str, media_kind: str, page: int) -> tuple[list[dict], bool]:
    if not api_key.strip():
        return [], False
    endpoint = "movie" if media_kind == "movie" else "tv"
    response = request_json(
        "https://api.themoviedb.org/3/search/" + endpoint,
        [("api_key", api_key), ("query", query), ("include_adult", "false"), ("page", str(page))],
        timeout=SEARCH_HTTP_TIMEOUT_SECONDS,
    )
    if not response:
        return [], False
    total_pages = min(500, max(1, int(response.get("total_pages") or 1)))
    results = [tmdb_result(item, media_kind) for item in response.get("results", [])[:8]]
    return results, page < total_pages


def parse_jikan_duration(value) -> int:
    if not isinstance(value, str):
        return 0
    total = 0
    parts = value.split()
    for index, part in enumerate(parts[:-1]):
        try:
            number = int(part)
        except ValueError:
            continue
        unit = parts[index + 1].lower()
        if unit.startswith("hr"):
            total += number * 60
        elif unit.startswith("min"):
            total += number
    return total


def jikan_result(item: dict) -> dict:
    anime_type = item.get("type")
    category = "anime_movie" if anime_type == "Movie" else "anime_show"
    images = item.get("images") or {}
    jpg = images.get("jpg") or {}
    aired = item.get("aired") or {}
    title_english = item.get("title_english")
    title = title_english if isinstance(title_english, str) and title_english.strip() else item.get("title")
    return {
        "external_source": "jikan",
        "external_id": str(item.get("mal_id", "")),
        "title": title or "Untitled Anime",
        "category": category,
        "poster_url": jpg.get("large_image_url") or jpg.get("image_url"),
        "year": item.get("year") or parse_year(aired.get("from")),
        "genres": [genre.get("name", "") for genre in item.get("genres", []) if genre.get("name")],
        "overview": item.get("synopsis"),
        "total_seasons": 1,
        "total_episodes": max(1, int(item.get("episodes") or 1)),
        "runtime_minutes": parse_jikan_duration(item.get("duration")),
        "already_in_library": None,
    }


def jikan_search(query: str, search_type: str, page: int) -> tuple[list[dict], bool]:
    if search_type not in ("all", "anime", "anime_show", "anime_movie") or not query.strip():
        return [], False
    params = [("q", query), ("limit", "10"), ("page", str(page)), ("sfw", "true")]
    if search_type == "anime_show":
        params.append(("type", "tv"))
    elif search_type == "anime_movie":
        params.append(("type", "movie"))
    response = request_json(
        "https://api.tenrai.org/v1/anime", params, timeout=SEARCH_HTTP_TIMEOUT_SECONDS
    )
    if not response:
        return [], False
    results = [jikan_result(item) for item in response.get("data", [])]
    if search_type == "anime_show":
        results = [item for item in results if item["category"] == "anime_show"]
    elif search_type == "anime_movie":
        results = [item for item in results if item["category"] == "anime_movie"]
    has_more = bool((response.get("pagination") or {}).get("has_next_page")) and page < 500
    return results, has_more


def get_tmdb_key() -> str:
    with db_connection() as connection:
        row = connection.execute(
            "SELECT value FROM settings WHERE key='tmdb_api_key'"
        ).fetchone()
    saved = row["value"].strip() if row else ""
    return saved or os.environ.get("TMDB_API_KEY", "")


def search_online(query: str, search_type: str, page: int = 1) -> tuple[list[dict], bool, bool]:
    api_key = get_tmdb_key()
    has_tmdb_key = bool(api_key.strip())
    normalized_query = " ".join(query.strip().lower().split())
    key_fingerprint = hashlib.sha256(api_key.encode("utf-8")).hexdigest() if api_key else ""
    cache_key = (key_fingerprint, search_type, normalized_query, page)
    now = time.monotonic()
    with SEARCH_CACHE_LOCK:
        cached = SEARCH_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return copy.deepcopy(cached[1]), cached[2], cached[3]
        if cached:
            SEARCH_CACHE.pop(cache_key, None)

    if len(normalized_query) < 2:
        return [], has_tmdb_key, False

    want_movie = search_type in ("all", "movie")
    want_tv = search_type in ("all", "show")

    with ThreadPoolExecutor(max_workers=3) as executor:
        movies_future = executor.submit(tmdb_search_kind, api_key, normalized_query, "movie", page) if want_movie else None
        shows_future = executor.submit(tmdb_search_kind, api_key, normalized_query, "show", page) if want_tv else None
        anime_future = executor.submit(jikan_search, normalized_query, search_type, page)
        movies, movies_more = movies_future.result() if movies_future else ([], False)
        shows, shows_more = shows_future.result() if shows_future else ([], False)
        anime, anime_more = anime_future.result()

    tmdb_results = []
    for index in range(max(len(movies), len(shows))):
        if index < len(movies):
            tmdb_results.append(movies[index])
        if index < len(shows):
            tmdb_results.append(shows[index])

    combined = []
    for index in range(max(len(tmdb_results), len(anime))):
        if index < len(tmdb_results):
            combined.append(tmdb_results[index])
        if index < len(anime):
            combined.append(anime[index])
    has_more = movies_more or shows_more or anime_more
    with SEARCH_CACHE_LOCK:
        expired = [key for key, value in SEARCH_CACHE.items() if value[0] <= now]
        for key in expired:
            SEARCH_CACHE.pop(key, None)
        while len(SEARCH_CACHE) >= SEARCH_CACHE_MAX_ENTRIES:
            SEARCH_CACHE.pop(next(iter(SEARCH_CACHE)))
        ttl = SEARCH_CACHE_TTL_SECONDS if combined else SEARCH_EMPTY_CACHE_TTL_SECONDS
        SEARCH_CACHE[cache_key] = (time.monotonic() + ttl, copy.deepcopy(combined), has_tmdb_key, has_more)
    return combined, has_tmdb_key, has_more


def wikipedia_poster_url(title: str) -> str | None:
    clean_title = " ".join(title.strip().split())
    if len(clean_title) < 2:
        return None
    page_title = quote(clean_title.replace(" ", "_"), safe="")
    summary = request_json("https://en.wikipedia.org/api/rest_v1/page/summary/" + page_title, timeout=4)
    if not isinstance(summary, dict) or summary.get("type") == "disambiguation":
        return None
    thumbnail = summary.get("thumbnail") or summary.get("originalimage") or {}
    image_url = thumbnail.get("source") if isinstance(thumbnail, dict) else None
    if image_url and image_url.startswith("https://upload.wikimedia.org/"):
        return image_url

    search = request_json(
        "https://en.wikipedia.org/w/api.php",
        [
            ("action", "query"), ("generator", "search"), ("gsrsearch", clean_title),
            ("gsrnamespace", "0"), ("gsrlimit", "5"), ("prop", "pageimages"),
            ("piprop", "thumbnail"), ("pithumbsize", "500"), ("format", "json"),
        ],
        timeout=4,
    )
    pages = (search or {}).get("query", {}).get("pages", {})
    wanted = re.sub(r"[^a-z0-9]+", "", clean_title.lower())
    candidates = sorted(
        pages.values(),
        key=lambda page: 0 if re.sub(r"[^a-z0-9]+", "", page.get("title", "").lower()) == wanted else 1,
    )
    for candidate in candidates:
        candidate_title = re.sub(r"[^a-z0-9]+", "", candidate.get("title", "").lower())
        thumbnail = (candidate.get("thumbnail") or {}).get("source")
        if thumbnail and wanted and (candidate_title == wanted or candidate_title.startswith(wanted)):
            return thumbnail
    return None


def lookup_marvel_poster(title: str, media_kind: str) -> str | None:
    clean_title = " ".join(title.strip().split())
    kind = "movie" if media_kind == "movie" else "show"
    cache_key = (kind, clean_title.casefold())
    now = time.monotonic()
    with POSTER_CACHE_LOCK:
        cached = POSTER_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

    wanted = re.sub(r"[^a-z0-9]+", "", clean_title.lower()).removeprefix("the")
    api_key = get_tmdb_key()
    poster_url = None
    results, _ = tmdb_search_kind(api_key, clean_title, kind, 1) if api_key else ([], False)
    matches = []
    for result in results:
        candidate = re.sub(r"[^a-z0-9]+", "", str(result.get("title") or "").lower()).removeprefix("the")
        if result.get("poster_url") and candidate:
            score = 2 if candidate == wanted else 1 if candidate.startswith(wanted) or wanted.startswith(candidate) else 0
            if score:
                matches.append((score, result["poster_url"]))
    if matches:
        poster_url = max(matches, key=lambda match: match[0])[1]
    if not poster_url:
        poster_url = wikipedia_poster_url(clean_title)

    with POSTER_CACHE_LOCK:
        POSTER_CACHE[cache_key] = (time.monotonic() + (1800 if poster_url else 90), poster_url)
    return poster_url


def tmdb_tv_details(api_key: str, external_id: str) -> dict | None:
    if not api_key.strip():
        return None
    return request_json(
        "https://api.themoviedb.org/3/tv/" + quote(external_id, safe=""),
        [("api_key", api_key)],
    )


SEASON_EPISODE_CACHE: dict[tuple[str, int], tuple[float, list[dict]]] = {}
SEASON_EPISODE_CACHE_LOCK = threading.Lock()


def fetch_tv_season_episodes(item: dict, season_number: int) -> list[dict]:
    external_id = str(item.get("external_id") or "").strip()
    if item.get("external_source") != "tmdb_tv" or not external_id or season_number < 0:
        return []
    cache_key = (external_id, season_number)
    now = time.monotonic()
    with SEASON_EPISODE_CACHE_LOCK:
        cached = SEASON_EPISODE_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return copy.deepcopy(cached[1])

    api_key = get_tmdb_key()
    if not api_key:
        return []
    data = request_json(
        f"https://api.themoviedb.org/3/tv/{quote(external_id, safe='')}/season/{season_number}",
        [("api_key", api_key)],
    ) or {}
    episodes = []
    for episode in data.get("episodes") or []:
        still_path = episode.get("still_path")
        episodes.append({
            "episode_number": int(episode.get("episode_number") or 0),
            "name": str(episode.get("name") or "").strip(),
            "overview": str(episode.get("overview") or "").strip(),
            "air_date": str(episode.get("air_date") or ""),
            "runtime": int(episode.get("runtime") or 0) or None,
            "still_url": f"https://image.tmdb.org/t/p/w300{still_path}" if still_path else None,
        })
    with SEASON_EPISODE_CACHE_LOCK:
        expired = [key for key, value in SEASON_EPISODE_CACHE.items() if value[0] <= now]
        for key in expired:
            SEASON_EPISODE_CACHE.pop(key, None)
        while len(SEASON_EPISODE_CACHE) >= 96:
            SEASON_EPISODE_CACHE.pop(next(iter(SEASON_EPISODE_CACHE)))
        SEASON_EPISODE_CACHE[cache_key] = (time.monotonic() + 1800, copy.deepcopy(episodes))
    return episodes


def tmdb_movie_details(api_key: str, external_id: str) -> dict | None:
    if not api_key.strip():
        return None
    return request_json(
        "https://api.themoviedb.org/3/movie/" + quote(external_id, safe=""),
        [("api_key", api_key)],
    )


def resolve_tmdb_title(item: dict, api_key: str) -> tuple[str, str] | None:
    title = str(item.get("title") or "").strip()
    category = item.get("category") or "movie"
    if not title or category not in ("movie", "show", "anime_show", "anime_movie"):
        return None
    kind = "tv" if category in ("show", "anime_show") else "movie"
    data = request_json(
        f"https://api.themoviedb.org/3/search/{kind}",
        [("api_key", api_key), ("query", title), ("include_adult", "false")],
    ) or {}
    expected_title = re.sub(r"[^a-z0-9]+", "", title.casefold())
    year = str(item.get("year") or "")
    matches = []
    for result in data.get("results") or []:
        candidate_title = result.get("title") or result.get("name") or ""
        normalized = re.sub(r"[^a-z0-9]+", "", candidate_title.casefold())
        if normalized != expected_title or not result.get("id"):
            continue
        date = result.get("release_date") or result.get("first_air_date") or ""
        year_match = not year or date[:4] == year
        matches.append((not year_match, result))
    if not matches:
        return None
    matches.sort(key=lambda pair: pair[0])
    return kind, str(matches[0][1]["id"])



def fetch_item_backdrop(item: dict) -> str | None:
    source = str(item.get("external_source") or "")
    external_id = str(item.get("external_id") or "").strip()
    kind = "movie" if source == "tmdb_movie" else "tv" if source == "tmdb_tv" else ""
    api_key = get_tmdb_key()
    if not api_key:
        return None
    if not kind or not external_id:
        resolved = resolve_tmdb_title(item, api_key)
        if not resolved:
            return None
        kind, external_id = resolved

    cache_key = (kind, external_id)
    now = time.monotonic()
    with BACKDROP_CACHE_LOCK:
        cached = BACKDROP_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

    details = request_json(
        f"https://api.themoviedb.org/3/{kind}/{quote(external_id, safe='')}",
        [("api_key", api_key)],
        timeout=SEARCH_HTTP_TIMEOUT_SECONDS,
    ) or {}
    path = details.get("backdrop_path")
    backdrop_url = f"https://image.tmdb.org/t/p/w1280{path}" if path else None
    with BACKDROP_CACHE_LOCK:
        BACKDROP_CACHE[cache_key] = (time.monotonic() + (1800 if backdrop_url else 120), backdrop_url)
    return backdrop_url


ANILIST_ID_CACHE: dict[str, str | None] = {}
EXTRAS_CACHE_TTL_SECONDS = 1200
EXTRAS_CACHE_MAX_ENTRIES = 192
EXTRAS_CACHE_LOCK = threading.Lock()
EXTRAS_CACHE: dict[tuple[str, str, str, str], tuple[float, dict]] = {}
BACKDROP_CACHE_LOCK = threading.Lock()
BACKDROP_CACHE: dict[tuple[str, str], tuple[float, str | None]] = {}
TRENDING_CACHE_TTL_SECONDS = 600
TRENDING_CACHE_LOCK = threading.Lock()
TRENDING_CACHE: dict[tuple[str, int], tuple[float, list[dict], bool]] = {}
PERSON_CACHE_TTL_SECONDS = 900
PERSON_CACHE_MAX_ENTRIES = 64
PERSON_CACHE_LOCK = threading.Lock()
PERSON_CACHE: dict[str, tuple[float, dict]] = {}
STATIC_CACHE_LOCK = threading.Lock()
STATIC_CACHE: dict[str, tuple[int, int, str, str, bytes, bytes | None]] = {}
COMPRESSIBLE_SUFFIXES = {".html", ".css", ".js", ".svg", ".json", ".txt"}


def resolve_anilist_id(mal_id: str) -> str | None:
    """Resolve a MyAnimeList ID to an AniList ID via AniList's public GraphQL API."""
    key = str(mal_id or "").strip()
    if not key.isdigit():
        return None
    if key in ANILIST_ID_CACHE:
        return ANILIST_ID_CACHE[key]
    body = json.dumps(
        {
            "query": "query ($idMal: Int) { Media(idMal: $idMal, type: ANIME) { id } }",
            "variables": {"idMal": int(key)},
        }
    ).encode("utf-8")
    req = Request(
        "https://graphql.anilist.co",
        data=body,
        headers={
            "User-Agent": USER_AGENT,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    anilist_id: str | None = None
    try:
        with urlopen(req, timeout=METADATA_HTTP_TIMEOUT_SECONDS) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            media = (data.get("data") or {}).get("Media") or {}
            if media.get("id"):
                anilist_id = str(media["id"])
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError):
        anilist_id = None
    ANILIST_ID_CACHE[key] = anilist_id
    return anilist_id


def fetch_item_extras(item: dict) -> dict:
    source = item.get("external_source") or ""
    external_id = str(item.get("external_id") or "").strip()
    cache_key = (
        source,
        external_id,
        str(item.get("title") or "").strip().casefold(),
        str(item.get("category") or ""),
    )
    now = time.monotonic()
    with EXTRAS_CACHE_LOCK:
        cached = EXTRAS_CACHE.get(cache_key)
        if cached and cached[0] > now:
            result = copy.deepcopy(cached[1])
            if result.get("recommendations"):
                result["recommendations"] = annotate_library_matches(result["recommendations"])
            return result
        if cached:
            EXTRAS_CACHE.pop(cache_key, None)

    result = _fetch_item_extras_uncached(item, source, external_id)
    has_metadata = any(
        result.get(key)
        for key in (
            "cast",
            "director",
            "trailer_key",
            "runtime",
            "tagline",
            "tmdb_rating",
            "providers",
            "recommendations",
            "backdrop_url",
        )
    )
    if has_metadata:
        with EXTRAS_CACHE_LOCK:
            expired = [k for k, v in EXTRAS_CACHE.items() if v[0] <= now]
            for k in expired:
                EXTRAS_CACHE.pop(k, None)
            while len(EXTRAS_CACHE) >= EXTRAS_CACHE_MAX_ENTRIES:
                EXTRAS_CACHE.pop(next(iter(EXTRAS_CACHE)))
            EXTRAS_CACHE[cache_key] = (time.monotonic() + EXTRAS_CACHE_TTL_SECONDS, copy.deepcopy(result))
    return result


def _fetch_item_extras_uncached(item: dict, source: str, external_id: str) -> dict:
    empty = {
        "cast": [],
        "crew": [],
        "director": [],
        "trailer_key": None,
        "runtime": None,
        "country": None,
        "language": None,
        "tagline": None,
        "tmdb_rating": None,
        "providers": [],
        "provider_region": None,
        "provider_link": None,
        "recommendations": [],
        "source": source,
        "external_id": external_id or None,
        "anilist_id": None,
        "backdrop_url": None,
        "stream_seasons": [],
        "episode_count": None,
    }
    if not external_id and source != "jikan":
        api_key = get_tmdb_key()
        resolved = resolve_tmdb_title(item, api_key) if api_key.strip() else None
        if resolved:
            media_kind, external_id = resolved
            source = "tmdb_tv" if media_kind == "tv" else "tmdb_movie"
            empty["source"] = source
            empty["external_id"] = external_id
    if not external_id:
        return empty

    if source in ("tmdb_movie", "tmdb_tv"):
        api_key = get_tmdb_key()
        if not api_key.strip():
            return empty
        kind = "movie" if source == "tmdb_movie" else "tv"
        data = request_json(
            f"https://api.themoviedb.org/3/{kind}/{quote(external_id, safe='')}",
            [("api_key", api_key), ("append_to_response", "credits,videos,recommendations,watch/providers")],
            timeout=METADATA_HTTP_TIMEOUT_SECONDS,
        )
        if not data:
            return empty

        credits = data.get("credits") or {}
        cast = [
            {
                "id": c.get("id"),
                "name": c.get("name") or "",
                "character": c.get("character") or "",
                "profile_url": "https://image.tmdb.org/t/p/w300" + c["profile_path"] if c.get("profile_path") else None,
                "clickable": True,
            }
            for c in (credits.get("cast") or [])[:18]
            if c.get("name")
        ]

        crew_priority = [
            "Director",
            "Writer",
            "Screenplay",
            "Story",
            "Producer",
            "Executive Producer",
            "Director of Photography",
            "Original Music Composer",
            "Editor",
        ]
        crew = []
        crew_index = {}
        if kind != "movie":
            for c in (data.get("created_by") or [])[:3]:
                if not c.get("name") or c.get("id") in crew_index:
                    continue
                crew_index[c.get("id")] = len(crew)
                crew.append({
                    "id": c.get("id"),
                    "name": c.get("name") or "",
                    "role": "Creator",
                    "profile_url": "https://image.tmdb.org/t/p/w300" + c["profile_path"] if c.get("profile_path") else None,
                    "clickable": True,
                })
        for job in crew_priority:
            for c in credits.get("crew") or []:
                if c.get("job") != job or not c.get("name"):
                    continue
                cid = c.get("id")
                if cid in crew_index:
                    entry = crew[crew_index[cid]]
                    if job not in entry["role"].split(", "):
                        entry["role"] += f", {job}"
                    continue
                if len(crew) >= 12:
                    continue
                crew_index[cid] = len(crew)
                crew.append({
                    "id": cid,
                    "name": c.get("name") or "",
                    "role": job,
                    "profile_url": "https://image.tmdb.org/t/p/w300" + c["profile_path"] if c.get("profile_path") else None,
                    "clickable": True,
                })
            if len(crew) >= 12:
                break

        if kind == "movie":
            director = [
                c.get("name")
                for c in (credits.get("crew") or [])
                if c.get("job") == "Director" and c.get("name")
            ][:2]
            runtime = data.get("runtime") or None
        else:
            director = [c.get("name") for c in (data.get("created_by") or []) if c.get("name")][:2]
            ep_times = data.get("episode_run_time") or []
            runtime = ep_times[0] if ep_times else None

        videos = [
            v for v in ((data.get("videos") or {}).get("results") or [])
            if v.get("site") == "YouTube" and v.get("key")
        ]
        trailer = (
            next((v for v in videos if v.get("type") == "Trailer"), None)
            or next((v for v in videos if v.get("type") == "Teaser"), None)
            or (videos[0] if videos else None)
        )

        wp_results = (data.get("watch/providers") or {}).get("results") or {}
        region_data = None
        region_code = None
        for code in ("IN", "US", "GB"):
            candidate = wp_results.get(code) or {}
            if any(candidate.get(key) for key in ("flatrate", "free", "ads", "rent", "buy")):
                region_data = wp_results[code]
                region_code = code
                break
        if region_data is None:
            region_code, region_data = next(
                (
                    (code, value)
                    for code, value in wp_results.items()
                    if isinstance(value, dict)
                    and any(value.get(key) for key in ("flatrate", "free", "ads", "rent", "buy"))
                ),
                (None, None),
            )
        providers = []
        for provider_key, access_type in (
            ("flatrate", "Stream"),
            ("free", "Free"),
            ("ads", "Free with ads"),
            ("rent", "Rent"),
            ("buy", "Buy"),
        ):
            for provider in (region_data or {}).get(provider_key) or []:
                if not provider.get("provider_name"):
                    continue
                providers.append({
                    "name": provider["provider_name"],
                    "access_type": access_type,
                    "logo_url": "https://image.tmdb.org/t/p/w92" + provider["logo_path"] if provider.get("logo_path") else None,
                    "url": (region_data or {}).get("link"),
                })
                if len(providers) >= 12:
                    break
            if len(providers) >= 12:
                break

        recs_raw = ((data.get("recommendations") or {}).get("results") or [])[:12]
        recommendations = annotate_library_matches([tmdb_result(r, kind) for r in recs_raw if r.get("id")])

        vote = data.get("vote_average")
        countries = [c.get("name") for c in (data.get("production_countries") or []) if c.get("name")]
        if not countries:
            countries = [code for code in (data.get("origin_country") or []) if code][:2]
        spoken = [
            s.get("english_name") or s.get("name")
            for s in (data.get("spoken_languages") or [])
            if s.get("english_name") or s.get("name")
        ]
        language = spoken[0] if spoken else (data.get("original_language") or "").upper() or None
        return {
            "cast": cast,
            "crew": crew,
            "director": director,
            "trailer_key": trailer.get("key") if trailer else None,
            "runtime": runtime,
            "country": ", ".join(countries[:2]) or None,
            "language": language,
            "tagline": (data.get("tagline") or "").strip() or None,
            "tmdb_rating": round(float(vote), 1) if vote else None,
            "providers": providers,
            "provider_region": region_code or "IN",
            "provider_link": (region_data or {}).get("link"),
            "recommendations": recommendations,
            "source": source,
            "external_id": external_id,
            "anilist_id": None,
            "backdrop_url": "https://image.tmdb.org/t/p/w780" + data["backdrop_path"] if data.get("backdrop_path") else None,
            "stream_seasons": [
                {
                    "season": int(season.get("season_number") or 0),
                    "name": season.get("name") or f"Season {season.get('season_number')}",
                    "total_episodes": int(season.get("episode_count") or 0),
                }
                for season in (data.get("seasons") or [])
                if int(season.get("season_number") or 0) > 0 and int(season.get("episode_count") or 0) > 0
            ],
            "episode_count": int(data.get("number_of_episodes") or 0) or None,
        }

    if source == "jikan":
        with ThreadPoolExecutor(max_workers=3) as executor:
            anilist_fut = executor.submit(resolve_anilist_id, external_id)
            full_fut = executor.submit(request_json, f"https://api.jikan.moe/v4/anime/{quote(external_id, safe='')}/full", timeout=METADATA_HTTP_TIMEOUT_SECONDS)
            chars_fut = executor.submit(request_json, f"https://api.jikan.moe/v4/anime/{quote(external_id, safe='')}/characters", timeout=METADATA_HTTP_TIMEOUT_SECONDS)
            anilist_id = anilist_fut.result()
            full = (full_fut.result() or {}).get("data") or {}
            chars = (chars_fut.result() or {}).get("data") or []
        cast = []
        for entry in chars[:16]:
            char = entry.get("character") or {}
            vas = entry.get("voice_actors") or []
            jp_va = next((va for va in vas if va.get("language") == "Japanese"), vas[0] if vas else None)
            va_name = ((jp_va or {}).get("person") or {}).get("name") or entry.get("role") or ""
            img = ((char.get("images") or {}).get("jpg") or {}).get("image_url")
            if char.get("name"):
                cast.append({
                    "id": char.get("mal_id"),
                    "name": char.get("name"),
                    "character": va_name,
                    "profile_url": img,
                    "clickable": False,
                })
        trailer_key = (full.get("trailer") or {}).get("youtube_id") or None
        score = full.get("score")
        providers = [
            {"name": s.get("name"), "access_type": "Stream", "logo_url": None, "url": s.get("url")}
            for s in (full.get("streaming") or [])[:6]
            if s.get("name") and s.get("url")
        ]
        crew = [
            {
                "id": None,
                "name": st.get("name"),
                "role": "Studio",
                "profile_url": None,
                "clickable": False,
            }
            for st in (full.get("studios") or [])[:4]
            if st.get("name")
        ]
        return {
            "cast": cast,
            "crew": crew,
            "director": [st.get("name") for st in (full.get("studios") or []) if st.get("name")][:2],
            "trailer_key": trailer_key,
            "runtime": None,
            "country": "Japan",
            "language": "Japanese",
            "tagline": None,
            "tmdb_rating": round(float(score), 1) if score else None,
            "providers": providers,
            "provider_region": None,
            "provider_link": None,
            "recommendations": [],
            "source": source,
            "external_id": external_id,
            "anilist_id": anilist_id,
            "backdrop_url": None,
            "stream_seasons": [],
            "episode_count": int(full.get("episodes") or 0) or None,
        }

    return empty


def fetch_person_details(person_id: str) -> dict | None:
    now = time.monotonic()
    with PERSON_CACHE_LOCK:
        cached = PERSON_CACHE.get(person_id)
        if cached and cached[0] > now:
            return copy.deepcopy(cached[1])
        if cached:
            PERSON_CACHE.pop(person_id, None)

    api_key = get_tmdb_key()
    if not api_key.strip():
        return None
    data = request_json(
        f"https://api.themoviedb.org/3/person/{quote(person_id, safe='')}",
        [("api_key", api_key), ("append_to_response", "combined_credits")],
        timeout=METADATA_HTTP_TIMEOUT_SECONDS,
    )
    if not data or not data.get("id"):
        return None

    credits_raw = (data.get("combined_credits") or {}).get("cast") or []
    seen = set()
    unique_credits = []
    for c in sorted(credits_raw, key=lambda x: (float(x.get("popularity") or 0), int(x.get("vote_count") or 0)), reverse=True):
        media_type = c.get("media_type")
        cid = c.get("id")
        if media_type not in ("movie", "tv") or not cid:
            continue
        key = (media_type, cid)
        if key in seen:
            continue
        seen.add(key)
        unique_credits.append(tmdb_result(c, media_type))

    person = {
        "id": data.get("id"),
        "name": data.get("name") or "",
        "biography": (data.get("biography") or "").strip() or None,
        "birthday": data.get("birthday") or None,
        "place_of_birth": data.get("place_of_birth") or None,
        "known_for_department": data.get("known_for_department") or "Acting",
        "profile_url": "https://image.tmdb.org/t/p/w500" + data["profile_path"] if data.get("profile_path") else None,
        "credits": unique_credits,
    }
    with PERSON_CACHE_LOCK:
        expired = [k for k, v in PERSON_CACHE.items() if v[0] <= now]
        for k in expired:
            PERSON_CACHE.pop(k, None)
        while len(PERSON_CACHE) >= PERSON_CACHE_MAX_ENTRIES:
            PERSON_CACHE.pop(next(iter(PERSON_CACHE)))
        PERSON_CACHE[person_id] = (time.monotonic() + PERSON_CACHE_TTL_SECONDS, copy.deepcopy(person))
    return person


def enrich_create_payload(payload: dict) -> dict:
    payload = dict(payload)
    api_key = get_tmdb_key()
    source = payload.get("external_source")
    external_id = payload.get("external_id")
    if source == "tmdb_tv" and external_id and payload.get("seasons_data") is None:
        details = tmdb_tv_details(api_key, str(external_id))
        if details:
            seasons = [
                {
                    "season": season.get("season_number"),
                    "name": season.get("name") or "Season " + str(season.get("season_number")),
                    "watched_episodes": 0,
                    "total_episodes": max(1, int(season.get("episode_count") or 1)),
                }
                for season in details.get("seasons", [])
                if int(season.get("season_number") or 0) > 0 and int(season.get("episode_count") or 0) > 0
            ]
            payload["total_seasons"] = len(seasons) or max(1, int(details.get("number_of_seasons") or 1))
            payload["total_episodes"] = (
                max(1, sum(s["total_episodes"] for s in seasons))
                if seasons
                else max(1, int(details.get("number_of_episodes") or 1))
            )
            runtime_list = details.get("episode_run_time") or []
            if runtime_list and int(runtime_list[0] or 0) > 0 and not payload.get("runtime_minutes"):
                payload["runtime_minutes"] = int(runtime_list[0])
            payload["seasons_data"] = seasons
    elif source == "tmdb_movie" and external_id and not payload.get("runtime_minutes"):
        details = tmdb_movie_details(api_key, str(external_id))
        if details and details.get("runtime"):
            payload["runtime_minutes"] = details["runtime"]
    return payload


def fetch_trending(api_key: str, search_type: str, page: int = 1) -> tuple[list[dict], bool]:
    cache_key = (search_type, page)
    now = time.monotonic()
    with TRENDING_CACHE_LOCK:
        cached = TRENDING_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return copy.deepcopy(cached[1]), cached[2]
        if cached:
            TRENDING_CACHE.pop(cache_key, None)

    want_movie = search_type in ("all", "movie")
    want_tv = search_type in ("all", "show")
    want_anime = search_type in ("all", "anime", "anime_show", "anime_movie")

    def trending_tmdb(kind: str) -> tuple[list[dict], bool]:
        if not api_key.strip():
            return [], False
        response = request_json(
            "https://api.themoviedb.org/3/trending/" + kind + "/week",
            [("api_key", api_key), ("page", str(page))],
            timeout=SEARCH_HTTP_TIMEOUT_SECONDS,
        )
        if not response:
            return [], False
        category = "movie" if kind == "movie" else "show"
        total_pages = min(500, max(1, int(response.get("total_pages") or 1)))
        results = [tmdb_result(item, category) for item in response.get("results", [])[:20]]
        return results, page < total_pages

    def trending_anime() -> tuple[list[dict], bool]:
        params = [("limit", "20"), ("page", str(page)), ("sfw", "true")]
        if search_type == "anime_movie":
            params.insert(0, ("type", "movie"))
        else:
            params.insert(0, ("filter", "airing"))
        response = request_json(
            "https://api.tenrai.org/v1/top/anime", params, timeout=SEARCH_HTTP_TIMEOUT_SECONDS
        )
        if not response:
            return [], False
        results = [jikan_result(item) for item in response.get("data", [])]
        has_more = bool((response.get("pagination") or {}).get("has_next_page")) and page < 500
        return results, has_more

    with ThreadPoolExecutor(max_workers=3) as executor:
        movies_future = executor.submit(trending_tmdb, "movie") if want_movie else None
        shows_future = executor.submit(trending_tmdb, "tv") if want_tv else None
        anime_future = executor.submit(trending_anime) if want_anime else None
        movies, movies_more = movies_future.result() if movies_future else ([], False)
        shows, shows_more = shows_future.result() if shows_future else ([], False)
        anime, anime_more = anime_future.result() if anime_future else ([], False)

    combined = []
    for index in range(max(len(movies), len(shows), len(anime))):
        if index < len(movies):
            combined.append(movies[index])
        if index < len(shows):
            combined.append(shows[index])
        if index < len(anime):
            combined.append(anime[index])
    has_more = movies_more or shows_more or anime_more
    if combined:
        with TRENDING_CACHE_LOCK:
            expired = [k for k, v in TRENDING_CACHE.items() if v[0] <= now]
            for k in expired:
                TRENDING_CACHE.pop(k, None)
            TRENDING_CACHE[cache_key] = (time.monotonic() + TRENDING_CACHE_TTL_SECONDS, copy.deepcopy(combined), has_more)
    return combined, has_more


def annotate_library_matches(results: list[dict]) -> list[dict]:
    with db_connection() as connection:
        rows = connection.execute(
            """SELECT id, external_source, external_id, title, category, status, year, updated_at
            FROM media_items ORDER BY updated_at DESC, id DESC"""
        ).fetchall()
        by_external = {
            (row["external_source"], row["external_id"]): dict(row)
            for row in rows
            if row["external_source"] and row["external_id"]
        }
        by_title: dict[tuple[str, str], list[dict]] = {}
        for row in rows:
            key = (row["title"].strip().lower(), row["category"])
            by_title.setdefault(key, []).append(dict(row))

        for item in results:
            match = by_external.get((item["external_source"], item["external_id"]))
            if match is None:
                key = (str(item.get("title", "")).strip().lower(), item.get("category", ""))
                candidates = by_title.get(key, [])
                year = item.get("year")
                candidates = [
                    row for row in candidates
                    if year is None or row["year"] is None or row["year"] == year
                ]
                if year is not None:
                    match = next((row for row in candidates if row["year"] == year), None)
                if match is None and candidates:
                    match = candidates[0]
            item["already_in_library"] = (
                {key: match[key] for key in ("id", "category", "status")} if match else None
            )
    return results


class MovieListHandler(BaseHTTPRequestHandler):
    server_version = "MovieListPython/1.0"

    def log_message(self, format_string: str, *args) -> None:
        print("%s - %s" % (self.address_string(), format_string % args))

    def accepts_gzip(self) -> bool:
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    def send_json(self, status: int, value=None) -> None:
        if status == 204:
            self.send_response(status)
            self.end_headers()
            return
        raw_body = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        use_gzip = len(raw_body) >= 1024 and self.accepts_gzip()
        body = gzip.compress(raw_body, compresslevel=5) if use_gzip else raw_body
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # The browser may have moved on to a newer search and closed this request.
            return

    def read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as error:
            raise ApiError(400, "Invalid Content-Length") from error
        if length > 10 * 1024 * 1024:
            raise ApiError(413, "Request body is too large")
        if length <= 0:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ApiError(400, "Invalid JSON body") from error

    def do_GET(self) -> None:
        self.dispatch("GET")

    def do_HEAD(self) -> None:
        self.dispatch("HEAD")

    def do_POST(self) -> None:
        self.dispatch("POST")

    def do_PATCH(self) -> None:
        self.dispatch("PATCH")

    def do_DELETE(self) -> None:
        self.dispatch("DELETE")

    def dispatch(self, method: str) -> None:
        parsed = urlsplit(self.path)
        if parsed.path.startswith("/api/"):
            try:
                payload = self.read_json_body() if method in ("POST", "PATCH") else None
                status, value = self.dispatch_api(method, parsed.path, parse_qs(parsed.query), payload)
                self.send_json(status, value)
            except ApiError as error:
                self.send_json(error.status, {"error": str(error)})
            except sqlite3.IntegrityError as error:
                self.send_json(500, {"error": str(error)})
            except Exception as error:
                self.send_json(500, {"error": str(error)})
            return
        if method in ("GET", "HEAD"):
            self.serve_static(parsed.path, method == "HEAD")
        else:
            self.send_json(404, {"error": "Not found"})

    def query_value(self, query: dict[str, list[str]], name: str, default=None):
        values = query.get(name)
        return values[0] if values else default

    def dispatch_api(self, method: str, path: str, query: dict, payload):
        if method == "GET" and path == "/api/bootstrap":
            with db_connection() as connection:
                items = list_items(connection, {})
                return 200, {"items": items, "stats": get_stats(connection, items)}

        if method in ("GET", "HEAD") and path == "/api/items":
            filters = {
                key: self.query_value(query, key)
                for key in ("category", "status", "q", "sort", "verdict", "genre")
            }
            with db_connection() as connection:
                return 200, list_items(connection, filters)

        if method == "GET" and path == "/api/stats":
            with db_connection() as connection:
                return 200, get_stats(connection)

        if method == "GET" and path == "/api/settings":
            return 200, {"tmdb_api_key": get_tmdb_key()}

        if method == "POST" and path == "/api/settings":
            if not isinstance(payload, dict):
                raise ApiError(400, "Invalid settings payload")
            key = str(payload.get("tmdb_api_key") or "").strip()
            with db_connection() as connection:
                connection.execute(
                    """INSERT INTO settings (key, value) VALUES ('tmdb_api_key', ?)
                    ON CONFLICT(key) DO UPDATE SET value=excluded.value""",
                    (key,),
                )
            with SEARCH_CACHE_LOCK:
                SEARCH_CACHE.clear()
            with EXTRAS_CACHE_LOCK:
                EXTRAS_CACHE.clear()
            with TRENDING_CACHE_LOCK:
                TRENDING_CACHE.clear()
            with PERSON_CACHE_LOCK:
                PERSON_CACHE.clear()
            with POSTER_CACHE_LOCK:
                POSTER_CACHE.clear()
            with BACKDROP_CACHE_LOCK:
                BACKDROP_CACHE.clear()
            return 200, {"tmdb_api_key": key}

        if method in ("GET", "HEAD") and path == "/api/export":
            with db_connection() as connection:
                return 200, list_items(connection, {})

        if method == "GET" and path == "/api/search/online":
            search_query = self.query_value(query, "q", "")
            search_type = self.query_value(query, "type", "all")
            page = normalize_page(self.query_value(query, "page", "1"))
            results, has_key, has_more = search_online(search_query, search_type, page)
            return 200, {
                "results": annotate_library_matches(results),
                "has_tmdb_key": has_key,
                "page": page,
                "has_more": has_more,
            }

        if method == "GET" and path == "/api/poster/lookup":
            title = self.query_value(query, "title", "")
            media_kind = self.query_value(query, "type", "show")
            poster_url = (
                wikipedia_poster_url(title)
                if self.query_value(query, "provider", "") == "wiki"
                else lookup_marvel_poster(title, media_kind)
            )
            return 200, {"poster_url": poster_url}

        if method == "GET" and path == "/api/trending":
            search_type = self.query_value(query, "type", "all")
            page = normalize_page(self.query_value(query, "page", "1"))
            api_key = get_tmdb_key()
            results, has_more = fetch_trending(api_key, search_type, page)
            return 200, {
                "results": annotate_library_matches(results),
                "has_tmdb_key": bool(api_key.strip()),
                "page": page,
                "has_more": has_more,
            }

        if method == "GET" and path in ("/api/explore/extras", "/api/explore/backdrop"):
            source = str(self.query_value(query, "source", "") or "").strip()
            external_id = str(self.query_value(query, "id", "") or "").strip()
            title = str(self.query_value(query, "title", "") or "").strip()
            category = str(self.query_value(query, "category", "") or "").strip()
            allowed = {
                "tmdb_movie": "movie",
                "tmdb_tv": "show",
                "jikan": "anime",
            }
            if source not in allowed or not external_id.isdigit() or len(external_id) > 20 or not title or len(title) > 240:
                raise ApiError(400, "Invalid Explore title")
            if source != "jikan" and category != allowed[source]:
                raise ApiError(400, "Title category does not match its source")
            if source == "jikan" and category not in ("anime_show", "anime_movie"):
                raise ApiError(400, "Invalid anime category")
            preview_item = {
                "title": title,
                "category": category,
                "external_source": source,
                "external_id": external_id,
            }
            if path == "/api/explore/backdrop":
                return 200, {"backdrop_url": fetch_item_backdrop(preview_item)}
            return 200, fetch_item_extras(preview_item)

        if method == "POST" and path == "/api/items":
            if not isinstance(payload, dict):
                raise ApiError(400, "Invalid item payload")
            enriched = enrich_create_payload(payload)
            with db_connection() as connection:
                item = create_item(connection, enriched)
            return 201, item

        if method == "POST" and path == "/api/import":
            if not isinstance(payload, list):
                raise ApiError(400, "Import must be an array of items")
            imported = 0
            with db_connection() as connection:
                for item in payload:
                    if not isinstance(item, dict):
                        continue
                    try:
                        create_item(connection, item)
                        imported += 1
                    except (sqlite3.Error, ApiError, TypeError, ValueError):
                        continue
            return 200, {"imported": imported}

        if method == "GET" and path.startswith("/api/person/"):
            person_match = re.fullmatch(r"/api/person/(\d+)", path)
            if not person_match:
                raise ApiError(404, "Person not found")
            person = fetch_person_details(person_match.group(1))
            if person is None:
                raise ApiError(404, "Person not found or TMDB API key missing")
            page = normalize_page(self.query_value(query, "page", "1"))
            page_size = 24
            credits = person.get("credits") or []
            start = (page - 1) * page_size
            response = {key: value for key, value in person.items() if key != "credits"}
            response.update(
                {
                    "credits": annotate_library_matches(credits[start : start + page_size]),
                    "credits_total": len(credits),
                    "credits_page": page,
                    "credits_has_more": start + page_size < len(credits),
                }
            )
            return 200, response

        season_match = re.fullmatch(r"/api/items/(\d+)/season/(\d+)", path)
        if method == "GET" and season_match:
            item_id, season_number = map(int, season_match.groups())
            with db_connection() as connection:
                item = get_item(connection, item_id)
            if item is None:
                raise ApiError(404, "Item not found")
            return 200, {"episodes": fetch_tv_season_episodes(item, season_number)}

        match = re.fullmatch(r"/api/items/(\d+)(?:/(episode|extras|backdrop|progress))?", path)
        if match:
            item_id = int(match.group(1))
            sub = match.group(2)
            if method == "GET" and sub == "extras":
                with db_connection() as connection:
                    item = get_item(connection, item_id)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, fetch_item_extras(item)
            if method == "GET" and sub == "backdrop":
                with db_connection() as connection:
                    item = get_item(connection, item_id)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, {"backdrop_url": fetch_item_backdrop(item)}
            if method == "POST" and sub == "progress":
                if not isinstance(payload, dict):
                    raise ApiError(400, "Invalid progress payload")
                with db_connection() as connection:
                    item = save_playback_progress(connection, item_id, payload)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, item
            is_episode = sub == "episode"
            if method == "POST" and is_episode:
                if not isinstance(payload, dict):
                    raise ApiError(400, "Invalid episode update")
                delta = int(payload.get("delta") or 0)
                with db_connection() as connection:
                    item = step_episode(connection, item_id, delta)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, item
            if method == "PATCH" and not is_episode:
                if not isinstance(payload, dict):
                    raise ApiError(400, "Invalid update payload")
                with db_connection() as connection:
                    item = update_item(connection, item_id, payload)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, item
            if method == "DELETE" and not is_episode:
                with db_connection() as connection:
                    changed = connection.execute("DELETE FROM media_items WHERE id=?", (item_id,)).rowcount
                if changed == 0:
                    raise ApiError(404, "Item not found")
                return 204, None

        raise ApiError(404, "Not found")

    def serve_static(self, request_path: str, head_only: bool = False) -> None:
        decoded = unquote(request_path)
        relative = decoded.lstrip("/") or "index.html"
        root = STATIC_DIR.resolve()
        target = (STATIC_DIR / relative).resolve()
        if not target.is_relative_to(root):
            self.send_json(404, {"error": "Not found"})
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            route_pages = (
                (r"/title/\d+/?", STATIC_DIR / "title" / "index.html"),
                (r"/person/\d+/?", STATIC_DIR / "person" / "index.html"),
                (r"/explore/(?:tmdb_movie|tmdb_tv|jikan)/\d+/?", STATIC_DIR / "explore" / "index.html"),
                (r"/franchises/marvel-television/?", STATIC_DIR / "franchises" / "marvel-television" / "index.html"),
            )
            for pattern, page_target in route_pages:
                if re.fullmatch(pattern, decoded):
                    target = page_target
                    break
        if not target.is_file():
            self.send_json(404, {"error": "Not found"})
            return
        try:
            stat = target.stat()
        except OSError:
            self.send_json(404, {"error": "Not found"})
            return

        cache_key = str(target)
        with STATIC_CACHE_LOCK:
            cached = STATIC_CACHE.get(cache_key)
        if cached and cached[0] == stat.st_mtime_ns and cached[1] == stat.st_size:
            _, _, content_type, etag, raw_body, gz_body = cached
        else:
            try:
                raw_body = target.read_bytes()
            except OSError:
                self.send_json(404, {"error": "Not found"})
                return
            content_type = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            if target.suffix in (".html", ".css", ".js", ".svg"):
                content_type += "; charset=utf-8"
            etag = f'"{hashlib.sha1(raw_body).hexdigest()[:16]}"'
            gz_body = (
                gzip.compress(raw_body, compresslevel=6)
                if target.suffix in COMPRESSIBLE_SUFFIXES and len(raw_body) >= 512
                else None
            )
            with STATIC_CACHE_LOCK:
                STATIC_CACHE[cache_key] = (stat.st_mtime_ns, stat.st_size, content_type, etag, raw_body, gz_body)

        cache_policy = (
            "no-cache"
            if target.suffix in (".html", ".js", ".css")
            else "public, max-age=3600"
        )

        if_none_match = (self.headers.get("If-None-Match") or "").strip()
        if if_none_match and if_none_match == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_policy)
            self.end_headers()
            return

        use_gzip = gz_body is not None and self.accepts_gzip()
        body = gz_body if use_gzip else raw_body
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", cache_policy)
        self.end_headers()
        if not head_only:
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                return


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the MovieList web app.")
    parser.add_argument("--open", action="store_true", help="open the app in the default browser")
    args = parser.parse_args()
    try:
        port = int(os.environ.get("PORT", "3000"))
    except ValueError:
        port = 3000

    initialize_database()
    server = ReusableThreadingHTTPServer(("127.0.0.1", port), MovieListHandler)
    address = "http://127.0.0.1:" + str(port)
    print("MovieList running at " + address, flush=True)
    if args.open:
        timer = threading.Timer(0.5, webbrowser.open, args=(address,))
        timer.daemon = True
        timer.start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping MovieList...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
