"""One-time evaluation of the winter test (DECISIONS.md, "Winter test 2027", 21 Dec 2026).

Six 24 h tests on UTC target days 1 Jan - 31 Mar 2027. Every constant below was fixed before the
test period and must not change during it. The calculation is kept in this file, separate from
summarize.py, so later changes to the page cannot change the test.

    python -m cloud.winter_test --env-file .env                            the real test (from April)
    python -m cloud.winter_test --env-file .env --trial 2026-09-05 2026-12-20   try it on old days
    ... --split 2027-02-10    also show plain figures before/after a provider changed its model

The real test refuses to run until 31 Mar 2027 is scored, and a trial refuses days in the test
period, so the result cannot be seen early by accident. Reads history/ only; writes one JSON file
with aggregate figures to outputs/ (ignored by Git).
"""
from __future__ import annotations

import argparse
import json
from datetime import date, datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from .config import ROOT, SCORED_DIR

FIRST_DAY, LAST_DAY = "2027-01-01", "2027-03-31"
HORIZON = 24
MIN_DAYS = 75
RESAMPLES = 10_000
BLOCK_DAYS = 4
SEED = 1
PERCENTILES = (0.5, 99.5)  # 99% interval
GAP_C = 2.5
WET_MM = 0.1  # wet means strictly more

# The network active on 31 Dec 2026. Stations added later do not count; retired ones keep their rows.
OFFSHORE = frozenset("""SN20949 SN20961 SN76909 SN76922 SN76929 SN76930 SN76938 SN76939 SN76956
    SN76957 SN76963 SN77040""".split())
LAND = frozenset("""SN10380 SN1120 SN120 SN12590 SN13760 SN18700 SN25630 SN2970 SN33430 SN34130
    SN41825 SN44610 SN50540 SN53101 SN57770 SN60980 SN63420 SN65940 SN68860 SN70850 SN76245
    SN80102 SN81790 SN84210 SN85890 SN86740 SN87110 SN89940 SN90450 SN92895 SN93700 SN94190
    SN96310 SN97251 SN98550 SN99540""".split())
STATIONS = LAND | OFFSHORE

# Rain uses WeatherNext's median; temperature and wind use its mean.
COLUMNS = {"t": ("obs_t", "yr_t", "wn_t"), "w": ("obs_w", "yr_w", "wn_w"),
           "p": ("obs_p", "yr_p", "wn_p_p50")}


def pairs(scored: pd.DataFrame, var: str, stations: frozenset[str] = STATIONS) -> pd.DataFrame:
    """24 h rows with the observation and both forecasts, as day / station / obs / yr / wn."""
    d = scored[(scored.h == HORIZON) & scored.station.isin(stations)]
    out = pd.DataFrame({"day": d.target.astype(str).str[:10], "station": d.station,
                        **{name: pd.to_numeric(d[col], errors="coerce")
                           for name, col in zip(("obs", "yr", "wn"), COLUMNS[var])}})
    return out.dropna(subset=["obs", "yr", "wn"]).reset_index(drop=True)


