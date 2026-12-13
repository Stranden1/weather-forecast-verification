# Work status

## Stage 2 statistical upgrades and additive exports — 2026-12-13

**Done**
- Upgraded `summarize.bootstrap_gain()` to circular 4-day block resampling (`BLOCK_DAYS = 4`) with dynamic per-resample `min(a_yr, a_wn)` comparator (verified before/after across all 99 days / 778,618 rows).
- Added Part D hit rates (`hit_yr`, `hit_wn`, `hit_avg` at `±1 °C` / `±2 m/s`), median model run ages (`age_yr_h`, `age_wn_h`), and rain `mae_zero` ("always dry") to `leaderboard.json`.
- Added pure 80% Interval (Winkler) Score on `(p10, p90)` to `views.json → calibration` alongside `pinball`.
- Added `disagreement` (24 h `|Yr − WN|` bins `<1`, `1–2.5`, `≥2.5` with MAE and bracketing rate), `synoptic` (`00/06/12/18 UTC` cohort), and `by_age` (equal-age curve) to `views.json`.
- Added `hit_limits`, `retired_stations`, and friendly `label`/`region`/`kind` station metadata to `meta.json`.
- Vectorized `heights.adjusted_t()` and removed NumPy `generic` timedelta deprecation warnings in `score.py`, `summarize.py`, and `replay.py`.
- Added `cloud/tests/test_stage2_exports.py`; all cloud tests, `private_forecast/tests`, `node --check site/app.js`, and a full 99-day real-history `allow_nan=False` export smoke test pass.

**Remaining:** Stage 3 (two-mode bilingual editorial webpage redesign consuming all Stage 2 exports) and Stage 4 (rewrite root `SCORING.md`, social preview, private-viewer blend line, post-winter 4-model panel).
