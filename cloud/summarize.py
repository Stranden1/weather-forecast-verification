"""Build the small JSON files the webpage reads from the scored history."""
from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from .config import (ATTRIBUTION, HORIZONS, PRECIP_HORIZONS, PROVIDERS, PUBLISH_FORECAST_VALUES,
                     PUBLISH_MIN_AGE_H, WN_VALUE_ATTRIBUTION,
                     SITE_DATA_DIR, VARIABLES, WET_THRESHOLD_MM, load_all_stations, load_stations)
from .heights import adjusted_t, flags, load_heights

MIN_DAYS_FOR_VERDICT = 7
BOOTSTRAP = 2000
# Days are not independent: weather regimes last several days and one forecast run feeds
# neighbouring target days, so the daily differences are autocorrelated (lag 1 about 0.4).
# The verdict test therefore resamples blocks of this many consecutive scored days (circular
# block bootstrap). Fixed in advance from the autocorrelation, never tuned on the verdicts
# (DECISIONS.md and SCORING.md, 13 Nov 2026). 1 gives the old single-day test.
BLOCK_DAYS = 4
# Part D plain-language hit-rate thresholds (DECISIONS.md, 13 Nov 2026).
HIT_LIMITS = {"t": 1.0, "w": 2.0}
# Fixed pre-registered bin edges for 24 h model disagreement |Yr - WeatherNext|.
DISAGREEMENT_EDGES = {"t": (1.0, 2.5), "w": (1.0, 2.5)}
_CITIES = {"SN18700", "SN50540", "SN68860", "SN90450"}
_FRIENDLY_LABELS = {
    "SN1120": "Enningdalen",
    "SN120": "Flermoberget",
    "SN12590": "Mjøsbrua (E6)",
    "SN13760": "Valdresflye (Fv51)",
    "SN25630": "Geilo",
    "SN2970": "Øyermoen (E16)",
    "SN33430": "Grønliheia (E134)",
    "SN44610": "Kvitsøy",
    "SN60980": "Giskebrua (Ålesund)",
    "SN63420": "Sunndalsøra",
    "SN70850": "Snåsa",
    "SN76245": "Våg (Fv17)",
    "SN80102": "Solvær",
    "SN81790": "Saltfjellet (E6 Stødi)",
    "SN86740": "Bø i Vesterålen",
    "SN89940": "Dividalen",
    "SN92895": "Langfjordbotn (E6)",
    "SN94190": "Revsbotn",
    "SN97251": "Karasjok",
}
_COUNTY_REGION = {
    "OSLO": "Østlandet", "ØSTFOLD": "Østlandet", "INNLANDET": "Østlandet",
    "BUSKERUD": "Østlandet", "TELEMARK": "Østlandet", "AKERSHUS": "Østlandet", "VESTFOLD": "Østlandet",
    "AGDER": "Sørlandet",
    "ROGALAND": "Vestlandet", "VESTLAND": "Vestlandet", "MØRE OG ROMSDAL": "Vestlandet",
    "TRØNDELAG": "Trøndelag",
    "NORDLAND": "Nord-Norge", "TROMS": "Nord-Norge", "FINNMARK": "Nord-Norge",
}


_TAG = re.compile(r"\s*\[SN\d+\]\s*$")
_ROAD = re.compile(r"(?:E|FV)\d+")
_KEEP_CAPS = {"II", "III", "FPSO", "A", "B"}
_SMALL = {"I", "OG"}


def display_name(raw):
    """Friendly station/county name: drop a trailing [SNnnnn] tag; title-case ALL-CAPS names."""
    if not raw:
        return raw
    name = _TAG.sub("", raw).strip()
    if name != name.upper():
        return name
    out = []
    for i, tok in enumerate(name.split(" ")):
        if _ROAD.fullmatch(tok) or tok in _KEEP_CAPS:
            out.append(tok)
        elif i and tok in _SMALL:
            out.append(tok.lower())
        else:
            out.append(tok.title())
    return " ".join(out)


def station_region(county: str | None, offshore: bool | None) -> str:
    if offshore:
        return "Havet"
    return _COUNTY_REGION.get((county or "").strip().upper(), "Norge")


