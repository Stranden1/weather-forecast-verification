"""The winter test script follows the rules fixed in DECISIONS.md on 21 Dec 2026."""
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

import numpy as np
import pandas as pd

from cloud import summarize, winter_test as wt

LAND, SEA = "SN18700", "SN76922"


def frame(rows, first="2026-09-05"):
    """Scored rows from (day number, station, {column: value}); hours count up within a day."""
    out, hours = [], {}
    for day, station, values in rows:
        hour = hours[day, station] = hours.get((day, station), -1) + 1
        d = (date.fromisoformat(first) + timedelta(days=day)).isoformat()
        out.append({"station": station, "target": f"{d}T{hour:02d}:00:00Z", "h": 24, **values})
    columns = ["station", "target", "h", "obs_t", "yr_t", "wn_t", "obs_w", "yr_w", "wn_w",
               "obs_p", "yr_p", "wn_p", "wn_p_p50"]
    return pd.DataFrame(out).reindex(columns=columns)


def temperature(yr, wn, days=80, station=LAND, obs=0.0):
    return frame([(i, station, {"obs_t": obs, "yr_t": yr, "wn_t": wn}) for i in range(days)])


def rain_rows(hits, misses, false, dry, days=80):
    """The same (yr, wn) wet/dry counts every day."""
    rows = []
    for i in range(days):
        for wet, n_yes_yr, n_yes_wn, n in ((True, hits[0], hits[1], hits[0] + misses[0]),
                                           (False, false[0], false[1], false[0] + dry[0])):
            for j in range(n):
                rows.append((i, LAND, {"obs_p": 1.0 if wet else 0.0, "yr_p": float(j < n_yes_yr),
                                       "wn_p_p50": float(j < n_yes_wn), "wn_p": 9.0}))
    return frame(rows)


class FixedRules(unittest.TestCase):
    def test_constants(self):
        self.assertEqual((wt.FIRST_DAY, wt.LAST_DAY, wt.HORIZON, wt.MIN_DAYS), ("2027-01-01", "2027-03-31", 24, 75))
        self.assertEqual((wt.RESAMPLES, wt.BLOCK_DAYS, wt.SEED, wt.PERCENTILES), (10_000, 4, 1, (0.5, 99.5)))
        self.assertEqual((wt.GAP_C, wt.WET_MM), (2.5, 0.1))
        self.assertEqual((len(wt.LAND), len(wt.OFFSHORE), len(wt.STATIONS)), (36, 12, 48))

    def test_same_method_as_the_page(self):
        """Intervals equal summarize's bootstrap when that uses the same resamples and block length."""
        rng = np.random.default_rng(7)
        s = frame([(i, LAND, {"obs_t": 0.0, "yr_t": a, "wn_t": b})
                   for i in range(80) for a, b in rng.normal(0, 1, size=(5, 2))])
        d = wt.pairs(s, "t")
        old = summarize.paired(s, "t")
        with mock.patch.object(summarize, "BOOTSTRAP", wt.RESAMPLES), mock.patch.object(wt, "PERCENTILES", (2.5, 97.5)):
            np.testing.assert_allclose([wt.duel(d)[k] for k in ("lo", "hi")], summarize.bootstrap_diff(old, block=4))
            np.testing.assert_allclose([wt.blend(d)[k] for k in ("lo", "hi")], summarize.bootstrap_gain(old, block=4))


class Pairs(unittest.TestCase):
    def test_only_complete_24h_rows_from_the_fixed_stations(self):
        s = temperature(1.0, 2.0, days=5)
        s.loc[0, "h"] = 48
        s.loc[1, "obs_t"] = np.nan
        s.loc[2, "wn_t"] = np.nan
        s.loc[3, "station"] = "SN99999"
        self.assertEqual(len(wt.pairs(s, "t")), 1)

    def test_rain_uses_the_median(self):
        s = frame([(0, LAND, {"obs_p": 0.0, "yr_p": 0.0, "wn_p": 5.0, "wn_p_p50": 0.2})])
        self.assertEqual(wt.pairs(s, "p").wn.iloc[0], 0.2)
        s["wn_p_p50"] = np.nan  # never falls back to the mean
        self.assertTrue(wt.pairs(s, "p").empty)


class Tests1To4(unittest.TestCase):
    def test_blend(self):
        opposite = wt.blend(wt.pairs(temperature(1.0, -2.0), "t"))  # average misses by 0.5, best by 1.0
        self.assertAlmostEqual(opposite["value"], 0.5)
        self.assertEqual(opposite["result"], "confirmed")
        self.assertEqual(wt.blend(wt.pairs(temperature(1.0, 3.0), "t"))["result"], "contradicted")
        self.assertEqual(wt.blend(wt.pairs(temperature(1.0, 1.0), "t"))["result"], "too_close")

    def test_duel_direction(self):
        self.assertEqual(wt.duel(wt.pairs(temperature(1.0, 1.5), "t"))["result"], "yr")
        self.assertEqual(wt.duel(wt.pairs(temperature(1.5, 1.0), "t"))["result"], "weathernext")

    def test_offshore_does_not_decide_the_land_test(self):
        s = pd.concat([temperature(1.0, 1.5), temperature(9.0, 0.0, station=SEA)], ignore_index=True)
        out = wt.evaluate(s)
        self.assertEqual(out["tests"]["3_land_temperature"]["result"], "yr")
        self.assertAlmostEqual(out["mean_absolute_error"]["temperature"]["offshore"]["yr"], 9.0)

    def test_minimum_days(self):
        self.assertEqual(wt.duel(wt.pairs(temperature(1.0, 1.5, days=74), "t"))["result"], "not_enough_data")
        self.assertEqual(wt.duel(wt.pairs(temperature(1.0, 1.5, days=75), "t"))["result"], "yr")


