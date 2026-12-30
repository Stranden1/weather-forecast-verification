"""Structural tests for the Stage 3 unified two-mode bilingual webpage."""
from __future__ import annotations

from pathlib import Path
import re
import shutil
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "site"


class Stage3SiteTest(unittest.TestCase):
    def setUp(self):
        self.html = (SITE / "index.html").read_text(encoding="utf-8")
        self.css = (SITE / "style.css").read_text(encoding="utf-8")
        self.js = (SITE / "app.js").read_text(encoding="utf-8")

    def test_no_third_party_google_fonts_and_self_hosted_woff2_exist(self):
        for text in (self.html, self.css, self.js):
            self.assertNotIn("fonts.googleapis.com", text)
            self.assertNotIn("fonts.gstatic.com", text)
        for font_name in ("source-sans-3-var.woff2", "source-serif-4-var.woff2"):
            font_path = SITE / "vendor" / "fonts" / font_name
            self.assertTrue(font_path.is_file(), f"missing vendored font: {font_name}")
            self.assertGreater(font_path.stat().st_size, 20_000)
            self.assertIn(f"vendor/fonts/{font_name}", self.html)
            self.assertIn(f"vendor/fonts/{font_name}", self.css)

    def test_unified_two_mode_and_shared_period_controls_present(self):
        self.assertNotIn('id="details-lang"', self.html)
        self.assertNotIn("bare på engelsk", self.html + self.js)
        self.assertIn('id="mode-switch"', self.html)
        self.assertIn('data-mode="oversikt"', self.html)
        self.assertIn('data-mode="analyse"', self.html)
        self.assertIn('id="period-switch"', self.html)
        self.assertIn('data-period="last30"', self.html)
        self.assertIn('data-period="all"', self.html)

    def test_leaflet_map_stacking_isolation_in_css(self):
        map_blocks = re.findall(r"#map\s*\{([^}]*)\}", self.css)
        self.assertTrue(map_blocks, "#map rule missing in style.css")
        self.assertTrue(any("isolation: isolate" in b for b in map_blocks))

    def test_all_js_get_element_by_id_targets_exist_in_html(self):
        # Dynamic IDs injected inside innerHTML templates in app.js
        dynamic_ids = set(re.findall(r'\bid="([A-Za-z0-9_-]+)"', self.js))
        html_ids = set(re.findall(r'\bid="([A-Za-z0-9_-]+)"', self.html))
        known_ids = html_ids | dynamic_ids
        referenced = set(re.findall(r'getElementById\("([A-Za-z0-9_-]+)"\)', self.js))
        missing = sorted(referenced - known_ids)
        self.assertEqual(missing, [], f"app.js references missing DOM IDs: {missing}")

    def test_node_syntax_and_bilingual_txt_parity(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not installed")
        chk = subprocess.run([node, "--check", str(SITE / "app.js")], capture_output=True, text=True)
        self.assertEqual(chk.returncode, 0, chk.stderr)

        script = r"""
const fs = require('fs');
const html = fs.readFileSync(process.argv[1], 'utf8');
const js = fs.readFileSync(process.argv[2], 'utf8');
const start = js.indexOf('const TXT = {');
const end = js.indexOf('function hLabelShort()');
const TXT = new Function('S', js.slice(start, end) + '; return TXT;')({ anH: 24 });
const nb = Object.keys(TXT.nb), en = Object.keys(TXT.en);
const onlyNb = nb.filter(k => !(k in TXT.en));
const onlyEn = en.filter(k => !(k in TXT.nb));
const badType = nb.filter(k => k in TXT.en && typeof TXT.nb[k] !== typeof TXT.en[k]);
const i18n = [...new Set([...html.matchAll(/data-i18n="([^"]+)"/g)].map(m => m[1]))];
const missingI18n = i18n.filter(k => !(k in TXT.nb) || !(k in TXT.en));
console.log(JSON.stringify({ count: nb.length, onlyNb, onlyEn, badType, missingI18n }));
"""
        res = subprocess.run([node, "-e", script, str(SITE / "index.html"), str(SITE / "app.js")],
                             capture_output=True, text=True, check=True)
        import json
        out = json.loads(res.stdout)
        self.assertGreater(out["count"], 100)
        self.assertEqual(out["onlyNb"], [])
        self.assertEqual(out["onlyEn"], [])
        self.assertEqual(out["badType"], [])
        self.assertEqual(out["missingI18n"], [])

    def test_height_adjustment_note_covers_the_three_named_stations(self):
        import json
        ids = re.findall(r'"(SN\d+)"', re.search(r"const ADJ_FAILS_IDS = \[([^\]]*)\]", self.js).group(1))
        self.assertEqual(sorted(ids), ["SN10380", "SN33430", "SN97251"])
        from cloud import heights
        flags = heights.flags(json.loads((ROOT / "config" / "wn_heights.json").read_text(encoding="utf-8")))
        for sid in ids:  # the note only shows where Google's cell is flagged as higher
            self.assertGreater(flags[sid]["dz"], 0)
        self.assertEqual(self.js.count("flagDzWarm: ("), 2)


if __name__ == "__main__":
    unittest.main()
