"""Staging tests for scripts/stage_pages.py (maintenance + normal modes).

Run with: python -m unittest tests.test_stage_pages -v
(stdlib only; Node module tests live in tests/*.test.mjs.)
"""
import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("stage_pages", ROOT / "scripts" / "stage_pages.py")
stage_pages = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(stage_pages)


class MaintenanceStagingTest(unittest.TestCase):
    def test_maintenance_artifact_is_only_coming_soon(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "pages"
            stage_pages.stage_maintenance(out)
            names = sorted(p.name for p in out.iterdir() if p.is_file())
            self.assertEqual(names, [".nojekyll", "404.html", "index.html"])
            index = (out / "index.html").read_text(encoding="utf-8")
            not_found = (out / "404.html").read_text(encoding="utf-8")
            self.assertEqual(index, not_found)
            self.assertIn("3lowball <span>/ Arena</span>", index)
            self.assertIn("<h1>Coming soon</h1>", index)
            self.assertIn(
                "The Arena is temporarily offline while we update our Python demos and case studies.",
                index,
            )
            for suit in ("♣", "♦", "♥", "♠"):
                self.assertIn(suit, index)
            # No commercial links, forms, scripts or trackers on the pause page.
            for forbidden in ("<script", "<form", "http://", "https://", "mailto:"):
                self.assertNotIn(forbidden, index)

    def test_maintenance_page_constant_matches_shipped_attachment_shape(self):
        page = stage_pages.MAINTENANCE_PAGE
        self.assertIn('content="default-src \'none\'; style-src \'unsafe-inline\'"', page)
        self.assertIn('<meta name="robots" content="noindex">', page)


class NormalStagingTest(unittest.TestCase):
    def test_normal_artifact_keeps_full_arena_and_security_guards(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "pages"
            stage_pages.stage_normal(out)
            self.assertTrue((out / "index.html").is_file())
            self.assertTrue((out / "assets").is_dir())
            self.assertTrue((out / ".nojekyll").is_file())
            index = (out / "index.html").read_text(encoding="utf-8", errors="replace")
            self.assertNotIn("The Arena is temporarily offline", index)


if __name__ == "__main__":
    unittest.main()
