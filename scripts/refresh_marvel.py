"""Refresh verified release dates and artwork for the curated Marvel timeline."""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from movielist.catalog import get_tmdb_key, request_json

CATALOG = ROOT / "static/js/marvel-releases.js"
ART = ROOT / "static/assets/marvel"


def refresh(entry, key):
    if not entry.get("id"):
        return entry
    kind, ident = entry["kind"], entry["id"]
    season = entry.get("season")
    endpoint = f"https://api.themoviedb.org/3/{kind}/{ident}"
    if season:
        endpoint += f"/season/{season}"
    data = request_json(endpoint, [("api_key", key)], timeout=12)
    if not data:
        print(f"Keeping cached metadata for {entry['title']}")
        return entry
    date = data.get("release_date") or data.get("first_air_date") or data.get("air_date")
    if date:
        entry.update(date=date, year=int(date[:4]))
    path = data.get("poster_path")
    if path:
        url = "https://image.tmdb.org/t/p/w342" + path
        name = f"{kind}{ident}" + (f"-s{season}" if season else "") + ".jpg"
        dest = ART / name
        if entry.get("remotePoster") != url or not dest.exists():
            try:
                with urlopen(url, timeout=12) as response:
                    body = response.read()
                if body.startswith(b"\xff\xd8") and body.endswith(b"\xff\xd9"):
                    tmp = dest.with_suffix(".tmp")
                    tmp.write_bytes(body)
                    tmp.replace(dest)
                    entry.update(remotePoster=url, poster="/assets/marvel/" + name)
            except OSError:
                print(f"Keeping cached artwork for {entry['title']}")
    return entry


if __name__ == "__main__":
    key = get_tmdb_key()
    if not key:
        sys.exit("Set a TMDB key in MovieList settings first.")
    header, raw = CATALOG.read_text().split(" = ", 1)
    entries = json.loads(raw.strip().rstrip(";"))
    with ThreadPoolExecutor(max_workers=4) as pool:
        entries = list(pool.map(lambda entry: refresh(entry, key), entries))
    entries.sort(key=lambda item: (item["year"], item.get("date") or "9999", item["title"]))
    tmp = CATALOG.with_suffix(".tmp")
    tmp.write_text(header + " = " + json.dumps(entries, ensure_ascii=False, indent=2) + ";\n")
    tmp.replace(CATALOG)
