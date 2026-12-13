# December 2026 project review

## Scope

Reviewed the working agreement and brief, the checked-out cloud collectors/scoring/export path, CI workflows, station/elevation configuration, private forecast viewer, and the public page source. The live page also loaded successfully; I inspected narrow and wide desktop views and expanded the expert sections. I did not inspect `history/`, `.env`, `WX_STATE_KEY`, or any other December 2026 review. No tests were run in this report-only review.

## 1. Executive Summary

- This is already a serious, well-contained verification pipeline: same-fetch pairing, encrypted immutable score days, delayed finalization, append-only publication checks, and plain-text operational health are strong foundations.
- The most important trust issue is inference around the blend and the many separate winner calls. The main verdict uses a four-day block bootstrap, but the blend interval does not; monthly and horizon summaries also make many unadjusted 95% calls.
- The public Norwegian front page is understandable and the current CSS is closer to an editorial scorecard than a bordered-card dashboard. The jarring seam is that “simple” means Norwegian and “detailed” means English, with two different voices and interaction structures.
- Stay focused on Norway and the existing 48 active stations. Better uncertainty, more useful local explanations, and a bilingual two-mode page will add more value than expanding the map or provider list.
- The two strongest showpiece upgrades are a genuinely bilingual Everyday / Weather Nerd experience and a predeclared, out-of-sample winter evaluation that reports its limits as clearly as its results.

## 2. Top 5 Highest-Leverage Improvements

1. **Make the statistical claims match the uncertainty method** — use the existing four-day block resampling for blend intervals, stop selecting the “best” comparator on the same sample used to claim a blend win, and define a small primary set of winner tests. **Effort: Medium.**
2. **Give the page two real modes in the shared header** — Everyday and Weather Nerd should share the same Norwegian/English switch, typography, status line, and visual language. **Effort: Large.**
3. **Sharpen the existing Part D “how often close?” item** — show temperature within 1 °C and wind within 2 m/s, alongside the existing rain/frost/wind event-detection rates. Keep denominators and uncertainty visible. **Effort: Medium.**
4. **Detect partial station outages before treating a collection as complete** — report station coverage by forecast provider and retry quickly when coverage is materially low; keep the existing row-level health detail. **Effort: Medium.**
5. **Harden production CI around the data and private viewer** — scope the state key and GitHub token to the Python steps that need them, pin Actions to reviewed commit SHAs, and run the private-viewer tests in CI. **Effort: Small–Medium.**

## 3. Track 1: Backend, Data & Statistics Findings

Ranked by impact. These are review findings, not requests to change the current pipeline during this round.

### 1. The blend interval is neither block-resampled nor independent of the “best model” choice

**Location:** `cloud/summarize.py:126-136`, `cloud/summarize.py:160-168`  
**Confidence:** High

The main Yr-versus-WeatherNext interval resamples four-day blocks, but `bootstrap_gain()` samples individual days independently. Nearby days share weather regimes and forecast runs, so this interval can be too narrow and can mark the blend “clearly better” too readily. In addition, `stats()` chooses Yr or WeatherNext as the better single model using the full evaluation sample, then treats that selected model as fixed inside the interval. That selection makes “beats the better one” an optimistic target.

**Fix:** Reuse `block_indices()` for the blend interval. For an inferential claim, report the blend against Yr and against WeatherNext separately on the same paired rows; call it “better than both” only when both comparisons support that. Otherwise describe the observed midpoint result without claiming it beats the best model. A later-period test can support a stronger practical recommendation if the 50/50 blend is fixed before that period.

### 2. Repeated 95% winner calls do not account for the number of comparisons

**Location:** `cloud/summarize.py:149-184`, `cloud/monthly.py:183-203`  
**Confidence:** High

The scorecard reports separate 95% verdicts across variables and horizons; monthly summaries repeat those verdicts by month and add adjusted-temperature and rain-mean alternatives. A 95% interval describes one comparison at a time. Looking across many related comparisons increases the chance that at least one noisy result is presented as a winner, even when no single comparison is especially compelling. The page’s “too close to call” explanation does not currently explain this family of tests.

**Fix:** Predeclare a small set of primary comparisons (for example, tomorrow’s temperature, wind, and rain) and label the other horizon/month slices descriptive or exploratory. If the monthly text should make formal winner claims across a family, calculate simultaneous intervals with a day-block bootstrap rather than treating each interval as an isolated test.

### 3. Job-wide secrets are available to every workflow action

**Location:** `.github/workflows/collect.yml:23-41`, `.github/workflows/collect.yml:46-106`  
**Confidence:** High for the exposure; no evidence of an exploit

`WX_STATE_KEY` and `GH_TOKEN` are declared at job scope. That makes them available to the checkout, Python setup, Pages setup/upload, and deploy steps as well as the Python commands that need them. The job also has contents-write and Pages permissions. The workflow uses official Actions, but their major-version tags can move to later commits. A compromised or unexpectedly changed action in this job would have access to the decryption key and write-capable job context.

