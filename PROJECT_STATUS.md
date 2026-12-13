# Project status

_Updated 2026-12-13. Current state only; history is in CHANGELOG.md._

## Summary

The cloud pipeline is the only live collection system, comparing **Yr (MET Norway)** and **Google WeatherNext 3** against **MET Frost** observations across **48 active Norwegian stations** (plus ECMWF IFS/AIFS via Open-Meteo for reference). Encrypted `history/` is the sole retained scoring record (the PC collector and its SQLite database were retired/lost on 11 Oct). Protect `history/` and `WX_STATE_KEY` independently.

The pipeline runs unattended on GitHub Actions every ~2.5 hours (30-min external timer + hourly fallback, 145-min complete-run gate) and publishes a bilingual Norwegian/English scorecard at `https://stranden1.github.io/weather-forecast-verification/`. Twice-daily full Yr responses are archived separately in the encrypted private repo `Stranden1/yr-archive` with 0 archive errors.

## Current data and health (checked 12–13 Dec 2026)

- **Coverage:** Live cloud history holds **98+ scored days** (5 Sep – 11 Dec 2026, **769,410+ rows**) with no gaps.
- **Pipeline reliability:** All four sources (`yr`, `wn`, `ecmwf`, `frost`) and `yr_archive` are healthy; `health.json.failing` is empty. After the 29 Nov Pages deploy retry fix, almost all runs succeed cleanly.
- **Stations:** **48 active** stations (`config/stations.json`). **Ormen Lange (`SN76933`)** retired 8 Dec; **Ytterøyane Fyr (`SN57770`)** recovered 23 Nov and remains active; **Wisting (`SN20925`)** retired 12 Oct.
- **Headline findings (98 days, 4-day block bootstrap):**
  - **6 h:** Yr leads temperature (`0.98` vs `1.08 °C`), wind (`1.51` vs `1.58 m/s`), and rain (largely aided by Yr's ~0.6 h run freshness vs Google's ~7.6 h run age).
  - **1–7 days temperature:** WeatherNext 3 leads from 1 to 7 days (`1.11` vs `1.16 °C` at 1 d all-time; `1.35` vs `1.46 °C` in the last 30 winter days, where Yr's warm bias rose to `+0.81 °C` vs WeatherNext `−0.29 °C`).
  - **Blend:** A 50/50 Yr + WeatherNext average at 24 h (`0.983 °C` MAE) matches Yr alone at 6 h (`0.984 °C`), cutting error ~11% on temperature and ~9% on wind vs the better single model.
- **Stage 1 hardening (13 Dec, local pending push):** Export moved strictly after `publish` with `allow_nan=False`; CI secrets scoped per step; per-variable finalization coverage floors, `has_full` pairing priority, clean-window Frost QC revocation, conflict exclusion, polite Yr/Frost retries, 2-RPC WeatherNext `needed_max` discovery, bounded partial-outage retries, no-op `main` push skip, mid-slot archive tolerance, and expanded `tests.yml` (cloud + private viewer + JS syntax).

## Next and operations

- **Multi-model December 2026 review complete** (`docs/reviews/REVIEW_2026-12_{opus,gpt,gemini}.md`): Stage 1 implemented locally; Stage 2 (stats/exports: block-bootstrap blend fix, pure 80% interval score, Part D hit rates, forecast age, disagreement analysis) and Stage 3 (unified bilingual two-mode editorial webpage redesign) await owner choices.
- **Scheduled reviews:** Rerun winter-inversion analysis around 1 Jan (`work/winter-inversion/analyze.py`, owner decision after January); rerun four-product ECMWF comparison in February with winter data (and address offshore elevation basis).
- **Operations:** Independent recovery test of `WX_STATE_KEY` + encrypted `history/` remains an owner action. External timer token (`cron-job.org` job 8590224) expires **26 Oct 2027**.

`NEXT_STEPS.md` holds open work; `WORK_STATUS.md` holds the latest checkpoint.