def station_kind(sid: str, raw_name: str | None, offshore: bool | None) -> str:
    if offshore:
        return "offshore"
    if sid in _CITIES:
        return "city"
    up = (raw_name or "").upper()
    if "LUFTHAVN" in up:
        return "airport"
    if "FYR" in up:
        return "lighthouse"
    first = up.split(" ", 1)[0]
    if _ROAD.fullmatch(first):
        return "road"
    return "station"


def friendly_label(sid: str, raw_name: str | None) -> str:
    return _FRIENDLY_LABELS.get(sid) or display_name(raw_name)


def _r(x, n=3):
    return None if x is None or (isinstance(x, float) and not np.isfinite(x)) else round(float(x), n)


def paired(df: pd.DataFrame, var: str) -> pd.DataFrame:
    """Rows where the observation and BOTH providers exist for this variable."""
    cols = [f"obs_{var}", f"yr_{var}", f"wn_{var}"]
    d = df.dropna(subset=cols).copy()
    d["day"] = d.target.astype(str).str[:10]
    d["e_yr"] = d[f"yr_{var}"] - d[f"obs_{var}"]
    d["e_wn"] = d[f"wn_{var}"] - d[f"obs_{var}"]
    if f"wn_{var}_p50" in d:
        d["e_wn50"] = d[f"wn_{var}_p50"] - d[f"obs_{var}"]
    if f"wn_{var}_adj" in d:  # height-adjusted WeatherNext (temperature only; our adjustment)
        d["e_wnh"] = d[f"wn_{var}_adj"] - d[f"obs_{var}"]
    if var in ("t", "w"):  # Yr and WeatherNext averaged; not rain, where it spreads drizzle further
        d["e_avg"] = (d[f"yr_{var}"] + d[f"wn_{var}"]) / 2 - d[f"obs_{var}"]
    # Naive baseline; missing (NaN) on rows scored before it existed.
    d["e_base"] = (pd.to_numeric(d[f"base_{var}"], errors="coerce") - d[f"obs_{var}"]
                   if f"base_{var}" in d else np.nan)
    return d


def baseline(d: pd.DataFrame) -> dict | None:
    """Naive "same as before" error and skill = 1 - MAE_model / MAE_naive.

    Uses only rows that have a baseline, for the models too, so older rows
    without one are left out rather than counted as zero skill.
    """
    b = d[d["e_base"].notna()] if "e_base" in d else d.iloc[0:0]
    if not len(b):
        return None
    mae_base = b["e_base"].abs().mean()
    out = {"n": int(len(b)), "mae": _r(mae_base)}
    for p in ("yr", "wn", "wn50", "wnh"):
        if f"e_{p}" in b and b[f"e_{p}"].notna().any():
            mae = b[f"e_{p}"].abs().mean()
            out[f"mae_{p}"] = _r(mae)
            out[f"skill_{p}"] = _r(1 - mae / mae_base) if mae_base > 0 else None
    return out


