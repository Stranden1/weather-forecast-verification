# Decisions

_Latest additions 2026-10-12; historical local rules below describe the retired app._

Current live record: encrypted cloud `history/`. The PC collector and database/archive were retired/lost on 11 Oct 2026; the old SQLite source-of-truth statements are superseded by AGENTS.md.

- SQLite remains the local source of truth; WeatherNext extends the existing
  forecast model rather than introducing a separate datastore.
- Yr/MET, WeatherNext, and Frost share one active station network and coordinates.
- WeatherNext uses provider ID `WeatherNext3-mean`; ensemble statistics remain in
  `weathernext_samples`, while compatible means also populate `forecasts`.
- Collection writes are additive and idempotent. Repeating a completed run adds
  zero values and does not replace history.
- The scheduled sequence is station refresh when needed, Yr/MET, Frost, then
  WeatherNext. A WeatherNext failure is reported without undoing earlier work.
- Dashboard browsing opens the database read-only. Explicit Admin collection
  actions are the only dashboard paths that invoke writers.
- Dashboard and stored timestamps are UTC.
- Collection health measures completed retrievals, never the newest forecast or
  observation valid time. `data/background.log` is the lightweight source of
  truth: legacy finalized summaries are supported, and new background runs append
  explicit source-level OK/ERROR/SKIPPED outcomes without changing collector data.
- The verified six-hour schedule uses conservative health thresholds: OK at no
  more than 8 hours since success, Delayed above 8 through 12 hours, and Stale /
  attention needed above 12 hours or when no success is known. A latest explicit
  failure is Delayed immediately rather than hidden by a recent success.
- A recent Yr gap means consecutive successful Yr completions more than 12 hours
  apart within the last 7 days. Only report the gap; do not reconstruct or backfill
  missing Yr history automatically.
- Forecast vs Actual defaults to Trondheim-Voll and the newest useful fair run
  pair. Advanced manual mode retains independent run selection. Both use Frost
  at the exact forecast valid time as actual.
- Selected-run MAE uses elapsed matched hours and the established lead-time
  buckets for both temperature and wind speed; leads must be within 3 hours.
- WeatherNext p10–p90 is displayed as uncertainty, not as a confidence guarantee.
- Selected-run lead-time MAE uses horizontal dots (provider colors and distinct
  shapes), avoiding oversized bars when only one bucket has observations. Sample
  counts remain in tooltips/details; scoring and matching rules are unchanged.
- UI polish retains the existing tabs, native controls and light/dark theme
  support. Summary MAE labels stay compact; shared-hour scope is explained in
  help text and the chart caption. Operational controls stay collapsed.
- Frost hourly precipitation uses the exact element
  `sum(precipitation_amount PT1H)` in `mm`, with `PT1H` resolution and `PT0H`
  offset. Preserve Frost `referenceTime` unchanged as the interval end: a value
  at `T` represents `[T-1h, T)`.
- The canonical precipitation comparison key is Frost `referenceTime = T`,
  WeatherNext `end_time = T`, and Yr/MET `valid_at + 1h = T`. Never compare Yr's
  raw `valid_at` directly to the Frost precipitation timestamp.
- Request Frost precipitation only for active stations registered with the exact
  supported element. Production rainfall scoring now enforces the canonical
  mapping, availability before interval start, identical targets and comparable
  leads; see the production decision below.

- GitHub stores code history privately; keep separate local database/credential backups.
- config/stations.json is a metadata snapshot only. The live database remains authoritative.
- Preserve reusable dashboard UI testing under tests/ and local audit evidence under work/.
- Trust only E:/WeatherApp via the user's Git safe.directory setting because the
  sandbox created .git under a different Windows account.


## Accuracy expansion — 2026-09-16

- Enable temperature and wind speed only. The wind audit covered all current active
  stations with wind data (10 m, m/s); station 10-minute means and model grid values
  have representativeness differences. See SCORING.md for scope and sources.
- Exact-time observations replace hourly flooring/averaging in dashboard scores;
  identical duplicates count once and ambiguous values are excluded. No data edits.
- Overall comparison uses one closest-lead pair per station/time/existing bucket,
  maximum 3-hour lead gap, and only forecasts collected before valid time. Matching
  is independent of error. Counts and units are always visible; no composite score.
- Reuse existing bucket constants and MAE/bias aggregation. Keep the legacy query
  compatible, but remove it from the dashboard comparison path.
- Disagreement uses latest stored runs, shows their ages separately, and is not a
  performance score. Selection navigates to the existing read-only forecast view.
- No schema, collectors, scheduling, secret or live-history changes were needed.


## Historical temperature backfill — 2026-09-17

- Select historical initialization/hour slices from existing Yr + exact Frost
  long-range targets. Avoid an entire-year archive mirror; use the same 50 active
  coordinates and 0.05° station-head temperature collection.
- Reuse WeatherNext normalization, six-statistic storage and atomic idempotent
  writes; no schema or separate forecast database. Historical runs may be sparse.
- Validate all planned image metadata before writing, including original init,
  target, lead, asset identity and Earth Engine ingestion before target. Retain
  metadata in local run manifests; do not falsify retrieved_at.
- Keep retrospective analysis separate from production eligibility. For archives,
  use verified original Earth Engine availability; production keeps local
  retrieval-before-target. Explicit nominal ±3h windows and ≤3h lead gap apply
  to both providers, with exact Frost targets and one closest-lead pair per
  station/time/horizon. Deduplication must never depend on forecast error.
- Report temperature mean MAE, signed bias, WN-minus-Yr MAE difference, shared
  counts, actual lead ranges, and individual cases. Do not claim a broad winner
  from the short sample or tiny 3/5-day differences; leads are close, not equal.
- Archive backfill adds no wind/precipitation forecasts, dashboard feature,
  calibration, composite score or scheduled-task change. Preserve all prior
  rows and validate an identical second run before declaring completion.


## Verified retrospective view — 2026-09-17

- Persist point-specific temperature verification in one additive table in the
  existing SQLite database; the dashboard must not depend on work/ JSON files.
- Verify original availability, asset, initialization, lead, units, mean value
  and station identity before atomic registration. Retain an evidence digest;
  conflicting evidence aborts without replacing existing records.
- Retrospective scoring accepts verified original publication before target.
  Unverified data must satisfy local retrieval-before-target. Preserve actual
  retrieval timestamps and the independent operational evaluation rules.
- Reuse the audited exact nominal-horizon matcher in dashboard_scores.py.
  Old databases without verification remain readable and cannot accidentally
  admit uncertified late-collected forecasts.
- Use a compact Long-range temperature tab with one row per 3/5/7/9-day horizon,
  shared counts and actual matched periods. Empty horizons show zero samples
  and no score. Bias and actual lead ranges belong in expandable details.
- Future saved historical temperature backfills register provenance automatically.
  No new provider, background service, runtime dependency or schedule change.


## Checkpoint grouping — 2026-09-17

- Preserve the already-mixed validated dashboard, scoring, archive and collection
  health changes in one checkpoint commit. An artificial historical split would
  add risk because the source, tests and documentation are interdependent.
- Checkpoint preparation changes documentation only; no application behavior,
  live database, credentials or schedule changes. Keep runtime evidence ignored.
- This checkpoint is local; pushing is a separate user-controlled action.


## Automatic front-page pairing and health presentation — 2026-09-22

- Reuse pair_forecasts for eligibility rather than invent another fair matcher.
  The default scorer path and its target deduplication remain unchanged; the UI
  can request all eligible pairs before choosing one whole-run pair.
- For the selected station/variable/window, prioritize pairs with exact observed
  targets. Choose the maximum (earlier issue, later issue, MET run ID, WN run ID).
  Neither forecast error nor sample count determines which pair is selected.
- If there are no observed pairs, prefer a fair pair with future targets, then
  the newest remaining fair pair. Explain missing observations explicitly. If
  no eligible pair exists, label latest independent runs as inspection-only and
  report a measured issue gap when it exceeds 3h; otherwise explain target eligibility.
- Apply 72h/168h windows from the first stored valid time of either selected run;
  Full run has no such cut. Front-page summaries describe the displayed window.
  Preserve exact targets, issued/collected-before-valid, lead buckets and ≤3h gap.
- Manual mode keeps independent dropdowns, including a selected older automatic
  run outside the usual recent list. Disagreement inspection opens manual mode.
- Healthy status uses text plus a single summary line; source details and resolved
  recent gaps stay collapsed. Active source problems and stale Yr warnings stay
  visible. Do not change health thresholds or source-completion logging.


## Exploratory precipitation analysis — 2026-09-22

- Keep this benchmark outside production scoring/dashboard; no data edits.
- Use canonical interval-end leads for both models and require original issue
  and metric retrieval strictly before interval start. WeatherNext rainfall uses
  normalized mean samples and sample-level retrieval timestamps.