**Fix:** Move `WX_STATE_KEY` and `GH_TOKEN` into only the Python run steps that need them (`restore`, `due`, `collect`, `publish`, `export`, and `check`, as applicable). Pin each `uses:` reference to a reviewed full commit SHA and update those pins through a deliberate dependency-update path. Keep the archive token scoped to the collector step, as it is now.

### 4. A partial forecast collection counts as complete for the retry gate

**Location:** `cloud/health.py:74-82`, `cloud/health.py:139-155`, `.github/workflows/collect.yml:61-78`  
**Confidence:** High

The fast retry gate checks whether each enabled provider produced *any* rows. If 47 station requests fail but one station succeeds, the provider has rows and the next scheduled collection can be 2.5 hours away. Those missed station forecasts may then have too little lead time to replace the missing short-horizon snapshot. The run log and later health state can show errors, but they do not repair the lost fetch opportunity.

**Fix:** Track successful station responses and expected stations per provider. Treat a materially incomplete station set as retryable on the next timer tick, and publish that coverage count with the existing source-health summary. Set the minimum only after looking at observed per-station failure patterns; do not infer missing coverage from raw row counts alone.

### 5. The private forecast tests are present but are not run by the workflow

**Location:** `.github/workflows/tests.yml:3-5`, `.github/workflows/tests.yml:13-14`; `private_forecast/tests/test_viewer.py`  
**Confidence:** High

The workflow runs only `cloud/tests`. The separate viewer tests cover useful private-data boundaries (loopback binding, cross-origin rejection, explicit asset allowlist, and safe error responses), but a pull request changing `private_forecast/` does not execute them. The push path filter also omits `private_forecast/**` and `config/**`.

**Fix:** Add `private_forecast/tests` to CI discovery and include `private_forecast/**` and `config/**` in the push paths. Add a lightweight JavaScript syntax check for `site/app.js`; the current Python-only workflow cannot catch a frontend syntax error.

### Statistical interpretation to keep visible

The headline is an average over paired station-hours, not an area-weighted estimate of what a Norwegian resident experiences. Stations with more usable paired hours contribute more rows. That can be a reasonable product-level estimand, but it should be named plainly and accompanied by an equal-station sensitivity view before the score is described as representative of Norway as a whole. `cloud/summarize.py:54-70` and `cloud/summarize.py:113-123` show the row-pooled MAE and day-clustered uncertainty calculation.

## 4. Track 2: Frontend & Editorial Redesign Spec

### What currently feels assembled

The live page’s first view is compact, readable, and not literally a sea of cards. The final `.card` rule already removes the bordered-box treatment and uses open sections with divider lines (`site/style.css:316-329`). I would keep that editorial direction. The remaining “AI-generated / stitched together” cues are structural:

- **Two separate products appear under one title.** The first layer is a Norwegian scorecard; opening “Vis kart, alle stasjoner og detaljerte tall” reveals an English dashboard. The explicit message that details are currently English confirms the boundary (`site/index.html:43-96`). The page also changes voice from “Hvem treffer best på været i Norge?” to “Two forecasts. The weather has the final say.”
- **The simple layer still asks people to decode a matrix.** Its first answer is a five-horizon-by-three-variable winner table, with sample size, error size, and uncertainty revealed only after a cell is clicked (`site/index.html:44-50`, `site/app.js:1034-1079`). For someone new to forecast verification, “Yr / Google / likt” does not say how large a difference was or how often a forecast was close.
- **The editorial identity is generic.** “Yr mot Google,” the line icon, and repeated all-caps, widely tracked section kickers are tidy but interchangeable. The existing Newsreader + DM Sans pairing and restrained palette are good; the page needs a clearer publication voice and fewer repeated labels, not a new framework or a decorative theme.
- **Several useful explanations compete at the same level.** The seven-day line chart, calendar, blend tip, frost detection, fairness notes, map, event table, and analysis panels each have their own control or explanation. A consistent open-section treatment helps, but the order still reads like a list of features instead of one editorial argument.
- **The narrow live view preserves the wide verdict table by shrinking labels.** It fits at the checked width, but the 5-column matrix is still the first major visual object. On phones, put a short, plain-language readout before the matrix and make the matrix a compact “see all horizons” view.

### Shared visual system

