# Project status

_Updated 2026-12-08. Current state only; history is in CHANGELOG.md._

## Summary

The cloud pipeline is the only live collection system, comparing **Yr (MET Norway)** and **Google WeatherNext 3** against **MET Frost** observations across **48 active Norwegian stations** (plus ECMWF IFS/AIFS via Open-Meteo for reference). Encrypted `history/` is the sole retained scoring record (the PC collector and its SQLite database were retired/lost on 11 Oct). Protect `history/` and `WX_STATE_KEY` independently.

The pipeline runs unattended on GitHub Actions every ~2.5 hours (30-min external timer + hourly fallback, 145-min complete-run gate) and publishes a bilingual Norwegian/English scorecard at `https://stranden1.github.io/weather-forecast-verification/`. Twice-daily full Yr responses are archived separately in the encrypted private repo `Stranden1/yr-archive` with 0 archive errors.

## Current data and health (checked 8 Dec 2026)

- **Coverage:** `history/` holds **93 scored days** (5 Sep – 6 Dec 2026, **724,514 rows**, **81 paired 1-day-ahead days**) with no gaps.
- **Pipeline reliability:** All four sources (`yr`, `wn`, `ecmwf`, `frost`) and `yr_archive` report 0 errors; `health.json.failing` is empty. After the 29 Nov Pages deploy retry fix (`74db5af`), only 2 of ~488 collect runs failed (down from ~20/week).
- **Stations:** **48 active** stations (`config/stations.json`). **Ormen Lange (`SN76933`)** was retired on 8 Dec (`active: 0`) after 51 straight days without valid observations since 16 Oct (its past rows stay in scores). **Ytterøyane Fyr (`SN57770`)** recovered on 23 Nov after a 21-day gap and remains active. **Wisting (`SN20925`)** was retired on 12 Oct.
- **Current headline findings (all-time vs last 30 days, 4-day block bootstrap):**
  - **6 h:** Yr leads temperature (`0.97` vs `1.07 °C`), wind (`1.49` vs `1.57 m/s`), and rain.
  - **1–7 days temperature:** WeatherNext 3 now leads from 1 to 7 days (`1.09` vs `1.14 °C` at 1 d all-time; `1.31` vs `1.43 °C` over the last 30 winter days, where Yr's warm bias rose to `+0.79 °C` vs WeatherNext `−0.26 °C`).
  - **2 days:** WeatherNext 3 leads all three variables all-time (temperature, wind, rain); 1-day wind and rain are tied.
  - **Blend:** Averaging Yr + WeatherNext at 1 day reduces MAE by ~11% on temperature (`0.97 °C`) and ~9% on wind (`1.46 m/s`) vs the better single model.
  - **Frost (< 0 °C, 1 d, 14,277 hours):** WeatherNext MAE `2.03 °C` vs Yr `2.36 °C`; WeatherNext catches 90% of frost hours (17% false alarms) vs Yr 78% (7% false alarms).
- **December winter-inversion check (8 Dec, 83 days):** Height adjustment (`6.5 °C/km`) still helps strongly overall (`−0.45 °C` MAE at 12 stations with cell ≥ 100 m above station), but calm-night gain shrank to `−0.10 °C` (`−0.05 °C` in Nov–Dec alone) with warm bias `+1.14 °C` (`+1.42 °C` in Nov–Dec), hurting inland cold-air-pool sites (Grønliheia, Røros, Karasjok). Keep as-is until the January rerun.

## Next and operations

- **Code & UI:** Review parts A (robustness/lockfile/gate), B (4-day block bootstrap), and C (Norwegian simple front page) are live; 199 cloud tests pass. Part D (hit rates within 1 °C / 2 m/s, dumbbell chart) and detailed-card Norwegian translation remain open.
- **Scheduled reviews:** Rerun winter-inversion analysis around 1 Jan (owner decision after January); rerun four-product ECMWF comparison in February with winter data.
- **Operations:** Independent recovery test of `WX_STATE_KEY` + encrypted `history/` remains an owner action. External timer token (`cron-job.org` job 8590224) expires **26 Oct 2027**. Private future-forecast viewer lives in `private_forecast/` (`PRIVATE_FORECAST.md`).

`NEXT_STEPS.md` holds open work; `WORK_STATUS.md` holds the latest checkpoint.
