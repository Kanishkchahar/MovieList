import json
import unittest
from pathlib import Path

STATIC = Path(__file__).resolve().parents[1] / "static"


class MarvelTimelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = (STATIC / "js/marvel-releases.js").read_text()
        cls.entries = json.loads(source.split(" = ", 1)[1].strip().rstrip(";"))

    def test_release_order(self):
        keys = [(row["year"], row.get("date") or "9999", row["title"]) for row in self.entries]
        self.assertEqual(keys, sorted(keys))
        self.assertEqual(len(keys), len(set(keys)))
        for row in self.entries:
            if row.get("date"):
                self.assertEqual(int(row["date"][:4]), row["year"])

    def test_local_artwork(self):
        for row in self.entries:
            url = row.get("poster", "")
            if url.startswith("/assets/"):
                with self.subTest(title=row["title"]):
                    image = (STATIC / url.lstrip("/")).read_bytes()
                    self.assertTrue(image.startswith(b"\xff\xd8") and image.endswith(b"\xff\xd9"))


class DCTimelineTests(MarvelTimelineTests):
    @classmethod
    def setUpClass(cls):
        source = (STATIC / "js/dc-releases.js").read_text()
        cls.entries = json.loads(source.split(" = ", 1)[1].strip().rstrip(";"))

    def test_title_links_and_posters(self):
        self.assertGreater(len(self.entries), 40)
        identities = [(row["kind"], row["id"]) for row in self.entries]
        self.assertEqual(len(identities), len(set(identities)))
        for row in self.entries:
            self.assertTrue(row["poster"].startswith("/assets/dc/"))
            self.assertIn(row["kind"], ("movie", "tv"))