- **Header:** A masthead with a short project name, one-sentence purpose, “as of” date, reporting-station count, and source-health state. Put mode selection (`Everyday / Weather Nerd`) and language (`NO / EN`) together in the header. Keep the current theme toggle.
- **Typography:** Keep Newsreader or Georgia for display headlines and a system sans-serif for controls and body text. Use 38–46 px editorial headlines on desktop, 28–34 px on mobile, 16–18 px body copy, and 11–12 px labels only for metadata. Reserve all-caps kickers for a few section starts. Keep explanatory text near 65 characters per line.
- **Spacing and width:** Use a 1,100–1,160 px page shell, a 700–760 px reading column, and a consistent 8 / 12 / 20 / 32 / 48 px spacing scale. Let one or two important comparisons use a light surface or tinted field; use rules and whitespace for the rest. Avoid wrapping every chart, paragraph, and table in its own box.
- **Color:** Retain the existing meaning and much of the current palette: warm paper `#F5F3EC`, ink `#172E3B`, Yr blue `#1464A5`, WeatherNext rust `#AD491E`, and a true neutral for inconclusive results. For dark mode retain slate `#12232D` and pale text, with lighter blue and rust accents. Pair every color with a name or symbol; never make color the only way to read a verdict.
- **Charts:** Use direct labels when there are only two or three series; keep axes, units, dates, and denominators visible; give each chart a one-sentence “what to notice” caption. Use the same Yr/WeatherNext colors in every chart. Provide a table alternative for every nerd-level chart and retain keyboard and screen-reader labels.
- **Visual hierarchy:** Lead with one large sentence about the result, then one compact data graphic. Use a dumbbell mark or a small labeled interval plot for differences; avoid three equal giant metric tiles, repeated colored panels, and generic icon decoration.

### Everyday mode: answer four questions in 30 seconds

1. **Who tends to be closer at each useful lead?** Start with a three-sentence editorial summary, such as “Yr is ahead at 6 hours; WeatherNext leads at 2 days; tomorrow is mixed by weather type.” Then show a compact, labeled 6-hour / tomorrow / 2-day / 5-day / 10-day strip with “ahead,” “about even,” and “not enough evidence.” Include a one-line sample/date note. The detailed per-variable table can sit just below it or open on request.
2. **How often is a forecast close enough?** Add temperature-within-1-°C and wind-within-2-m/s rates, plus the existing rain, wind, and below-freezing detection rates where they answer a real question. Say “out of N matched hours” and use plain language; do not call these a universal probability of being right.
3. **How did the forecasts do near me?** Put the station/city selector and seven-day measured-versus-forecast chart next, with the current “forecast made the day before” detail. State clearly that this is a historical check, not a live forecast. Keep the four familiar cities prominent and put the wider 48-station list behind search or “more places.”
4. **What should I check?** Offer a restrained note: the scorecard evaluates past forecasts; for a current trip or warning, consult the live local forecast and official warnings. Only add “when they disagree, do X” after disagreement has been calibrated out of sample.

After those, show a brief “How fair is this?” explanation and a compact methods/source disclosure. Put the calendar, large station map, month-by-month results, and long fairness text in Weather Nerd mode. Keep attribution wording exactly as required, even when it remains English.

### Weather Nerd mode: preserve the depth, organize it as an analysis

1. **Overview and controls:** variable, period, paired days/hours, network size, headline MAE, signed bias, and the 95% range for the declared primary comparison.
2. **Horizon curve:** difference with block-bootstrap intervals as the default; error-size view and exact table as alternatives. Explain that a range crossing zero means the data do not separate the products clearly.
3. **Useful-event performance and calibration:** below-freezing / strong-wind / wet-hour detection; quantile coverage, width, and pinball loss. Keep denominator and the proxy caveats next to the chart.
4. **Where performance changes:** signed bias by local time, conditions/precipitation-phase splits, and the terrain/elevation comparison. Mark the height-adjusted line as the project’s estimate, never as a Google product.
5. **Station atlas:** map and station dumbbell/paired-error view, with minimum sample rules and “descriptive station result, not a station winner test.”
6. **Revisions and cases:** forecast steadiness, then storm replays. Keep event selection independent of forecast errors, as it is now.
7. **Audit trail:** month-by-month summaries, workflow health, method notes, sources, and terms.

Both modes should use the same vocabulary, provider colors, date range, “as of” line, language state, and accessible controls. Remove the English-only notice by translating the expert labels and explanatory copy; keep legal attribution verbatim where required.

### Data needs

**Available in the existing export:** `meta.json` supplies date range, stations, active count, units, and attribution; `leaderboard.json` supplies error, verdict, and uncertainty by variable/horizon/period; `views.json` supplies station and daily errors, event detection, signed bias, calibration, patterns, and revisions; `recent/<station>.json` supplies the last seven days of measured/Yr series and WeatherNext values only when publishing is enabled; `summary.json` and `events.json` supply monthly verdicts and notable-day replays. The horizon-wise fixed-midpoint blend error/gain is already in the leaderboard. A station dumbbell can use the existing `views.stations` `yr` and `wn` values.

