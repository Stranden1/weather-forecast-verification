"""The pipeline installs exact, tested versions (DECISIONS.md, 13 Nov 2026)."""
from __future__ import annotations

import re
import unittest
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCK = ROOT / "cloud" / "requirements-lock.txt"


def _norm(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _lines(path: Path) -> list[str]:
    return [l.strip() for l in path.read_text(encoding="utf-8").splitlines()
            if l.strip() and not l.lstrip().startswith("#")]


def lock() -> dict[str, str]:
    out = {}
    for line in _lines(LOCK):
        m = re.fullmatch(r"([A-Za-z0-9_.\-]+)==([A-Za-z0-9_.+\-]+)", line)
        if not m:
            raise AssertionError(f"not an exact pin: {line}")
        out[_norm(m[1])] = m[2]
    return out


class LockFileTest(unittest.TestCase):
    def test_every_line_is_an_exact_pin(self):
        self.assertGreater(len(lock()), 10)

    def test_every_direct_requirement_is_pinned(self):
        pinned = lock()
        for line in _lines(ROOT / "cloud" / "requirements.txt"):
            name = _norm(re.split(r"[<>=!~;\[ ]", line, maxsplit=1)[0])
            self.assertIn(name, pinned, f"{name} is in requirements.txt but not locked")

    def test_workflows_install_the_lock_file(self):
        for wf in ("collect.yml", "tests.yml"):
            text = (ROOT / ".github" / "workflows" / wf).read_text(encoding="utf-8")
            self.assertIn("pip install --no-deps -r cloud/requirements-lock.txt", text, wf)
            self.assertNotIn("pip install -r cloud/requirements.txt", text, wf)

    def test_collect_workflow_publishes_before_export_and_scopes_secrets(self):
        text = (ROOT / ".github" / "workflows" / "collect.yml").read_text(encoding="utf-8")
        # Export must run strictly AFTER publish so an export crash never loses forecasts.
        self.assertNotIn("python -m cloud.run all", text)
        idx_cs = text.index("python -m cloud.run collect-score")
        idx_pub = text.index("python -m cloud.persistence publish")
        idx_exp = text.index("python -m cloud.run export")
        self.assertLess(idx_cs, idx_pub)
        self.assertLess(idx_pub, idx_exp)
        # Secrets must not sit at job-level env (where pip install could read them).
        before_steps = text.split("steps:", 1)[0]
        self.assertNotIn("WX_STATE_KEY:", before_steps)
        self.assertNotIn("GH_TOKEN:", before_steps)

    def test_tests_workflow_covers_config_private_viewer_and_js(self):
        text = (ROOT / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8")
        self.assertIn("config/**", text)
        self.assertIn("private_forecast/**", text)
        self.assertIn("private_forecast/tests", text)
        self.assertIn("node --check site/app.js", text)

    def test_station_config_integrity(self):
        import json
        from cloud.config import load_stations
        from cloud.heights import load_heights
        stations = load_stations()
        self.assertGreaterEqual(len(stations), 40)
        ids = [s["station_id"] for s in stations]
        self.assertEqual(len(ids), len(set(ids)), "duplicate active station IDs")
        heights = load_heights().get("stations", {})
        for s in stations:
            self.assertTrue(55.0 <= s["latitude"] <= 82.0, s["station_id"])
            self.assertTrue(-5.0 <= s["longitude"] <= 35.0, s["station_id"])
            self.assertIn(s["station_id"], heights, f"{s['station_id']} missing from wn_heights.json")

    def test_tests_run_on_the_locked_versions(self):
        """Fails when the environment drifted from the lock, so a pass means these versions."""
        drift = {}
        for name, want in lock().items():
            try:
                got = version(name)
            except PackageNotFoundError:
                got = None
            if got != want:
                drift[name] = (want, got)
        self.assertEqual(drift, {}, "installed versions differ from requirements-lock.txt")


if __name__ == "__main__":
    unittest.main()
