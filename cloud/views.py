"""Period-scoped page views, calculated from immutable history without changing scoring."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .config import HORIZONS, PRECIP_HORIZONS, VARIABLES, WET_THRESHOLD_MM
from .summarize import (DISAGREEMENT_EDGES, _r, bias_by_hour, conditions, coverage,
                        events, paired)

SYNOPTIC_HOURS = frozenset({0, 6, 12, 18})
AGE_BINS = (6, 12, 18, 24, 36, 48, 72, 120, 168)
AGE_HALF_WIDTH = 3.0


def primary_pairs(scored: pd.DataFrame, var: str) -> pd.DataFrame:
    """Shared point-error cohort; rain uses the median with no mean fallback."""
    d = paired(scored, var)
    if var == "p":
        if "e_wn50" not in d:
            return d.iloc[0:0]
        d = d[d.e_wn50.notna()].copy()
        d["e_wn"] = d.e_wn50
    return d


def disagreement(d: pd.DataFrame, var: str) -> list[dict]:
    """Retrospective error and bracketing rate binned by |Yr - WeatherNext|."""
    edges = DISAGREEMENT_EDGES.get(var)
    if not edges or d.empty or "e_avg" not in d:
        return []
    lo_e, hi_e = edges
    gap = (d[f"yr_{var}"] - d[f"wn_{var}"]).abs()
    lo_f = np.minimum(d[f"yr_{var}"], d[f"wn_{var}"])
    hi_f = np.maximum(d[f"yr_{var}"], d[f"wn_{var}"])
    bracket = (d[f"obs_{var}"] >= lo_f) & (d[f"obs_{var}"] <= hi_f)
    total = len(d)
    bins = [
        (f"< {lo_e:g}", 0.0, lo_e, gap < lo_e),
        (f"{lo_e:g}–{hi_e:g}", lo_e, hi_e, (gap >= lo_e) & (gap < hi_e)),
        (f"≥ {hi_e:g}", hi_e, None, gap >= hi_e),
    ]
    out = []
    for label, lo, hi, mask in bins:
        sub = d[mask]
        if sub.empty:
            continue
        out.append({
            "label": label, "lo": lo, "hi": hi,
            "n": int(len(sub)), "days": int(sub.day.nunique()),
            "share": _r(len(sub) / total),
            "mae_yr": _r(sub["e_yr"].abs().mean()),
            "mae_wn": _r(sub["e_wn"].abs().mean()),
            "mae_avg": _r(sub["e_avg"].abs().mean()),
            "bracket": _r(bracket[mask].mean()),
        })
    return out


def by_age(scope: pd.DataFrame, var: str) -> list[dict]:
    """Equal-age MAE per provider in fixed bins of hours since each model run was issued."""
    if scope.empty or "yr_issued" not in scope or "wn_issued" not in scope:
        return []
    d = primary_pairs(scope, var)
    if d.empty:
        return []
    target_ts = pd.to_datetime(d["target"], utc=True, errors="coerce")
    yr_age = (target_ts - pd.to_datetime(d["yr_issued"], utc=True, errors="coerce")).dt.total_seconds() / 3600.0
    wn_age = (target_ts - pd.to_datetime(d["wn_issued"], utc=True, errors="coerce")).dt.total_seconds() / 3600.0
    out = []
    for center in AGE_BINS:
        lo, hi = center - AGE_HALF_WIDTH, center + AGE_HALF_WIDTH
        my = yr_age.notna() & (yr_age >= lo) & (yr_age <= hi)
        mw = wn_age.notna() & (wn_age >= lo) & (wn_age <= hi)
        if not (my.any() or mw.any()):
            continue
        row = {"age_h": center}
        if my.any():
            row["yr"] = _r(d.loc[my, "e_yr"].abs().mean())
            row["n_yr"] = int(my.sum())
        if mw.any():
            row["wn"] = _r(d.loc[mw, "e_wn"].abs().mean())
            row["n_wn"] = int(mw.sum())
            if "e_wnh" in d and d.loc[mw, "e_wnh"].notna().any():
                row["wnh"] = _r(d.loc[mw, "e_wnh"].abs().mean())
        out.append(row)
    return out


def practical(d: pd.DataFrame, var: str, offshore: set[str]) -> dict:
    """Descriptive detection counts on the same hours for both services; no winner test."""
    def threshold(values):
        if var == "t":
            return values < 0
        if var == "w":
            return values >= 10
        return values > WET_THRESHOLD_MM

    out = {}
    for group, mask in (("all", pd.Series(True, index=d.index)),
                        ("land", ~d.station.isin(offshore)), ("offshore", d.station.isin(offshore))):
        g = d[mask]
        observed = threshold(g[f"obs_{var}"])
        result = {"n": len(g), "days": int(g.day.nunique()), "stations": int(g.station.nunique()),
                  "events": int(observed.sum()), "event_days": int(g.loc[observed, "day"].nunique())}
        # Temperature also scores our height-adjusted WeatherNext line, when the rows have it.
        # Offshore has no adjustment (it would repeat WeatherNext), so it gets no such entry.
        adjusted = var == "t" and "wn_t_adj" in g and group != "offshore"
        providers = ("yr", "wn", "wnh") if adjusted else ("yr", "wn")
        for p in providers:
            col = {"wnh": "wn_t_adj"}.get(p, "wn_p_p50" if p == "wn" and var == "p" else f"{p}_{var}")
            forecast = threshold(g[col])
            hits, misses, false = int((forecast & observed).sum()), int((~forecast & observed).sum()), int((forecast & ~observed).sum())
            result[p] = {"hits": hits, "misses": misses, "false_alarms": false,
                         "pod": _r(hits / (hits + misses)) if hits + misses else None,
                         "far": _r(false / (hits + false)) if hits + false else None,
                         "event_mae": _r(g.loc[observed, f"e_{p}"].abs().mean()) if observed.any() else None}
        out[group] = result
    return out


def build_views(scored: pd.DataFrame, periods: dict, elevation: dict, offshore: set[str] = frozenset()) -> dict:
    from .replay import steadiness
    views = {}
    for period, dates in periods.items():
        scope = scored[scored.target.astype(str).str[:10].between(dates["start"], dates["end"])]
        view = {name: {} for name in ("stations", "trend", "patterns", "bias", "calibration",
                                      "rain", "steadiness", "practical", "disagreement", "synoptic", "by_age")}
        for var in VARIABLES:
            for name in ("stations", "trend", "patterns", "bias", "calibration", "practical", "synoptic"):
                view[name][var] = {}
            if var in ("t", "w"):
                view["by_age"][var] = by_age(scope, var)
            for h in PRECIP_HORIZONS if var == "p" else HORIZONS:
                raw = scope[scope.h == h]
                d = primary_pairs(raw, var)
                if d.empty:
                    continue
                key = str(h)
                agg = dict(n=("e_yr", "size"), days=("day", "nunique"),
                           yr=("e_yr", lambda s: s.abs().mean()), wn=("e_wn", lambda s: s.abs().mean()))
                if "e_wnh" in d:
                    agg["wnh"] = ("e_wnh", lambda s: s.abs().mean())
                st = d.groupby("station").agg(**agg)
                view["stations"][var][key] = {
                    sid: {"n": int(r.n), "days": int(r.days), "yr": _r(r.yr), "wn": _r(r.wn),
                          **({"wnh": _r(r.wnh)} if "wnh" in agg else {})} for sid, r in st.iterrows()}
                t = d.groupby("day").agg(n=("e_yr", "size"), yr=("e_yr", lambda s: s.abs().mean()),
                                         wn=("e_wn", lambda s: s.abs().mean()))
                view["trend"][var][key] = [{"day": day, "n": int(r.n), "yr": _r(r.yr), "wn": _r(r.wn)}
                                           for day, r in t.iterrows()]
                view["patterns"][var][key] = conditions(d, var, elevation)
                view["bias"][var][key] = bias_by_hour(d)
                view["practical"][var][key] = practical(d, var, offshore)
                if var in ("t", "w"):
                    # Synoptic-hours cohort (00/06/12/18 UTC) for apples-to-apples 48h -> 72h comparison.
                    hours = pd.to_datetime(d["target"], utc=True, errors="coerce").dt.hour
                    ds = d[hours.isin(SYNOPTIC_HOURS)]
                    if not ds.empty:
                        syn = {"n": int(len(ds)), "days": int(ds.day.nunique()),
                               "mae_yr": _r(ds["e_yr"].abs().mean()),
                               "mae_wn": _r(ds["e_wn"].abs().mean()),
                               "diff": _r(ds["e_wn"].abs().mean() - ds["e_yr"].abs().mean())}
                        if "e_wnh" in ds and ds["e_wnh"].notna().any():
                            syn["mae_wnh"] = _r(ds["e_wnh"].abs().mean())
                        view["synoptic"][var][key] = syn
                    if h == 24:
                        view["disagreement"][var] = disagreement(d, var)
                    # Inside-range rates, scores and widths all use the same provider cohort.
                    cols = [f"obs_{var}", f"yr_{var}", f"yr_{var}_p10", f"yr_{var}_p90",
                            f"wn_{var}_p10", f"wn_{var}_p50", f"wn_{var}_p90"]
                    common = raw.reindex(columns=list(dict.fromkeys([*raw.columns, *cols]))).dropna(subset=cols)
                    view["calibration"][var][key] = coverage(common, var, h)
                else:
                    view["rain"][key] = events(d.assign(e_wn=d.wn_p - d.obs_p))
            revisions = scope
            if var == "p":
                revisions = scope.assign(wn_p=scope.get("wn_p_p50"))
            view["steadiness"][var] = steadiness(revisions, var)
        views[period] = view
    return views
