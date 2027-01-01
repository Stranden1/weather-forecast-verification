"""Turn pending snapshots + observations into permanent scored rows.

Pairing rule ("what you could see at the same moment"): for each station,
target hour and horizon H, use the collection run whose lead (target minus
fetch time) is closest to H, within the tolerance. Yr and WeatherNext therefore
come from the SAME fetch and have identical leads. Runs holding both providers
are preferred; ties go to the later run. Forecast errors never influence which
run is chosen.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

from .config import (FINALIZE_DELAY_HOURS, FINALIZE_MAX_AGE_DAYS, MIN_OBSERVATION_COVERAGE,
                     HORIZON_TOLERANCE, HORIZONS, OBS_KEEP_DAYS, SCORED_DIR,
                     PRECIP_HORIZONS, VALUE_COLUMNS, load_stations)

YR_COLS = ["t", "t_p10", "t_p90", "w", "w_p10", "w_p90", "p", "p_min", "p_max", "p_prob"]
WN_COLS = ["t", "t_p10", "t_p50", "t_p90", "w", "w_p10", "w_p50", "w_p90", "p", "p_p50", "p_p90"]
# ECMWF IFS HRES and AIFS Single (Open-Meteo). They ride along with the row Yr and
# WeatherNext already select (same fetch), so the pairing rules are unchanged.
EXTRA_PROVIDERS = ("ifs", "aifs")
EXTRA_COLS = ["t", "w", "p"]
SCORED_COLUMNS = (["target", "station", "h", "lead_h", "fetched_at", "yr_issued", "wn_issued",
                   "obs_t", "obs_w", "obs_p", "base_t", "base_w", "base_p"]
                  + [f"yr_{c}" for c in YR_COLS] + [f"wn_{c}" for c in WN_COLS] + ["wn_sampling"]
                  + [f"{p}_{c}" for p in EXTRA_PROVIDERS for c in ["issued"] + EXTRA_COLS])
# Observations needed before a day to give every horizon its naive baseline.
BASELINE_LOOKBACK_DAYS = 11


# Minimum per-variable station-hour shares required before early finalization on the
# full network (now < deadline). Prevents a lagged/failed Frost PRECIP or wind request
# from sealing a day at end+6h with 0% rain or wind while temperature alone exceeds 80%.
MIN_VAR_COVERAGE_STATIONS = 20
MIN_VAR_COVERAGE = {"t": 0.75, "w": 0.60, "p": 0.40}


def baseline_offset_hours(lead_h) -> np.ndarray:
    """Naive "same as before": the observation at the same time of day on the
    latest day already observed at fetch time, i.e. target - 24*ceil(lead/24) h.

    Uses the actual lead, not the nominal horizon, so the naive value is never
    measured after the forecast was fetched (e.g. lead 26.5 h for "1 day" -> 48 h back).
    """
    return 24 * np.ceil(np.asarray(lead_h, dtype=float) / 24)


def obs_window(obs: pd.DataFrame, day: date) -> pd.DataFrame:
    """Observations for `day` plus the lookback its baselines need."""
    t = obs["time"].astype(str)
    lo = (day - timedelta(days=BASELINE_LOOKBACK_DAYS)).isoformat()
    return obs[(t >= lo) & (t < (day + timedelta(days=1)).isoformat())]


def add_baseline(scored: pd.DataFrame, obs: pd.DataFrame) -> pd.DataFrame:
    back = (pd.to_datetime(scored.target, utc=True)
            - pd.to_timedelta(baseline_offset_hours(scored.lead_h), unit="h"))
    scored = scored.assign(base_key=back.dt.strftime("%Y-%m-%dT%H:%M:%SZ"))
    o = obs.rename(columns={"time": "base_key", "t": "base_t", "w": "base_w", "p": "base_p"})
    o = o.drop_duplicates(["station", "base_key"], keep="last")
    scored = scored.drop(columns=["base_t", "base_w", "base_p"], errors="ignore").merge(
        o[["station", "base_key", "base_t", "base_w", "base_p"]], on=["station", "base_key"],
        how="left").drop(columns="base_key")
    # Rain is only scored on the short horizons; keep the baseline consistent with that.
    scored.loc[~scored.h.isin(PRECIP_HORIZONS), "base_p"] = np.nan
    return scored


def _provider(pending: pd.DataFrame, name: str, cols: list[str]) -> pd.DataFrame:
    df = pending[pending.provider == name]
    meta = ["issued_at"] + (["sampling"] if name == "wn" else [])
    keep = ["station", "target", "fetched_at", "lead_h"] + meta + cols
    df = df[keep].rename(columns={c: f"{name}_{c}" for c in cols + meta})
    return df.drop_duplicates(["station", "target", "fetched_at"])


def score_targets(pending: pd.DataFrame, obs: pd.DataFrame) -> pd.DataFrame:
    """Score every pending target that has an observation. Pure function.

    `obs` may include earlier days (see obs_window); they only feed the baseline.
    """
    if pending.empty:
        return pd.DataFrame(columns=SCORED_COLUMNS)
    from .config import PENDING_COLUMNS
    pending = pending.reindex(columns=PENDING_COLUMNS)
    for c in VALUE_COLUMNS + ["lead_h"]:
        pending[c] = pd.to_numeric(pending[c], errors="coerce")
    yr = _provider(pending, "yr", YR_COLS)
    wn = _provider(pending, "wn", WN_COLS)
    both = yr.merge(wn, on=["station", "target", "fetched_at"], how="outer", suffixes=("", "_wn"))
    both["lead_h"] = both["lead_h"].fillna(both.pop("lead_h_wn"))
    both["has_both"] = both["yr_t"].notna() & both["wn_t"].notna()
    both = both.rename(columns={"yr_issued_at": "yr_issued", "wn_issued_at": "wn_issued"})
    for name in EXTRA_PROVIDERS:
        extra = _provider(pending, name, EXTRA_COLS).drop(columns="lead_h")
        both = both.merge(extra.rename(columns={f"{name}_issued_at": f"{name}_issued"}),
                          on=["station", "target", "fetched_at"], how="left")

    picks = []
    for h in HORIZONS:
        c = both[(both.lead_h - h).abs() <= HORIZON_TOLERANCE].copy()
        if c.empty:
            continue
        c["h"] = h
        c["dist"] = (c.lead_h - h).abs()
        c["has_full"] = c["has_both"] & c["yr_w"].notna() & c["wn_w"].notna()
        if h in PRECIP_HORIZONS:
            c["has_full"] = c["has_full"] & c["yr_p"].notna() & c["wn_p"].notna()
        c = c.sort_values(["station", "target", "has_full", "has_both", "dist", "fetched_at"],
                          ascending=[True, True, False, False, True, False])
        c = c.drop_duplicates(["station", "target"], keep="first")
        if h not in PRECIP_HORIZONS:
            for col in [f"yr_{x}" for x in YR_COLS if x.startswith("p")] + \
                       [f"wn_{x}" for x in WN_COLS if x.startswith("p")] + \
                       [f"{n}_p" for n in EXTRA_PROVIDERS]:
                c[col] = pd.NA
        picks.append(c)
    if not picks:
        return pd.DataFrame(columns=SCORED_COLUMNS)
    scored = pd.concat(picks, ignore_index=True)

    o = obs.rename(columns={"time": "target", "t": "obs_t", "w": "obs_w", "p": "obs_p"})
    o = o.drop_duplicates(["station", "target"], keep="last")
    scored = scored.merge(o[["station", "target", "obs_t", "obs_w", "obs_p"]],
                          on=["station", "target"], how="inner")
    scored = scored[scored[["obs_t", "obs_w", "obs_p"]].notna().any(axis=1)]
    scored = add_baseline(scored, obs)
    return scored.reindex(columns=SCORED_COLUMNS).sort_values(["target", "station", "h"]) \
                 .reset_index(drop=True)


def days_ready(now: datetime, first_fetch: str | None, done: list[str]) -> list[date]:
    """Complete UTC days after the first collection that are not yet scored."""
    if not first_fetch:
        return []
    start = datetime.fromisoformat(first_fetch.replace("Z", "+00:00")).date()
    last = (now - timedelta(hours=24 + FINALIZE_DELAY_HOURS)).date()
    out, d = [], start
    while d <= last:
        if d.isoformat() not in done:
            out.append(d)
        d += timedelta(days=1)
    return out


def day_slice(df: pd.DataFrame, column: str, day: date) -> pd.Series:
    return df[column].astype(str).str.startswith(day.isoformat())


def observation_coverage(obs: pd.DataFrame, day: date, station_ids: list[str]) -> dict:
    """Fraction of configured station × UTC-hour slots with finite Frost values.

    The denominator never shrinks when a collector fails. Duplicate observations,
    unrelated stations, sub-hourly measurements and baseline hours cannot inflate it.
    Per-variable station-hour counts (`var_hours`) allow finalize() to wait when a
    separate Frost request (e.g. hourly precipitation) is lagging.
    """
    stations = set(station_ids)
    expected = 24 * len(stations)
    t = pd.to_datetime(obs.time, utc=True, errors="coerce")
    start = pd.Timestamp(day, tz="UTC")
    end = pd.Timestamp(day + timedelta(days=1), tz="UTC")
    vals = obs[["t", "w", "p"]].apply(pd.to_numeric, errors="coerce").astype(float)
    finite_cols = np.isfinite(vals)
    base_mask = obs.station.isin(stations) & (t >= start) & (t < end)
    base_mask &= t.eq(t.dt.floor("h"))
    any_mask = base_mask & finite_cols.any(axis=1)
    observed = len(obs.loc[any_mask, ["station"]].assign(time=t[any_mask]).drop_duplicates())
    var_hours = {}
    for col in ("t", "w", "p"):
        cmask = base_mask & finite_cols[col]
        var_hours[col] = len(obs.loc[cmask, ["station"]].assign(time=t[cmask]).drop_duplicates())
    return {"coverage": observed / expected if expected else 0.0,
            "observed_station_hours": observed, "expected_station_hours": expected,
            "var_hours": var_hours}


def _missing_variable_coverage(coverage: dict, min_var_coverage: dict[str, float]) -> list[str]:
    expected = coverage.get("expected_station_hours", 0)
    var_hours = coverage.get("var_hours") or {}
    if not expected or not min_var_coverage:
        return []
    return [col for col, floor in min_var_coverage.items()
            if var_hours.get(col, 0) / expected < floor]


def day_metadata_path(path: Path) -> Path:
    return path.with_name(path.name.replace(".csv.gz", ".meta.json"))


def stored_day_record(path: Path) -> dict:
    """Recover exact preparation metadata even if state publication was interrupted."""
    from .store import read_scored
    read_scored(path)  # fail closed on wrong key, corrupt CSV or gzip
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    sidecar = day_metadata_path(path)
    if sidecar.exists():
        record = json.loads(sidecar.read_text(encoding="utf-8"))
        if record.get("sha256") != digest:
            raise RuntimeError(f"Scored day metadata mismatch: {path.name}")
        return record
    # Legacy immutable days predate coverage metadata; do not invent historical coverage.
    return {"coverage": None, "late_finalized": None, "legacy": True, "sha256": digest}


def frost_fetch_failed(meta: dict) -> bool:
    """True when the latest collect got errors or no rows from Frost (the answer key)."""
    runs = meta.get("runs") or []
    frost = (runs[-1].get("sources") or {}).get("frost") if runs else None
    return bool(frost) and bool(frost.get("errors") or not frost.get("rows"))


def finalize(state, now: datetime | None = None, root: Path = SCORED_DIR,
             stations: list[dict] | None = None,
             min_var_coverage: dict[str, float] | None = None) -> list[str]:
    """Prepare eligible encrypted days, keeping ALL pending rows until origin confirms.

    A day becomes eligible at end + 6h and waits for 80% coverage (plus per-variable
    floors on the full network) until end + 72h. It also waits, up to the same deadline,
    while the latest Frost fetch failed: day files are immutable, so readings that arrive
    after an outage could never be added. Only confirm_finalized, called after
    remote blob verification, may prune rows.
    """
    from .store import scored_path, write_scored
    now = now or datetime.now(timezone.utc)
    meta = state.meta()
    pending, obs = state.pending(), state.obs()
    station_ids = [s["station_id"] for s in (load_stations() if stations is None else stations)]
    if not station_ids:
        raise ValueError("Cannot finalize without an expected station network")
    if min_var_coverage is None:
        min_var_coverage = MIN_VAR_COVERAGE if len(station_ids) >= MIN_VAR_COVERAGE_STATIONS else {}
    records = meta.setdefault("days", {})
    frost_failed = frost_fetch_failed(meta)
    prepared = []
    for day in days_ready(now, meta.get("first_fetch"), meta["finalized_days"]):
        key = day.isoformat()
        path = scored_path(day, root)
        if path.exists():
            records[key] = {**stored_day_record(path), "status": "prepared"}
            prepared.append(key)
            continue
        coverage = observation_coverage(obs, day, station_ids)
        deadline = datetime.combine(day + timedelta(days=1 + FINALIZE_MAX_AGE_DAYS),
                                    datetime.min.time(), tzinfo=timezone.utc)
        missing_vars = _missing_variable_coverage(coverage, min_var_coverage)
        late = coverage["coverage"] < MIN_OBSERVATION_COVERAGE or bool(missing_vars) or frost_failed
        record = {**coverage, "late_finalized": late and now >= deadline,
                  "expected_stations": station_ids}
        if missing_vars:
            record["missing_variables"] = missing_vars
        if frost_failed:
            record["frost_failed"] = True
        if late and now < deadline:
            records[key] = {**record, "status": "waiting"}
            continue
        p = pending[day_slice(pending, "target", day)]
        o = obs_window(obs, day)
        record["prepared_at"] = now.isoformat()
        write_scored(day, score_targets(p, o), root, metadata=record)
        record = stored_day_record(path)
        records[key] = {**record, "status": "prepared"}
        prepared.append(key)
    state.save_meta(meta)
    return prepared


def confirm_finalized(state, confirmed: dict[str, dict], now: datetime | None = None) -> None:
    """Prune only exact days verified in origin by cloud.persistence; never by age."""
    now = now or datetime.now(timezone.utc)
    meta = state.meta()
    pending, obs = state.pending(), state.obs()
    pending = pending[~pending.target.astype(str).str[:10].isin(confirmed)]
    for day, record in confirmed.items():
        date.fromisoformat(day)
        meta.setdefault("days", {})[day] = {**record, "status": "finalized"}
    meta["finalized_days"] = sorted(set(meta["finalized_days"]) | set(confirmed))
    cutoff = (now - timedelta(days=OBS_KEEP_DAYS)).strftime("%Y-%m-%d")
    # If recovery is delayed, keep the baseline for every still-pending past day.
    if not pending.empty:
        oldest = date.fromisoformat(pending.target.astype(str).str[:10].min())
        cutoff = min(cutoff, (oldest - timedelta(days=BASELINE_LOOKBACK_DAYS)).isoformat())
    state.replace_pending(pending)
    state.replace_obs(obs[obs.time.astype(str) >= cutoff])
    state.save_meta(meta)
