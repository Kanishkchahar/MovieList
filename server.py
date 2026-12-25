#!/usr/bin/env python3
"""MovieList's dependency-free Python server."""

from __future__ import annotations

import argparse
import os
import threading
import webbrowser

from movielist.library import initialize_database
from movielist.web import MovieListHandler, ReusableThreadingHTTPServer


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the MovieList web app.")
    parser.add_argument("--open", action="store_true", help="open the app in the default browser")
    args = parser.parse_args()
    try:
        port = int(os.environ.get("PORT", "3000"))
    except ValueError:
        port = 3000

    initialize_database()
    host = os.environ.get("HOST", "127.0.0.1")
    server = ReusableThreadingHTTPServer((host, port), MovieListHandler)
    address = "http://" + host + ":" + str(port)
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
