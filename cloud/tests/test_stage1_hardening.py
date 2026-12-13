"""Regression tests for Stage 1 backend, data-integrity, and CI hardening."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import os
import tempfile
import unittest
from unittest import mock

import pandas as pd
import requests

from cloud import frost, health, persistence, score, weathernext, yr
from cloud.config import PENDING_COLUMNS
from cloud.store import State, scored_path
from cloud.tests.crypto_fixture import test_key
from cloud.timeutil import iso

UTC = timezone.utc


class FakeResponse:
    def __init__(self, status=200, payload=None, text="err"):
        self.status_code = status
        self._payload = payload if payload is not None else {}
        self.text = text
        self.content = b"{}"
        self.headers = {"content-type": "application/json"}
        self.ok = 200 <= status < 300

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload

    def raise_for_status(self):
        if not self.ok:
            raise requests.HTTPError(f"HTTP {self.status_code}")


class ScoreHardeningTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        key = test_key(); key.start(); self.addCleanup(key.stop)
        self.root = Path(self.tmp.name) / "history"
        self.st = State(Path(self.tmp.name) / "state")

    def test_has_full_prefers_complete_run_over_closer_partial_run(self):
        target = datetime(2026, 12, 10, 12, tzinfo=UTC)
        # Run A: exact 24 h lead (dist=0), but WeatherNext 0p1deg (w, p) failed -> NaN
        f_partial = target - timedelta(hours=24)
        # Run B: 21.5 h lead (dist=2.5), both providers have t, w, and p
        f_full = target - timedelta(hours=21.5)
        rows = [
            dict(provider="yr", station="SN1", fetched_at=iso(f_partial), issued_at=iso(f_partial),
                 target=iso(target), lead_h=24.0, t=1.0, w=5.0, p=0.4),
            dict(provider="wn", station="SN1", fetched_at=iso(f_partial), issued_at=iso(f_partial),
                 target=iso(target), lead_h=24.0, t=1.2, w=None, p=None),
            dict(provider="yr", station="SN1", fetched_at=iso(f_full), issued_at=iso(f_full),
                 target=iso(target), lead_h=21.5, t=2.0, w=6.0, p=0.8),
            dict(provider="wn", station="SN1", fetched_at=iso(f_full), issued_at=iso(f_full),
                 target=iso(target), lead_h=21.5, t=2.2, w=5.5, p=0.7),
        ]
        obs = pd.DataFrame([{"station": "SN1", "time": iso(target), "t": 1.5, "w": 5.0, "p": 0.5}])
        s = score.score_targets(pd.DataFrame(rows, columns=PENDING_COLUMNS), obs)
        r = s[s.h == 24].iloc[0]
        self.assertEqual(r.fetched_at, iso(f_full))
        self.assertEqual((r.wn_t, r.wn_w, r.wn_p), (2.2, 5.5, 0.7))

    def test_finalize_waits_when_precip_missing_and_finalizes_at_deadline(self):
        day = date(2026, 12, 10)
        target = datetime(2026, 12, 10, 12, tzinfo=UTC)
        stations = [{"station_id": f"SN{i}"} for i in range(20)]
        self.st.add_pending([dict(provider="yr", station="SN0", target=iso(target),
                                  fetched_at=iso(target - timedelta(hours=6)),
                                  issued_at=iso(target - timedelta(hours=6)), lead_h=6, t=1.0)])
        meta = self.st.meta(); meta["first_fetch"] = iso(target); self.st.save_meta(meta)
        # 100% temperature and wind, 0% precipitation (e.g. Frost PRECIP query failed)
        obs = [{"station": s["station_id"], "time": iso(datetime(2026, 12, 10, h, tzinfo=UTC)),
                "t": 2.0, "w": 3.0, "p": None}
               for s in stations for h in range(24)]
        self.st.add_obs(obs)
        early = datetime(2026, 12, 11, 7, tzinfo=UTC)
        self.assertEqual(score.finalize(self.st, now=early, root=self.root, stations=stations), [])
        self.assertEqual(self.st.meta()["days"]["2026-12-10"]["status"], "waiting")
        self.assertEqual(self.st.meta()["days"]["2026-12-10"]["missing_variables"], ["p"])

        # Once precipitation arrives for >= 40% of stations (10 of 20), day prepares immediately.
        precip_obs = [{"station": f"SN{i}", "time": iso(datetime(2026, 12, 10, h, tzinfo=UTC)),
                       "t": 2.0, "w": 3.0, "p": 0.0}
                      for i in range(10) for h in range(24)]
        self.st.add_obs(precip_obs)
        self.assertEqual(score.finalize(self.st, now=early, root=self.root, stations=stations),
                         ["2026-12-10"])
        self.assertFalse(score.stored_day_record(scored_path(day, self.root))["late_finalized"])

    def test_finalize_still_seals_at_deadline_if_precip_never_arrives(self):
        day = date(2026, 12, 10)
        target = datetime(2026, 12, 10, 12, tzinfo=UTC)
        stations = [{"station_id": f"SN{i}"} for i in range(20)]
        self.st.add_pending([dict(provider="yr", station="SN0", target=iso(target),
                                  fetched_at=iso(target - timedelta(hours=6)),
                                  issued_at=iso(target - timedelta(hours=6)), lead_h=6, t=1.0)])
        meta = self.st.meta(); meta["first_fetch"] = iso(target); self.st.save_meta(meta)
        obs = [{"station": s["station_id"], "time": iso(datetime(2026, 12, 10, h, tzinfo=UTC)),
                "t": 2.0, "w": 3.0, "p": None}
               for s in stations for h in range(24)]
        self.st.add_obs(obs)
        deadline = datetime(2026, 12, 14, 0, tzinfo=UTC)
        self.assertEqual(score.finalize(self.st, now=deadline, root=self.root, stations=stations),
                         ["2026-12-10"])
        self.assertTrue(score.stored_day_record(scored_path(day, self.root))["late_finalized"])


class FrostAndStoreHardeningTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        key = test_key(); key.start(); self.addCleanup(key.stop)
        self.st = State(Path(self.tmp.name) / "state")

    def test_clean_window_add_obs_revokes_downgraded_sensor_spike(self):
        self.st.add_obs([
            {"station": "SN1", "time": "2026-12-08T00:00:00Z", "t": 1.0, "w": 2.0, "p": 0.0},
            {"station": "SN1", "time": "2026-12-10T12:00:00Z", "t": 45.0, "w": 2.0, "p": 0.0},  # spike
            {"station": "SN1", "time": "2026-12-10T13:00:00Z", "t": 2.0, "w": 3.0, "p": 0.0},
        ])
        # MET QC downgrades 12:00Z to code 6 so a clean refetch inside [Dec 9, Dec 11] omits it.
        fresh = [{"station": "SN1", "time": "2026-12-10T13:00:00Z", "t": 2.0, "w": 3.0, "p": 0.0}]
        self.st.add_obs(fresh, replace_window=("2026-12-09T00:00:00Z", "2026-12-11T00:00:00Z", {"SN1"}))
        obs = self.st.obs()
        self.assertEqual(sorted(obs["time"].tolist()), ["2026-12-08T00:00:00Z", "2026-12-10T13:00:00Z"])

    def test_partial_add_obs_without_replace_window_preserves_existing(self):
        self.st.add_obs([
            {"station": "SN1", "time": "2026-12-10T12:00:00Z", "t": 1.0, "w": 2.0, "p": 0.0},
        ])
        self.st.add_obs([
            {"station": "SN1", "time": "2026-12-10T13:00:00Z", "t": 2.0, "w": 3.0, "p": 0.0},
        ])
        self.assertEqual(len(self.st.obs()), 2)

    def test_frost_parse_rows_excludes_conflicting_values_but_keeps_identical_duplicates(self):
        data = [
            {"sourceId": "SN1:0", "referenceTime": "2026-12-10T06:00:00Z", "observations": [
                {"elementId": "air_temperature", "value": 3.5, "timeSeriesId": 0},
                {"elementId": "air_temperature", "value": 9.9, "timeSeriesId": 0},  # conflict
                {"elementId": "wind_speed", "value": 4.0, "timeSeriesId": 0},
                {"elementId": "wind_speed", "value": 4.0, "timeSeriesId": 0},       # identical dup
            ]}
        ]
        rows = frost.parse_rows(data)
        self.assertEqual(len(rows), 1)
        self.assertIsNone(rows[0]["t"])
        self.assertEqual(rows[0]["w"], 4.0)

    def test_frost_and_yr_retry_transient_503_and_skip_400(self):
        calls = []

        class FakeSession:
            def __init__(self, seq):
                self.seq = list(seq)
            def get(self, url, **kw):
                calls.append(url)
                nxt = self.seq.pop(0)
                if isinstance(nxt, Exception):
                    raise nxt
                return nxt

        with mock.patch("time.sleep"):
            s_frost = FakeSession([FakeResponse(503), FakeResponse(200, {"data": [{"ok": 1}]})])
            got = frost.fetch(["SN1"], datetime(2026, 12, 10, tzinfo=UTC),
                              datetime(2026, 12, 11, tzinfo=UTC), "cid", frost.BASIC, session=s_frost)
            self.assertEqual(got, [{"ok": 1}])
            self.assertEqual(len(calls), 2)

            calls.clear()
            s_bad = FakeSession([FakeResponse(400)])
            with self.assertRaises(RuntimeError):
                frost.fetch(["SN1"], datetime(2026, 12, 10, tzinfo=UTC),
                            datetime(2026, 12, 11, tzinfo=UTC), "cid", frost.BASIC, session=s_bad)
            self.assertEqual(len(calls), 1)

            calls.clear()
            sink_hits = []
            s_yr = FakeSession([requests.Timeout("slow"), FakeResponse(200, {"properties": {"ok": 1}})])
            got_yr = yr.fetch(60.0, 10.0, "WeatherApp/1.0 test@real.no", s_yr,
                              response_sink=lambda *a: sink_hits.append(a))
            self.assertEqual(got_yr, {"properties": {"ok": 1}})
            self.assertEqual(len(calls), 2)
            self.assertEqual(len(sink_hits), 1)  # sink runs only on final success


class WeatherNextOptimizationTest(unittest.TestCase):
    def test_uses_two_rpc_hours_since_and_does_not_require_unused_day_15_hours(self):
        fetched = datetime(2026, 12, 10, 8, 10, tzinfo=UTC)
        h_init = "2026-12-10T01:00:00Z"
        s_init = "2026-12-10T00:00:00Z"  # 8.17 h old -> needed_max = ceil(243 + 8.17) = 252 (< 360)

        class BatchFakeEE:
            def __init__(self):
                self.batch_calls = 0
                self.single_calls = 0
            def hours_since(self, coll, oldest):
                self.batch_calls += 1
                # Only hours 1..255 ingested (days 11..15 missing!)
                return {h_init: set(range(1, 49)), s_init: set(range(1, 256))}
            def hours(self, coll, init):
                self.single_calls += 1
                return set()
            def sample(self, coll, bands, scale, init, hours, stations):
                out = []
                for h in hours:
                    end = iso(datetime.fromisoformat(init.replace("Z", "+00:00")) + timedelta(hours=h))
                    for s in stations:
                        p = {"station": s["station_id"], "end_time": end, "forecast_hour": h}
                        for b in bands:
                            p[b] = 275.15 if "temperature" in b else 1.0
                        out.append(p)
                return out

        src = BatchFakeEE()
        rows, errors = weathernext.collect([{"station_id": "SN1", "latitude": 60, "longitude": 10}], fetched, src)
        self.assertEqual(errors, [])
        self.assertEqual(src.batch_calls, 2)   # one per collection (0p05deg, 0p1deg)
        self.assertEqual(src.single_calls, 0)  # zero serial per-init RPCs
        self.assertIn(s_init, {r["issued_at"] for r in rows})
        self.assertIn(h_init, {r["issued_at"] for r in rows})


class HealthPartialRetryTest(unittest.TestCase):
    def test_partial_outage_retries_quickly_up_to_cap(self):
        now = datetime(2026, 12, 10, 12, 0, tzinfo=UTC)

        def mk(mins_ago, yr_st=48, wn_err=0):
            return {
                "fetched_at": iso(now - timedelta(minutes=mins_ago)),
                "sources": {
                    "yr": health.source_summary("yr", yr_st * 20, [] if yr_st == 48 else ["Yr SN1: err"],
                                                stations=yr_st, expected_stations=48),
                    "wn": health.source_summary("wn", 1000, ["WeatherNext partial"] * wn_err),
                    "frost": health.source_summary("frost", 3000, []),
                },
            }

        # Partial Yr (<90% stations) triggers quick retry at 30 min.
        go, why = health.due({"runs": [mk(30, yr_st=40)]}, now)
        self.assertTrue(go)
        self.assertIn("yr", why)

        # Partial WeatherNext (errors > 0 with rows > 0) triggers quick retry up to cap (2).
        go1, _ = health.due({"runs": [mk(30, wn_err=1)]}, now)
        go2, _ = health.due({"runs": [mk(60, wn_err=1), mk(30, wn_err=1)]}, now)
        go3, why3 = health.due({"runs": [mk(90, wn_err=1), mk(60, wn_err=1), mk(30, wn_err=1)]}, now)
        self.assertTrue(go1)
        self.assertTrue(go2)
        self.assertFalse(go3)  # capped after 2 quick partial retries
        self.assertIn("< 145", why3)

        # Minor Yr drop (45/48 = 93.75% >= 90%) does NOT trigger extra retry.
        self.assertFalse(health.due({"runs": [mk(30, yr_st=45)]}, now)[0])


class PersistenceNoOpPushTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        key = test_key(); key.start(); self.addCleanup(key.stop)
        env = mock.patch.dict(os.environ, {"GH_TOKEN": "", "GIT_CONFIG_GLOBAL": os.devnull,
                                           "GIT_CONFIG_NOSYSTEM": "1"})
        env.start(); self.addCleanup(env.stop)
        self.remote = self.base / "origin.git"
        persistence.git(self.base, "init", "--bare", "--initial-branch=main", str(self.remote))
        self.repo = self.base / "runner"
        persistence.git(self.base, "clone", str(self.remote), str(self.repo))
        persistence._identity(self.repo)
        (self.repo / "history").mkdir()
        (self.repo / "history" / ".gitkeep").touch()
        (self.repo / ".gitignore").write_text("state/\n")
        persistence.git(self.repo, "add", ".")
        persistence.git(self.repo, "commit", "-m", "fixture")
        persistence.git(self.repo, "push", "origin", "main")
        self.root = self.repo / "state"

    def test_skips_main_push_when_no_new_history_commit(self):
        persistence.restore(self.repo, self.root)
        st = State(self.root)
        st.add_obs([{"station": "SN1", "time": "2026-12-10T12:00:00Z", "t": 1.0, "w": 2.0, "p": 0.0}])
        pushed_to_main = []
        real_git = persistence.git

        def spy(where, *args, **kw):
            if args and args[0] == "push" and Path(where).resolve() == self.repo.resolve():
                pushed_to_main.append(args)
            return real_git(where, *args, **kw)

        with mock.patch("cloud.persistence.git", side_effect=spy):
            persistence.publish(self.repo, self.root)
        self.assertEqual(pushed_to_main, [])


if __name__ == "__main__":
    unittest.main()
