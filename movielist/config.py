from __future__ import annotations

import os
from pathlib import Path



ROOT = Path(__file__).resolve().parents[1]
STATIC_DIR = ROOT / "static"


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

DB_PATH = Path(os.environ.get("MOVIELIST_DB_PATH", str(ROOT / "movielist.db")))
