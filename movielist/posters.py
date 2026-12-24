"""Poster alternatives and local artwork storage."""
import base64
import hashlib
from movielist.config import STATIC_DIR
from movielist.library import ApiError
from movielist.catalog import get_tmdb_key, request_json


def poster_alternatives(source, identifier):
    if source not in ("tmdb_movie", "tmdb_tv") or not str(identifier).isdigit():
        return []
    key = get_tmdb_key()
    if not key:
        return []
    kind = "movie" if source == "tmdb_movie" else "tv"
    data = request_json(f"https://api.themoviedb.org/3/{kind}/{identifier}/images", [("api_key", key)])
    if data is None:
        raise ApiError(502, "Poster choices are unavailable. Try again shortly.")
    return [{"url": "https://image.tmdb.org/t/p/w500" + row["file_path"],
             "thumbnail": "https://image.tmdb.org/t/p/w185" + row["file_path"],
             "language": row.get("iso_639_1") or "No text"}
            for row in data.get("posters", [])[:60]
            if isinstance(row.get("file_path"), str) and row["file_path"].startswith("/")]


def store_upload(payload):
    try:
        data = base64.b64decode(payload.get("data", ""), validate=True)
    except (ValueError, TypeError):
        raise ApiError(400, "Invalid poster upload")
    if not data or len(data) > 5 * 1024 * 1024:
        raise ApiError(400, "Choose an image under 5 MB")
    if data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9"):
        extension = ".jpg"
    elif data.startswith(b"\x89PNG\r\n\x1a\n"):
        extension = ".png"
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        extension = ".webp"
    else:
        raise ApiError(400, "Choose a JPEG, PNG or WebP image")
    folder = STATIC_DIR / "assets" / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    filename = hashlib.sha256(data).hexdigest() + extension
    path = folder / filename
    if not path.exists():
        path.write_bytes(data)
    return "/assets/uploads/" + filename