- Requested [0,12)/[12,24)/[24,48)/[48,72)h summaries retain existing bucket equality
  as an additional conservative condition, <=3h gaps and the existing closest-gap/
  newest-run tie order. Deduplicate once per station/end/requested bucket.
- Wet is >0.1mm per hour, dry/non-event <=0.1mm. Retain amount, wet-only and event
  results separately; no composite. Empty buckets have no score. Partial coverage
  is explicit. Never choose timestamp alignment or forecast pairs using errors.
- The local report supports cautious future implementation, not a stable model
  ranking. Production rainfall remains disabled; analysis artifacts stay ignored.


## Production precipitation verification — 2026-09-22

- Promote the validated read-only rainfall adapter into scoring/precipitation.py;
  share its pair_rows path across overall, automatic and manual selected-run
  scoring. It calls existing pair_forecasts rather than copying its pair order.
- Keep benchmark's additional same precipitation-bucket check, strict availability
  before interval start, canonical end leads, and sample-level WN retrieval.
- Centralize >0.1mm/hour wet threshold; amount, wet-hour and POD/FAR/CSI results
  accompany each other. Undefined rates are missing. No winner or weather score.
- Integrate existing variable/station/period/lead patterns. Dynamic actual lead
  ranges expose partial 48–72h coverage. Plot interval-end hourly amounts without
  adding uncertainty work, accumulation scoring or probability calibration.
- Temperature/wind, long-range and disagreement behavior remain unchanged.
  No data/schema, collector, schedule or station-network changes.
- Preserve existing benchmark document edits; clean-start commit condition was
  not met, so leave validated work uncommitted. No push requested.


## Optional accumulated precipitation — 2026-09-23

- Keep canonical hourly scoring and Forecast vs Actual unchanged; offer
  optional 6h/24h verification in Overall accuracy, with 1h default.
- Use fixed UTC periods, all exact component hours, and one run per provider.
  Exclude incomplete periods. Do not mix runs or fill absent hours with zero.
- Measure both accumulated leads to period start. Both issues and every
  sample retrieval must be before start. Require the same precipitation
  start-lead bucket, a lead gap <=3h, and error-independent closest-lead/
  newest-run ordering. Show actual lead ranges and distinct period counts.
- Centralize strict wet thresholds >0.1 mm/hour, >0.5 mm/6h and >1 mm/day.
  Keep MAE, bias, observed-wet MAE and event metrics separate; no winner score.
- The local read-only benchmark is the validation reference. Its 2,110
  six-hour and 293 daily pairs reproduce exactly at the fixed snapshot.
  No schema, data, collector, station network or schedule change is needed.

## WeatherNext dashboard status performance — 2026-09-23

Routine dashboard reruns read the latest stored model run and finalized collection
outcomes without counting the WeatherNext sample table. Collection health for
Yr, Frost and WeatherNext remains separately computed from source-level log
outcomes on every rerun. Stored or backfilled forecasts alone do not establish
a successful collection.

Exact WeatherNext forecast/statistic counts are requested explicitly in the
status expander. Their displayed snapshot includes a check time, and is cleared
after a new scheduled attempt, a newer run, or a successful manual WeatherNext
fetch. No TTL, schema change or collector-side summary is needed.

## All-station precipitation query — 2026-09-23

Use a partial SQLite expression index on
`weathernext_samples(julianday(valid_at), run_id)` for precipitation mean samples
in mm, with matching `julianday(s.valid_at)` bounds in the read query. This keeps
mixed timestamp comparison semantics and changes the plan from a whole-table scan
to a bounded sample-index search. The additive index changes no data or scoring.
Tested covering-index and forecast-driven alternatives did not improve the path;
do not broaden this into a matcher rewrite without separate evidence and validation.

## Long-range temperature query performance — 2026-09-23

For retrospective scoring, filter the existing inclusive 69–219 h lead range in
SQL before Pandas materialization, while retaining the later timestamp-derived
lead consistency check. Keep verified-history as the outer loop with SQLite
`CROSS JOIN` ordering so each manifest point probes existing primary keys rather
than scanning all WeatherNext runs/samples. Scope Frost reads by the selected
station and date range. These changes preserve eligibility and matching; exact
fixed-snapshot pairs and scores were checked. No cache or index was needed.

## Compact cloud pipeline — 2026-09-23 (Claude)

- Goal: long-term public "who is more accurate" without ~100 GB/year of raw data.
- Store only forecast hours within ±3 h of horizons 6/12/24/48/72/120/168/240 h;
  score each UTC day once (6 h after it ends) and delete its snapshots.
- Pair Yr and WeatherNext from the SAME collection run; lead = target − fetch
  time for both. Closest run to each horizon; runs with both providers preferred;
  ties to the later run. Errors never influence selection.
- WeatherNext: newest hourly init (≤48 h) for short targets, newest synoptic
  otherwise; mean, p10, p50, p90. Score mean and median.
- Yr from the `complete` endpoint (p10/p90, rain min/max/probability).
- Hourly rain only for 6 h–48 h horizons; interval-end keys as in legacy/PRECIPITATION.md.
- Verdicts: 95% block bootstrap by day on the MAE difference; none before 7 days.
- Working state on a force-pushed `state` branch; permanent `history/` on main;
  site JSON built in CI and never committed.
- Publish WeatherNext error statistics only until its real-time terms are read.

## Cloud pipeline scoring additions — 2026-09-24 (Claude)

- Naive baseline = observation at target − 24·⌈lead/24⌉ h, using the actual lead (review
  decision), so it is always measured at or before fetch time. Skill = 1 − MAE_model /
  MAE_naive, on rows with a baseline only; no skill value when the naive MAE is 0. The
  page shows skill as "N% better/worse than a naive guess".
- Existing `history/` day files are not rewritten to add baselines (written once).
- Pinball score and p10–p90 width are compared on rows where both providers have all
  three quantiles; Yr's main value is its p50. The "inside range" hit rate stays per provider.
- Frost fetch window (4 days) and observation retention (12 days) are now separate settings.
- health.json publishes statuses and counts only, never raw error messages.

## ECMWF IFS and AIFS via Open-Meteo — 2026-09-27 (Claude)

- Two more providers are collected in the cloud run, in the same fetch as Yr and WeatherNext
  and for the same horizon windows: `ifs` = ECMWF IFS HRES (`ecmwf_ifs`, 9 km, hourly to 90 h)
  and `aifs` = ECMWF AIFS Single (`ecmwf_aifs025_single`, 0.25°, 6-hourly, interpolated to
  hours by Open-Meteo), from `https://api.open-meteo.com/v1/ecmwf` (`cloud/openmeteo.py`).
- Each station's `elevation_m` is sent as `elevation`, so Open-Meteo adapts temperature to the
  station's height ("nan" when unknown: grid-cell height). Wind in m/s at 10 m. `precipitation`
  is the preceding-hour sum, so its time is the interval end, like Frost, Yr and WeatherNext.
  AIFS hourly rain is a 6-hour amount spread over the hours; treat its hourly rain scores with care.
- Issue time = the model's `last_run_initialisation_time` from Open-Meteo's metadata at fetch
  time (informative only; leads are measured from the fetch, as for the others).
- Scored rows gain `ifs_issued/t/w/p` and `aifs_issued/t/w/p`. They come from the same fetch
  as the row Yr and WeatherNext select; pairing and scoring rules are unchanged. Rain columns
  are blanked beyond 48 h as for the others. Existing history files are not rewritten, so the
  columns start empty.
- Not shown on the page yet; health records them as source `ecmwf` (not drawn).
- Terms: Open-Meteo's free API is for non-commercial use (this site has no ads or
  subscriptions), under CC BY 4.0, with limits of 600 calls/min, 5,000/hour and 10,000/day. One
  location with up to 10 variables and 2 weeks is one call, so a run is ~50 calls (~200/day).
  Requests go in batches of 25 stations, 1 s apart, with back-off on 429/5xx. Attribution:
  "Weather data by Open-Meteo.com" with a link (Open-Meteo licence page) and ECMWF's wording for
  services built on its data, with a note of Open-Meteo's changes (ECMWF licence). ECMWF open
  data (IFS and AIFS) is CC BY 4.0. Turn off with `OPENMETEO_ENABLED=0`.

## WeatherNext terms — 2026-09-26 (Claude)