def resample(k: int) -> np.ndarray:
    """RESAMPLES draws of k day positions: circular blocks of BLOCK_DAYS consecutive scored days."""
    starts = np.random.default_rng(SEED).integers(0, k, size=(RESAMPLES, -(-k // BLOCK_DAYS)))
    return ((starts[:, :, None] + np.arange(BLOCK_DAYS)) % k).reshape(RESAMPLES, -1)[:, :k]


def estimate(d: pd.DataFrame, columns: dict, statistic) -> dict:
    """`statistic` of the summed `columns`: over all days, and its 99% interval over day blocks.

    Every day with paired rows is a unit, also one that adds nothing to a column (for example a
    day without a large temperature gap).
    """
    daily = pd.DataFrame({k: np.asarray(v, float) for k, v in columns.items()}) \
        .groupby(d.day.to_numpy()).sum().sort_index()
    days = len(daily)
    out = {"n": len(d), "days": days, "value": None, "lo": None, "hi": None}
    if not days:
        return out
    with np.errstate(divide="ignore", invalid="ignore"):
        value = float(statistic(**{c: daily[c].sum() for c in daily}))
        out["value"] = value if np.isfinite(value) else None
        if days >= MIN_DAYS:
            idx = resample(days)
            draws = statistic(**{c: daily[c].to_numpy()[idx].sum(1) for c in daily})
            draws = draws[np.isfinite(draws)]
            if len(draws):
                out["lo"], out["hi"] = (float(x) for x in np.percentile(draws, PERCENTILES))
    return out


def side(e: dict, limit: float, above: str, below: str) -> str:
    if e["lo"] is None:
        return "not_enough_data"
    return above if e["lo"] > limit else below if e["hi"] < limit else "too_close"


def blend(d: pd.DataFrame) -> dict:
    """Tests 1 and 2: share by which the 50/50 average beats the better single service."""
    e = estimate(d, {"n_": np.ones(len(d)), "avg": ((d.yr + d.wn) / 2 - d.obs).abs(),
                     "yr": (d.yr - d.obs).abs(), "wn": (d.wn - d.obs).abs()},
                 lambda n_, avg, yr, wn: 1 - avg / np.minimum(yr, wn))
    return {**e, "result": side(e, 0, "confirmed", "contradicted")}


def duel(d: pd.DataFrame) -> dict:
    """Tests 3 and 4: MAE(WeatherNext) - MAE(Yr)."""
    e = estimate(d, {"n_": np.ones(len(d)), "yr": (d.yr - d.obs).abs(), "wn": (d.wn - d.obs).abs()},
                 lambda n_, yr, wn: (wn - yr) / n_)
    return {**e, "result": side(e, 0, "yr", "weathernext")}


def ets(h, m, f, c):
    chance = (h + m) * (h + f) / (h + m + f + c)
    return (h - chance) / (h + m + f - chance)


def peirce(h, m, f, c):
    return h / (h + m) - f / (f + c)


def rain(d: pd.DataFrame) -> dict:
    """Test 5: wet hours. A winner needs both scores (WeatherNext - Yr) clear on the same side."""
    wet = d.obs > WET_MM
    counts = {}
    for p in ("yr", "wn"):
        said = d[p] > WET_MM
        counts.update({f"{p}_h": said & wet, f"{p}_m": ~said & wet,
                       f"{p}_f": said & ~wet, f"{p}_c": ~said & ~wet})

    def difference(score):
        return lambda **k: (score(*(k[f"wn_{x}"] for x in "hmfc"))
                            - score(*(k[f"yr_{x}"] for x in "hmfc")))

    out = {name: estimate(d, counts, difference(score)) for name, score in (("ets", ets), ("peirce", peirce))}
    sides = {side(out[name], 0, "weathernext", "yr") for name in ("ets", "peirce")}
    # One clear score, or two that disagree, is a trade-off; two unclear ones are too close.
    out["result"] = sides.pop() if len(sides) == 1 else "trade_off"
    out.update(n=len(d), days=int(d.day.nunique()), stations=int(d.station.nunique()))
    for p in ("yr", "wn"):
        h, m, f, c = (int(counts[f"{p}_{x}"].sum()) for x in "hmfc")
        out[p] = {"hits": h, "misses": m, "false_alarms": f, "correct_dry": c,
                  "caught": h / (h + m) if h + m else None,
                  "false_alarm_share": f / (h + f) if h + f else None,
                  "ets": float(ets(h, m, f, c)) if h + m and h + m + f + c > h + m else None,
                  "peirce": float(peirce(h, m, f, c)) if h + m and f + c else None}
    return out


def gap(d: pd.DataFrame) -> dict:
    """Test 6: share of hours with a gap of at least GAP_C where the observation lies between."""
    large = (d.yr - d.wn).abs() >= GAP_C
    between = (d.obs >= d[["yr", "wn"]].min(axis=1)) & (d.obs <= d[["yr", "wn"]].max(axis=1))
    e = estimate(d, {"between": large & between, "large": large}, lambda between, large: between / large)
    return {**e, "large_gap_hours": int(large.sum()), "large_gap_days": int(d[large].day.nunique()),
            "large_gap_share": float(large.mean()) if len(d) else None,
            "result": side(e, 0.5, "confirmed", "contradicted")}


def mae(d: pd.DataFrame) -> dict:
    if d.empty:
        return {"n": 0}
    return {"n": len(d), "yr": float((d.yr - d.obs).abs().mean()), "wn": float((d.wn - d.obs).abs().mean()),
            "avg": float(((d.yr + d.wn) / 2 - d.obs).abs().mean())}


def evaluate(scored: pd.DataFrame) -> dict:
    t, w, p = (pairs(scored, var) for var in "twp")
    return {
        "tests": {
            "1_blend_temperature": blend(t),
            "2_blend_wind": blend(w),
            "3_land_temperature": duel(t[t.station.isin(LAND)].reset_index(drop=True)),
            "4_land_wind": duel(w[w.station.isin(LAND)].reset_index(drop=True)),
            "5_rain": rain(p),
            "6_large_temperature_gap": gap(t),
        },
        # Beside tests 1-4, without a verdict.
        "mean_absolute_error": {
            name: {"all": mae(d), "land": mae(d[d.station.isin(LAND)]), "offshore": mae(d[d.station.isin(OFFSHORE)])}
            for name, d in (("temperature", t), ("wind", w))},
    }


def plain_figures(result: dict) -> dict:
    """The same figures without intervals or verdicts, for the periods around a model change."""
    drop = ("lo", "hi", "result")
    return {**result, "tests": {
        name: {k: ({x: y for x, y in v.items() if x not in drop} if isinstance(v, dict) else v)
               for k, v in test.items() if k not in drop}
        for name, test in result["tests"].items()}}


def load(root: Path, first: str, last: str) -> pd.DataFrame:
    from .store import read_scored
    files = [f for f in sorted(Path(root).glob("*/*.csv.gz")) if first <= f.name[:10] <= last]
    if not files:
        raise SystemExit(f"No scored days from {first} to {last} in {root}")
    return pd.concat([read_scored(f) for f in files], ignore_index=True)


def period(root: Path, trial: list[str] | None) -> tuple[str, str]:
    """The days to use. Refuses anything that would show part of the test early."""
    if trial:
        first, last = (date.fromisoformat(x).isoformat() for x in trial)
        if first > last or last >= FIRST_DAY:
            raise SystemExit(f"A trial must use days before {FIRST_DAY}, in date order.")
        return first, last
    scored = [f.name[:10] for f in Path(root).glob("*/*.csv.gz")]
    if not scored or max(scored) < LAST_DAY:
        raise SystemExit(f"The winter test is evaluated once, after {LAST_DAY} is scored "
                         f"(latest scored day here: {max(scored, default='none')}).")
    return FIRST_DAY, LAST_DAY


def _line(name: str, e: dict, result: str) -> str:
    interval = "no interval" if e["lo"] is None else f"{e['lo']:+.3f} to {e['hi']:+.3f}"
    value = "-" if e["value"] is None else f"{e['value']:+.3f}"
    return f"{name:<26}{e['n']:>8}{e['days']:>6}{value:>9}  {interval:<20}  {result}"


def report(out: dict) -> str:
    lines = [f"{out['label']}: {out['first_day']} to {out['last_day']}, 24 h ahead",
             f"{'test':<26}{'hours':>8}{'days':>6}{'value':>9}  {'99% interval':<20}  result"]
    for name, e in out["tests"].items():
        if name == "5_rain":
            lines += [_line("5_rain ETS (Google-Yr)", e["ets"], e["result"]),
                      _line("5_rain Peirce (Google-Yr)", e["peirce"], e["result"])]
        else:
            lines.append(_line(name, e, e["result"]))
    return "\n".join(lines)


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, default=SCORED_DIR)
    parser.add_argument("--env-file", type=Path, help="Load a local .env without printing secrets")
    parser.add_argument("--trial", nargs=2, metavar=("FIRST", "LAST"), help="Use old days; not the winter test")
    parser.add_argument("--split", type=date.fromisoformat, metavar="DAY", help="First day of a provider's new model")
    parser.add_argument("--out", type=Path, default=ROOT / "outputs" / "winter-test-2027")
    args = parser.parse_args(argv)
    first, last = period(args.root, args.trial)
    if args.env_file:
        from dotenv import load_dotenv
        load_dotenv(args.env_file, override=False)
    scored = load(args.root, first, last)
    out = {"label": "TRIAL, not the winter test" if args.trial else "Winter test 2027",
           "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "first_day": first, "last_day": last, **evaluate(scored)}
    if args.split:
        day, split = scored.target.astype(str).str[:10], args.split.isoformat()
        out["split"] = {"day": split, "before": plain_figures(evaluate(scored[day < split])),
                        "from": plain_figures(evaluate(scored[day >= split]))}
    args.out.mkdir(parents=True, exist_ok=True)
    path = args.out / ("trial.json" if args.trial else "results.json")
    path.write_text(json.dumps(out, indent=1, allow_nan=False) + "\n", encoding="utf-8")
    print(report(out))
    print(f"\nwrote {path}")


if __name__ == "__main__":
    main()
