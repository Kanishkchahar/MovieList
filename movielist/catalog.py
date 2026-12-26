from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from movielist.library import ApiError, db_connection


HTTP_TIMEOUT_SECONDS = 8
SEARCH_HTTP_TIMEOUT_SECONDS = 3
DISCOVER_HTTP_RETRY_TIMEOUT_SECONDS = 5
METADATA_HTTP_TIMEOUT_SECONDS = 5
USER_AGENT = "MovieListLocalApp/0.1"
SEARCH_CACHE_TTL_SECONDS = 300
SEARCH_EMPTY_CACHE_TTL_SECONDS = 45
SEARCH_CACHE_MAX_ENTRIES = 128
SEARCH_CACHE_LOCK = threading.Lock()
SEARCH_CACHE: dict[tuple[str, str, str, int], tuple[float, list[dict], bool, bool]] = {}
POSTER_CACHE_LOCK = threading.Lock()
POSTER_CACHE: dict[tuple[str, str], tuple[float, str | None]] = {}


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
        "origin_countries": item.get("origin_country") or [],
        "original_language": item.get("original_language") or "",
        "genres": [TMDB_GENRES[g] for g in item.get("genre_ids", []) if g in TMDB_GENRES],
        "overview": item.get("overview"),
        "total_seasons": 1,
        "total_episodes": 1,
        "runtime_minutes": 0,
        "already_in_library": None,
    }


def tmdb_search_kind(
    api_key: str, query: str, media_kind: str, page: int, *,
    country: str = "", language: str = "", year: str = "",
) -> tuple[list[dict], bool]:
    if not api_key.strip():
        return [], False
    endpoint = "movie" if media_kind == "movie" else "tv"
    params = [("api_key", api_key), ("query", query), ("include_adult", "false"), ("page", str(page))]
    if year:
        params.append(("primary_release_year" if endpoint == "movie" else "first_air_date_year", year))
    response = request_json("https://api.themoviedb.org/3/search/" + endpoint, params,
                            timeout=SEARCH_HTTP_TIMEOUT_SECONDS)
    if not response:
        return [], False
    total_pages = min(500, max(1, int(response.get("total_pages") or 1)))
    results = [tmdb_result(item, media_kind) for item in response.get("results", [])]
    if language:
        results = [item for item in results if item["original_language"] == language]
    if year:
        results = [item for item in results if str(item["year"]) == year]
    if country:
        def match_country(item):
            if not item["origin_countries"]:
                details = request_json(
                    f"https://api.themoviedb.org/3/{endpoint}/{item['external_id']}",
                    [("api_key", api_key)], timeout=SEARCH_HTTP_TIMEOUT_SECONDS,
                ) or {}
                item["origin_countries"] = details.get("origin_country") or [
                    entry.get("iso_3166_1") for entry in details.get("production_countries", [])
                ]
            return country in item["origin_countries"]

        with ThreadPoolExecutor(max_workers=6) as executor:
            results = [item for item, matches in zip(results, executor.map(match_country, results)) if matches]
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
        "origin_countries": ["JP"],
        "original_language": "ja",
        "genres": [genre.get("name", "") for genre in item.get("genres", []) if genre.get("name")],
        "overview": item.get("synopsis"),
        "total_seasons": 1,
        "total_episodes": max(1, int(item.get("episodes") or 1)),
        "runtime_minutes": parse_jikan_duration(item.get("duration")),
        "already_in_library": None,
    }


def jikan_search(
    query: str, search_type: str, page: int, *, discover: bool = False, year: str = "", sort: str = "popular",
) -> tuple[list[dict], bool]:
    if search_type not in ("all", "anime", "anime_show", "anime_movie") or not (discover or query.strip()):
        return [], False
    params = [("limit", "20" if discover else "10"), ("page", str(page)), ("sfw", "true")]
    if query:
        params.append(("q", query))
    if discover:
        field, direction = {
            "popular": ("popularity", "asc"),
            "year_desc": ("start_date", "desc"),
            "year_asc": ("start_date", "asc"),
            "title": ("title", "asc"),
        }[sort]
        params.extend([("order_by", field), ("sort", direction), ("nulls", "last")])
        if year:
            params.extend([("min_year", year), ("max_year", year)])
    if search_type == "anime_show":
        params.append(("type", "tv"))
    elif search_type == "anime_movie":
        params.append(("type", "movie"))
    response = request_json(
        "https://api.tenrai.org/v1/anime", params, timeout=SEARCH_HTTP_TIMEOUT_SECONDS
    )
    if not response:
        if discover:
            raise ConnectionError("Tenrai discovery is unavailable.")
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