**Small additive fields to build “how often close?”** In `cloud/summarize.py`, add a paired-row rate for `abs(forecast - observation) <= 1 °C` for temperature and `<= 2 m/s` for wind; export numerator, denominator, rate, day count, and a day-block interval for the difference in percentage points. Add the same fields by station only if the intended display has a minimum sample rule. Do not derive these from public forecast values in the browser; the backend can compute them from encrypted scored rows without exposing the forecast series.

**For future recommendations:** The current exported horizon blend fields are enough to draw a descriptive line today. If the page is to recommend a blend, add separate block-bootstrap comparisons against Yr and against WeatherNext, plus the fixed weight and sample scope. Do not add model-tuned weights without a later, untouched evaluation period. For “model disagreement means risk,” export out-of-sample calibrated error bands by disagreement bin and horizon before showing a confidence label.

## 5. Track 3: Product Direction

### Countries and stations: stay with Norway and the 48 active stations

Agree with the current focus. Norway’s coast, mountains, valleys, cities, and offshore sites already give the page a specific story. Adding countries multiplies station metadata, language, licensing, and comparability problems before the current result is easy for a reader to understand. Keep the network stable; add a station only to close a named coverage gap and preserve a documented reason. State that results describe the selected station network, not every square kilometre or resident in Norway.

### A third provider: do not promote it yet

Keep Yr versus WeatherNext as the public duel. IFS and AIFS are already collected through Open-Meteo and the site notes their autumn result, but the current comparison has a material run-age asymmetry: the brief reports ECMWF runs around 9–10 hours old against Yr usually under an hour old. `cloud/openmeteo.py:82-91` captures model issue times and `cloud/score.py:26-33, 94-97` carries their forecast data, so the foundation exists.

If readers later need the European comparison, add an explicitly exploratory side panel only after it is current, automated, and reported by matched horizon and run age. Describe AIFS Single accurately; do not imply it is an ensemble-equivalent competitor to WeatherNext’s ensemble mean. Keep it out of the headline ranking until enough same-target data are available under an agreed age-fair rule.

### The blend and model disagreement: useful research, not a trust badge yet

The fixed 50/50 midpoint is a promising product result because it is simple to explain and already calculated for temperature and wind. First correct its interval and comparator selection. Then freeze the rule and check it on a future holdout, preferably through the winter regime the current results describe. Only after that should the page say that the blend is a practical default.

Forecast disagreement `|Yr − WeatherNext|` may help flag cases where a reader should look more closely, but it is not inherently a probability of error. Fit disagreement bins on an earlier period, test them on later days, and publish hit rates and calibration by horizon. Keep any live briefing or future WeatherNext values inside `private_forecast/`; do not turn the public verifier into a live WeatherNext forecast feed. For rain/frost, the existing detection counts are a good base for research, not an operational “will it rain?” alert.

### Portfolio value: the two best upgrades

1. **A coherent bilingual two-mode scorecard.** It shows product judgement, information design, responsive implementation, and respect for public readers while keeping the scientific detail available.
2. **A transparent winter holdout report.** Predeclare the model comparisons and blend rule, show run age and station coverage, use block-based uncertainty, and explain which findings are exploratory. An honest evaluation design will impress meteorologists and technical hiring managers more than another provider logo.

## 6. Three Things Not to Build

1. **Do not add more countries or a parade of models now.** More rows do not solve the current communication and inference gaps.
2. **Do not add a public chatbot, “AI weather analyst,” or automated forecast briefing.** It adds a second product to maintain, invites unsupported advice, and risks exposing future WeatherNext values that must remain private.
3. **Do not turn raw disagreement or station rankings into a confidence signal.** A large gap is not calibrated risk, and station-level rankings with small samples encourage over-reading. Avoid tuning weights, thresholds, or copy to the same period used to advertise their success.

## 7. Suggested Phased Execution Plan

1. **Trust pass:** Fix the blend interval and comparator claim; declare primary comparisons; add clear station-hour weighting language. Validate the exported summaries against the existing immutable scored record without rewriting any day files.
2. **Collection and CI pass:** Add per-provider station coverage to health and the fast retry decision; run private-viewer tests and frontend syntax checks in CI; reduce workflow secret exposure and pin Actions. Keep the collector schedule unchanged until the new coverage/retry behavior passes validation.
3. **Editorial pass:** Build the shared bilingual header and Everyday / Weather Nerd switch. Use current exports first, preserve the 48-station scope, and keep all legal attribution text intact.
4. **Utility and research pass:** Add the two plain-language closeness rates, then evaluate the fixed blend and disagreement bins on a future holdout. Consider a run-age-aware ECMWF panel only after its current collection and fair comparison have been demonstrated.

Each stage is additive and can be reviewed independently. Keep the existing scheduled pipeline and history publication flow running throughout; do not make a history rewrite, reset, or schema migration part of this redesign.