class Rain(unittest.TestCase):
    def test_scores(self):
        self.assertAlmostEqual(wt.ets(30, 10, 20, 140), (30 - 10) / (60 - 10))  # chance hits 40*50/200
        self.assertAlmostEqual(wt.peirce(30, 10, 20, 140), 0.75 - 0.125)
        self.assertEqual(wt.ets(0, 40, 0, 160), 0)  # always dry
        self.assertEqual(wt.peirce(0, 40, 0, 160), 0)

    def test_wet_is_strictly_more_than_the_threshold(self):
        s = frame([(0, LAND, {"obs_p": 0.1, "yr_p": 0.1, "wn_p_p50": 0.2})])
        out = wt.rain(wt.pairs(s, "p"))
        self.assertEqual((out["yr"]["correct_dry"], out["wn"]["false_alarms"]), (1, 1))

    def test_winner_needs_both_scores(self):
        better = wt.rain(wt.pairs(rain_rows(hits=(2, 4), misses=(2,), false=(2, 1), dry=(10,)), "p"))
        self.assertEqual(better["result"], "weathernext")
        # Google catches everything with many false alarms: Peirce favours Google, ETS favours Yr.
        mixed = wt.rain(wt.pairs(rain_rows(hits=(3, 4), misses=(1,), false=(0, 4), dry=(20,)), "p"))
        self.assertLess(mixed["ets"]["hi"], 0)
        self.assertGreater(mixed["peirce"]["lo"], 0)
        self.assertEqual(mixed["result"], "trade_off")

    def test_one_clear_score_is_a_trade_off_and_none_is_too_close(self):
        clear, unclear = {"value": 1, "lo": 0.1, "hi": 0.2}, {"value": 0, "lo": -0.1, "hi": 0.1}
        d = wt.pairs(rain_rows(hits=(1, 1), misses=(1,), false=(1, 1), dry=(3,), days=2), "p")
        for estimates, expected in (((clear, unclear), "trade_off"), ((unclear, unclear), "too_close")):
            with mock.patch.object(wt, "estimate", side_effect=[dict(e) for e in estimates]):
                self.assertEqual(wt.rain(d)["result"], expected)


class LargeGap(unittest.TestCase):
    def test_share_between_with_ends_included(self):
        rows = []
        for i in range(80):
            rows += [(i, LAND, {"obs_t": 0.0, "yr_t": 0.0, "wn_t": 2.5}),   # exactly 2.5, on the end: counts
                     (i, LAND, {"obs_t": 1.0, "yr_t": 0.0, "wn_t": 4.0}),   # between
                     (i, LAND, {"obs_t": 9.0, "yr_t": 0.0, "wn_t": 4.0}),   # outside
                     (i, LAND, {"obs_t": 1.0, "yr_t": 0.0, "wn_t": 2.4})]   # gap too small
        out = wt.gap(wt.pairs(frame(rows), "t"))
        self.assertAlmostEqual(out["value"], 2 / 3)
        self.assertEqual((out["large_gap_hours"], out["result"]), (240, "confirmed"))

    def test_days_without_a_large_gap_still_count_as_days(self):
        s = pd.concat([temperature(0.0, 4.0, days=40, obs=1.0),
                       temperature(0.0, 1.0, days=80).iloc[40:]], ignore_index=True)
        out = wt.gap(wt.pairs(s, "t"))
        self.assertEqual((out["days"], out["large_gap_days"], out["value"]), (80, 40, 1.0))
        self.assertEqual(out["result"], "confirmed")


class NoEarlyLook(unittest.TestCase):
    def history(self, *days):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for day in days:
            path = root / day[:4] / f"{day}.csv.gz"
            path.parent.mkdir(exist_ok=True)
            path.touch()
        return root

    def test_real_test_waits_for_the_last_day(self):
        with self.assertRaises(SystemExit):
            wt.period(self.history("2026-12-20", "2027-03-30"), None)
        self.assertEqual(wt.period(self.history("2027-03-31"), None), ("2027-01-01", "2027-03-31"))

    def test_trial_cannot_touch_the_test_period(self):
        root = self.history("2027-03-31")
        for trial in (["2026-12-01", "2027-01-01"], ["2027-01-05", "2027-02-01"], ["2026-12-02", "2026-12-01"]):
            with self.assertRaises(SystemExit):
                wt.period(root, trial)
        self.assertEqual(wt.period(root, ["2026-09-05", "2026-12-31"]), ("2026-09-05", "2026-12-31"))


class Output(unittest.TestCase):
    def test_trial_is_labelled_and_split_has_no_verdicts(self):
        out = Path(self.enterContext(tempfile.TemporaryDirectory()))
        scored = pd.concat([temperature(1.0, 1.5),
                            rain_rows(hits=(3, 4), misses=(1,), false=(0, 4), dry=(4,))], ignore_index=True)
        with mock.patch.object(wt, "load", return_value=scored), redirect_stdout(io.StringIO()) as text:
            wt.main(["--trial", "2026-09-05", "2026-12-01", "--split", "2026-10-01", "--out", str(out)])
        self.assertIn("TRIAL", text.getvalue())
        self.assertFalse((out / "results.json").exists())
        saved = json.loads((out / "trial.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["tests"]["3_land_temperature"]["result"], "yr")
        self.assertEqual(saved["tests"]["2_blend_wind"]["result"], "not_enough_data")  # no wind rows
        for half in ("before", "from"):
            for word in ('"result"', '"lo"', '"hi"'):
                self.assertNotIn(word, json.dumps(saved["split"][half]))


if __name__ == "__main__":
    unittest.main()