Sources read on 26 Sep 2026: the real-time terms
(https://storage.googleapis.com/weathernext-public/terms-of-use.pdf, "Last modified: 3 September
2026"), the attributions PDF
(https://storage.googleapis.com/weathernext-public/weathernext-3-attributions-acknowledgements.pdf)
and the "Terms of Use" / "Citations" sections of the Earth Engine catalog page for
`weathernext_3_0_0_0p05deg`. Our reading, not legal advice.

**Real-time vs historic** (terms PDF, preamble):
> "These GDM Real-Time Weather Forecasting Experimental Data Terms of Use apply to any data that
> relates to a time less than 1 hour ago and the future"
> "Any data that relates to a time 1 hour ago or more is licensed under the Creative Commons
> Attribution International License, Version 4.0 (CC BY 4.0)."

**Public sharing** (terms PDF, sections 2–3): real-time data may be used "for any internal
purpose", to create a Value Added Service, and shared only with "clearly identified third parties
via controlled distribution (which does not enable onward sharing), solely for educational
purposes", subsidiaries and contractors. Subsetting or reformatting still counts as
"unmodified Real-Time Experimental Data". A value-added service "from which the Real-Time
Experimental Data cannot be retrieved or reverse engineered without significant technical effort
or expense" may be shared "including by publication"; a retrievable one only via "controlled
transmission or supply to clearly identified and known third parties".

**Attribution**
- Terms PDF, section 4(b), for findings and non-retrievable services: "you must cite the Google
  product or service you used to access the Real-Time Experimental Data and "© 2024-6 Google LLC,
  whose machine learning models were used to create the experimental data made available under
  the following licence terms https://storage.googleapis.com/weathernext-public/terms-of-use.pdf.
  This data is intended for experimental modelling only and is not intended, validated, or
  approved for real world use.""
- Terms PDF, section 4(a), only when sharing real-time data or a retrievable service: a copy of
  the terms, a "Legally Binding Terms of Use" text file, "Copyright 2024-6 Google LLC" and notice
  of modifications. Not applicable to us while we publish error statistics only.
- Catalog "Citations", historic data: "© 2026 DeepMind Technologies Limited's machine learning
  models used to create the experimental data made available at
  https://developers.google.com/earth-engine/datasets/catalog/projects_gcp-public-data-weathernext_assets_weathernext_3_0_0_0p05deg
  under CC BY 4.0 licence terms. This data is intended for experimental modelling only and is
  not intended, validated, or approved for real world use."
- Catalog "Acknowledgements": generated using "data and products of the European Centre for
  Medium-Range Weather Forecasts (ECMWF), as well as additional third-party providers", with the
  attributions PDF linked. That PDF lists the upstream sources (ERA5, ECMWF HRES, EUMETSAT, NOAA,
  NASA, JMA, KMA, …); it states no separate requirement for users of WeatherNext output. We link to it.

**Policy**
- The page publishes WeatherNext **error statistics only** (non-retrievable findings), with the
  real-time 4(b) citation naming Google Earth Engine, the historic CC BY citation and the
  acknowledgement link (`ATTRIBUTION` in `cloud/config.py`, rendered with clickable links).
- ~~Raw WeatherNext forecast values stay off.~~ Superseded on 2 Oct 2026, see below.
- Both working state and scored `history/` day files are encrypted with `WX_STATE_KEY`.
  CI authenticates/decrypts in memory to build aggregate page data. Forecast values in
  page exports follow the 2 Oct decision below; the repository's day files expose ciphertext.
- Encryption at the current branch tip does not erase past plaintext Git objects.
  Previously published history/state copies may remain available via old commits or
  caches until a coordinated repository-history cleanup. Do not claim encryption alone
  removes those copies. No history rewrite or force-push of main is authorized by this task.

**Are values older than one hour publishable?** Yes, answered by Google on 4 Oct 2026 (below):
"relates to a time" means the forecast's **target** (valid) time, not its issue time.

**Decision of 2 Oct 2026 (user): publish past WeatherNext forecast values under CC BY 4.0.**
- Our reading: the terms say data that "relates to a time 1 hour ago or more is licensed under
  the Creative Commons Attribution International License, Version 4.0 (CC BY 4.0)". A forecast
  for a target time at least 1 hour in the past is therefore historic data, and may be
  published with the required citation.
- **Google's answer (4 Oct 2026):** the user asked weathernext@google.com on 26 Sep 2026. Google's
  WeatherNext team replied on 4 Oct 2026 that the 1-hour rule applies to the **target time**: a
  forecast for a time at least 1 hour ago is historic data (CC BY 4.0), and a forecast for a future
  time is real-time data, even if it was issued days ago. Our `PUBLISH_MIN_AGE_H` = 1 rule, applied
  to target time, matches this. (The emails are not in the repository; recorded as the user
  reported them.)
- **Rule: the page must never show WeatherNext values for future target times**, nor for targets
  less than 1 hour ago. Those are real-time data under the real-time terms, however old the run.
  The cutoff is on target time, never on issue/fetch time; keep it that way in any new view.
- If Google asks, we remove the values at once: set `WX_PUBLISH_FORECAST_VALUES` to 0 (the next
  run rebuilds the page without them) and record it here.
- How it is limited: values are published only for target times at least
  `PUBLISH_MIN_AGE_H` = 1 hour in the past (`cloud/summarize.py`, `cloud/replay.py`); the page
  only uses scored, finished days anyway. Future and recent forecasts stay in the encrypted
  `state` branch and never reach the page. `history/` day files stay encrypted for now.
- Attribution: the CC BY citation and the real-time notice (with "accessed via Google Earth
  Engine") are shown directly under every chart that draws WeatherNext values (station chart,
  storm replays), as well as in the footer.
- Switch: the workflow reads the repository variable `WX_PUBLISH_FORECAST_VALUES` (default
  0). It is turned on by setting that variable to 1; the change is in effect from the next run.

## One-off fill of the first cloud days — 2026-09-26 (Claude, user's decision)

- The cloud day files for 23 and 24 Sep had no WeatherNext (the service account had no access
  yet; 23 Sep was empty). With the user's OK they were replaced once from the PC database with
  `migrate_sqlite --from 2026-09-23 --until 2026-09-25 --fill-missing-wn`: 7,910 and 8,274 rows,
  all with WeatherNext, marked `wn_sampling = nn5km`. This is the only exception so far to
  "history files are written once". 25 Sep already had WeatherNext and was kept.

## WeatherNext sampling and station height — 2026-09-26 (Claude)

Evidence: `docs/findings/INVESTIGATION_COLD_BIAS_2026-09-26.md`.

- WeatherNext values are now **interpolated bilinearly from the native grid** (0.05° for
  temperature, 0.1° for wind/rain/pressure) at the station point, as in Google's own station
  verification. Before, `reduceRegions(scale=5000/10000)` without a grid made Earth Engine
  resample first, and 15 of 50 stations got a neighbouring cell (e.g. Losistua 1165 m
  instead of its own 858 m cell). Verified live: all 50 stations match a hand-computed
  bilinear value within 0.03 K / 0.01 m/s.
- The change applies from a dated cutoff, never to written history. Scored rows carry
  `wn_sampling` (`bilinear`, or `nn5km` for the old method; empty in files written before
  the change means `nn5km`). The cloud collector marks its rows directly. The PC collector
  switched at `LOCAL_BILINEAR_SINCE` = 2026-09-26 16:00 UTC (between its 10:10 and 16:10
  UTC runs); `migrate_sqlite` marks a WeatherNext run `bilinear` only if every value was
  retrieved after that time. `weather.db` values already stored are not re-fetched.
- As-published WeatherNext stays the primary score, and no station is dropped.
- A **height-adjusted** WeatherNext temperature is shown as a separate, labelled line:
  `wn_t + 6.5 °C/km × (model cell height − station height)`, land stations only. The cell
  height is the GMTED2010 mean over the cell (Google does not publish its grid heights),
  bilinearly weighted for `bilinear` rows. It is our adjustment, not Google's product.
- Stations with a cell–station height difference of ≥ 100 m under either sampling method are
  flagged on the page (both figures shown). E6 Mjøsbrua, Sunndalsøra III and Oslo-Blindern
  carry a note that, in the data up to 26 Sep, height explained only part of the error
  (night-time lake / fjord-head / urban warmth).
- Bilinear sampling is chosen because it matches Google's method, not to improve scores. It
  raises the effective cell height at some coastal stations (Sunndalsøra 134 → 318 m, Bergen
  30 → 142 m), so their published WeatherNext values may read colder from 26 Sep on. The
  height-adjusted line accounts for that per row.

## Cloud collection every 3 hours — 2026-10-01 (Claude)

- The GitHub Actions collection runs every 3 hours at minute 17 (`17 */3 * * *`), was every 6 h.
  Applies to the cloud pipeline only; the local Windows task and its health thresholds (6 h, OK ≤8 h)
  are unchanged until the PC collector is retired.
- Pairing, horizons and finalization are unchanged: lead is measured from each fetch and the closest run
  to each horizon wins, so more runs only bring the lead closer to nominal. No history is rewritten.
- Page health: 16 runs expected in a 48 h window; "collection may have stopped" after 8 h
  (3 h interval + 5 h for GitHub's schedule delays, seen at 3–5 h; user's choice). Expected runs are counted
  per period across the change (`cloud/health.py`); drop that transition code after 3 Oct.
- The run log keeps 120 records (15 days at 8 a day).

## Independent timer activation — 2026-10-06 (Codex)

- User approved pushing the timer change and using cron-job.org after diagnosis:
  hourly GitHub starts were missing, with gate logs showing success ages of 406
  and 561 minutes. The gate itself correctly allowed those late runs.
- Use an independent POST every 30 minutes (:07/:37 UTC), retaining the hourly
  GitHub fallback, shared concurrency and 150-minute gate. Collection should be
  roughly every 150-180 minutes when dispatches start promptly; no strict SLA.
- The workflow change is deployed (rebased timer commit 0d97cf8; setup 1bbd7c4).
  Run 37453257515 verified a timer skip at 135 minutes, without state or Pages
  publication. CI 37453257669 passed. On 6 Oct, the user saved the scoped token
  directly in cron-job.org; job 8590224 was enabled after an HTTP 204 external test.
  Resulting run 37495000121 correctly skipped at 65 minutes. Recurring cadence
  remains to be measured; renewal is needed before 5 Nov 2026 (17:15 UTC expiry).
- HTTP 204 proves dispatch acceptance only. Verify subsequent gate decisions,
  collection success and the public health timestamp separately. Enable timer
  failure/disable notifications and renew its scoped token before expiration.

## External timer dispatch respects the gate — 2026-10-06 (Codex)

- `collect.yml` accepts the `workflow_dispatch` choice input `trigger`: `manual`
  (default) or `timer`. Pass `--manual` only for a `workflow_dispatch` event with
  `inputs.trigger == 'manual'`; timer dispatches use the existing 150-minute gate.
- Keep the hourly GitHub schedule (`23 * * * *`) and `collect` concurrency group.
  A skipped timer run has the same behavior as a skipped scheduled run.
- External timers POST the dispatch body documented in `SETUP_CLOUD.md`. Use a
  fine-grained token for this repository only, with Actions: Read and write;
  real tokens belong only in the timer's secret store, never in repository files.
- This refines the 4 Oct decision: dispatch alone no longer implies a gate bypass.
  Deployment and live timer verification wait until the user approves a push.

## Hourly trigger with a 150-minute gate — 2026-10-04 (Claude)

- GitHub ran the 3-hourly cron only 8 times in 48 h (runs #33–#43, gaps 4.4–9.4 h). The cron is now
  hourly (`23 * * * *`); a gate step right after state restore (`python -m cloud.run due`,
  `health.due`) ends the job successfully, without collecting, publishing state or deploying, while
  the last **successful** collect (`last_success`, as on the page) is under `MIN_GAP_MIN` = 150 min
  old. Manual `workflow_dispatch` runs always collect. The `collect` concurrency group stays, so runs
  never overlap.
- The expected cadence stays `RUN_EVERY_H` = 3 (16 runs per 48 h on the health line); skipped runs
  leave no run record. 150 min rather than 180 so a late run doesn't push the next one a whole hour.
- The 6 → 3 h transition code (`PREVIOUS_RUN_EVERY_H`, `RUN_EVERY_CHANGED_AT`) is removed.

## Monthly summary and rain median headline — 2026-09-28 (Claude)

- `site/data/summary.json` is built at export from decrypted history, one entry per UTC calendar
  month (by target day): the current month "so far" plus every completed month. It reuses
  `summarize.paired`/`stats` unchanged: same pairing, 95% day-block bootstrap, 7-day minimum
  (counted within the month). Horizons 6 h, 1, 2, 3, 5 days for temperature and wind; 6 h, 1, 2 days
  for rain (hourly rain is not scored beyond 48 h). It holds verdicts and text only, never forecast
  values, and ECMWF is not shown.
- The text is fixed templates. A winner is named only where the verdict says so; otherwise "too close
  to call" or "not enough days yet". Horizons with the same verdict are grouped ("1–2 days out",
  "from 3 days"). Temperature uses as-published WeatherNext; one "height-adjusted temperature
  differs" clause appears only for horizons where the adjusted verdict differs. Winner clauses are
  ordered by winner name, then temperature before wind. Rain gives two lenses: WeatherNext's average
  and its median, each against Yr. A tie is written "too close to call", not "about equal".
- Rain views lead with WeatherNext's median (solid line, headline value, headline verdict); the
  average is the dashed line and a second verdict line. Reason (FINDINGS 2026-09-26, rec. 2):
  averaging many scenarios spreads light drizzle everywhere. The median verdict is a new statistic
  (`verdict_50`, `diff_50`, `ci_50_*`) computed on forecasts that have a median; scoring, pairing and
  history are unchanged. Temperature and wind keep the average as the main value.

## Encrypted history and recoverable publication — 2026-09-28

- User authorized encrypting existing committed day files as a storage-only exception
  to write-once history. Encrypt original gzip bytes, verify exact decryption equality,
  and never rescore or alter existing observations/forecasts during conversion.
- Every new scored day requires `WX_STATE_KEY`; missing/invalid keys stop writes.
  Existing plaintext remains readable only for controlled migration. The existing
  `.csv.gz` paths now contain Fernet ciphertext. Local decrypt copies belong only in
  ignored `outputs/`; see SETUP_CLOUD.md. Losing the key now loses access to scored
  history as well as pending forecasts; retain the separate secret backup.
- Coverage is unique configured station × exact UTC hour slots with at least one
  finite Frost temperature, wind or rain value, divided by 24 × configured stations.
  The denominator is independent of surviving forecast rows. At day-end +6h, prepare
  a day only at >=80% coverage; otherwise retry until day-end +72h, then prepare the
  available data and set `late_finalized=true`. Record coverage and counts in day meta.
- Preparing a day never deletes pending rows. Write its coverage sidecar before the
  encrypted day, so interrupted writes can retry without losing provenance. Existing
  legacy days have unknown coverage, never fabricated values.
- Publish history to main without force, fetch origin and verify encrypted day blobs
  and matching metadata, then prune only those exact days and publish encrypted state.
  Main push/confirmation failures never reach pruning or state publication. A failed
  state push leaves previous remote state recoverable; reruns reuse immutable history.
- State restore may initialize only when `git ls-remote --exit-code` returns 2 for a
  missing state ref. Authentication/network/clone/decryption/schema failures abort.
  State replacement uses an explicit force-with-lease against the restored commit.
- Keep observations 15 days (longer if retained pending days need their baselines),
  and refetch five UTC calendar days. Report source failures after persistence and
  health publication, rather than using `--strict` to skip those steps.
- Validation uses temporary Git remotes and disposable state. This change is committed
  locally for review; deployment/push remains pending the user's instruction.

## Horizon chart: difference first — 2026-10-09 (Claude)

- The horizon card's default chart is WeatherNext error − Yr error per horizon, with the existing
  95% day-block bootstrap range and verdict colours. No new statistics: it plots `diff`/`ci_*`/
  `verdict` (and `diff_h`/`ci_h_*` for height-adjusted temperature, `diff_50`/`ci_50_*` for rain's
  median) already in `leaderboard.json`. Average error sizes stay one click away and in the table.
- Charts show only horizons with at least `min_days_for_verdict` days, and name the hidden ones;
  the table keeps every horizon. This replaces drawing a 1-day point next to 3-week ones.
- The naive baseline is not drawn in the charts; it stays as skill in the tiles and table and is
  called "same as yesterday" (same definition as 2026-09-24). Temperature/wind charts drop the
  WeatherNext median line (within ~0.01 of the average); it remains in the tiles and table.

## Retiring a station — 2026-10-12

Retire a station that Frost no longer has by setting `"active": 0` in `config/stations.json`
(`load_stations()` skips it). Never delete its entry or touch `history/`: its past scored rows
stay in the leaderboard and `stations.json`; only collection, the map and `meta.json` drop it.
SN20925 (Wisting) is the first.


## UTC rain days and replay totals — 2026-10-12 (Codex)

- Preserve the existing UTC calendar-day convention. Rain intervals ending 01:00 through the following midnight form a day; an end at 00:00 belongs to the previous day. Temperature/wind retain instant-date grouping.
- Correct exported daily aggregates and event selection only; never rewrite immutable scored history.
- A summed hourly-median forecast is labelled as a sum, not the median of an ensemble daily total. The final rain interval must be at least one hour old before publishing WeatherNext values.

## Page metric and period scope — 2026-10-12 (Codex)

- Statistical views use one calendar period: all scored target dates, or the final scored UTC target date and preceding 29 days. Missing dates do not extend that window. Health, monthly summaries and the explicitly labelled latest-seven-day station chart retain their own scopes.
- Rain's primary point-error views use WeatherNext's median, on hours where observation, Yr, WeatherNext mean and median exist. Never fall back silently to the mean. Mean alternatives remain explicitly labelled in rain detection, monthly text and replays.
- Trends place each calendar day on the axis, preserve gaps, and calculate averages within seven calendar days with at least three available days. Inside-range rates and range scores/widths use one common provider cohort.
- Per-station lists/maps describe observed differences; a percentage threshold alone is not an uncertainty test and does not justify a station winner verdict.

## Practical views and presentation — 2026-10-12 (Codex)

- Lead with a short one-day answer; retain details, methodology and attribution in accessible disclosures. Statistical period controls do not relabel monthly/health/latest-seven-day station scopes.
- Event definitions are fixed: 2 m air temperature <0 °C; 10 m mean wind >=10 m/s; precipitation >0.1 mm/h (water equivalent, including snow). Count shared station-hours rather than claiming independent nights/storms or operational alerts.
- Show detection/misses/false alarms and event-only error descriptively, with horizon, dates, counts and land/offshore grouping from retained height metadata. No new event significance verdict or composite score.
- This work changes exported analysis and presentation only. New collector fields, complete daily-run retention, external backups/secrets, workflow settings and publication remain separate actions.

## Private prediction comparison — 2026-10-12 (Codex)

- The owner chose a private side-by-side forecast UI, rather than public future WeatherNext values. Keep the existing public one-hour age gate and attribution.
- `private_forecast/` reads already fetched encrypted cloud state in memory and serves only on 127.0.0.1. No collection, database, state/history writes, credential delivery, public-site export or remote sharing. Private future-value screenshots belong only in ignored local work directories.
- Use the latest shared collection, retain original issue times and missing provider hours, and stop lines/ranges at gaps. Temperature/wind use WeatherNext's mean; precipitation uses its median and original interval end. Largest gap means prediction disagreement, never measured error.
- Complete 48-hour capture and a fixed daily forecast remain proposals in docs/plans/FORECAST_PLAN.md. Do not infer daily extrema/totals or event probabilities from sparse snapshots or hourly quantiles.

## Scorecard usability — 2026-10-13 (Codex)

- Use the system theme until the reader explicitly chooses light/dark; persist the choice and label the button with its next action. On phones, page filters scroll with the document so map controls remain usable.
- Station markers use solid provider colours plus shapes to show the direction of the observed error difference. Equal errors and absent paired data have distinct neutral markers. Neither colour nor the existing 10% list threshold is a statistical winner verdict; retain that explanation beside the map.
- Station percentages mean the lower average error relative to the other service's larger error, on the existing paired cohort. Keep this meaning visible; explain our height adjustment in station details. Only existing bootstrap-confirmed headline verdicts get a winning-provider text/rule cue.
- Keep health warnings and the existing stale threshold intact when changing their visual emphasis. The rest of the design direction still awaits owner approval.

## Station map marker refinement — 2026-10-14 (owner preference)

- Supersedes the 13 Oct provider-shape choice: use small round dots for both providers, thin outlines, 8 px in the overview and gentle growth capped at 12 px when zoomed in. Retain distinct equal/missing-data styling, provider colours, nearby legend, text/accessibility labels and descriptive-only station comparisons.
- Make mouse-wheel, pinch and button zoom available so nearby stations can be separated. Keep a larger transparent click area and keyboard access without enlarging the visible dots.

## Owner decisions — 14 Oct 2026, 20:03 Oslo

1. **M1 approved, simplified form:** full Yr responses twice daily (slots after 08:30 and 20:30
   UTC), slot window as the retry (no durable spool), a missing-slot record when the window closes,
   simple manifests. Store in a **separate private GitHub repo**. No object storage yet.
2. **Keys (owner asked Claude to choose): one key.** Encrypt the archive with the existing
   `WX_STATE_KEY`. A second key doesn't add real protection here: both would sit in the same
   GitHub secrets and the same `.env`. It would double what must be backed up. The owner keeps one
   copy of that key in a password manager and one offline (printed or USB, at home). Revisit only
   if the archive is ever shared with someone else.
3. **Four-product temperature/wind comparison: approved** (read-only, existing history).
4. **Pressure backfill for WeatherNext and IFS/AIFS: approved** (read-only study, 8-station
   pilot from the plan, §6). Yr pressure starts with M1.
5. **Scorecard prototype: revise** (list below), then commit validated steps. Do not push.

### Scorecard implementation — 2026-10-14

- The approved revision list is in docs/reviews/REVIEW_2026-10-14.md; it supersedes the earlier pending design approval. Apply the journal style to all sections, show the blend only for a better verdict, and keep published forecasts visually primary.
- Land/offshore summaries use the existing height metadata and selected paired data, with at least seven days. Unknown classifications are omitted; counts are descriptive, not significance tests. Keep height/lake caveats with station differences.
- Preserve full WeatherNext attribution text beside value charts as footnotes. Commit validated steps without pushing.

## Simplified Yr archive implementation — 2026-10-14

- docs/reviews/REVIEW_2026-10-14.md owner approval supersedes the broader archive plan for M1: separate private Git repository, existing WX_STATE_KEY, no durable retry spool, raw Yr and simple manifests only. Enable only after separate owner OK.
- Receipt windows are UTC 08:30–13:00 and 20:30–01:00 (end exclusive). Collection start, request start and response receipt must fit the same slot. First successfully published response per station is frozen; later normal collections fill only missing stations. Keep every response's actual acquisition times and identify multi-attempt slots explicitly; they are not simultaneous network snapshots.
- Use an immutable first-slot cutoff; never manufacture missing slots before activation or reopen finalized slots. Record missing/partial closure at the next successful collecting run. If no network was captured during the slot, disclose use of the network at detection.
- Gzip then Fernet; all raw objects/attempt/closure manifests encrypted. Unknown/raw fields and numeric precision retained as exact response JSON bytes. Request metadata uses only endpoint, coordinates, actual timestamps/status and a caching-header allowlist; no contacts/tokens/cookies.
- Archive publication is additive, normal fast-forward Git with byte-for-byte readback of newly added files. Failed uploads are retried by fresh collection only within the existing window. Archive status must not influence the main weather-source success gate or alter history/state/scoring. Setup is documented in SETUP_YR_ARCHIVE.md.

## Plans consolidated — 2026-10-15

- PLAN_FORECAST_ARCHIVE.md is the single forecast plan; its one-page summary leads. docs/plans/FORECAST_PLAN.md is marked replaced and kept as a record. References to proposals "in docs/plans/FORECAST_PLAN.md" (complete 48-hour capture, fixed daily forecast) now mean that summary.
- Where the 14 Oct design audit body conflicts with the summary or the 14 Oct owner decisions, the summary and decisions win.

## Four-product findings: page suggestions — 2026-10-16 (owner)

Owner decisions on the three suggestions in docs/findings/FINDINGS_FOUR_PRODUCT_2026-10-15.md:

1. **ECMWF comparison on the page: on hold.** Do not add IFS/AIFS scores or a "Yr and WeatherNext
   beat ECMWF" statement yet. Rerun the four-product comparison at 30 paired days (about 27 Oct)
   and decide again then, only if the ranking holds. Reasons: 17 days of one autumn period, and
   run age favours Yr (~0.6 h versus 8–10 h for the ECMWF products).
2. **The page's blend stays Yr + WeatherNext only.** Never add IFS or AIFS to the published
   average: in the comparison it made the average worse, and on land no better than Yr alone.
3. **No page change for offshore.** The existing land/offshore filter and map counts already show
   WeatherNext ahead of Yr offshore. No wording that calls Yr the weakest offshore product until
   30 paired days and winter data confirm it.


## Winter readiness — 2026-10-23 (owner chose the suggested defaults)

Plan: docs/plans/PLAN_WINTER_READINESS.html. Owner: "Build with the suggested default for all five decisions."

1. **Precipitation phase** from the observed 2 m temperature at the hour: snow at 0 °C or below,
   rain at 2 °C or above, mixed between (`cloud/summarize.py` `phase()`). Shown as three wet-hour
   rows in the Patterns table. A proxy, not a present-weather sensor.
2. **The rain headline keeps all wet hours**; the rain card says gauges catch less snow in wind.
   No snow correction of gauge values.
3. **Calm nights use observed wind only** (night 17–05 UTC, wind below 2 m/s). No cloud collection.
4. **No "Calm nights" row on the page** until the owner decides after the study.
5. **Frost nights wait** for WeatherNext snapshots, so one run covers the whole night for both
   providers. The freezing card scores hours, now with the height-adjusted line (land only).

The lapse rate stays 6.5 °C/km. The calm-night study (docs/findings/FINDINGS_WINTER_INVERSION_2026-10-23.md)
reruns about the 1st of Nov–Mar; the owner decides after the January run. Never fit a lapse rate
or calm-night rule on the data that judges it.


## Collect failure alerts — 2026-10-23 (owner)

The collect workflow turns red (and GitHub emails) only when the same source has errors in
2 collect runs in a row (`health.FAIL_AFTER_RUNS`). A one-off error is still logged by the check
step and shown in health.json, but does not fail the run. Open-Meteo requests retry on timeouts,
connection errors and truncated replies as well as 429/5xx.

## ECMWF note on the page — 2026-10-26 (owner)

The 26 Oct rerun (docs/findings/FINDINGS_FOUR_PRODUCT_2026-10-26.md, 29 days, 27 Sep–25 Oct) confirmed the
15 Oct ranking. Owner chose option 1: "legg inn den korte ECMWF-merknaden på siden med
forbeholdet om varselalder".

- The page gets one static, dated note in "How to read this fairly": over 29 autumn days, IFS and
  AIFS were behind Yr and WeatherNext at 6–48 h across the network, and AIFS beat IFS, with the
  run-age caveat (Yr under an hour old, ECMWF 9–10 h). No ECMWF scores, charts or live figures.
- The note is a one-off check and is not updated automatically; revise or remove it if a later
  rerun (for example with winter data) changes the ranking.
- Unchanged from 16 Oct: the published blend stays Yr + WeatherNext only, and no wording calls
  Yr the weakest offshore product before winter data confirm it.

## Ormen Lange stays active until 1 Dec — 2026-10-29 (owner)

Since 15 Oct 10:00 UTC every hourly SN76933 temperature in Frost has qualityCode 6 ("very
uncertain, model data": MET fills in model values). Frost still lists the station with no
validTo, so the 12 Oct retirement rule ("a station that Frost no longer has") does not apply.
Owner: "Ja, enig i å vente til 1. desember med Ormen Lange."

- Keep `"active": 1`. `cloud/frost.py` already requests only qualityCodes 0–4, so code-6 values
  never enter history; the map shows the station's missing-measurement ring.
- Re-check about 1 Dec. If Frost still has only code 6, set `"active": 0` in
  `config/stations.json` under the 12 Oct rule; its past rows stay in the scores.
- The 180 rows (23 target hours, 15 Oct 10:00 – 16 Oct 08:00 UTC) scored from the failing sensor
  before MET re-flagged them stay in history (immutable). Exclude them in any future
  QC/observation-vintage dataset.

## Repository layout: live code in the root, retired code in legacy/ — 2026-11-12 (owner)

Before an outside review the owner asked to tidy the repository ("Ja, rydd først").

- `legacy/` holds the retired PC collector and its docs, moved unchanged. It is reference only;
  it cannot run (its database is lost) and is not maintained or restarted.
- `docs/findings/`, `docs/reviews/`, `docs/plans/` hold one-off analyses, outside reviews and
  finished or replaced plans. New findings and reviews go there; active plans stay in the root.
- The root keeps the live system (`cloud/`, `site/`, `history/`, `config/`, workflows, local
  tools) and the handoff and setup documents.


## Owner decisions on the November review — 2026-11-13 (owner)

The owner answered the five decisions in `docs/reviews/REVIEW_2026-11_fable.md`:

1. The gate retries at the next 30-minute tick when Yr or WeatherNext delivered no rows: **yes**.
2. The verdict test resamples blocks of consecutive days instead of single days: **yes**
   (part B; done, see below).
3. Cadence between collections: **2.5 hours**.
4. Hit-rate limits 1 °C for temperature and 2 m/s for wind: **yes** (part D; not exported yet).
5. Norwegian by default with an English toggle, and the name "Google (WeatherNext)": **yes**
   (part C; done, see below).

Each part is implemented in its own session and noted below when done.

### Gate: complete runs and a steady 2.5 h — 2026-11-13 (decisions 1 and 3)

- `health.due` now asks whether the **last run was complete**: every enabled forecast source
  (Yr, WeatherNext; `health.FORECAST_SOURCES`) delivered at least one row. If not, the next tick
  collects again. Frost alone is not enough, and ECMWF (not published) does not count. A paused
  WeatherNext (`enabled: false`) is not required.
- When the last run was complete, the gate skips until it is `MIN_GAP_MIN` = **145** min old
  (was 150 since the last *successful* run). The timer ticks every 30 min and the gate runs a
  second or two before the previous run's own timestamp, so 150 lost to jitter and the real
  cadence was 2.5 or 3 h. 145 makes it a steady fifth tick.
- Unchanged: `last_success` and `last_run_failed` on the page still use "any source delivered";
  the health line's expectation stays `RUN_EVERY_H` = 3 (lenient, so retries or a late tick
  never show a false "collection gap"); `FAIL_AFTER_RUNS` = 2; the hourly cron fallback.
- A long forecast outage now means a collect every 30 min until it ends. That is intended:
  every missed forecast snapshot is lost for good. No retry was added inside a run.

### Locked dependencies — 2026-11-13 (review finding 3)

- CI (`collect.yml`, `tests.yml`) installs `cloud/requirements-lock.txt`: exact versions of all
  34 packages, the set the 179 cloud tests pass with today (pandas 2.3.3, numpy 2.5.2,
  earthengine-api 1.7.43 …), checked to resolve unchanged on Linux / Python 3.12.
  `cloud/requirements.txt` keeps the allowed ranges.
- Upgrades are deliberate and alone in their commit: install the new versions in a fresh
  environment, run all cloud tests, write the lock, commit (that triggers `tests.yml`).
- `test_dependencies.py` fails when the installed versions differ from the lock, so a passing
  run in CI proves the collector's versions were tested.

### Notable days: three per month and type — 2026-11-13 (review finding 4)

- The fixed bars stay (rain day ≥ 20 mm, land wind ≥ 15 m/s, cold ≤ −5 °C) as the minimum.
  Of the days that meet them, only the **3 most extreme of each type in each calendar month**
  (UTC) are notable (`replay.KEEP_PER_MONTH`), ranked by the measured headline value; a tie goes
  to the newer day. Then, as before, the 30 most recent plus the 5 most extreme of each type.
- Chosen over a per-station percentile because it is stable as history grows, easy to state on
  the page, and still uses measurements only, never forecast errors.
- Up to 9 notable days per month; earlier replays that drop out are rebuilt from history if the
  rule changes again. History is untouched.

### Seven unread exports removed — 2026-11-13 (review finding 7)

- The export no longer writes `trend.json`, `stations.json`, `calibration.json`, `patterns.json`,
  `rain.json`, `bias.json` or `steadiness.json` (and deletes stale local copies). The page reads
  the same content per period from `views.json`; checked before removal that nothing else did
  (`site/`, `private_forecast/`, `project_hq/`, the UI tests and the work scripts read none of them).
- The old files scored rain with WeatherNext's mean while the page uses the median; removing
  them removes that trap. `leaderboard.json`, `views.json`, `summary.json`, `events.json`,
  `meta.json`, `health.json` and `recent/` are unchanged. The live site drops the seven files
  at the next deploy after a push.

### Norwegian front page, simple layer — 2026-11-13 (decision 5, review part C)

- The page opens on a **simple layer**, Norwegian by default (`lang="nb"`), with a NO | EN toggle
  (remembered; `?lang=en` works). Text lives in one table (`TXT` in `site/app.js`); numbers and
  dates use `Intl` with `nb-NO` / `en-GB` and Oslo time. The services are "Yr" and
  "Google (WeatherNext)", shortened to "Google"; WeatherNext is explained once in the intro.
- Content, all from data already exported: the verdict table (temperature, wind, rain at 6 h,
  tomorrow, 2, 5 and 10 days; all days; rain uses Google's median, as on the page) with story
  sentences built from the same verdicts; forecast vs measured for the last 7 days (Oslo by
  default, Bergen, Trondheim, Tromsø first); a day-by-day calendar (a day is "about equal" under a
  5 % gap, a display rule stated under it); the blend tip only where `verdict_avg` is "better";
  frost icons (hit share and false alarms, 24 h); three plain fairness lines with "Les mer".
- **Only the existing verdict names a winner.** The calendar, frost icons and station sentence
  are descriptions with no winner styling; where the calendar count points another way than the
  verdict, the page says so in words.
- **Status is split.** One line says when the page was updated; it turns amber only when the last
  run failed, there was no run for 8 h, or Yr, Google or Frost erred in 2 runs in a row
  (`health.json` → `failing`, new). A neutral line says how many stations report and names the
  silent ones; amber only if more than one in five are silent (the old detailed health line uses
  the same station rule).
- **Nothing was removed.** All earlier cards are behind "Vis kart, alle stasjoner og detaljerte
  tall" (remembered; `?visning=detaljert` opens them) and are still in English for now; the page
  says so in Norwegian. Google's required notice stays in English under every chart that draws
  Google's values, with a Norwegian sentence before it; all attribution lines are also under
  "Kilder og vilkår" on the front page.
- Not done here (part D): hit rates within 1 °C / 2 m/s and the dumbbell chart. Not done at all
  yet: translating the detailed cards, building the monthly text in the browser, `public_note`
  per station.

### Verdict test: blocks of 4 consecutive days — 2026-11-13 (decision 2, review finding 2)

- `summarize.bootstrap_diff` now resamples **blocks of 4 consecutive scored days** (circular
  block bootstrap, `BLOCK_DAYS` = 4) instead of single days. Same 2000 resamples, seed and 95 %
  rule. Scores, pairing, cohorts, thresholds and the blend are unchanged; only the interval
  around the difference moves.
- **Why.** Neighbouring days are correlated (weather regimes; one forecast run feeds several
  target days). Measured on all 69 days (5 Sep–12 Nov), the median lag-1 autocorrelation of the
  daily WeatherNext − Yr difference is 0.34, 0.34–0.51 for temperature and wind up to 3 days.
  Single-day resampling treated the days as independent and made the intervals too narrow.
- **Why 4, fixed.** The AR(1) plug-in rule (2ρ/(1−ρ²))^(2/3)·n^(1/3) gives 3.4 now (ρ 0.34,
  n 69), about 4.2 for temperature and wind, 3.7 at 90 days and 4.7 at 180. 4 was chosen from
  the autocorrelation before the verdicts were compared and is not tuned on them. It is
  revisited only if the measured autocorrelation changes, with a dated note here.
- The monthly verdicts and the steadiness verdict use the same function and change with it.
  The blend's test (`bootstrap_gain`) still uses single days: the owner chose to leave it
  unchanged (14 Nov 2026); it can be raised again later.
- **Verdicts that changed** (all data to 12 Nov; before → after, 95 % interval):
  - Temperature, 1 day, last 30 days: WeatherNext ahead (−0.107 … −0.016) → too close to call
    (−0.125 … +0.003).
  - Rain median, 12 h, all days: Yr ahead (+0.001 … +0.010) → too close to call (−0.001 … +0.011).
  - Revision size, temperature, 7 → 5 days (last 30 days): too close (−0.209 … +0.012) →
    WeatherNext steadier (−0.201 … −0.004).
  - October, temperature 2 days: WeatherNext ahead (−0.110 … −0.018) → too close (−0.132 … 0.000).
  - September, temperature 3 days (10 days of data): too close (−0.136 … +0.017) →
    WeatherNext ahead (−0.121 … −0.000).
  The other 127 exported verdicts and all other monthly cells are unchanged.

## Retire Ormen Lange (SN76933); keep Ytterøyane Fyr (SN57770) — 2026-12-08 (owner)

Following the 29 Oct check-back rule, both stations were checked against all 93 scored days
(through 6 Dec 2026) and the owner approved retiring Ormen Lange:

- **Ormen Lange (`SN76933`):** zero valid observations since 16 Oct 08:00 UTC (51 consecutive
  missing days). Set `"active": 0` in `config/stations.json` under the 12 Oct retirement rule
  (48 active stations remain). Its historical rows stay in `history/` and aggregate scores.
- **Ytterøyane Fyr (`SN57770`):** silent 2–22 Nov (21 days), recovered on 23 Nov and reporting
  temperature and wind continuously through 6 Dec. Kept `"active": 1`.

## Stage 1 backend, data safety and CI hardening — 2026-12-13 (owner approved)

Following the three blind December 2026 reviews (`docs/reviews/REVIEW_2026-12_{opus,gpt,gemini}.md`):

- **Publish before export (`collect.yml`, `cloud/run.py`):** `collect.yml` runs `python -m cloud.run collect-score` before `persistence publish` and `python -m cloud.run export` once *after* `publish`, so an export crash can never discard newly collected forecast snapshots. `allow_nan=False` is enabled on all exported JSON files (`summarize.py`, `health.py`).
- **Scoped CI secrets & locked wheels (`collect.yml`, `tests.yml`):** `WX_STATE_KEY` and `GH_TOKEN` are scoped only to the Python steps that need them (removed from job-level `env`, so `pip install` never sees secrets). Both workflows install with `pip install --no-deps -r cloud/requirements-lock.txt`. `tests.yml` now watches `config/**` and `private_forecast/**`, runs `private_forecast/tests`, and checks `node --check site/app.js`.
- **Per-variable early-finalization floor (`cloud/score.py`):** On the full network (≥20 stations), early finalization (`now < deadline`) requires overall ≥80% coverage *and* per-variable floors (`t ≥ 75%`, `w ≥ 60%`, `p ≥ 40%` of expected station-hours) so a lagging Frost `PRECIP` request waits up to the 72 h deadline instead of sealing 0% rain into immutable `history/`.
- **Full-variable pairing priority (`cloud/score.py`):** `score_targets()` ranks `has_full` (both providers have `t`, `w`, and `p` inside `PRECIP_HORIZONS`) ahead of `has_both` (`t`-only), before `dist` and `fetched_at`, still 100% independent of observations and errors.
- **Clean-window Frost QC revocation & conflict exclusion (`cloud/store.py`, `cloud/frost.py`):** On a zero-error non-empty Frost fetch, `State.add_obs()` replaces active-station observations inside `[fetch_start, fetched]` so MET QC downgrades clear bad spikes before finalization (partial fetches keep the additive fallback). `frost.parse_rows()` nullifies conflicting distinct values at the same `(station, time, element)` while keeping identical duplicates.
- **Polite retries & bounded partial-outage gate (`cloud/yr.py`, `cloud/frost.py`, `cloud/health.py`):** `yr.fetch` (2 tries) and `frost.fetch` (3 tries, `requests.Session`) retry transient `429/5xx`/network errors. `health.due` allows up to `MAX_PARTIAL_RETRIES = 2` quick 30-min retries when Yr has errors with <90% station coverage or WeatherNext has partial errors, then falls back to the 145-min cadence.
- **WeatherNext 2-RPC run discovery & `needed_max` (`cloud/weathernext.py`):** `EarthEngineSource.hours_since()` reads `(start_time, forecast_hour)` availability in one RPC per collection (2 RPCs total instead of ~18) and requires synoptic hours only through `ceil(max(HORIZONS) + HORIZON_TOLERANCE + age)` instead of unused days 11–15.
- **Persistence & archive resilience (`cloud/persistence.py`, `cloud/archive.py`):** `persistence.publish()` skips `git push` to `main` when zero new history commits exist and retries once on a concurrent `main` push race. `archive.Capture` adopts an open slot's recorded station index if stations are retired/added mid-slot, while still failing closed on policy or station-coordinate changes.

## Stage 2 statistical upgrades and additive exports — 2026-12-13 (owner approved)

All changes below are purely additive on `site/data/*.json` (existing webpage stays compatible) and never touch `history/`:

- **Blend bootstrap (`cloud/summarize.py:bootstrap_gain`):** Upgraded from single-day IID resampling with a fixed full-sample `best` comparator to the same circular 4-day block bootstrap (`BLOCK_DAYS = 4`) using `np.minimum(a_yr, a_wn)` dynamically inside each resample. Checked before/after on all 99 days (5 Sep–12 Dec, 778,618 rows): every 6 h–72 h temperature blend (`+4.0%` to `+12.5%`) and 6 h–120 h wind blend (`+2.6%` to `+8.8%`) remains `"better"`; only 1 of 32 cells changed (`w 240h last30`: `[-0.002, +0.026]` → `[+0.001, +0.017]`).
- **Part D hit rates (`HIT_LIMITS = {"t": 1.0, "w": 2.0}`):** Exported `hit_yr`, `hit_wn`, `hit_avg` in `leaderboard.json` and `hit_limits` in `meta.json` (13 Nov owner thresholds).
- **Forecast age & always-dry reference:** Exported median model run age at fetch (`age_yr_h`, `age_wn_h`) and rain `mae_zero` in `leaderboard.json`, plus equal-age curve `by_age` and synoptic-hour cohort `synoptic` (`00/06/12/18 UTC`) in `views.json`.
- **Pure 80% Interval Score (`summarize.interval_score`):** Exported proper Winkler/Interval Score on `(p10, p90)` alone alongside legacy `pinball` in `views.json → calibration`, removing the fabricated Yr `p50` proxy.
- **24 h Model Disagreement (`DISAGREEMENT_EDGES = (1.0, 2.5)`):** Fixed pre-registered bins `< 1`, `1–2.5`, `≥ 2.5` (°C / m/s) exported retrospectively in `views.json → disagreement` with MAE and bracketing rate.
- **Station presentation metadata (`meta.json`):** Added friendly `label`, `region`, `kind`, and `retired_stations` without altering `config/stations.json` coordinates or active IDs.

## Winter test 2027: rules fixed in advance — 2026-12-21 (owner approved)

**Status:** approved by the owner on 2026-12-21 and pushed to GitHub before the test period starts
(**1 Jan 2027 00:00 UTC**), so the public history shows the rules came before the data.

**Why:** the 24 h findings on the page were found and measured on the same days (5 Sep 2026 onward).
This test checks them on days nobody has seen. The Stage 2 disagreement bins were fixed in advance,
but their published results are retrospective; this is their first test on new data.

### Common rules

- **Days:** UTC target days 1 Jan – 31 Mar 2027 (90 days). No earlier day counts.
- **Horizon:** 24 h only, with the existing pairing (`cloud/score.py`, same fetch, ±3 h).
- **Rows:** hours where the observation and both forecasts exist. Hours are pooled, as on the page.
- **Stations:** the 48 stations active on 31 Dec 2026. Stations added later do not count. A retired
  station keeps the rows it has. "Land" means not marked offshore (36 stations).
- **Forecasts:** Yr as published. WeatherNext mean for temperature and wind, median for rain. The
  height-adjusted line is not part of the test, whatever is decided about it in January.
- **Uncertainty:** circular 4-day block bootstrap over days (`block_indices`), 10,000 resamples,
  seed 1, **99%** intervals. With six tests, 99% each keeps the chance of any false "confirmed"
  result to about 6% or less; 95% each could let it reach about 30%.
- **Minimum data:** a test needs at least 75 target days with paired rows. Otherwise its result is
  "not enough data"; the period is not extended.

### The six tests

| # | Question | Measure | Confirmed when the whole 99% interval is |
|---|---|---|---|
| 1 | Does the Yr + Google average beat both on temperature? | `bootstrap_gain`, all stations | above 0 |
| 2 | Does it beat both on wind? | `bootstrap_gain`, all stations | above 0 |
| 3 | Who is closer on temperature on land? | MAE(Google) − MAE(Yr), land | above 0: Yr; below 0: Google |
| 4 | Who is closer on wind on land? | MAE(Google) − MAE(Yr), land | above 0: Yr; below 0: Google |
| 5 | Who is better at saying whether it will rain? | ETS and Peirce score, see below | on the same side of 0 for both scores |
| 6 | When temperatures differ by ≥ 2.5 °C, is the truth usually between them? | Share of those hours with the observation between the two forecasts (ends included), all stations | above 50% |

- The average is always 50/50. No weights, thresholds or bins are tuned.
- If an interval includes the limit, the result is "too close to call". If it lies wholly on the
  wrong side in tests 1, 2 or 6, the result is "contradicted".
- Tests 3 and 4 use land because offshore stations supply about a quarter of the rows and can decide
  the all-station result. All-station and offshore figures are reported beside them, without a verdict.

### Rain (test 5)

Hourly rain MAE rewards dry forecasts: at 24 h, always forecasting 0 mm (0.113) beats both Yr and
Google (0.123 each). Test 5 therefore scores wet or dry hours, where always forecasting dry gets 0.

- **Wet hour:** more than 0.1 mm, for the observation and the forecast alike (`WET_THRESHOLD_MM`).
- With H = hits, M = misses, F = false alarms, C = correct dry hours, N = all hours:
  - **ETS** = (H − R) / (H + M + F − R), where R = (H + M)(H + F) / N.
  - **Peirce** = H / (H + M) − F / (F + C).
- Each resample adds up the daily H, M, F and C, then takes the score difference, Google − Yr.
- **A winner needs both scores.** If only one is clear, or they disagree, the result is "a trade-off"
  and the page gives each service's caught hours and false alarms instead of a winner.
- **Reason, stated openly:** the choice of score is known to matter. On the 95 days so far ETS
  slightly favours Yr and Peirce favours Google, so choosing one now would nearly choose the winner.

### What is already known (24 h, all days through 20 Dec 2026)

| # | Result so far |
|---|---|
| 1 | Average 11.9% better than the better single service (95% interval 10.0 to 13.7%) |
| 2 | Average 8.7% better (7.5 to 9.4%) |
| 3 | Yr 1.315, Google 1.348 °C; not tested |
| 4 | Yr 1.606, Google 1.744 m/s; not tested |
| 5 | ETS: Yr 0.342, Google 0.333. Peirce: Yr 0.602, Google 0.703. Caught: 70% / 86%. False alarms: 51% / 56%. 30 stations, all on land |
| 6 | 64.7% between them, in the 11.7% of hours with a gap of at least 2.5 °C |

### During and after the test

- The page keeps updating as usual. Interim figures may be looked at, but no test result is announced
  or acted on before 31 Mar is scored, and the rules do not change because of them.
- **Fixing a bug:** allowed if it applies to both services alike. Record it here with before and after
  figures, and never rewrite `history/`.
- **A provider changes its model:** the test continues. Record the date and also show the results
  before and after it, without separate verdicts.
- Run the evaluation once, in early April, and report all six results, including any that contradict
  the page. Everything else (other horizons, single months, stations) is labelled exploratory.
- **Consequences:** a finding that is not confirmed loses its place in the front-page summary, or is
  reworded to say so. The front-page rain row switches from hourly amount to the test 5 result,
  whoever it favours; rain amount stays under Analyse.

### Script and clarifications — 2026-12-21, before the test period

`cloud/winter_test.py` carries out the rules above, with all constants and the station list fixed in
the file. It refuses to run the real test until 31 Mar 2027 is scored, and its trial mode refuses
days from 1 Jan 2027 on. Writing it settled three details; no rule changed:

- **Test 5:** if neither rain score is clear, the result is "too close to call". "A trade-off" is for
  one clear score, or two that disagree.
- **Test 6:** the days are all days with paired temperature rows, also those without a large gap.
- **Interval:** the 0.5th and 99.5th percentiles of the resamples. Verdicts use unrounded values.

Trial on the autumn days (targets 5 Sep – 20 Dec 2026, 95 paired days, the 48 fixed stations). These
days are already known and do not count towards the test:

| # | Value | 99% interval | Result under these rules |
|---|---|---|---|
| 1 | Average 12.1% better | 9.7 to 14.2% | confirmed |
| 2 | Average 8.6% better | 7.1 to 9.6% | confirmed |
| 3 | Google − Yr +0.034 °C | −0.022 to +0.089 | too close to call |
| 4 | Google − Yr +0.138 m/s | +0.074 to +0.201 | Yr |
| 5 | Google − Yr: ETS −0.008, Peirce +0.101 | −0.019 to +0.004, +0.080 to +0.128 | a trade-off |
| 6 | 64.7% between | 61.2 to 68.6% | confirmed |

## Height-adjusted line stays, with a note at three stations — 2026-12-30 (owner)

This settles the choice left open on 23 Oct ("Winter readiness"). Evidence:
`docs/findings/FINDINGS_WINTER_INVERSION_2026-12-30.md`.

- **The line stays as it is:** a fixed 6.5 °C/km for all land stations, "our estimate", nothing fitted
  to our data. No published figure changes.
- **Røros, Grønliheia (E134) and Karasjok get a note** in place of the usual height text: Google is
  already too warm there and the adjustment made the average error larger (23 Oct – 29 Dec 2026).
  The list is `ADJ_FAILS_IDS` in `site/app.js`. It changes text only and never a score.
- **Rejected:** leaving the three unadjusted (hand-picked exceptions), and switching the adjustment
  off on calm nights (it still helps at the other nine stations).
- There is still no "Calm nights" row on the page. The February and March reruns may change the note.

## Scoring waits while Frost is down — 2027-01-01 (owner approved)

- **Rule:** if the latest collect got errors or no rows from Frost, no day is sealed until a later
  collect gets a clean answer. The existing limit still applies: day-end +72 h, then the day is written with
  what exists, marked `late_finalized` and `frost_failed`. Coverage floors are unchanged.
- **Why:** day files are immutable. Frost was down 05:07–10:07 UTC on 1 Jan, and 31 Dec was sealed at
  07:37 with 1,007 of 1,152 station-hours (87.4%). After recovery 1,029 existed (89.3%), so 22 were lost
  for good. The other missing readings never arrived; the outage did not cause them.
- **31 Dec is left as it is** (history is never rewritten). It is outside the winter test.
- **Winter test:** no rule, station list, period or pairing changes. The fix only decides when a day is
  sealed, and was made before any test day was scored.
