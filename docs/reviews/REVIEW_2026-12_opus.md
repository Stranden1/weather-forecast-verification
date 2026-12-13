# Review 2026-12: Yr vs Google WeatherNext (Opus, blind)

Reviewer: Claude Opus 5.5, 12 Dec 2026. Written to `BRIEF_REVIEW_2026-12.md`. Report only: no code,
config, workflow, doc or `history/` file was changed.

**What I looked at**

- All of `cloud/` (collectors, pairing, scoring, export, health, persistence, archive), both workflows,
  `config/stations.json`, `private_forecast/`, and `site/index.html`, `style.css` and `app.js`.
- The handoff files (`AGENTS.md`, `WORK_STATUS.md`, `PROJECT_STATUS.md`, `NEXT_STEPS.md`,
  `DECISIONS.md`), plus `SCORING.md`, the November review and the 26 Oct four-product findings.
- The public JSON from the run of **2026-12-12 19:41 UTC**: 98 scored days (5 Sep to 11 Dec),
  769,410 paired rows, 48 active stations, all sources healthy.
- The live page in a browser at 1280 px and 375 px, in light and dark mode, Norwegian and English.
- The unit tests: `python -m unittest discover -s cloud/tests` ran 199 tests, all passing. It printed
  the known pandas and NumPy deprecation warnings.

**What I did not do:** decrypt `history/`, read `.env` or `WX_STATE_KEY`, or open any other
`REVIEW_2026-12_*.md`.

Unless a section says otherwise, numbers are all-time values from the live JSON. Temperature is in °C,
wind in m/s and rain in mm per hour. "Lead" or "ahead" means time from when the forecast was saved to the
hour it forecasts.

---

## 1. Executive summary

- **The pipeline is careful and mostly sound.** Pairing, write-once history, the leased state branch
  and the day-block bootstrap all hold up. I found no correctness bug in scoring. The biggest
  operational risk is an ordering issue. The page export runs *inside* the collect step, before the
  encrypted state is published. If the export ever crashes, every run's new forecast snapshots are lost
  until someone fixes it, and forecasts cannot be fetched again later. This takes one line to fix.
- **The fairness story has one gap that matters.** The page says both forecasts get "the same head
  start". For a reader that is true: they get what each app showed at the same moment. For the models it
  is not true. Google's model run is on average about **7 hours older** than Yr's when we save it (7.6 h
  against 0.6 h). A rough equal-age comparison suggests that Yr's win at 6 hours is mostly this age
  advantage. The page already states ECMWF's run-age handicap but not Google's. Say it and show it, and
  keep the headline as it is. The headline answers the user's real question: which app should I trust
  right now?
- **The rain verdict rests on a metric that "never rain" nearly ties.** 87% of hours are dry. A forecast
  that always says 0 mm gets about the same hourly error as both providers, which `SCORING.md` already
  admits. Today the public rain cells are decided by that metric. Pre-register an event-based rain score
  and judge it only on future data.
- **The page looks generated because it is two products stitched together.** A Norwegian summary is
  followed by an English dashboard that restarts with its own hero, status chip, tagline and naming
  ("Google" becomes "WeatherNext"). Every section has the same kicker, card, toggle and footnote rhythm,
  with saturated verdict tiles and a legal wall below the first chart. The fix is two deliberate modes,
  **"Kort fortalt | Bak tallene"** ("The short version | Behind the numbers"), sharing one visual
  grammar. Section 4 gives a buildable spec.
- **Product: go deeper, not wider.** Keep Norway, keep the two-way duel in public, and add ECMWF (AIFS)
  only as a labelled reference panel for Weather Nerd mode. Turn the blend from a tip into guidance by
  horizon, and publish a *retrospective* disagreement study. Live disagreement stays private under the
  WeatherNext terms. The best showpiece is a methods page with an open, citable copy of the finalized
  scores. The owner and the terms must approve it first. It would also remove the single-key risk to the
  only record.

---

## 2. Top 5 highest-leverage improvements

