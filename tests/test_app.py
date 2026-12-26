import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from movielist import catalog, library, web


class AppChecks(unittest.TestCase):
    def test_browser_routes(self):
        for route in ("/movies", "/shows", "/anime", "/watchlist", "/franchises",
                      "/franchises/marvel-television", "/franchises/dc", "/franchises/x-men",
                      "/franchises/the-fast-and-the-furious", "/explore", "/title/32",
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

    def test_episode_changes_preserve_independent_resume_positions(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(library, "DB_PATH", Path(folder) / "library.db"):
            library.initialize_database()
            with library.db_connection() as db:
                show = library.create_item(db, {
                    "title": "Example show", "category": "show", "status": "watching", "total_episodes": 8,
                })
                item_id = show["id"]
                library.save_playback_progress(db, item_id, {"season": 1, "episode": 2, "current_time": 80, "duration": 400, "progress": 20})
                updated = library.update_item(db, item_id, {"notes": "Still watching"})
                self.assertEqual(updated["playback_time"], 80)
                shifted = library.update_item(db, item_id, {"current_episode": 3})
                self.assertEqual((shifted["playback_time"], shifted["playback_duration"], shifted["playback_progress"]), (0, 0, 0))

                library.save_playback_progress(db, item_id, {"season": 1, "episode": 3, "current_time": 40})
                stepped = library.step_episode(db, item_id, 1)
                self.assertNotEqual(stepped["current_episode"], 3)
                self.assertEqual(stepped["current_episode"], 2)
                self.assertEqual(stepped["playback_time"], 80)
                self.assertEqual(stepped["episode_playback"]["1:3"]["playback_time"], 40)

    def test_episode_checkpoint_migration_keeps_legacy_progress(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(library, "DB_PATH", Path(folder) / "library.db"):
            with library.db_connection() as db:
                legacy_schema = library.CREATE_MEDIA_ITEMS_SQL.replace(
                    "        episode_playback TEXT NOT NULL DEFAULT '{}',\n", ""
                )
                db.execute(legacy_schema)
                db.execute(
                    """INSERT INTO media_items (title, category, status, current_episode, playback_time, playback_duration, playback_progress)
                       VALUES ('Legacy series', 'show', 'watching', 2, 85, 300, 28)"""
                )
            library.initialize_database()
            with library.db_connection(write=True) as db:
                shifted = library.update_item(db, 1, {"current_episode": 3})
                self.assertEqual(shifted["episode_playback"]["1:2"]["playback_time"], 85)
                self.assertEqual(library.update_item(db, 1, {"current_episode": 2})["playback_time"], 85)

    def test_backup_preview_import_and_progress_round_trip(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(library, "DB_PATH", Path(folder) / "library.db"):
            library.initialize_database()
            with library.db_connection(write=True) as db:
                show = library.create_item(db, {"title": "Series", "category": "show", "total_episodes": 4, "status": "watching"})
                for episode, time in ((2, 70), (3, 120)):
                    library.save_playback_progress(db, show["id"], {"season": 1, "episode": episode, "current_time": time})
                snapshot = library.list_items(db, {})
                self.assertEqual(library.import_items(db, snapshot)["duplicates"], 1)
                db.execute("DELETE FROM media_items")
                report = library.import_items(db, snapshot + [{"title": "Invalid"}, None], preview=True)
                self.assertEqual(report, {"imported": 1, "duplicates": 0, "invalid": 2})
                self.assertEqual(library.list_items(db, {}), [])
                self.assertEqual(library.import_items(db, snapshot)["imported"], 1)
                restored, = library.list_items(db, {})
                self.assertEqual(restored["episode_playback"], snapshot[0]["episode_playback"])
                self.assertEqual(restored["playback_time"], 120)
                self.assertEqual(restored["updated_at"], snapshot[0]["updated_at"])

    def test_series_watched_progress_and_status_stay_in_sync(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(library, "DB_PATH", Path(folder) / "library.db"):
            library.initialize_database()
            with library.db_connection(write=True) as db:
                show = library.create_item(db, {"title": "Series", "category": "show", "total_episodes": 2, "status": "watching"})
                item_id = show["id"]
                def finish(episode):
                    return library.save_playback_progress(db, item_id, {
                        "season": 1, "episode": episode, "progress": 100, "current_time": 600, "completed": True
                    })
                latest = finish(2)
                self.assertEqual(latest["status"], "watching")
                self.assertEqual(latest["seasons_data"][0]["watched_numbers"], [2])
                self.assertEqual(finish(1)["status"], "completed")
                cleared = library.update_item(db, item_id, {"status": "none"})
                self.assertEqual(cleared["seasons_data"][0]["watched_episodes"], 0)
                restored = library.update_item(db, item_id, {
                    "status": latest["status"], "seasons_data": latest["seasons_data"],
                    "current_season": 1, "current_episode": 2,
                })
                self.assertEqual(restored["seasons_data"][0]["watched_numbers"], [2])
                edited = library.update_item(db, item_id, {"verdict": "perfection", "status": "plan_to_watch"})
                self.assertEqual(edited["playback_time"], 600)
                self.assertEqual(edited["current_episode"], 2)

    def test_typed_search_returns_every_match_and_applies_filters(self):
        results = [{"id": number, "title": f"Film {number}", "original_language": "hi",
                    "release_date": "2024-01-01", "origin_country": ["IN"]} for number in range(1, 21)]
        results += [{"id": 21, "title": "Outside region", "original_language": "hi", "release_date": "2024-01-01", "origin_country": ["JP"]}]
        handler = object.__new__(web.MovieListHandler)
        filters = {"q": ["film"], "type": ["movie"], "country": ["IN"], "language": ["hi"], "year": ["2024"]}
        with (
            patch.object(catalog, "get_tmdb_key", return_value="test-key"),
            patch.object(catalog, "SEARCH_CACHE", {}),
            patch.object(catalog, "request_json", return_value={"results": results, "total_pages": 1}) as request,
            patch.object(web, "annotate_library_matches", side_effect=lambda items: items),
        ):
            status, data = handler.dispatch_api("GET", "/api/search/online", filters, None)
            self.assertEqual(status, 200)
            self.assertEqual(len(data["results"]), 20)
            self.assertFalse(data["has_more"])
            self.assertEqual(dict(request.call_args.args[1])["primary_release_year"], "2024")
            self.assertEqual(data["applied_filters"]["country"], "IN")

    def test_explore_filters_use_catalog_and_stay_on_next_page(self):
        handler = object.__new__(web.MovieListHandler)

        def catalog_page(url, params, timeout):
            self.assertTrue(url.endswith(("/discover/movie", "/discover/tv")))
            query = dict(params)
            is_movie = url.endswith("/movie")
            self.assertEqual(query["with_origin_country"], "IN")
            self.assertEqual(query["with_original_language"], "hi")
            self.assertEqual(query["primary_release_year" if is_movie else "first_air_date_year"], "2024")
            self.assertEqual(query["sort_by"], "primary_release_date.desc" if is_movie else "first_air_date.desc")
            return {
                "total_pages": 2,
                "results": [{"id": 7, "title": f"Result {query['page']}", "original_language": "hi"}],
            }

        filters = {"country": ["IN"], "language": ["hi"], "year": ["2024"], "sort": ["year_desc"]}
        with (
            patch.object(web, "get_tmdb_key", return_value="test-key"),
            patch.object(web, "annotate_library_matches", side_effect=lambda items: items),
            patch.object(catalog, "TRENDING_CACHE", {}),
            patch.object(catalog, "request_json", side_effect=catalog_page) as request,
        ):
            for page in (1, 2, 1):
                status, data = handler.dispatch_api("GET", "/api/trending", {**filters, "page": [str(page)]}, None)
                self.assertEqual(status, 200)
                self.assertEqual([item["title"] for item in data["results"]], [f"Result {page}"] * 2)
                self.assertEqual(data["has_more"], page == 1)
                self.assertEqual(data["applied_filters"], {name: values[0] for name, values in filters.items()})
            self.assertEqual(request.call_count, 4)

    def test_anime_discovery_sorts_and_filters_at_tenrai(self):
        with (
            patch.object(catalog, "TRENDING_CACHE", {}),
            patch.object(catalog, "request_json", return_value={"data": [], "pagination": {}}) as request,
        ):
            catalog.fetch_trending("", "anime_movie", country="JP", language="ja", year="2020", sort="year_asc")
        self.assertEqual(request.call_args.args[0], "https://api.tenrai.org/v1/anime")
        params = dict(request.call_args.args[1])
        expected = {"type": "movie", "min_year": "2020", "max_year": "2020", "order_by": "start_date", "sort": "asc"}
        self.assertEqual({key: params[key] for key in expected}, expected)

    def test_movie_discovery_retries_a_transient_tmdb_failure(self):
        with (
            patch.object(catalog, "TRENDING_CACHE", {}),
            patch.object(catalog, "request_json", side_effect=[None, {"results": [{"id": 5, "title": "Example"}]}]) as request,
        ):
            titles, _ = catalog.fetch_trending("test-key", "movie", country="IN", language="hi")
        self.assertEqual([item["title"] for item in titles], ["Example"])
        self.assertEqual(request.call_args_list[0].args, request.call_args_list[1].args)

    def test_explore_episode_guide_uses_tmdb_show_and_validates_inputs(self):
        handler = object.__new__(web.MovieListHandler)
        guide = [{"episode_number": 1, "name": "A new start"}]
        with patch.object(web, "fetch_tv_season_episodes", return_value=guide) as fetch:
            status, data = handler.dispatch_api("GET", "/api/explore/season", {"id": ["41"], "season": ["2"]}, None)
            self.assertEqual((status, data), (200, {"episodes": guide}))
            fetch.assert_called_once_with({"external_source": "tmdb_tv", "external_id": "41"}, 2)
            with self.assertRaises(web.ApiError):
                handler.dispatch_api("GET", "/api/explore/season", {"id": ["41"], "season": ["0"]}, None)
