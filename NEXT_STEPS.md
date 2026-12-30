# Next steps

_Open items only. Updated 2026-12-21. Completed work is in CHANGELOG.md._

## Order of work

The blind three-model December 2026 review (`docs/reviews/REVIEW_2026-12_{opus,gpt,gemini}.md`) is complete; **Stage 1 (Backend, Data Safety & CI Hardening)** and **Stage 2 (Stats & Additive Exports)** are implemented, tested, and pushed. Stage 3 (webpage) is live since 14 Dec.

Next stages from the December 2026 review:
- **Winter test 2027 (1 Jan – 31 Mar):** the rules are approved and fixed in `DECISIONS.md`; do not change them. In early April, when 31 Mar is scored, pull and run `python -m cloud.winter_test --env-file .env` once and report all six results. If Yr or WeatherNext changes model version, note the date in `DECISIONS.md` and add `--split DAY`.
- **Stage 4 — Docs, Portfolio Polish & Post-Winter Benchmark:**
  - Rewrite outdated root `SCORING.md` for the live cloud pipeline (archiving retired SQLite docs), add social preview metadata, add the 50/50 blend line to local `private_forecast/`, and optionally build a private key-independent backup copy of finalized scores.
  - After the February winter rerun, add the 4-model (`Yr / WeatherNext / AIFS / IFS`) reference panel to Weather Nerd mode (accounting for run age and offshore elevation basis).

All five REVIEW_2026-10-14 tasks are done (task 2's first archive windows checked 16 Oct: 49/49, closed manifests, 0 errors). Follow the one-page summary in PLAN_FORECAST_ARCHIVE.md, one task per session. Open owner reviews:

- **ECMWF note (live since 26 Oct):** static and dated (docs/findings/FINDINGS_FOUR_PRODUCT_2026-10-26.md). Rerun `work/four-product-2026-10-26/analyze.py` once winter data exist (about February) and revise or remove the note if the ranking changes (DECISIONS.md, 26 Oct). The blend stays Yr + WeatherNext only; no offshore wording change before winter data.
- **Height-adjusted line (owner decision due):** the January rerun is done (`docs/findings/FINDINGS_WINTER_INVERSION_2026-12-30.md`, days through 29 Dec). The adjustment gives nothing on calm nights in December and is worse at Røros, Grønliheia and Karasjok at all hours (+0.23 °C since 23 Oct), but clearly helps at the other nine high-cell stations. Recommended: keep the line and add a note at those three stations. Then update the page's `inversionNote`, which still cites the December check (83 days). Feb and Mar reruns stay planned (`work/winter-inversion/analyze.py`, `periods.py`).
- `docs/findings/FINDINGS_PRESSURE_PILOT_2026-10-15.md`: a fair pressure comparison needs an ECMWF ensemble-mean series.
- Yr archive: occasionally confirm each day has am/pm folders with 48 active stations and a manifest, and that `health.json.yr_archive.errors` is 0. A missed window shows as a partial/missing manifest.

## Operations

1. Confirm Revsbotn's resumed reporting in exact-hour cloud observations; keep it active. Fresh 10-minute Frost records were verified at 11:40/11:50 UTC on 12 Oct. Enningdalen, Alvheim and Ytterøyane Fyr recovered; Wisting and Ormen Lange are retired (`active: 0`). Finalized-score warnings can lag live recovery.
2. Timer token renewed 26 Oct 2026; it expires **26 Oct 2027**. Renew before then. Enter it directly in cron-job.org job 8590224, never chat/files. Keep the timer and hourly fallback; since 15 Nov the gate gives a steady 2.5 h and retries at the next tick when Yr or WeatherNext delivered nothing.
3. Recovery verified 2026-12-30: the owner's separate copy of `WX_STATE_KEY` opened all 116 days in a fresh GitHub clone. Repeat after any key change and about once a year. `history/` itself is held on GitHub and in the local clone; no full project backup is needed.
4. Old plaintext Git objects/caches: coordinate cleanup only if the publication policy still requires it. Never rewrite current immutable day files or main history as routine maintenance.

## Next product/data decisions

- Yr rain-probability reliability still needs a verified provider threshold and matching observed interval. Four-product and pressure studies follow the approved order above; broader coherent WeatherNext/ECMWF snapshot capture remains a later decision.
- Choose prospective quality/provenance fields and any alternative WeatherNext rain outputs (native versus satellite-calibrated/experimental), before broader variable/network expansion. No collection expansion has started.
- Consider partial-provider replays only after deciding how to explain missing counterpart hours; never present an incomplete total as a full day.
- Revisit results at 30 paired days, after another month and during winter. Hold thresholds/metrics steady; investigate land/offshore, sampling-method cohorts, and height adjustment in cold valleys before making recommendations.

## Housekeeping

- Deprecate/remove only legacy unpaired entry points in `scoring/scorer.py`; the module has actively used helpers.
- Address NumPy timedelta/pandas concatenation warnings before dependency upgrades. Upgrades go through `cloud/requirements-lock.txt` in their own commit (DECISIONS.md, 13 Nov). Boolean inversion in event filtering was corrected in the rain checkpoint.
- Keep `work/temperature-backfill/first-run.json` and `second-run.json` as provenance. Retain `work/scorecard-2026-10-12/` and private `work/forecast-comparison-2026-10-12/` evidence for review; archive other evidence only deliberately.

## Standing rules

- Cloud history is the only retained record. Never delete, rewrite or reset day files. Local database and archive are lost; do not restart the retired PC collector as cloud maintenance.
- Past WeatherNext values are enabled in the published project; require targets at least one hour old and retain attribution. Disable through `WX_PUBLISH_FORECAST_VALUES=0` if needed.
- Preserve one shared active station network and revalidate measurement height/unit metadata when changing it. Retired station histories remain in aggregate scores.
- Protect credentials outside Git. PowerShell secret updates should use `gh secret set --body`, not a pipe that may add a BOM.