def search_online(
    query: str, search_type: str, page: int = 1, *,
    country: str = "", language: str = "", year: str = "", sort: str = "popular",
) -> tuple[list[dict], bool, bool]:
    api_key = get_tmdb_key()
    has_tmdb_key = bool(api_key.strip())
    normalized_query = " ".join(query.strip().lower().split())
    key_fingerprint = hashlib.sha256(api_key.encode("utf-8")).hexdigest() if api_key else ""
    cache_key = (key_fingerprint, search_type, normalized_query, page, country, language, year, sort)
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

    filters = {"country": country, "language": language, "year": year} if country or language or year else {}
    want_anime = country in ("", "JP") and language in ("", "ja")
    anime_filters = {"discover": True, "year": year, "sort": sort} if year or sort != "popular" else {}
    with ThreadPoolExecutor(max_workers=3) as executor:
        movies_future = executor.submit(tmdb_search_kind, api_key, normalized_query, "movie", page, **filters) if want_movie else None
        shows_future = executor.submit(tmdb_search_kind, api_key, normalized_query, "show", page, **filters) if want_tv else None
        anime_future = executor.submit(jikan_search, normalized_query, search_type, page, **anime_filters) if want_anime else None
        movies, movies_more = movies_future.result() if movies_future else ([], False)
        shows, shows_more = shows_future.result() if shows_future else ([], False)
        anime, anime_more = anime_future.result() if anime_future else ([], False)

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


def resolve_catalog_title(source: str, external_id: str) -> dict | None:
    if source in ("tmdb_movie", "tmdb_tv"):
        api_key = get_tmdb_key()
        if not api_key:
            raise ApiError(400, "Add a TMDB API key in Settings to open this title")
        endpoint = "movie" if source == "tmdb_movie" else "tv"
        data = request_json(f"https://api.themoviedb.org/3/{endpoint}/{external_id}",
                            [("api_key", api_key)], timeout=SEARCH_HTTP_TIMEOUT_SECONDS)
        if data and data.get("id"):
            data["genre_ids"] = [genre["id"] for genre in data.get("genres", [])]
            item = tmdb_result(data, "movie" if endpoint == "movie" else "show")
            item["total_seasons"] = data.get("number_of_seasons") or 1
            item["total_episodes"] = data.get("number_of_episodes") or 1
            return item
    elif source == "jikan":
        data = request_json(f"https://api.tenrai.org/v1/anime/{external_id}", [],
                            timeout=SEARCH_HTTP_TIMEOUT_SECONDS)
        if data and (data.get("data") or {}).get("mal_id"):
            return jikan_result(data["data"])
    return None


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


def fetch_item_backdrops(item: dict) -> list[str]:
    """Return a small, ordered gallery for a title's detail-page backdrop."""
    primary = fetch_item_backdrop(item)
    source = str(item.get("external_source") or "")
    external_id = str(item.get("external_id") or "").strip()
    kind = "movie" if source == "tmdb_movie" else "tv" if source == "tmdb_tv" else ""
    api_key = get_tmdb_key()
    if not api_key:
        return [primary] if primary else []
    if not kind or not external_id:
        resolved = resolve_tmdb_title(item, api_key)
        if not resolved:
            return [primary] if primary else []
        kind, external_id = resolved

    cache_key = (kind, external_id)
    now = time.monotonic()
    with BACKDROP_GALLERY_CACHE_LOCK:
        cached = BACKDROP_GALLERY_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return list(cached[1])

    data = request_json(
        f"https://api.themoviedb.org/3/{kind}/{quote(external_id, safe='')}/images",
        [("api_key", api_key), ("include_image_language", "en,null")],
        timeout=METADATA_HTTP_TIMEOUT_SECONDS,
    ) or {}
    candidates = [row for row in data.get("backdrops", []) if isinstance(row, dict)
                  and isinstance(row.get("file_path"), str) and row["file_path"].startswith("/")
                  and (row.get("width") or 0) >= 1280]
    candidates.sort(key=lambda row: (row.get("iso_639_1") is not None,
                                     -(row.get("vote_average") or 0), -(row.get("width") or 0)))
    urls = [primary] if primary else []
    for row in candidates:
        url = "https://image.tmdb.org/t/p/w1280" + row["file_path"]
        if url not in urls:
            urls.append(url)
        if len(urls) == 6:
            break
    if len(urls) > 1:
        with BACKDROP_GALLERY_CACHE_LOCK:
            BACKDROP_GALLERY_CACHE[cache_key] = (time.monotonic() + 1800, list(urls))
    return urls


