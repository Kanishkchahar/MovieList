from __future__ import annotations

import gzip
import hashlib
import json
import mimetypes
import re
import sqlite3
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

from movielist.config import STATIC_DIR
from movielist.posters import poster_alternatives, store_upload
from movielist.library import (
    ApiError,
    create_item,
    db_connection,
    get_item,
    get_stats,
    import_items,
    list_items,
    save_playback_progress,
    step_episode,
    update_item,
)
from movielist.catalog import (
    annotate_library_matches,
    clear_catalog_caches,
    enrich_create_payload,
    fetch_item_backdrop,
    fetch_item_backdrops,
    fetch_item_extras,
    fetch_person_details,
    fetch_trending,
    fetch_tv_season_episodes,
    get_tmdb_key,
    lookup_marvel_poster,
    normalize_page,
    search_online,
    resolve_catalog_title,
    wikipedia_poster_url,
)


PAGE_ROUTE = re.compile(
    r"/(?:movies|shows|anime|watching|watchlist|franchises(?:/[a-z0-9]+(?:-[a-z0-9]+)*)?|"
    r"explore(?:/(?:tmdb_movie|tmdb_tv|jikan)/\d+)?|(?:title|person)(?:/\d+)?)/?"
)
STATIC_CACHE_LOCK = threading.Lock()
STATIC_CACHE: dict[str, tuple[int, int, str, str, bytes, bytes | None]] = {}
COMPRESSIBLE_SUFFIXES = {".html", ".css", ".js", ".svg", ".json", ".txt"}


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

    def explore_filters(self, query):
        country = self.query_value(query, "country", "").upper()
        language = self.query_value(query, "language", "").lower()
        year = self.query_value(query, "year", "")
        sort = self.query_value(query, "sort", "popular")
        if (country and not re.fullmatch(r"[A-Z]{2}", country)
            or language and not re.fullmatch(r"[a-z]{2}", language)
            or year and not re.fullmatch(r"[1-9][0-9]{3}", year)
            or sort not in ("popular", "year_desc", "year_asc", "title")):
            raise ApiError(400, "Invalid Explore filters")
        return {"country": country, "language": language, "year": year, "sort": sort}

    def dispatch_api(self, method: str, path: str, query: dict, payload):
        if method == "GET" and path == "/api/posters":
            return 200, {"posters": poster_alternatives(self.query_value(query, "source", ""), self.query_value(query, "id", ""))}
        if method == "POST" and path == "/api/posters/upload":
            if not isinstance(payload, dict):
                raise ApiError(400, "Invalid upload")
            return 200, {"poster_url": store_upload(payload)}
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
            clear_catalog_caches()
            return 200, {"tmdb_api_key": key}

        if method in ("GET", "HEAD") and path == "/api/export":
            with db_connection() as connection:
                return 200, list_items(connection, {})

        if method == "GET" and path == "/api/search/online":
            search_query = self.query_value(query, "q", "")
            search_type = self.query_value(query, "type", "all")
            page = normalize_page(self.query_value(query, "page", "1"))
            filters = self.explore_filters(query)
            # A filtered page can be empty even when the source still has more matches.
            for _ in range(3 if any((filters["country"], filters["language"], filters["year"])) else 1):
                results, has_key, has_more = search_online(search_query, search_type, page, **filters)
                if results or not has_more or _ == 2:
                    break
                page += 1
            return 200, {
                "results": annotate_library_matches(results),
                "has_tmdb_key": has_key,
                "applied_filters": filters,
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
            filters = self.explore_filters(query)
            api_key = get_tmdb_key()
            unavailable = []
            try:
                results, has_more = fetch_trending(
                    api_key, search_type, page, unavailable=unavailable, **filters,
                )
            except ConnectionError as error:
                raise ApiError(502, str(error)) from error
            return 200, {
                "results": annotate_library_matches(results),
                "has_tmdb_key": bool(api_key.strip()),
                "page": page,
                "has_more": has_more,
                "applied_filters": filters,
                "unavailable": unavailable,
            }

        if method == "GET" and path == "/api/explore/title":
            source = self.query_value(query, "source", "")
            external_id = self.query_value(query, "id", "")
            if source not in ("tmdb_movie", "tmdb_tv", "jikan") or not re.fullmatch(r"[1-9][0-9]{0,19}", external_id):
                raise ApiError(400, "Invalid Explore title")
            with db_connection() as connection:
                saved = connection.execute(
                    "SELECT id FROM media_items WHERE external_source=? AND external_id=? ORDER BY id DESC LIMIT 1",
                    (source, external_id),
                ).fetchone()
            if saved:
                return 200, {"already_in_library": {"id": saved["id"]}}
            item = resolve_catalog_title(source, external_id)
            if not item:
                raise ApiError(404, "Catalog title could not be loaded")
            return 200, annotate_library_matches([item])[0]

        if method == "GET" and path == "/api/explore/season":
            external_id = self.query_value(query, "id", "")
            season = self.query_value(query, "season", "")
            if not re.fullmatch(r"[1-9][0-9]{0,19}", external_id) or not re.fullmatch(r"[1-9][0-9]{0,3}", season):
                raise ApiError(400, "Invalid show or season")
            item = {"external_source": "tmdb_tv", "external_id": external_id}
            return 200, {"episodes": fetch_tv_season_episodes(item, int(season))}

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

        if method == "POST" and path in ("/api/import", "/api/import/preview"):
            with db_connection(write=True) as connection:
                return 200, import_items(connection, payload, preview=path.endswith("/preview"))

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
            title_query = self.query_value(query, "q", "").strip().casefold()
            category = self.query_value(query, "type", "all")
            sort = self.query_value(query, "sort", "popular")
            credits = [credit for credit in credits if
                       title_query in credit["title"].casefold() and
                       (category == "all" or credit["category"] == category)]
            if sort == "title":
                credits.sort(key=lambda credit: credit["title"].casefold())
            elif sort == "newest":
                credits.sort(key=lambda credit: (-(credit["year"] or 0), credit["title"].casefold()))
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

        match = re.fullmatch(r"/api/items/(\d+)(?:/(episode|extras|backdrop|backdrops|progress))?", path)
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
            if method == "GET" and sub == "backdrops":
                with db_connection() as connection:
                    item = get_item(connection, item_id)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, {"backdrops": fetch_item_backdrops(item)}
            if method == "POST" and sub == "progress":
                if not isinstance(payload, dict):
                    raise ApiError(400, "Invalid progress payload")
                with db_connection(write=True) as connection:
                    item = save_playback_progress(connection, item_id, payload)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, item
            is_episode = sub == "episode"
            if method == "POST" and is_episode:
                if not isinstance(payload, dict):
                    raise ApiError(400, "Invalid episode update")
                delta = int(payload.get("delta") or 0)
                with db_connection(write=True) as connection:
                    item = step_episode(connection, item_id, delta)
                if item is None:
                    raise ApiError(404, "Item not found")
                return 200, item
            if method == "PATCH" and not is_episode:
                if not isinstance(payload, dict):
                    raise ApiError(400, "Invalid update payload")
                with db_connection(write=True) as connection:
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
        if re.fullmatch(r"/assets/uploads/[0-9a-f]{64}\.(?:jpg|png|webp)", decoded):
            root = (STATIC_DIR / "assets" / "uploads").resolve()
        if not target.is_relative_to(root):
            self.send_json(404, {"error": "Not found"})
            return
        if PAGE_ROUTE.fullmatch(decoded):
            target = root / "index.html"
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
