# Next steps

_Open items only. Updated 2026-12-08. Completed work is in CHANGELOG.md._

## Order of work

Review parts A, B and C and the Pages deploy retry are live and running cleanly (since 29 Nov only 2 of ~488 runs failed). Ormen Lange (`SN76933`) was retired on 8 Dec (`active: 0`, 48 active stations); Ytterøyane Fyr (`SN57770`) recovered on 23 Nov and stays active.

Next, the rest of `docs/reviews/REVIEW_2026-11_fable.md`, one part per session (owner decisions recorded in DECISIONS.md, 13 Nov):
- Part C follow-ups (not started): translate the detailed cards, build the monthly text in the browser instead of exporting English prose, optional `public_note` per station in `config/stations.json`.
- **Part D:** hit rates within 1 °C / 2 m/s in `summarize.stats()`, icon rows, dumbbell chart (steps 3–4).
- Left from part B: whether the blend test (`bootstrap_gain`) should also use 4-day blocks (owner kept single days on 14 Nov; raise again only with a before/after table).
- Left from part A, each needing its own small decision: finding 6 (history read and verified twice per run); finding 8's retired stations in `meta.json`, `allow_nan=False` on export (would stop the run before state is published), `WX_STATE_KEY` only on the Python steps, self-hosted fonts; one retry for a failed Yr station inside a run.

All five REVIEW_2026-10-14 tasks are done (task 2's first archive windows checked 16 Oct: 49/49, closed manifests, 0 errors). Follow the one-page summary in PLAN_FORECAST_ARCHIVE.md, one task per session. Open owner reviews:

- **ECMWF note (live since 26 Oct):** static and dated (docs/findings/FINDINGS_FOUR_PRODUCT_2026-10-26.md). Rerun `work/four-product-2026-10-26/analyze.py` once winter data exist (about February) and revise or remove the note if the ranking changes (DECISIONS.md, 26 Oct). The blend stays Yr + WeatherNext only; no offshore wording change before winter data.
- **Winter calm-night reruns:** December rerun done 8 Dec (`work/winter-inversion/results.json`, 83 days through 6 Dec: calm-night gain shrank to −0.10 °C overall / −0.05 °C in Nov–Dec, warm bias +1.14 / +1.42 °C, worst at Grønliheia/Røros/Karasjok). Next reruns: about 1 Jan, 1 Feb and 1 Mar (`work/winter-inversion/analyze.py <history dir>`). The owner decides after the **January** run whether the height-adjusted line changes (DECISIONS.md, 23 Oct).
- `docs/findings/FINDINGS_PRESSURE_PILOT_2026-10-15.md`: a fair pressure comparison needs an ECMWF ensemble-mean series.
- Yr archive: occasionally confirm each day has am/pm folders with 48 active stations and a manifest, and that `health.json.yr_archive.errors` is 0. A missed window shows as a partial/missing manifest.

## Operations

1. Confirm Revsbotn's resumed reporting in exact-hour cloud observations; keep it active. Fresh 10-minute Frost records were verified at 11:40/11:50 UTC on 12 Oct. Enningdalen, Alvheim and Ytterøyane Fyr recovered; Wisting and Ormen Lange are retired (`active: 0`). Finalized-score warnings can lag live recovery.
2. Timer token renewed 26 Oct 2026; it expires **26 Oct 2027**. Renew before then. Enter it directly in cron-job.org job 8590224, never chat/files. Keep the timer and hourly fallback; since 15 Nov the gate gives a steady 2.5 h and retries at the next tick when Yr or WeatherNext delivered nothing.
3. Confirm a separate secure copy of `WX_STATE_KEY` and encrypted `history/`, and validate an isolated recovery from that copy. Current history decrypts; independent backup recovery remains unverified. No full project backup is needed.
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