| # | Improvement | Why it matters | Effort |
|---|---|---|---|
| 1 | **Run the page export only after publishing** (Track 1 #1) | Today an export crash loses each run's forecast snapshots, and those cannot be fetched again. The step already runs a second time after publishing, so the first one is redundant. | **S**: one workflow line, plus a test of the step order |
| 2 | **Show forecast age** (Track 1 #2): one fairness line, the age per provider in the JSON, and an equal-age view for Weather Nerds | This is the one fairness fact the page leaves out, and it changes how the 6-hour result should be read. The data already exists (`yr_issued`, `wn_issued`, `fetched_at` in scored rows). | **S** copy and export, **M** equal-age chart |
| 3 | **Redesign the everyday mode, with a mode switch in the header** (Track 2) | Removes the stitched-together second hero and the "details are English only" seam. It gives ordinary readers an answer, guidance and their own area in under 1,500 px on mobile. | **M–L** |
| 4 | **Pre-register a rain event score and show an "always dry" reference** (Track 1 #3) | Stops the public rain verdict from resting on a metric that rewards never forecasting rain. | **S** code; the owner chooses and dates the decision first |
| 5 | **Make a copy of the finalized scores that the key does not lock, ideally as an open dataset** (Track 1 #5, Track 3) | Without it, one lost secret means losing the entire record, as happened to the local database in October. As an open dataset it is also the strongest showpiece and covers the planned backup recovery test. | **M**, after an owner and terms decision |

---

## 3. Track 1: Backend, data, operations, statistics (ranked by impact)

### 1. The page export runs before the state is published, so an export failure loses forecast snapshots

- **Location:** `.github/workflows/collect.yml:65-78` (step "Collect, score, export" runs
  `python -m cloud.run all`). `cloud/run.py:126-133` (`all` runs collect, then `score.finalize`, then
  `summarize.build` and `health.write`). `collect.yml:80-82` (publish), `collect.yml:84-86` (export again).
- **What goes wrong:** `all` includes the export. If `summarize.build` throws, the step fails. Possible
  causes are a pandas or NumPy change (deprecation warnings are already printing), an empty cohort edge
  case, a malformed row, or running out of time inside the 40-minute job limit. The publish step only has
  `if: steps.due.outputs.run == 'true'`, so it is skipped after a failure. The new pending forecast
  snapshots and the score progress from that run are then never pushed to the `state` branch. Frost can
  send the observations again, but **forecast snapshots cannot be fetched again later.** An export bug is
  usually deterministic, so every run fails the same way. Each run loses its forecasts until a human
  notices.
- **Confidence:** High for the mechanism. How often it happens depends on export bugs, and none exists
  today.
- **Fix:** Change line 78 so that step runs only `collect` and `score` (two calls, or one new
  `collect-score` choice in `run.py:99`). Keep the export after publish (lines 84-86) as the only export,
  and give it `continue-on-error`, or make sure a failure there cannot block `check`. A small test
  (`cloud/tests/test_dependencies.py` already reads `collect.yml`) should assert that no export runs
  before publish. Also, the page then always shows confirmed history, which is what the step names already claim.

### 2. The page leaves out forecast age, and "same head start" misleads

- **Location:** `site/index.html:229-230` ("Same moment, same head start…"),
  `site/app.js:233` ("Both forecasts come from the same moment, so each gets the same head start."), and
  the fairness bullets `app.js:919-923` and `982-986`. Those list three points (home ground, ensemble
  average, 5 km squares) but not age. The ECMWF note at `index.html:245-249` *does* give ECMWF's 9–10 h
  run age. No age is exported: `cloud/summarize.py:149-184` (`stats`) has no age field, although
  `cloud/score.py:30` keeps `yr_issued` and `wn_issued` on every scored row.
- **What goes wrong:** Lead is measured from when *we* saved the forecasts. At that moment Yr's latest
  update is on average 0.6 h old and Google's run 7.6 h old (`docs/findings/FINDINGS_FOUR_PRODUCT_2026-10-26.md:65`).
  So "6 hours ahead" means about 6.6 h after Yr was issued and about 13.6 h after Google's run started. A
  rough equal-age check on the live numbers:
  - Google at "6 h" (about 13.6 h from its run) has a temperature error of 1.077. Yr at "12 h" (about
    12.6 h from its update) has 1.068. These are nearly equal, so Yr's clear 6-hour win (0.984 against
    1.077) is **largely an age effect.**
  - Wind still leans Yr: Google 6 h 1.583, Yr 12 h 1.544. Rain is about equal: 0.122 and 0.120.

  This is a back-of-envelope comparison, not a test. Stations, hours and days differ between the two
  cohorts.
- **Confidence:** High for the facts. Medium for the interpretation.
- **Fix:**
  1. **Copy, now.** Replace "Same moment, same head start" with "Same moment" and add a fourth fairness
     bullet in both languages (wording in §4.6). It should say that Google's run is about 7 hours older
     when saved, and that this is part of what a reader would actually get.
  2. **Export.** Add `age_yr_h` and `age_wn_h` (median hours from issue to target, and from issue to
     fetch) per variable and horizon in `stats()`. These are computed from columns that already exist.
  3. **Weather Nerd view.** Add an "error by hours since issue" curve per provider, in fixed 6-hour bins.

  Do **not** change the headline comparison. It is the right question for readers, and changing it would
  be judging on the same period used to pick the change.

### 3. The rain verdict uses hourly MAE, which "always dry" almost ties

- **Location:** `cloud/summarize.py:149-184` (`stats`, `median_ci` and `verdict_50`) and `:350-366`
  (rain leaderboard). `site/app.js:998-1000` (`pick` uses `mae_wn50` and `verdict_50` for rain). The
  issue is already documented in `SCORING.md`.
- **What goes wrong:** At 6 hours only 12.7% of hours are wet (7,237 of 57,041). Hourly MAE is therefore
  mostly decided by how close each forecast stays to 0 in dry hours. My estimate of always-dry MAE is
  about 0.10–0.13. Yr scores 0.117 and Google's median 0.122, so a forecast that never rains is level
  with both. Google's *median* beats its *mean* (0.122 against 0.139) because the median is drier: its
  bias is +0.027 against +0.056. The public verdict says Yr wins at 6 h, "too close" at 12 and 24 h, and
  Google wins at 48 h. Each of those is a judgment on dryness more than on catching rain. Meanwhile the
  event scores tell a clearer and more useful story at 6 h:
  - Yr catches 74% of wet hours with 48% false alarms (CSI 0.441).
  - Google's median catches 88% with 55% false alarms (CSI 0.423).
- **Confidence:** High that the weakness exists. Medium on how much it would change the cells.
- **Fix:**
  1. Export `mae_zero` (always-dry MAE) next to rain MAE today, and show it as a reference line in
     Weather Nerd mode.
  2. The owner **pre-registers** an event-based headline for rain and records it in `DECISIONS.md` with a
     start date, for example 1 Jan 2027. Choose one, such as the Peirce skill score or ETS for wet hours
     (> 0.1 mm/h), or MAE of daily totals, all with the same 4-day block bootstrap. Judge it **only** on
     days after that date.
  3. Show the old and new verdicts side by side until the new one has its minimum days. Do not pick the
     metric by looking at which one gives a "nicer" result on the 98 days we already have.

### 4. A run counts as "complete" even when most of a source is missing

- **Location:** `cloud/health.py:74-82` (`missing_forecasts` and `complete` only check rows > 0 per
  source) and `:139-155` (`due`). `cloud/weathernext.py:127-129` (a missing synoptic run only adds an
  error). `cloud/yr.py:103-110` (one attempt per station, so a timeout just records an error).
- **What goes wrong:** The 145-minute gate retries quickly only if a source delivered **zero** rows. Two
  partial outages count as complete:
  - Google's hourly run is present but the 6-hourly ("synoptic") run is missing, so this run has no
    long-range Google rows.
  - Say 35 of 48 Yr stations time out.

  The next attempt then waits 145 minutes instead of 30. Pairing allows ±3 h around each horizon and
  runs are about 2.5 h apart, so one lost run usually still leaves another fetch to pair with. The damage
  is fewer pairs and patchier station coverage, not wrong numbers. Two partial runs in a row do leave
  permanent holes.
- **Confidence:** High for the logic. Medium for the impact.
- **Fix:**
  - Record per-source coverage in each run's meta: Yr stations delivered divided by active stations, and
    for Google whether the hourly and the synoptic run each arrived.
  - Treat a run as incomplete if Yr coverage is under 90% or either Google run is missing. Then `due()`
    retries at the next 30-minute tick. Cap it at, say, two quick retries in a row to stay polite to
    api.met.no.
  - Give `yr.fetch` one retry with a short backoff for timeouts and 5xx answers only.

### 5. One secret protects the entire record, although the reason for encrypting finalized days has lapsed

- **Location:** `cloud/store.py:22-29` (one Fernet key from `WX_STATE_KEY`), `cloud/history_crypto.py`,
  `collect.yml:38`. `DECISIONS.md` (26 Sep and 2 Oct, "WeatherNext terms") says past WeatherNext values
  may be published under CC BY once the target is at least 1 hour old, and that `history/` day files
  "stay encrypted for now".
- **What goes wrong:** `history/` is the only record. The local database is already lost. Every finalized
  day can be read only with one key, held as a GitHub secret plus the owner's copy. If the key is lost or
  rotated by mistake, 98+ days of scored pairs become unreadable. Nothing in CI proves that the owner's
  offline copy still decrypts. Every target in a finalized day is far more than 1 hour old, Yr and Frost
  data are openly licensed, and so on these documents encryption no longer protects anything the terms
  require hidden.
- **Confidence:** High for the risk. Publishing is an owner decision and needs the terms re-read for bulk
  files.
- **Fix, without touching `history/`:**
  1. Add a monthly job that decrypts finalized days in memory and writes a **separate, key-independent
     copy**, for example plain gzip CSV of the scored columns with attribution and a manifest. It goes to
     a private place first (a release asset on a private repo, or the existing private archive repo), and
     public later only if the owner approves (§5.4).
  2. Once a quarter, decrypt a random day from the **offline** key copy on a machine other than CI, and
     compare its hash against the key-independent copy. This *is* the "offline backup recovery test" in
     `NEXT_STEPS.md`, made repeatable.

### 6. The error curve changes which hours it measures at 72 hours

- **Location:** `cloud/config.py:29` (`HORIZONS`). `cloud/summarize.py:355-366` (one block per horizon
  over whatever pairs exist).
- **What goes wrong:** Beyond about 60 hours, Yr publishes only 6-hourly steps. From 72 h onward, pairs
  exist only for targets at 00, 06, 12 and 18 UTC: the 48 h temperature row has n = 90,177, the 72 h row
  n = 14,492. The horizon curve and the verdict table therefore switch from "every hour of the day" to
  "four fixed hours" between 2 and 3 days ahead. The jump in error partly reflects that different mix of
  hours (more night and early-morning hours, where inversions hurt), not only the longer lead.
- **Confidence:** High for the fact. Medium for how big the effect is.
- **Fix:** Export a second, "synoptic hours only" block for **all** horizons (6–48 h restricted to 00,
  06, 12 and 18 UTC). In Weather Nerd mode, make that a toggle on the curve. In both modes, add a one-line
  note at the 2-to-3-day step. Headline verdicts stay unchanged.

### 7. Corrections from Frost can never remove a stored value

- **Location:** `cloud/store.py:116-124` (`add_obs`: `groupby(...).agg("last")`, "never erase a
  value"). `cloud/frost.py:29` (`"qualities": "0,1,2,3,4"`; the quality code is not stored).
- **What goes wrong:** Observations are merged with "newest non-empty value wins". If Frost later
  withdraws a value, the old value stays. Frost also flags values whose quality code we accept but never
  record. We cannot tell how often a scored day used a value Frost later doubted, and finalized days are
  write-once.
- **Confidence:** Speculative on how often this happens. High that the code cannot detect it.
- **Fix, going forward only:** store the quality code in the observation rows. For a few weeks, count how
  often a value changes or disappears between the first and last Frost delivery before a day is
  finalized. Only then decide, with a dated decision, whether to drop values that a later successful
  fetch no longer returns. Never apply this backward to `history/`.

### 8. Supply chain: the history key sits in the same environment as package installation

- **Location:** `collect.yml:36-41` (job-level `env` includes `WX_STATE_KEY`). `collect.yml:56`
  (`pip install -r cloud/requirements-lock.txt`). `cloud/requirements-lock.txt` pins 34 versions but has
  no hashes. Actions are pinned by version tag (`@v7` and so on), not by commit SHA.
- **What goes wrong:** Every step, including `pip install`, can read the key. Any package installed from
  a source distribution runs its own build code with the key in its environment. Version pins do not
  protect against a tampered file or mirror, and hashes would. This is unlikely, but very costly if it
  happens: the key decrypts the entire record.
- **Confidence:** Medium. It is a hardening item, not an active problem.
- **Fix:**
  - Move `WX_STATE_KEY` from job `env` to only the steps that need it (restore, collect and score,
    publish, export, check).
  - Generate the lock with hashes and install with `pip install --require-hashes --only-binary :all:`.
  - Optionally, pin the actions by commit SHA.

### 9. Verdicts can flip between runs, and 15 public cells invite one chance "winner"

- **Location:** `cloud/summarize.py:139-147` (`verdict`), recomputed from scratch on every export.
  `site/app.js:1036-1060` (story sentences and the verdict table).
- **What goes wrong:** Each run adds a few hours of data and redraws 2,000 resamples. A cell sitting near
  the 95% boundary can flip between "too close" and a winner from one run to the next. The everyday page
  shows 15 cells (3 kinds of weather × 5 horizons). Even if the two providers were truly equal
  everywhere, about one cell in 15 to 20 would show a winner by chance. The page says neither.
- **Confidence:** Medium. I did not measure flip frequency.
- **Fix:** No threshold changes.
  - Keep a small verdict log in the state meta (cell, verdict, date it last changed) and export
    `verdict_since`, so the page can say "Google has led at 2 days since 3 Nov".
  - Add one plain line to the fairness section (wording in §4.6).

### 10. ECMWF uses a different height for offshore stations than Yr and Google do

- **Location:** `cloud/openmeteo.py:63-66` (`elevation_param` sends each station's `elevation_m`).
  `cloud/heights.py:50` (offshore stations get no height adjustment). `cloud/yr.py:24` (Yr is called
  with latitude and longitude only, no `altitude`).
- **What goes wrong:** On platforms, `elevation_m` is the sensor height, 33–111 m (Troll B has none).
  Open-Meteo lowers ECMWF temperatures to that height, about 0.2–0.7 °C cooler, while Yr and Google are
  scored as given at sea level. Offshore ECMWF comparisons therefore mix two height bases. This matters
  for the **February ECMWF rerun** that `NEXT_STEPS.md` plans.
- **Confidence:** Medium.
- **Fix:** Before the February rerun, send `elevation=nan` or `0` for offshore stations, which matches
  Yr and Google offshore, or report offshore ECMWF separately and say so. For land stations, compare
  ECMWF (already height-adjusted) against Google's *height-adjusted* line, not its raw line.

### Smaller items

- **Tests miss station and private forecast changes.** `.github/workflows/tests.yml:4` runs on `cloud/**`,
  `site/**` and workflows, but not on `config/**`, so a `stations.json` edit never triggers tests.
  `private_forecast/tests` are not run in CI at all.
- **Partial observation hours count as observed.** `cloud/score.py:147-161` (`observation_coverage`)
  counts an hour as observed if *any* of temperature, wind or rain is present. A day with rain-only hours
  can finalize as "covered" while temperature has gaps that late Frost data can no longer fill. Consider
  measuring coverage for each kind of weather.
- **Wind ranges look badly calibrated.** At 24 h, the p10–p90 wind range contains the measured value only
  44.6% (Yr) and 42.3% (Google) of the time, against the nominal 80%. That is mostly a point-versus-area
  effect (gusty, exposed stations), not a broken forecast. The page should say so wherever the range is
  shown. Temperature is close to nominal for Yr (79.5%); Google's is narrower (73.3%).
- **Station counts disagree.** The frost note (`app.js:917`) says "ved 50 stasjoner" because the period
  view counts stations that have since retired, while the header says 48. Label this as stations over the
  period, or use the active count.
- **Station changes must avoid the Yr archive slots.** `cloud/archive.py:118-119` raises "Station
  network changed inside the archive slot" when the network changes during a capture slot (about
  08:30–13:00 and 20:30–01:00 UTC). It is isolated from the main run, but that slot's capture is lost.
  Make any station change (§5.1) outside those windows.

### Checked and sound (no action)

- **Pairing:** no lookahead, errors never chosen, `has_both` preferred, closest lead wins and ties go to
  the later fetch. Rain uses interval-end keys consistently.
- **History and state:** sidecar meta is written first, `history/` is write-once, the `state` branch
  push uses a lease, and pending rows are kept until the origin confirms.
- **The 4-day block bootstrap** is implemented as documented, with a fixed seed and a 7-day minimum.
- **The blend gain is real.** It is not just two opposite biases cancelling out. At 24 h, with each
  provider's bias removed:
  - All time: Yr about 1.10, blend 0.983.
  - Last 30 days: Yr about 1.30, Google about 1.32, blend 1.189.

  Comparing against whichever single provider was better in hindsight makes the stated gain conservative,
  not optimistic.
- **Steadiness** already carries the "steady is not the same as accurate" caveat, which is good, because
  Google's forecast moves much less between 3 days and 2 days ahead (0.43 against 0.96).
- **The private forecast viewer** binds to localhost only and checks host and origin. Health reports
  match reality: all sources OK, 20 runs in 48 h against 16 expected, so retries are working.

---

## 4. Track 2: Frontend and editorial redesign

### 4.1 Why the current page reads as AI-generated

These are specific to this page, not general taste.

1. **Two stitched products.** The Norwegian summary ends, a dark full-width button opens an English
   "details" layer (`index.html:94`, `lang="en"`), and the page starts over:
   - an apology line ("De detaljerte tallene er foreløpig bare på engelsk.")
   - a tagline ("Two forecasts. The weather has the final say.")
   - a second status chip
   - a second hero ("WeatherNext is ahead.") with 88 px numbers.

   Hand-made sites rarely have two front pages.
2. **Inconsistent names.** "Google" in one layer, "WeatherNext" and "Google DeepMind" in the other.
   "Yr" next to "MET Norway". Dates appear as UTC ranges.
3. **Template sentences built from fragments.** "For i morgen og 5 dager fram er det ulikt for
   temperatur, vind og regn." (`app.js:887`) is grammatical but tells the reader nothing. It is what a
   generator writes when a category has no single winner.
4. **One rhythm everywhere.** Every section opens with an uppercase, letter-spaced kicker, then a serif
   heading, a muted lede, a card, a toggle row and a footnote. The page has 17 `.card` boxes, 9 select
   menus, 12 `<details>` and 6 canvases. Uniform boxes are the strongest "template" signal.
5. **Each chart has its own toggles.** Variable and period switches repeat per section, and the state is
   not shared. Change to "wind" in one chart and the next one is still showing temperature.
6. **Defensive small print everywhere.** "Beskrivende tall, ikke en vinnertest", "Not shown yet…",
   "Colours show observed error differences, not statistically tested…". All of it is true, but together
   it reads as hedging written for a reviewer rather than a reader.
7. **A legal wall right under the first chart.** The three-paragraph English WeatherNext notice sits
   below the Oslo chart, introduced with an apology (`app.js:901`, `1126`).
8. **Saturated verdict tiles.** 15 solid blue and orange cells read as a generic dashboard heat map,
   with colour carrying the meaning.
9. **The default "tasteful" font pairing from Google Fonts** (`index.html:16-18`: DM Sans and
   Newsreader). It is very common in generated designs, and it means a third-party request to Google on
   a page about Google.
10. **Station names without context.** "E134 Grønliheia" and "Gina Krog" appear in the place picker with
    no hint that they are a road station and an oil platform.

### 4.2 Two modes, one page

- **Names.** Recommended: **"Kort fortalt | Bak tallene"** (EN "The short version | Behind the
  numbers"). It describes the content, not the reader. Alternative: "Hverdag | Værnerd" (EN "Everyday |
  Weather nerd"), which is more playful and works if the owner likes the tone.
- **Mechanics.**
  - Put `data-mode="everyday|nerd"` on `<html>`, set from the URL (`?modus=nerd`, alias `?mode=nerd`),
    then `localStorage["wx-mode"]`, then the default "everyday".
  - It is one page with one data load. Weather Nerd sections stay unrendered until the first switch:
    charts are drawn when needed, so everyday mobile stays light.
  - Switching keeps the scroll position at the matching section (both modes start with the verdict) and
    updates the URL with `history.replaceState`, so a nerd link can be shared.
- **Header.** One row: the site name (wordmark, no tagline), then a two-segment mode switch
  (`role="radiogroup"`, keyboard arrows), then `NO | EN` as plain text links, then a theme icon button.
  On 375 px the name sits on its own line and the switch fills the full width below it. Below the header
  goes a single status line in muted text: "Oppdatert 19:41 · 48 stasjoner · 98 dager".
- **Both modes fully bilingual.** This removes "bare på engelsk". The `TXT` table grows. Format numbers
  with `Intl.NumberFormat(LANG === "nb" ? "nb-NO" : "en-GB")`, which gives a decimal comma in
  Norwegian, and show dates as "11. des." or "11 Dec", never UTC ranges in body text.
- **One set of controls in Weather Nerd mode.** A slim sticky sub-header holds *Temperatur / Vind / Regn*
  and *Hele perioden / Siste 30 dager*, shared by every chart. Remove the per-section toggles.

### 4.3 Visual system

**Typography**

- **Headings and big numbers:** a self-hosted variable serif, for example *Source Serif 4* (OFL),
  subset to Latin plus æøå, about 60–80 KB woff2, `font-display: swap`. Drop the Google Fonts request.
- **Body and UI:** system fonts, `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue",
  Arial, sans-serif`.
- **Number alignment:** `font-variant-numeric: lining-nums tabular-nums` in every table and in the
  verdict ribbon.
- **Scale (px):** desktop 14 / 16 / 18 / 22 / 28 / 40, mobile 14 / 16 / 17 / 20 / 24 / 32. Body line
  height 1.55, headings 1.15–1.25, measure 60–70 characters.
- **Headings:** no uppercase kickers. Each section heading is a real `h2` phrased as the reader's
  question, in sentence case: "Hvem treffer best?", "Hva bør du sjekke?", "Hvordan gikk det der du
  bor?", "Er dette rettferdig?". This also fixes the outline: today the simple layer has only one `h2`.

**Spacing and layout**

- An 8 px base: steps of 4, 8, 12, 16, 24, 32, 48 and 64.
- A text column of 640–680 px. Charts and tables may extend to 960–1040 px on desktop.
- Section gaps of 64 px on desktop and 40 px on mobile.
- Hairline rules (1 px, `--hairline`) instead of boxes. At most **one** tinted panel per mode, the
  fairness box. No shadows; corner radius 0–4 px.

**Palette.** Contrast is measured against the page background and meets WCAG AA for text, except where
noted.

| Token | Light | Contrast | Dark | Contrast | Use |
|---|---|---|---|---|---|
| `--paper` | `#FAF8F3` | | `#0F1A21` | | page |
| `--ink` | `#1B2A33` | 13.9 | `#ECEAE3` | 14.7 | text, observed line |
| `--ink-2` | `#55636B` | 5.9 | `#A9B6BC` | 8.5 | secondary text |
| `--hairline` | `#DAD6CC` | (rules) | `#2B3A43` | (rules) | dividers |
| `--yr` | `#1F5FA8` | 6.1 | `#7DB3EA` | 8.0 | Yr marks and labels only |
| `--google` | `#B5541C` | 4.7 | `#F0A36B` | 8.5 | Google marks and labels only |
| `--even` | `#7A858B` | 3.6 (marks only) | `#8D9AA0` | 6.1 | "too close" dots |
| `--warn` | `#8A5A00` on `#FBF0D9` | 5.2 | `#E8B65C` | 9.5 | stale-data notice |

**Rules**

- A provider's colour is used only for *that provider's* marks and its name label.
- A winner is shown by a **dot and a word**, never by filling a whole cell.
- Lines get direct labels at their right-hand end instead of legends.
- The observed line is always `--ink`, slightly thicker than the forecast lines.

**Components that replace the cards**

- **Verdict ribbon.** A typographic table of 3 rows (Temperatur, Vind, Regn) and 5 columns (6 timer, I
  morgen, 2 dager, 5 dager, 10 dager). Each cell holds a 10 px dot in the provider colour and a short word
  ("Yr", "Google", "Likt"). The table has hairlines only and fits in 343 px on mobile.
- **Number line.** One large serif number with a plain-language unit ("6 av 10"), with the comparison
  number beside it, not in a separate box.
- **Footnote block** for terms and sources. A small, full-width line, `--ink-2`, 14 px, with a label
  ("Vilkår for Google-tall"). The full WeatherNext notice stays **visible and word for word**, as the
  terms require. It is only set as small print, with no apology line.

### 4.4 Everyday mode ("Kort fortalt"): exact section order

Target: about 1,400–1,800 px of scroll on a 375 px phone, against about 3,500 px today.

1. **Header and status line** (§4.2). If data is more than 6 hours old, show the `--warn` line ("Tallene
   er fra i går kveld; neste oppdatering kommer").
2. **The answer.** One sentence of at most 2 lines, then the verdict ribbon.
   - Example NO: "Yr er best de neste timene. Fra i morgen tar Google over på temperatur."
   - Same in EN: "Yr is best for the next few hours. From tomorrow, Google takes over for temperature."
   - Generate the sentence from the verdicts, using the temperature-first rule (§4.6). Never use the
     "ulikt for temperatur, vind og regn" fallback.
3. **"Hvor ofte treffer de?"** Hit rates as "x av 10": temperature within 1 °C and wind within 2 m/s for
   tomorrow, plus rain "fanget / falsk alarm" from the existing practical view. This is the Part D work in
   `NEXT_STEPS.md`, made the second thing a reader sees.
4. **"Hva bør du sjekke?"** Three lines of guidance by horizon, derived from the verdicts and
   `verdict_avg` (wording in §4.6). This is where the blend tip lives now.
5. **"Hvordan gikk det der du bor?"**
   - A place picker grouped by region (Østlandet, Sørlandet, Vestlandet, Trøndelag, Nord-Norge, Havet),
     with a kind label for each station: by, flyplass, veistasjon, fyr, plattform. A "Nærmest meg" button
     uses opt-in geolocation, computed in the browser only.
   - Then the 7-day chart with direct labels.
   - Then the terms footnote block, *below* the chart and set as small print.
6. **"Måned for måned".** The calendar of daily results, with one written annotation, for example
   "November: Google vant 22 av 30 dager".
7. **"Er dette rettferdig?"** Four bullets: home ground, ensemble average, 5 km squares, and **the new
   forecast-age bullet**. Plus one line on chance winners (§4.6). This is the only tinted panel.
8. **Sources and terms.** MET Norway, Frost, Google WeatherNext attribution, links to methods and
   GitHub, and when the page updates.

### 4.5 Weather Nerd mode ("Bak tallene"): exact section order

The sticky sub-header (weather type, period) controls everything below it.

1. **Scoreboard.** One table with every horizon for the chosen weather type. Columns: MAE for Yr and
   Google, the difference with its 95% range, the verdict word, days, and `verdict_since`.
2. **Error against lead time.** The horizon curve, with toggles for *all hours* or *synoptic hours only*
   (Track 1 #6), and *from saving* or *from model run* (equal age, Track 1 #2).
3. **Bias.** By horizon, and by hour of day (exists).
4. **Taking the midpoint.** Blend gain with its range by horizon. Add an out-of-sample reference: each
   provider corrected by its own trailing 30-day bias, using past days only.
5. **Events.**
   - Rain: catch rate (POD), false alarms (FAR) and CSI, plus the "always dry" reference row.
   - Frost and strong wind: the same three measures.
   - The pre-registered rain score, once it is live (Track 1 #3).
6. **Ranges (calibration).** p10–p90 coverage, with the point-versus-area explanation for wind.
7. **Stations.**
   - A map with stations grouped by kind.
   - A dumbbell chart of Yr against Google error per station, sorted.
   - A table including retired stations, marked "avsluttet 8. des.".
8. **Height and inversions.** Google's height-adjusted line, and the December inversion finding.
9. **Steadiness.** As today, with its caveat.
10. **Replays** of notable days.
11. **Month summary**, built in the browser from the JSON in both languages, replacing the English
    template prose from `cloud/monthly.py`.
12. **ECMWF reference (later).** After the February rerun, a separate labelled panel with run age per
    product (§5.2).
13. **Methods, data and operations.**
    - Health and run log.
    - Links to `SCORING.md`, the decisions and the dataset (if approved).
    - The full fairness list, including the chance-winner note.

### 4.6 Copy that makes it sound written, not generated

- **Sentence rule.** Name the winner of the earliest horizon. Then name the first horizon where the
  temperature leader changes. Then describe the long range from data, not as "too close":

  > NO: "Yr er best de neste timene. Fra i morgen tar Google over på temperatur. Ti dager fram bommer
  > begge med nesten 3 grader i snitt."
  > EN: "Yr is best for the next few hours. From tomorrow, Google takes over for temperature. Ten days
  > out, both miss by almost 3 degrees on average."

- **"Hva bør du sjekke?"**

  > NO: "De neste timene: Yr. · I morgen og to dager fram: Google for temperatur — eller ta midt
  > imellom de to, da bommer du omtrent 11 % mindre. · Lenger fram: begge er usikre; se på begge."
  > EN: "Next few hours: Yr. · Tomorrow and the day after: Google for temperature — or take the midpoint
  > of the two and you miss about 11% less. · Further ahead: both are uncertain; check both."

- **New fairness bullet (forecast age).**

  > NO: "**Googles varsel er eldre.** Vi lagrer begge varslene i samme øyeblikk, slik du ville sett dem i
  > appene. Da er Googles modellkjøring i snitt omtrent 7 timer gammel, Yrs under en time. Det er en del
  > av hva du faktisk får, og det teller med i resultatet."
  > EN: "**Google's forecast is older.** We save both at the same moment, as you would see them in the
  > apps. At that moment Google's model run is on average about 7 hours old, Yr's under an hour. That is
  > part of what you actually get, and it counts in the result."

- **Chance-winner line.**

  > NO: "Vi sammenligner 15 ruter. Selv om varslene var like gode, ville omtrent én rute av og til vise
  > en vinner ved en tilfeldighet."
  > EN: "We compare 15 cells. Even if the forecasts were equally good, about one cell would sometimes
  > show a winner by chance."

- **Names.** "Yr" and "Google" everywhere in running text. "Google WeatherNext" and "MET Norway" appear
  only in sources and the terms block.

### 4.7 Data requirements

**Already in the JSON** (no backend change needed):

- **Verdict ribbon and sentence:** `leaderboard[var][h].all/last30` (`verdict`, rain `verdict_50`,
  `mae_*`, `bias_*`, `ci_*`).
- **Blend guidance:** `avg_gain`, `verdict_avg`.
- **Rain caught or false, and frost and wind events:** `views.practical`, `events.json`.
- **Place chart, calendar, stations, bias, calibration, steadiness and replays:** `views.json` (`trend`,
  `stations`, `patterns`, `bias`, `calibration`, `rain`, `steadiness`), `summary.json`, `events.json`.
- **Status line:** `health.json`, `meta.json`.

**New small fields:**

| Field | Where it is computed | Used by |
|---|---|---|
| `hit_yr`, `hit_wn` (share of \|error\| ≤ 1 °C or ≤ 2 m/s) per variable, horizon and period | `cloud/summarize.py` `stats()` | Everyday 3 (Part D) |
| `age_yr_h`, `age_wn_h` (median hours from issue to target and to fetch) | `summarize.py` `stats()`, from `yr_issued`, `wn_issued` and `fetched_at` | Fairness bullet, Weather Nerd 2 |
| `mae_zero` (always-dry MAE, rain only) | `summarize.py` `stats()` | Weather Nerd 5 |
| `synoptic` block: stats for 6–48 h restricted to 00, 06, 12 and 18 UTC | `summarize.py` leaderboard loop, or `views.py` | Weather Nerd 2 |
| `by_age`: MAE per provider in 6 h bins of hours since issue | `views.py` | Weather Nerd 2 |
| `disagreement`: share of hours and MAE of Yr, Google and the midpoint per bin of \|Yr − Google\| (fixed edges: <1, 1–2, 2–4, ≥4 °C or m/s), retrospective only | `views.py` | Weather Nerd 4, and §5.3 |
| `verdict_since` per cell | small verdict log in state `meta`, exported by `summarize.py` | Weather Nerd 1, everyday sentence |
| Station `kind`, `region`, plain name, `public_note`, and retired stations with `retired_on` | `config/stations.json`, then the `meta.json` export | Everyday 5, Weather Nerd 7 |
| Month summary as structured data (verdicts, counts) instead of English prose | `cloud/monthly.py` | Weather Nerd 11 |

Fix the bin edges and the hit thresholds in `DECISIONS.md` **before** the first look at their results.

### 4.8 Build and acceptance notes

- Keep plain HTML, CSS and JS. Split `app.js` (1,331 lines) only into `everyday.js` and `nerd.js` plus
  shared `charts.js` and `text.js`, loaded as ES modules. There is no build step.
- Check at 1280, 375 and 320 px, in both themes and both languages:
  - keyboard use of the mode switch
  - a visible focus ring
  - no horizontal scroll at 320 px
  - everyday mode works with Weather Nerd JS never loaded
  - the WeatherNext notice is visible under every chart that shows Google values.
- Keep the 1-hour target-age gate exactly as it is. The redesign is presentation only.

---

## 5. Track 3: Product direction

### 5.1 Countries and stations

- **Stay in Norway.** The duel's story ("Norway's own forecast against Google's AI, on Norwegian
  ground") depends on Yr's home ground, Frost's open observations and Norwegian readers. Another country
  would need another observation source, other terms and another audience, and it would dilute the one
  clear question.
- **Rebalance, don't expand.**
  - 12 of 48 active stations are offshore platforms, while only 4 are big-city stations (Oslo, Bergen,
    Trondheim, Tromsø).
  - Everyday readers live in towns.
  - Confidence intervals narrow with more *days*, not more stations, because nearby stations share each
    day's weather.

  So more stations will not speed up verdicts; better ones will make the place picker relevant. Add 8–12
  population-centre stations with good hourly temperature, wind and rain in Frost, for example Stavanger,
  Kristiansand, Drammen, Fredrikstad, Ålesund, Bodø and the inland lake towns. Do it as **one dated
  change**:
  - outside the Yr archive slots (Track 1, smaller items)
  - with a "core 48" cohort, so before-and-after comparisons stay like for like
  - with every station labelled by kind on the page.

### 5.2 A third provider

- **Keep the public headline a two-way duel.** A third name in the verdict ribbon makes the everyday page
  a league table, and it gets harder to read and easier to misread.
- **Add ECMWF as a Weather Nerd reference panel**, automated after the February rerun. It is currently a
  static note. **AIFS against Google** is the fairest "AI against AI" pair: their run ages are similar
  (AIFS about 9.1 h, Google about 7.6 h, against Yr's 0.6 h). Caveats to state in the panel:
  - AIFS is a single run on a 0.25° grid; Google's is an ensemble average.
  - Open-Meteo height-adjusts ECMWF temperatures, so compare against Google's height-adjusted line.
  - Fix the offshore height basis first (Track 1 #10).
  - Show the run age of each product in the panel, and compare at matched age bins.
- **Do not add ECMWF to the blend**, and no other providers. The 26 Oct findings already show that
  averaging four products does worse than Yr and Google alone.

### 5.3 Blend and disagreement as a feature

- **Public, allowed and useful:** *guidance* ("ta midt imellom for i morgen") and a **retrospective
  disagreement study**. For example: "When Yr and Google disagreed by 2 °C or more about tomorrow, the
  measured temperature landed between them X% of the time, and the midpoint missed by Y." This uses only
  past forecasts and aggregate errors, which the terms allow under the 1-hour gate, and it is the most
  useful thing this dataset can teach an ordinary reader.
- **Private only:** live disagreement, meaning "today they disagree about tomorrow". That uses future
  Google values, so it belongs in `private_forecast/`, and screenshots of it must not be posted. A useful
  private briefing also needs the full 48 hours captured. Today the pending state holds only the sparse
  horizon windows the viewer reads.
- **No public live blended forecast** (§6).

### 5.4 Showpiece upgrades (pick one or two)

1. **A methods page and an open, citable dataset.**
   - One page in both languages: how pairing, scoring and the bootstrap work, with what is *not* claimed.
   - Plus monthly key-independent files of the finalized scores, with a manifest, licence and attribution
     (Track 1 #5), for example as GitHub release assets with a Zenodo DOI.
   - It is the strongest credibility signal for a verification project, and it doubles as the backup.
   - **Needs** an owner decision and a fresh read of the WeatherNext terms for bulk past values first.
2. **An explainer story, plus a one-page engineering write-up.**
   - A short illustrated piece in both languages with 3–4 charts, built from the data, along the lines
     of "Yr er raskest, Google ser lengst". Give it static share images per section so links preview
     well.
   - Beside it, an architecture and reliability page for technical readers and hiring managers: the
     $0/month serverless design, the encrypted write-once record, the retries and the health gate, and
     the honest list of known limits.

---

## 6. Three things NOT to build

1. **No live public product derived from WeatherNext.** No public blended forecast, no "they disagree
   about tomorrow" alerts, no "will it rain tomorrow?" widget. Future WeatherNext values must stay
   private under the terms, and it would turn a verification site into a forecast service with a
   forecaster's liability.
2. **No composite score, daily-winner game or push alerts.** A single "score out of 100", points or a
   daily champion encourages cherry-picking. It also makes the flip-flopping and the chance winners
   (Track 1 #9) the main content.
3. **No breadth expansion.** No more countries, no extra providers in the headline, no new weather
   variables, no LLM-written commentary and no framework rewrite. Each adds operating cost and dilutes
   the one question the site answers well. Vanilla HTML, CSS and JS on Pages is an asset.

---

## 7. Suggested phased execution plan

Each stage is small, tested and committed on its own. `history/` is never touched.

**Stage 0: Pipeline safety (S, 1–2 sessions)**
- [ ] Run only collect and score before publish; export only after publish, with a workflow-order test
      (#1).
- [ ] Per-source completeness (Yr ≥ 90% of stations, both Google runs), quick retry capped at two, one
      Yr retry for timeouts and 5xx answers (#4).
- [ ] Scope `WX_STATE_KEY` to the steps that need it; hash-locked, wheel-only install (#8).
- [ ] Add `config/**` to `tests.yml`; run `private_forecast/tests` in CI.
- [ ] Copy fix: "same head start" becomes "same moment", plus the forecast-age bullet in both languages
      (#2, copy part).
- Validate with the unit tests and one manual `workflow_dispatch`: check that publish ran before export.

**Stage 1: Owner decisions first, then additive exports (S–M)**
- [ ] Record in `DECISIONS.md`, with dates and before looking at results:
  - the rain event score and its start date (#3)
  - the hit thresholds (1 °C, 2 m/s) and the disagreement bin edges
  - the station additions
  - whether to have a key-independent copy or dataset (#5).
- [ ] Add `age_*`, `mae_zero`, `hit_*`, the `synoptic` block, `by_age`, `disagreement`,
      `verdict_since`, and station `kind` and `region` with retired stations in `meta`.
- [ ] Prepare the key-independent monthly copy plus the quarterly offline-key decrypt check (private).
- [ ] Before the February ECMWF rerun: fix the offshore height basis (#10).

**Stage 2: Everyday-mode redesign (M)**
- [ ] Tokens, self-hosted serif, header with mode switch, everyday section order (§4.4), complete NO and
      EN text, terms footnote block, place picker by region and kind.
- [ ] Check at 1280, 375 and 320 px, both themes and both languages, keyboard and focus, and the
      WeatherNext notice under each Google chart.

**Stage 3: Weather Nerd mode and showpieces (M–L)**
- [ ] Weather Nerd sections with shared controls (§4.5), fully translated, month summary built in the
      browser.
- [ ] Methods page; ECMWF reference panel after the February rerun; public dataset if approved; the
      explainer story.
- [ ] Add the stations as one dated change outside the archive slots, with the core-48 cohort.

---

### Appendix: numbers used (live JSON, 2026-12-12 19:41 UTC, all-time unless noted)

**Temperature error (°C)**

| Ahead | Yr | Google | Verdict |
|---|---|---|---|
| 6 h | 0.984 | 1.077 | Yr (range of difference 0.058 to 0.131) |
| 12 h | 1.068 | 1.087 | too close |
| 24 h | 1.159 | 1.106 | Google (−0.089 to −0.017) |
| 48 h | 1.291 | 1.148 | Google |
| 240 h | 2.754 | 2.671 | too close |

- Height-adjusted Google wins from 12 h.
- Last 30 days at 24 h: Yr 1.456 (bias +0.81), Google 1.352 (bias −0.29).

**Pair counts.** 48 h n = 90,177; 72 h n = 14,492 (synoptic hours only).

**Midpoint gain** against the better single provider:

| Ahead | 6 h | 12 h | 24 h | 48 h | 72 h | 120 h | 168 h |
|---|---|---|---|---|---|---|---|
| Temperature | 8.0% | 11.6% | 11.1% | 7.1% | 4.7% | 1.8% (too close) | −0.3% |
| Wind | 6.6% | 7.6% | 8.8% | 6.9% | 5.3% | 2.8% | 2.3% |

**Wind error (m/s).** 6 h: Yr 1.506, Google 1.583 (Yr wins). At 48 h, Google wins.

**Rain at 6 h**

- Error: Yr 0.117, Google mean 0.139, Google median 0.122. Bias: Yr +0.010, Google mean +0.056,
  Google median +0.027.
- 12.7% of hours are wet.
- Caught / false alarms / CSI: Yr 0.74 / 0.48 / 0.441, Google median 0.88 / 0.55 / 0.423.

**Frost at 24 h (caught / false alarms).** Yr 0.785 / 0.069, Google 0.905 / 0.168, Google
height-adjusted 0.875 / 0.119.

**Strong wind (≥ 10 m/s) at 24 h (caught / false alarms).** Yr 0.837 / 0.286, Google 0.775 / 0.229.

**p10–p90 coverage at 24 h.** Temperature: Yr 79.5%, Google 73.3%. Wind: Yr 44.6%, Google 42.3%.

**Equal-age check.** Google at 6 h (about 13.6 h from its run) against Yr at 12 h (about 12.6 h from
its update):

| | Google 6 h | Yr 12 h |
|---|---|---|
| Temperature | 1.077 | 1.068 |
| Wind | 1.583 | 1.544 |
| Rain | 0.122 | 0.120 |
