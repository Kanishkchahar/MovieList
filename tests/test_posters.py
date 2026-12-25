import base64
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from movielist import posters, library, catalog


class PosterTests(unittest.TestCase):
    def test_upload_rejects_scripts_and_large_files(self):
        for data in (b"<svg onload='alert(1)'/>", b"x" * (5 * 1024 * 1024 + 1)):
            with self.assertRaises(library.ApiError):
                posters.store_upload({"data": base64.b64encode(data).decode()})

    def test_upload_stored_once_and_choice_survives_reopen(self):
        data = b"\xff\xd8\xffexample\xff\xd9"
        with tempfile.TemporaryDirectory() as root:
            with patch.object(posters, "STATIC_DIR", Path(root)), patch.object(library, "DB_PATH", Path(root) / "test.db"):
                url = posters.store_upload({"data": base64.b64encode(data).decode()})
                self.assertEqual(url, posters.store_upload({"data": base64.b64encode(data).decode()}))
                self.assertEqual((Path(root) / url.lstrip("/")).read_bytes(), data)
                library.initialize_database()
                with library.db_connection() as db:
                    item = library.create_item(db, {"title":"Example","category":"movie","external_source":"tmdb_movie","external_id":"123"})
                    library.update_item(db, item["id"], {"poster_url":url})
                with library.db_connection() as db:
                    self.assertEqual(library.get_item(db, item["id"])["poster_url"], url)
                result = catalog.annotate_library_matches([{"title":"Example","category":"movie","external_source":"tmdb_movie","external_id":"123"}])
                self.assertEqual(result[0]["poster_url"], url)

    def test_alternatives_use_expected_source_and_thumbnail_size(self):
        with patch.object(posters, "get_tmdb_key", return_value="test"), patch.object(posters, "request_json", return_value={"posters":[{"file_path":"/test.jpg","iso_639_1":"en"}]}) as request:
            choices = posters.poster_alternatives("tmdb_movie","123")
            self.assertIn("/movie/123/images", request.call_args.args[0])
            self.assertTrue(choices[0]["thumbnail"].endswith("/w185/test.jpg"))
            self.assertEqual(posters.poster_alternatives("unknown","123"), [])

    def test_backdrop_gallery_keeps_primary_and_filters_small_images(self):
        item = {"external_source": "tmdb_movie", "external_id": "123", "title": "Example"}
        primary = "https://image.tmdb.org/t/p/w1280/primary.jpg"
        response = {"backdrops": [
            {"file_path": "/small.jpg", "width": 900, "vote_average": 10},
            {"file_path": "/another.jpg", "width": 1920, "vote_average": 8},
            {"file_path": "/primary.jpg", "width": 1920, "vote_average": 7},
        ]}
        with patch.object(catalog, "get_tmdb_key", return_value="test"), \
             patch.object(catalog, "fetch_item_backdrop", return_value=primary), \
             patch.object(catalog, "request_json", return_value=response):
            catalog.BACKDROP_GALLERY_CACHE.clear()
            self.assertEqual(catalog.fetch_item_backdrops(item), [
                primary, "https://image.tmdb.org/t/p/w1280/another.jpg"
            ])
