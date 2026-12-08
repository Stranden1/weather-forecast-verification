# Work status

## Retire Ormen Lange, December inversion check, and README refresh — 2026-12-08

**Done**
- Rebased local `main` cleanly onto `origin/main` (93 encrypted scored days, 5 Sep–6 Dec 2026, 724,514 rows).
- Checked silent stations against all 93 days:
  - **Ormen Lange (`SN76933`)**: zero valid observations since 16 Oct 08:00 UTC (51 missing days). Retired via `"active": 0` in `config/stations.json` (48 active stations remain; history untouched).
  - **Ytterøyane Fyr (`SN57770`)**: silent 2–22 Nov, recovered 23 Nov and reporting continuously through 6 Dec; kept active.
- Ran December winter-inversion check (`work/winter-inversion/analyze.py`, 83 days, 15 Sep–6 Dec 2026; wrote git-ignored `work/winter-inversion/results.json`). Calm-night gain at `cell_above_100m` shrank from −0.16 to −0.10 °C (−0.05 °C in Nov–Dec alone) with warm bias +1.14 °C (+1.42 °C in Nov–Dec), worst at inland valley sites (Grønliheia +0.50, Røros +0.35, Karasjok +0.25 °C). Height-adjusted line remains unchanged pending the January rerun.
- Rewrote `README.md` for visitors to focus on the live cloud pipeline, live scorecard, and current findings rather than the retired local PC app.
- Updated `DECISIONS.md`, `PROJECT_STATUS.md`, `NEXT_STEPS.md`, and `CHANGELOG.md`.

**Remaining:** Next planned checks are the early-January winter-inversion rerun and Part D (hit rates within 1 °C / 2 m/s and dumbbell chart) when the owner chooses.
