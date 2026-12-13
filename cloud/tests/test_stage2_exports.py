"""Tests for Stage 2 statistical upgrades, additive exports, and vectorization."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import tempfile
import unittest

import numpy as np
import pandas as pd

from cloud import heights, summarize, views
from cloud.timeutil import iso

UTC = timezone.utc


class Stage2StatsTest(unittest.TestCase):
    def test_interval_score_exact_formula(self):
        # y=10 inside [8, 12] -> width 4, penalty 0 -> 4.0
        # y=7 below [8, 12] -> width 4 + 10*(8-7) = 14.0
        # y=15 above [8, 12] -> width 4 + 10*(15-12) = 34.0
        y = pd.Series([10.0, 7.0, 15.0])
        lo = pd.Series([8.0, 8.0, 8.0])
        hi = pd.Series([12.0, 12.0, 12.0])
        self.assertAlmostEqual(summarize.interval_score(y, lo, hi), (4.0 + 14.0 + 34.0) / 3.0)

    def test_stats_exports_hit_rates_ages_and_mae_zero(self):
        base = datetime(2026, 12, 1, 12, tzinfo=UTC)
        rows = []
        for i in range(10):
            t = base + timedelta(days=i)
            fetched = t - timedelta(hours=24)
            rows.append({
                "target": iso(t), "station": "SN18700", "h": 24,
                "fetched_at": iso(fetched),
                "yr_issued": iso(fetched - timedelta(hours=1)),
                "wn_issued": iso(fetched - timedelta(hours=7)),
                "obs_t": 0.0, "yr_t": 0.5 if i < 7 else 2.0, "wn_t": -0.5 if i < 8 else -2.0,
                "obs_p": 0.0 if i < 8 else 1.0, "yr_p": 0.0, "wn_p": 0.1, "wn_p_p50": 0.0,
            })
        df = pd.DataFrame(rows)
        dt = summarize.paired(df, "t")
        st = summarize.stats(dt, hit_limit=1.0)
        self.assertAlmostEqual(st["hit_yr"], 0.7)
        self.assertAlmostEqual(st["hit_wn"], 0.8)
        self.assertEqual(st["hit_limit"], 1.0)
        self.assertAlmostEqual(st["age_yr_h"], 1.0)
        self.assertAlmostEqual(st["age_wn_h"], 7.0)

        dp = summarize.paired(df, "p")
        sp = summarize.stats(dp, is_rain=True)
        self.assertAlmostEqual(sp["mae_zero"], 0.2)

    def test_bootstrap_gain_uses_dynamic_best_and_day_blocks(self):
        # Construct 16 days where Yr and WN alternate winning identically, while blend matches
        # the worse error (zero true blend edge against min(Yr, WN) on every resample).
        rows = []
        base = datetime(2026, 12, 1, 12, tzinfo=UTC)
        for i in range(16):
            # Block of 4 days: Yr better, then 4 days WN better, etc.
            yr_err = 0.5 if (i // 4) % 2 == 0 else 2.5
            wn_err = 2.5 if (i // 4) % 2 == 0 else 0.5
            rows.append({
                "day": (base + timedelta(days=i)).strftime("%Y-%m-%d"),
                "e_yr": yr_err, "e_wn": wn_err, "e_avg": 1.5,
            })
        df = pd.DataFrame(rows)
        lo, hi = summarize.bootstrap_gain(df)
        self.assertIsNotNone(lo)
        # Dynamic min(Yr, WN) is <= 1.5 on every resample -> upper bound cannot falsely show a gain!
        self.assertLessEqual(lo, 0.0)
        self.assertLessEqual(hi, 0.001)

    def test_disagreement_by_age_and_synoptic_views(self):
        rows = []
        base = datetime(2026, 12, 1, 0, tzinfo=UTC)
        for i in range(12):
            t = base + timedelta(hours=i * 3)  # 00, 03, 06, 09, ...
            fetched = t - timedelta(hours=24)
            # Mix of small (<1), medium (1-2.5), and large (>=2.5) gaps
            gap = 0.4 if i % 3 == 0 else (1.6 if i % 3 == 1 else 3.0)
            yr_v, wn_v, obs_v = 10.0 + gap / 2, 10.0 - gap / 2, 10.0
            rows.append({
                "target": iso(t), "station": "SN18700", "h": 24,
                "fetched_at": iso(fetched),
                "yr_issued": iso(fetched - timedelta(hours=1)),
                "wn_issued": iso(fetched - timedelta(hours=7)),
                "obs_t": obs_v, "yr_t": yr_v, "wn_t": wn_v,
                "obs_w": 5.0, "yr_w": 5.0, "wn_w": 5.0,
                "obs_p": 0.0, "yr_p": 0.0, "wn_p": 0.0, "wn_p_p50": 0.0,
            })
        df = pd.DataFrame(rows)
        dt = summarize.paired(df, "t")
        dis = views.disagreement(dt, "t")
        self.assertEqual([b["label"] for b in dis], ["< 1", "1–2.5", "≥ 2.5"])
        self.assertAlmostEqual(sum(b["share"] for b in dis), 1.0, places=2)
        # Every obs_t = 10.0 lies strictly between yr_v and wn_v -> 100% bracket rate!
        self.assertTrue(all(b["bracket"] == 1.0 for b in dis))

        ages = views.by_age(df, "t")
        # Yr age from issue to target = 25h (bin 24); WN age = 31h (not in 24, in none or 36?)
        age_map = {a["age_h"]: a for a in ages}
        self.assertIn(24, age_map)
        self.assertEqual(age_map[24]["n_yr"], 12)

        periods = {"all": {"start": "2026-12-01", "end": "2026-12-02"}}
        built = views.build_views(df, periods, {"SN18700": 94.0})
        syn = built["all"]["synoptic"]["t"]["24"]
        # Out of 12 timestamps at 3h intervals (00,03,06,09,12,15,18,21,00,03,06,09), 6 are synoptic (00,06,12,18).
        self.assertEqual(syn["n"], 6)

    def test_vectorized_adjusted_t_matches_scalar_height_diff(self):
        hdata = heights.load_heights()
        df = pd.DataFrame([
            {"station": "SN50540", "wn_t": 5.0, "wn_sampling": "bilinear"},
            {"station": "SN50540", "wn_t": 5.0, "wn_sampling": "nn5km"},
            {"station": "SN50540", "wn_t": 5.0, "wn_sampling": None},
            {"station": "SN20949", "wn_t": 5.0, "wn_sampling": "bilinear"},  # offshore -> unchanged
            {"station": "UNKNOWN", "wn_t": 5.0, "wn_sampling": "bilinear"},  # unknown -> unchanged
        ])
        got = heights.adjusted_t(df, hdata)
        for i, row in df.iterrows():
            s = row["wn_sampling"] if pd.notna(row["wn_sampling"]) else "nn5km"
            dz = heights.height_diff(row["station"], s, hdata) or 0.0
            want = 5.0 + heights.LAPSE_C_PER_KM / 1000 * dz
            self.assertAlmostEqual(got.iloc[i], want, places=6)

    def test_meta_includes_hit_limits_station_labels_and_retired_stations(self):
        with tempfile.TemporaryDirectory() as tmp:
            summarize.build(pd.DataFrame(), out_dir=Path(tmp))
            meta = json.loads((Path(tmp) / "meta.json").read_text(encoding="utf-8"))
        self.assertEqual(meta["hit_limits"], {"t": 1.0, "w": 2.0})
        self.assertEqual(len(meta["stations"]), 48)
        retired_ids = {s["id"] for s in meta["retired_stations"]}
        self.assertEqual(retired_ids, {"SN20925", "SN76933"})
        by_id = {s["id"]: s for s in meta["stations"]}
        self.assertEqual(by_id["SN18700"]["region"], "Østlandet")
        self.assertEqual(by_id["SN18700"]["kind"], "city")
        self.assertEqual(by_id["SN60980"]["label"], "Giskebrua (Ålesund)")
        self.assertEqual(by_id["SN20949"]["region"], "Havet")
        self.assertEqual(by_id["SN20949"]["kind"], "offshore")


if __name__ == "__main__":
    unittest.main()
