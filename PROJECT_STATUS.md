# Project status

_Updated 2026-12-14. Current state only; history is in CHANGELOG.md._

## Summary

The cloud pipeline is the only live collection system, comparing **Yr (MET Norway)** and **Google WeatherNext 3** against **MET Frost** observations across **48 active Norwegian stations** (plus ECMWF IFS/AIFS via Open-Meteo for reference). Encrypted `history/` is the sole retained scoring record (the PC collector and its SQLite database were retired/lost on 11 Oct). Protect `history/` and `WX_STATE_KEY` independently.

The pipeline runs unattended on GitHub Actions every ~2.5 hours (30-min external timer + hourly fallback, 145-min complete-run gate) and publishes a bilingual Norwegian/English scorecard at `https://stranden1.github.io/weather-forecast-verification/`. Twice-daily full Yr responses are archived separately in the encrypted private repo `Stranden1/yr-archive` with 0 archive errors.

## Current data and health (checked 12–13 Dec 2026)

- **Coverage:** Live cloud history holds **99 scored days** (5 Sep – 12 Dec 2026, **778,618 rows**) with no gaps.
- **Pipeline reliability:** All four sources (`yr`, `wn`, `ecmwf`, `frost`) and `yr_archive` are healthy; `health.json.failing` is empty. **Stage 1** (publish-before-export, `allow_nan=False`, scoped CI secrets, per-variable coverage floors, `has_full` pairing, Frost QC revocation/conflicts/retries, 2-RPC WeatherNext `needed_max`, bounded partial retries, no-op `main` push skip, expanded CI) is live (`08da34e`).
- **Stations:** **48 active** stations (`config/stations.json`). **Ormen Lange (`SN76933`)** retired 8 Dec; **Ytterøyane Fyr (`SN57770`)** recovered 23 Nov and remains active; **Wisting (`SN20925`)** retired 12 Oct.
- **Headline findings (99 days, 4-day block bootstrap):**
  - **6 h:** Yr leads temperature (`0.98` vs `1.08 °C`), wind (`1.51` vs `1.58 m/s`), and rain (Yr median run age `0.6 h` vs Google `7.3 h`; 6 h rain "always dry" `mae_zero` is `0.115` mm/h, tying Yr).
  - **1–7 days temperature:** WeatherNext 3 leads from 1 to 7 days (`1.12` vs `1.17 °C` at 1 d all-time; hit rate within ±1 °C: Google `63.1%` vs Yr `61.7%`; Blend `66.5%`).
  - **Blend & Disagreement (24 h):** 50/50 blend cuts error ~11% on temp (`0.99 °C`) and ~9% on wind (`1.47 m/s`, `74.8%` within ±2 m/s). When Yr and Google disagree by `≥ 2.5 °C` (10.9% of hours), single-model MAE triples (`2.42 / 2.63 °C`), truth lands between them **65.7%** of the time, and the blend cuts MAE to `1.78 °C`.
- **Stage 2 exports (13 Dec):** Upgraded `bootstrap_gain` to 4-day circular blocks + dynamic `min(Yr, WN)`, added Part D hit rates, run ages, `mae_zero`, pure 80% Interval Score, `disagreement` / `synoptic` / `by_age` views, friendly station labels/regions/retired metadata, and vectorized `heights.adjusted_t()`.

## Next and operations

- **December review.** Stages 1–3 are live (Stage 3 since 14 Dec). Rules for a January–March 2027 winter test are approved in `DECISIONS.md`; `cloud/winter_test.py` evaluates it in early April. Stage 4 covers scoring docs, social previews, the private blend and the post-winter comparison.
- **Scheduled reviews:** The winter calm-night rerun is done (`docs/findings/FINDINGS_WINTER_INVERSION_2026-12-30.md`); the height-adjusted line stays, with a note at three stations (`DECISIONS.md`, 30 Dec); repeat in February and March; rerun four-product ECMWF comparison in February with winter data (and address offshore elevation basis).
- **Operations:** Independent recovery of `history/` with the owner's separate `WX_STATE_KEY` copy passed on 2026-12-30 (116 days). External timer token (`cron-job.org` job 8590224) expires **26 Oct 2027**.

`NEXT_STEPS.md` holds open work; `WORK_STATUS.md` holds the latest checkpoint.
