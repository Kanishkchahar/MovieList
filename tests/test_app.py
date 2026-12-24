import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from movielist import library, web


class AppChecks(unittest.TestCase):
    def test_browser_routes(self):
        for route in ("/movies", "/shows", "/anime", "/watchlist", "/franchises",
                      "/franchises/marvel-television", "/franchises/dc", "/explore", "/title/32",
                      "/person/6193", "/explore/tmdb_movie/414906"):
            with self.subTest(route=route):
                self.assertIsNotNone(web.PAGE_ROUTE.fullmatch(route))
        self.assertIsNone(web.PAGE_ROUTE.fullmatch("/missing.js"))

    def test_library_progress_survives_reopen(self):
        with tempfile.TemporaryDirectory() as folder:
            with patch.object(library, "DB_PATH", Path(folder) / "library.db"):
                library.initialize_database()
                with library.db_connection() as db:
                    movie = library.create_item(db, {"title": "Example", "category": "movie",
                                                     "status": "plan_to_watch"})
                    library.save_playback_progress(db, movie["id"], {"current_time": 24})
                with library.db_connection() as db:
                    saved = library.get_item(db, movie["id"])
                self.assertEqual(saved["status"], "watching")
                self.assertEqual(saved["playback_time"], 24)