ANILIST_ID_CACHE: dict[str, str | None] = {}
EXTRAS_CACHE_TTL_SECONDS = 1200
EXTRAS_CACHE_MAX_ENTRIES = 192
EXTRAS_CACHE_LOCK = threading.Lock()
EXTRAS_CACHE: dict[tuple[str, str, str, str], tuple[float, dict]] = {}
BACKDROP_CACHE_LOCK = threading.Lock()
BACKDROP_CACHE: dict[tuple[str, str], tuple[float, str | None]] = {}
BACKDROP_GALLERY_CACHE_LOCK = threading.Lock()
BACKDROP_GALLERY_CACHE: dict[tuple[str, str], tuple[float, list[str]]] = {}
TRENDING_CACHE_TTL_SECONDS = 600
TRENDING_CACHE_LOCK = threading.Lock()
TRENDING_CACHE: dict[tuple[bool, str, int, str, str, str, str], tuple[float, list[dict], bool]] = {}
PERSON_CACHE_TTL_SECONDS = 900
PERSON_CACHE_MAX_ENTRIES = 64
PERSON_CACHE_LOCK = threading.Lock()
PERSON_CACHE: dict[str, tuple[float, dict]] = {}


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
        original = data.get("original_language") or ""
        original_name = next((s.get("english_name") or s.get("name") for s in (data.get("spoken_languages") or []) if s.get("iso_639_1") == original), None)
        language = original_name or original.upper() or (spoken[0] if spoken else None)
        return {
            "cast": cast,
            "crew": crew,
            "director": director,
            "trailer_key": trailer.get("key") if trailer else None,
            "runtime": runtime,
            "country": ", ".join(countries) or None,
            "origin_countries": data.get("origin_country") or [
                entry["iso_3166_1"] for entry in (data.get("production_countries") or []) if entry.get("iso_3166_1")
            ],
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


def fetch_trending(
    api_key: str, search_type: str, page: int = 1, *,
    country: str = "", language: str = "", year: str = "", sort: str = "popular",
    unavailable: list[str] | None = None,
) -> tuple[list[dict], bool]:
    discover = bool(country or language or year or sort != "popular")
    cache_key = (bool(api_key.strip()), search_type, page, country, language, year, sort)
    now = time.monotonic()
    with TRENDING_CACHE_LOCK:
        cached = TRENDING_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return copy.deepcopy(cached[1]), cached[2]
        if cached:
            TRENDING_CACHE.pop(cache_key, None)

    want_movie = bool(api_key.strip()) and search_type in ("all", "movie")
    want_tv = bool(api_key.strip()) and search_type in ("all", "show")
    want_anime = search_type in ("all", "anime", "anime_show", "anime_movie") and country in ("", "JP") and language in ("", "ja")

    def trending_tmdb(kind: str) -> tuple[list[dict], bool]:
        params = [("api_key", api_key), ("page", str(page))]
        path = f"trending/{kind}/week"
        if discover:
            path = f"discover/{kind}"
            date = "primary_release_date" if kind == "movie" else "first_air_date"
            sort_by = {
                "popular": "popularity.desc",
                "year_desc": f"{date}.desc",
                "year_asc": f"{date}.asc",
                "title": "title.asc" if kind == "movie" else "name.asc",
            }[sort]
            params.extend([("sort_by", sort_by), ("include_adult", "false")])
            if country:
                params.append(("with_origin_country", country))
            if language:
                params.append(("with_original_language", language))
            if year:
                year_param = "primary_release_year" if kind == "movie" else "first_air_date_year"
                params.append((year_param, year))
        url = "https://api.themoviedb.org/3/" + path
        response = request_json(url, params, timeout=SEARCH_HTTP_TIMEOUT_SECONDS)
        if response is None and discover:
            response = request_json(url, params, timeout=DISCOVER_HTTP_RETRY_TIMEOUT_SECONDS)
        if not response:
            raise ConnectionError("TMDB catalog is unavailable.")
        category = "movie" if kind == "movie" else "show"
        total_pages = min(500, max(1, int(response.get("total_pages") or 1)))
        results = [tmdb_result(item, category) for item in response.get("results", [])[:20]]
        return results, page < total_pages

    def trending_anime() -> tuple[list[dict], bool]:
        if discover:
            return jikan_search("", search_type, page, discover=True, year=year, sort=sort)
        params = [("limit", "20"), ("page", str(page)), ("sfw", "true")]
        if search_type == "anime_movie":
            params.insert(0, ("type", "movie"))
        else:
            params.insert(0, ("filter", "airing"))
            if search_type == "anime_show":
                params.append(("type", "tv"))
        response = request_json(
            "https://api.tenrai.org/v1/top/anime", params, timeout=SEARCH_HTTP_TIMEOUT_SECONDS
        )
        if not response:
            raise ConnectionError("Tenrai catalog is unavailable.")
        results = [jikan_result(item) for item in response.get("data", [])]
        has_more = bool((response.get("pagination") or {}).get("has_next_page")) and page < 500
        return results, has_more

    with ThreadPoolExecutor(max_workers=3) as executor:
        movies_future = executor.submit(trending_tmdb, "movie") if want_movie else None
        shows_future = executor.submit(trending_tmdb, "tv") if want_tv else None
        anime_future = executor.submit(trending_anime) if want_anime else None
        batches = []
        failures = 0
        for label, future in (("movies", movies_future), ("shows", shows_future), ("anime", anime_future)):
            if future is None:
                continue
            try:
                batches.append(future.result())
            except ConnectionError:
                failures += 1
                if unavailable is not None:
                    unavailable.append(label)
    if failures and not any(results or more for results, more in batches):
        raise ConnectionError("Explore catalog is unavailable.")

    combined = []
    for index in range(max((len(results) for results, _ in batches), default=0)):
        combined.extend(results[index] for results, _ in batches if index < len(results))
    has_more = any(more for _, more in batches)
    if not failures:
        with TRENDING_CACHE_LOCK:
            expired = [k for k, v in TRENDING_CACHE.items() if v[0] <= now]
            for k in expired:
                TRENDING_CACHE.pop(k, None)
            while len(TRENDING_CACHE) >= SEARCH_CACHE_MAX_ENTRIES:
                TRENDING_CACHE.pop(next(iter(TRENDING_CACHE)))
            ttl = TRENDING_CACHE_TTL_SECONDS if combined else SEARCH_EMPTY_CACHE_TTL_SECONDS
            TRENDING_CACHE[cache_key] = (time.monotonic() + ttl, copy.deepcopy(combined), has_more)
    return combined, has_more


def annotate_library_matches(results: list[dict]) -> list[dict]:
    with db_connection() as connection:
        rows = connection.execute(
            """SELECT id, external_source, external_id, title, category, status, year, updated_at, poster_url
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
            if match and match.get("poster_url"):
                item["poster_url"] = match["poster_url"]
            item["already_in_library"] = (
                {key: match[key] for key in ("id", "category", "status")} if match else None
            )
    return results


def clear_catalog_caches() -> None:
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
    with BACKDROP_GALLERY_CACHE_LOCK:
        BACKDROP_GALLERY_CACHE.clear()
    with SEASON_EPISODE_CACHE_LOCK:
        SEASON_EPISODE_CACHE.clear()