def block_indices(k: int, rng: np.random.Generator, block: int | None = None) -> np.ndarray:
    """BOOTSTRAP resamples of k day positions (in date order) for the circular block bootstrap.

    Each resample strings together blocks of `block` consecutive days, each block starting at a
    random day and wrapping from the last day to the first, cut to k days. Wrapping keeps the
    first and last days as likely as the rest. `block` 1 is the plain day bootstrap.
    """
    block = BLOCK_DAYS if block is None else block
    if block <= 1 or k <= block:
        return rng.integers(0, k, size=(BOOTSTRAP, k))
    starts = rng.integers(0, k, size=(BOOTSTRAP, -(-k // block)))
    return ((starts[:, :, None] + np.arange(block)) % k).reshape(BOOTSTRAP, -1)[:, :k]


def bootstrap_diff(d: pd.DataFrame, seed: int = 1, block: int | None = None) -> tuple[float | None, float | None]:
    """95% interval for MAE(WeatherNext) - MAE(Yr), resampling blocks of consecutive days.

    Errors on the same day are strongly correlated across stations and hours, so days (not
    individual rows) are the unit; neighbouring days are correlated too, so they are drawn in
    blocks of BLOCK_DAYS (`block_indices`). Days are taken in date order; a missing day is skipped.
    """
    per_day = d.groupby("day").agg(n=("e_yr", "size"),
                                  a_yr=("e_yr", lambda s: s.abs().sum()),
                                  a_wn=("e_wn", lambda s: s.abs().sum())).sort_index()
    k = len(per_day)
    if k < MIN_DAYS_FOR_VERDICT:
        return None, None
    rng = np.random.default_rng(seed)
    idx = block_indices(k, rng, block)
    n = per_day.n.to_numpy()[idx].sum(1)
    diff = (per_day.a_wn.to_numpy()[idx].sum(1) - per_day.a_yr.to_numpy()[idx].sum(1)) / n
    return float(np.percentile(diff, 2.5)), float(np.percentile(diff, 97.5))


def bootstrap_gain(d: pd.DataFrame, best: str | None = None, seed: int = 1,
                   block: int | None = None) -> tuple[float | None, float | None]:
    """95% interval for 1 - MAE(average of both) / min(MAE(Yr), MAE(WN)), resampling day blocks.

    Uses the same circular day-block bootstrap as `bootstrap_diff` and picks the better single
    model dynamically inside each resample (avoiding post-selection optimism bias when Yr and
    WeatherNext are close). `best` is accepted for caller compatibility but not fixed.
    """
    per_day = d.groupby("day").agg(
        a_avg=("e_avg", lambda s: s.abs().sum()),
        a_yr=("e_yr", lambda s: s.abs().sum()),
        a_wn=("e_wn", lambda s: s.abs().sum()),
    ).sort_index()
    k = len(per_day)
    if k < MIN_DAYS_FOR_VERDICT:
        return None, None
    rng = np.random.default_rng(seed)
    idx = block_indices(k, rng, block)
    a_avg = per_day.a_avg.to_numpy()[idx].sum(1)
    best_draw = np.minimum(per_day.a_yr.to_numpy()[idx].sum(1),
                           per_day.a_wn.to_numpy()[idx].sum(1))
    valid = best_draw > 0
    if not valid.any():
        return None, None
    gain = 1 - a_avg[valid] / best_draw[valid]
    return float(np.percentile(gain, 2.5)), float(np.percentile(gain, 97.5))


def verdict(lo, hi) -> str:
    if lo is None:
        return "not_enough_data"
    if hi < 0:
        return "weathernext"
    if lo > 0:
        return "yr"
    return "too_close"


def _median_hours(later: pd.Series, earlier: pd.Series) -> float | None:
    t1 = pd.to_datetime(later, utc=True, format="ISO8601", errors="coerce")
    t0 = pd.to_datetime(earlier, utc=True, format="ISO8601", errors="coerce")
    diff = (t1 - t0).dt.total_seconds() / 3600.0
    diff = diff[diff.notna() & np.isfinite(diff) & (diff >= 0)]
    return _r(diff.median(), 1) if len(diff) else None


def stats(d: pd.DataFrame, with_ci: bool = True, with_base: bool = True,
          median_ci: bool = False, hit_limit: float | None = None,
          is_rain: bool = False) -> dict:
    """`median_ci` adds a diff and verdict for WeatherNext's median (rain headlines it)."""
    out = {"n": int(len(d)), "days": int(d.day.nunique()) if len(d) else 0}
    if not len(d):
        return out
    for p in ("yr", "wn", "wn50", "wnh", "avg"):
        if f"e_{p}" in d and d[f"e_{p}"].notna().any():
            out[f"mae_{p}"] = _r(d[f"e_{p}"].abs().mean())
            out[f"bias_{p}"] = _r(d[f"e_{p}"].mean())
            if hit_limit is not None and p in ("yr", "wn", "avg"):
                out[f"hit_{p}"] = _r((d[f"e_{p}"].abs() <= hit_limit).mean())
    if hit_limit is not None:
        out["hit_limit"] = hit_limit
    if is_rain and "obs_p" in d and d["obs_p"].notna().any():
        out["mae_zero"] = _r(d["obs_p"].abs().mean())
    if "fetched_at" in d:
        if "yr_issued" in d:
            if (age := _median_hours(d["fetched_at"], d["yr_issued"])) is not None:
                out["age_yr_h"] = age
        if "wn_issued" in d:
            if (age := _median_hours(d["fetched_at"], d["wn_issued"])) is not None:
                out["age_wn_h"] = age
    out["diff"] = _r(out["mae_wn"] - out["mae_yr"])
    if "mae_avg" in out:  # share by which the average beats the better single service
        best = "yr" if d.e_yr.abs().mean() <= d.e_wn.abs().mean() else "wn"
        if d[f"e_{best}"].abs().mean() > 0:
            out["avg_gain"] = _r(1 - d.e_avg.abs().mean() / d[f"e_{best}"].abs().mean())
            if with_ci:  # better/worse than the better single service, with the same day-block test
                lo, hi = bootstrap_gain(d)
                out.update(avg_gain_lo=_r(lo), avg_gain_hi=_r(hi),
                           verdict_avg="not_enough_data" if lo is None
                           else "better" if lo > 0 else "worse" if hi < 0 else "too_close")
    if "mae_wnh" in out:
        out["diff_h"] = _r(out["mae_wnh"] - out["mae_yr"])
    if with_ci:
        lo, hi = bootstrap_diff(d)
        out.update(ci_lo=_r(lo), ci_hi=_r(hi), verdict=verdict(lo, hi))
        if "mae_wnh" in out:  # a second verdict for the height-adjusted line; the first stays primary
            lo, hi = bootstrap_diff(d.assign(e_wn=d.e_wnh))
            out.update(ci_h_lo=_r(lo), ci_h_hi=_r(hi), verdict_h=verdict(lo, hi))
        if median_ci and d.get("e_wn50") is not None and d.e_wn50.notna().any():
            dm = d[d.e_wn50.notna()]  # like for like: only forecasts that have a median
            lo, hi = bootstrap_diff(dm.assign(e_wn=dm.e_wn50))
            out.update(diff_50=_r(dm.e_wn50.abs().mean() - dm.e_yr.abs().mean()),
                       ci_50_lo=_r(lo), ci_50_hi=_r(hi), verdict_50=verdict(lo, hi))
    if with_base and (b := baseline(d)):
        out["base"] = b
    return out


def events(d: pd.DataFrame) -> dict:
    """Wet-hour detection (> 0.1 mm/h): probability of detection, false alarms, CSI."""
    wet = d.obs_p > WET_THRESHOLD_MM
    out = {"wet_hours": int(wet.sum()), "dry_hours": int((~wet).sum())}
    # wn50 = WeatherNext's median: the headline rain value; wn = its average.
    for p, col in (("yr", "yr_p"), ("wn", "wn_p"), ("wn50", "wn_p_p50")):
        if col not in d:
            continue
        dd = d[d[col].notna()]  # a missing forecast must not count as "no rain"
        wet_p = dd.obs_p > WET_THRESHOLD_MM
        f = dd[col] > WET_THRESHOLD_MM
        hits, misses, fa = int((f & wet_p).sum()), int((~f & wet_p).sum()), int((f & ~wet_p).sum())
        out[p] = {"pod": _r(hits / (hits + misses)) if hits + misses else None,
                  "far": _r(fa / (hits + fa)) if hits + fa else None,
                  "csi": _r(hits / (hits + misses + fa)) if hits + misses + fa else None,
                  "wet_mae": _r(dd.loc[wet_p, f"e_{p}"].abs().mean()) if wet_p.any() else None}
    return out


QUANTILES = (0.1, 0.5, 0.9)


def quantile_columns(p: str, var: str) -> list[str]:
    """p10/p50/p90 columns. Yr has no p50, so its main value stands in for it."""
    mid = f"{p}_{var}_p50" if p == "wn" else f"{p}_{var}"
    return [f"{p}_{var}_p10", mid, f"{p}_{var}_p90"]


def pinball(obs: pd.Series, preds: list[pd.Series]) -> float:
    """Mean quantile (pinball) loss over the 10th, 50th and 90th percentiles.

    Lower is better. It rewards ranges that are both honest and narrow.
    """
    y = obs.to_numpy(float)
    losses = []
    for q, f in zip(QUANTILES, preds):
        u = y - f.to_numpy(float)
        losses.append(np.maximum(q * u, (q - 1) * u))
    return float(np.mean(losses))


def interval_score(obs: pd.Series, lo: pd.Series, hi: pd.Series, alpha: float = 0.2) -> float:
    """Proper 80% Interval (Winkler) Score on (p10, p90) alone, without needing p50.

    Lower is better: width + (2/alpha) * shortfall outside [lo, hi]. Separates range
    sharpness and honesty cleanly from point-forecast MAE.
    """
    y = obs.to_numpy(float)
    l = lo.to_numpy(float)
    u = hi.to_numpy(float)
    penalty = 2.0 / alpha
    return float(np.mean((u - l) + penalty * np.maximum(l - y, 0.0) + penalty * np.maximum(y - u, 0.0)))


def coverage(df: pd.DataFrame, var: str, h: int) -> dict:
    """How well each provider's 10th-90th range describes the uncertainty.

    `inside`: share of observations inside the range (ideal ~80%), per provider.
    `q`: interval score, legacy pinball score, and mean p10-p90 width, on rows where
    BOTH providers have their ranges, so the two are compared on the same forecasts.
    """
    d = df[df.h == h]
    out = {}
    o = pd.to_numeric(d[f"obs_{var}"], errors="coerce")
    for p in ("yr", "wn"):
        lo, hi = d.get(f"{p}_{var}_p10"), d.get(f"{p}_{var}_p90")
        if lo is None or hi is None:
            continue
        m = lo.notna() & hi.notna() & o.notna()
        if m.sum():
            out[p] = {"inside": _r(((o[m] >= lo[m]) & (o[m] <= hi[m])).mean()), "n": int(m.sum())}
    cols = {p: quantile_columns(p, var) for p in ("yr", "wn")}
    if all(c in d for cs in cols.values() for c in cs):
        num = d[[c for cs in cols.values() for c in cs]].apply(pd.to_numeric, errors="coerce")
        m = o.notna() & num.notna().all(axis=1)
        if m.sum():
            q = {"n": int(m.sum())}
            for p, cs in cols.items():
                q[p] = {"interval_score": _r(interval_score(o[m], num.loc[m, cs[0]], num.loc[m, cs[2]])),
                        "pinball": _r(pinball(o[m], [num.loc[m, c] for c in cs])),
                        "width": _r((num.loc[m, cs[2]] - num.loc[m, cs[0]]).mean())}
            out["q"] = q
    return out


SNOW_MAX_C = 0.0  # observed 2 m temperature at or below: snow
RAIN_MIN_C = 2.0  # at or above: rain; between the two: mixed


def phase(obs_t: pd.Series) -> pd.Series:
    """Precipitation phase from the observed 2 m temperature at the hour.

    A proxy, not a present-weather sensor. Gauges catch less snow than falls in wind,
    so snow hours are shown apart rather than corrected. Missing temperature: "unknown".
    """
    t = pd.to_numeric(obs_t, errors="coerce")
    out = pd.Series("mixed", index=t.index)
    out[t <= SNOW_MAX_C] = "snow"
    out[t >= RAIN_MIN_C] = "rain"
    return out.where(t.notna(), "unknown")


def conditions(d: pd.DataFrame, var: str, elevation: dict) -> list[dict]:
    """Patterns to watch: how errors change with weather type and terrain."""
    groups = []
    o = d[f"obs_{var}"]
    if var == "t":
        groups += [("Below freezing", o < 0), ("0 to 15 °C", (o >= 0) & (o < 15)), ("15 °C and above", o >= 15)]
    elif var == "w":
        groups += [("Light (< 5 m/s)", o < 5), ("Moderate (5–10 m/s)", (o >= 5) & (o < 10)),
                   ("Strong (≥ 10 m/s)", o >= 10)]
    else:
        wet = o > WET_THRESHOLD_MM
        ph = phase(d["obs_t"]) if "obs_t" in d else pd.Series("unknown", index=d.index)
        groups += [("Dry hours", o <= WET_THRESHOLD_MM), ("Wet hours", wet),
                   ("Wet, rain (2 °C and above)", wet & (ph == "rain")),
                   ("Wet, mixed (0 to 2 °C)", wet & (ph == "mixed")),
                   ("Wet, snow (0 °C and below)", wet & (ph == "snow")),
                   ("Heavy (> 2 mm/h)", o > 2)]
    elev = d.station.map(elevation)
    groups += [("Lowland (< 200 m)", elev < 200), ("Hills (200–600 m)", (elev >= 200) & (elev < 600)),
               ("Mountain (≥ 600 m)", elev >= 600)]
    out = []
    for label, mask in groups:
        s = stats(d[mask.fillna(False)], with_ci=False, with_base=False)
        s["label"] = label
        out.append(s)
    return out


HOUR_BLOCKS = (("Night (00–06)", 0), ("Morning (06–12)", 6), ("Day (12–18)", 12), ("Evening (18–24)", 18))


def bias_by_hour(d: pd.DataFrame) -> list[dict]:
    """Which way do they miss: signed error (bias) in 4 blocks of 6 h, Oslo local time."""
    hour = pd.to_datetime(d.target, utc=True).dt.tz_convert("Europe/Oslo").dt.hour
    out = []
    for label, lo in HOUR_BLOCKS:
        s = stats(d[(hour >= lo) & (hour < lo + 6)], with_ci=False, with_base=False)
        out.append({"label": label, **{k: s[k] for k in
                    ("n", "days", "bias_yr", "bias_wn", "bias_wn50", "bias_wnh") if k in s}})
    return out


# Older per-variable dumps, all-time only, that the page no longer reads. Their content is in
# views.json per period (and there rain is scored with WeatherNext's median, as on the page).
RETIRED_FILES = ("trend.json", "stations.json", "calibration.json", "patterns.json", "rain.json",
                 "bias.json", "steadiness.json")


def build(scored: pd.DataFrame, out_dir: Path = SITE_DATA_DIR, stations=None,
          publish_values: bool = PUBLISH_FORECAST_VALUES, heights: dict | None = None,
          now: pd.Timestamp | None = None) -> dict:
    out_dir = Path(out_dir)
    (out_dir / "recent").mkdir(parents=True, exist_ok=True)
    stations_passed = stations is not None
    stations = stations or load_stations()
    all_stations = stations if stations_passed else load_all_stations()
    heights = load_heights() if heights is None else heights
    station_flags = flags(heights)
    offshore = {sid for sid, h in heights.get("stations", {}).items() if h.get("offshore")}
    elevation = {s["station_id"]: s.get("elevation_m") for s in all_stations}
    files = {}

    def dump(name, obj):
        (out_dir / name).write_text(
            json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
            encoding="utf-8")
        files[name] = True

    if scored.empty:
        scored = pd.DataFrame(columns=["target", "station", "h"])
    scored = scored.copy()
    scored["h"] = pd.to_numeric(scored["h"], errors="coerce")
    if "wn_t" in scored and heights.get("stations"):
        scored["wn_t_adj"] = adjusted_t(scored, heights)
    days = sorted(scored.target.astype(str).str[:10].unique())
    end_day = days[-1] if days else None
    start30 = (date.fromisoformat(end_day) - timedelta(days=29)).isoformat() if end_day else None
    periods = {"all": {"start": days[0] if days else None, "end": end_day},
               "last30": {"start": start30, "end": end_day}}
    last30 = [day for day in days if day >= start30] if start30 else []

    # Only the headline scores are exported per variable here; everything else on the page
    # comes per period from views.json (DECISIONS.md, 13 Nov 2026).
    board = {}
    for var in VARIABLES:
        hs = PRECIP_HORIZONS if var == "p" else HORIZONS
        board[var] = {}
        hit_lim = HIT_LIMITS.get(var)
        for h in hs:
            d = paired(scored[scored.h == h], var) if len(scored) else pd.DataFrame()
            if var == "p" and not d.empty and "e_wn50" in d:
                d = d[d.e_wn50.notna()]  # one shared cohort for the median headline and its mean alternative
            if d.empty:
                continue
            board[var][str(h)] = {"all": stats(d, median_ci=var == "p", hit_limit=hit_lim, is_rain=var == "p"),
                                  "last30": stats(d[d.day.isin(last30)], median_ci=var == "p",
                                                  hit_limit=hit_lim, is_rain=var == "p")}

    dump("leaderboard.json", board)
    for name in RETIRED_FILES:  # don't leave stale copies next to the live files
        (out_dir / name).unlink(missing_ok=True)

    from .views import build_views
    dump("views.json", build_views(scored, periods, elevation, offshore) if days else {})

    from .monthly import build_summary
    dump("summary.json", build_summary(scored, now))

    # WeatherNext values are published only for targets at least PUBLISH_MIN_AGE_H ago (CC BY
    # 4.0 historic data); scored days are always older, but the rule is enforced here anyway.
    now_ts = pd.Timestamp.now(tz="UTC") if now is None else pd.Timestamp(now)
    now_ts = now_ts.tz_localize("UTC") if now_ts.tzinfo is None else now_ts
    cutoff = now_ts - pd.Timedelta(PUBLISH_MIN_AGE_H, unit="h")

    from .replay import build_replays
    (out_dir / "events").mkdir(exist_ok=True)
    index, replays = build_replays(scored, publish_values, now_ts, offshore)
    dump("events.json", index)
    for eid, r in replays.items():
        (out_dir / "events" / f"{eid}.json").write_text(
            json.dumps(r, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")

    # Recent hourly series at the 24 h horizon for the "predicted vs actual" chart.
    start7 = (date.fromisoformat(end_day) - timedelta(days=6)).isoformat() if end_day else ""
    recent = scored[(scored.h == 24) & (scored.target.astype(str).str[:10] >= start7)]
    for sid, g in recent.groupby("station"):
        g = g.sort_values("target")
        old_enough = pd.to_datetime(g.target, utc=True) <= cutoff
        series = {"time": g.target.tolist()}
        for var in ("t", "w", "p"):
            series[f"obs_{var}"] = [_r(x, 2) if pd.notna(x) else None for x in g[f"obs_{var}"]]
            series[f"yr_{var}"] = [_r(x, 2) if pd.notna(x) else None for x in g[f"yr_{var}"]]
            if publish_values:
                series[f"wn_{var}"] = [_r(x, 2) if pd.notna(x) and ok else None
                                       for x, ok in zip(g[f"wn_{var}"], old_enough)]
        if publish_values:
            series["wn_p_p50"] = [_r(x, 2) if pd.notna(x) and ok else None
                                   for x, ok in zip(g.get("wn_p_p50", pd.Series(np.nan, index=g.index)), old_enough)]
        (out_dir / "recent" / f"{sid}.json").write_text(
            json.dumps(series, allow_nan=False, separators=(",", ":")), encoding="utf-8")

    # Latest hour with any measurement per station, so the page can flag stations that stopped reporting.
    obs_cols = [c for c in ("obs_t", "obs_w", "obs_p") if c in scored]
    measured = scored.dropna(subset=obs_cols, how="all") if obs_cols else scored.iloc[0:0]
    last_obs = measured.groupby("station").target.max().astype(str).to_dict() if len(measured) else {}

    def station_entry(s: dict) -> dict:
        sid = s["station_id"]
        raw_name = s.get("name") or s.get("station_name")
        is_off = heights.get("stations", {}).get(sid, {}).get("offshore")
        return {
            "id": sid, "name": display_name(raw_name), "label": friendly_label(sid, raw_name),
            "lat": s["latitude"], "lon": s["longitude"], "elev": s.get("elevation_m"),
            "offshore": is_off, "county": display_name(s.get("county")),
            "region": station_region(s.get("county"), is_off),
            "kind": station_kind(sid, raw_name, is_off),
            "last_obs": last_obs.get(sid),
            **({"flag": station_flags[sid]} if sid in station_flags else {}),
        }

    retired = [station_entry(s) for s in all_stations if not s.get("active", 1)]
    meta = {
        "generated_at": pd.Timestamp.now(tz="UTC").strftime("%Y-%m-%dT%H:%M:%SZ"),
        "first_day": days[0] if days else None, "last_day": days[-1] if days else None,
        "days": len(days), "rows": int(len(scored)),
        "periods": periods, "view_metrics": {"t": "mean", "w": "mean", "p": "median"},
        "hit_limits": HIT_LIMITS,
        "horizons": HORIZONS, "precip_horizons": PRECIP_HORIZONS,
        "variables": VARIABLES, "providers": PROVIDERS,
        "publish_forecast_values": publish_values, "min_days_for_verdict": MIN_DAYS_FOR_VERDICT,
        "attribution": ATTRIBUTION,
        "wn_value_attribution": WN_VALUE_ATTRIBUTION,  # shown next to every chart with WeatherNext values
        "stations": [station_entry(s) for s in stations],
        "retired_stations": retired,
    }
    dump("meta.json", meta)
    return files
