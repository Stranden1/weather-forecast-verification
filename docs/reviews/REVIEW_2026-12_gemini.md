# Independent Project Review & Redesign Critique — December 2026 (Gemini 4 Carbon)

_Reviewed 2026-12-13 (blind review — no other `REVIEW_2026-12_*.md` files were read). Read-only audit of `cloud/`, `site/`, `.github/workflows/`, `config/`, `private_forecast/`, project documentation, and live public deployment + JSON endpoints as of run `2026-12-12T22:07:47Z` (**98 scored days**, **769,410 rows**, **48 active stations**). Zero code, config, workflow, history, or secret files were modified or read._

---

## 1. Executive Summary

- **The core pipeline is unusually well-engineered for a $0/month serverless system.** History-first Git publication with remote SHA-256 readback before pruning, leased orphan-branch state updates, same-fetch operational pairing (`target − fetched_at`), interval-end precipitation alignment, and circular 4-day block-bootstrap verdicts put its data hygiene well ahead of typical academic and hobby dashboards.
- **The empirical findings are genuinely newsworthy — especially now that winter has arrived.** Across 98 days (86 paired 1-day cohorts), Yr leads at 6 h across all variables, while Google WeatherNext 3 leads temperature from **1 to 7 days ahead** (`1.11` vs `1.16 °C` at 1 d all-time; **`1.35` vs `1.46 °C` in the last 30 winter days**, driven by Yr's `+0.81 °C` winter warm bias at 1 d and `+1.04 °C` at 2 d). Most remarkably, a **50/50 Yr + Google blend 24 hours ahead (`0.983 °C` MAE) is as accurate as Yr alone 6 hours ahead (`0.984 °C`)** — effectively buying 18 hours of extra forecast lead time.
- **Several subtle backend and statistical blind spots still threaten future data quality or skew secondary metrics.** None have corrupted existing scores, but three could permanently write `NaN` or QC-rejected observations into write-once `history/` during partial upstream outages (a variable-blind 80% coverage gate, a temperature-only `has_both` run selector, and `add_obs` retaining Frost values after MET QC downgrades them), while WeatherNext's run selector demands unused day-11–15 assets (`SYNOPTIC_MAX = 360`) and `bootstrap_gain` / `pinball` have fixable statistical biases.
- **The live webpage currently reads like two different websites bolted together across sequential AI coding sessions.** Clicking *"Vis kart..."* (or even clicking a *"Les mer"* fairness link, which permanently flips `localStorage["wx-view"]` to `"detailed"`) stacks a Norwegian summary layer above an untranslated English dashboard complete with a second masthead, 88px poster numerals, a z-index-bleeding sticky filter bar, 14 separate controls, and a scrambled chronological headline (*"6 timer → 2 dager → 10 dager → i morgen og 5 dager"*).
- **The path to a standout public showpiece is focus, not scope expansion.** Keep Norway's 48 stations and the $0/month vanilla HTML/CSS/JS stack; unify the site into one clean bilingual (`NO | EN`) design system with two true modes (**`Oversikt`** for 30-second everyday answers and **`Analyse`** for full meteorological depth), turn **blend + model disagreement (`|Yr − Google|`)** into a signature empirical guide, and overhaul the outdated root `SCORING.md` before sharing with meteorologists or hiring managers.

---

## 2. Top 5 Highest-Leverage Improvements

| Rank | Improvement | Track | Effort | Why it has the highest payoff |
|---:|---|---|---|---|
| **1** | **Replace the stacked `#simple` + English `#details` seam with one unified, bilingual Two-Mode architecture (`Oversikt` \| `Analyse`)** — chronological human lead, `Siste 30 dager \| Hele perioden` toggle in both modes, Part D hit-rate bars (`±1 °C`, `±2 m/s`), unified Local Station Explorer, and fixes for the sticky-bar z-index bleed and mobile table overflow. | Frontend | **Medium** | Immediately removes every visual giveaway of iterative AI assembly, makes winter shifts visible to everyday readers, and serves both "normies" and weather nerds without duplicating headers or mixing languages. |
| **2** | **Close the three silent `history/` finalization & pairing gaps before an upstream hiccup bakes holes or bad sensor spikes into immutable day files** — variable-aware coverage gate (`score.py`), full-variable `has_full` run preference (`score.py`), and clean-window Frost QC revocation (`store.py`). | Backend / Data | **Small** | `history/` is write-once and the only record. Today a 1-day Frost `PT1H` precipitation lag can seal a day at `end+6h` with `100%` missing rain (`obs_p = NaN`), and an Earth Engine `0p1deg` chunk error can overwrite valid wind/rain pairs. |
| **3** | **Elevate "The Blend + Model Disagreement (`\|Yr − Google\|`)" into a signature empirical feature** — fix `bootstrap_gain` (4-day blocks + dynamic per-resample best-model denominator), surface the *"24h blend = 6h single-model accuracy"* rule of thumb, and export a historical Disagreement-vs.-Error / Bracketing breakdown. | Product / Stats | **Small–Medium** | Turns a buried footnote into practical everyday wisdom (*when to trust one model vs. split the difference, and whether big disagreement means high uncertainty*) while staying 100% compliant with Google's real-time Terms of Use. |
| **4** | **Tighten WeatherNext synoptic selection (`360h` → needed horizon max in 2 RPCs), add polite Yr/Frost HTTP retries, fix mid-slot Yr archive station-change errors, and move CI `export` strictly after `publish`** | Ops / CI | **Small** | Prevents unnecessary 6-hour WeatherNext model staleness when day-15 images lag, cuts ~16 wasted Earth Engine RPCs/run, halves CI bootstrap export runtime, safely unlocks `allow_nan=False`, and adds `config/**` to `tests.yml`. |
| **5** | **Rewrite root `SCORING.md` for the live cloud pipeline (archiving retired SQLite prose) and prepare a dedicated 4-Model (`Yr / WeatherNext / AIFS / IFS`) Nerd-Mode benchmark card after the February winter check** | Product / Portfolio | **Small–Medium** | Today 90% of `SCORING.md` documents a deleted local SQLite database — a major credibility trap when technical reviewers click into the repo. Surfacing already-collected ECMWF AIFS/IFS in `Analyse` mode crowns the technical showcase. |

---

## 3. Track 1: Backend, Data & Statistics Findings

_Ranked by impact on permanent data integrity, statistical validity, and operational reliability. Items already tracked in `NEXT_STEPS.md` are omitted unless a new failure mechanism or concrete resolution was uncovered._

### 1. Variable-blind 80% observation coverage gate can permanently seal a day with `0%` precipitation or wind observations
- **Location:** `cloud/score.py:147-162, 207-220` and `cloud/frost.py:72-78`
- **What goes wrong & when:** `frost.collect()` fetches `air_temperature,wind_speed` (`BASIC`) and `sum(precipitation_amount PT1H)` (`PRECIP`) in **separate HTTP requests** (`frost.py:74`), and MET Frost's hourly `PT1H` precipitation aggregations can lag or time out (`timeout=90`) independently of instantaneous temperature. When `score.finalize()` checks readiness 6 hours after UTC midnight, `observation_coverage()` (`score.py:157`) checks `np.isfinite(obs[["t", "w", "p"]]...).any(axis=1)`. Because temperature is present at ~48/48 stations, `any(axis=1)` reports **`coverage = 1.00` (100% ≥ 80%) even when `obs_p` (or `obs_w`) is `100% NaN` across all stations**. The day immediately finalizes at `06:00 UTC` into write-once `history/` instead of waiting up to the existing 72-hour deadline (`FINALIZE_MAX_AGE_DAYS = 3`), permanently destroying that day's precipitation (or wind) verification.
- **Confidence:** **High**
- **Concrete fix:** Keep the overall `0.8` station-hour threshold, and add per-variable minimum floor checks before allowing early finalization (`now < deadline`), e.g. requiring finite `t`, `w`, and `p` station-hours to each reach at least `80%` of typical active reporting capacity (or `t >= 38*24`, `w >= 32*24`, `p >= 22*24` station-hours). At `now >= deadline`, finalize anyway with `late_finalized = True` so a real multi-day sensor outage never stalls the pipeline.

### 2. Temperature-only `has_both` run pairing can permanently discard valid wind and precipitation pairs when an Earth Engine `0p1deg` chunk fails
- **Location:** `cloud/score.py:90-108` and `cloud/weathernext.py:25-29, 136-146`
- **What goes wrong & when:** WeatherNext samples temperature from `0p05deg` and wind + precipitation from `0p1deg` in separate Earth Engine calls (`weathernext.py:136-145`), catching chunk exceptions and continuing (`errors.append(...); continue`). In `score_targets()`, one collection timestamp is chosen for all three variables together using `both["has_both"] = both["yr_t"].notna() & both["wn_t"].notna()` (`score.py:92`), sorted by `["has_both", "dist", "fetched_at"]` (`score.py:106`). If Run A sits closest to nominal horizon `H` (e.g. `lead_h = 23.9 h`, `dist = 0.1 h`) and its `0p05deg` temperature succeeded while `0p1deg` wind/rain timed out (`wn_t` present, `wn_w = NaN`, `wn_p = NaN`), Run A gets `has_both = True` and **beats** Run B (`lead_h = 21.4 h`, `dist = 2.6 h`, where *all* of `t`, `w`, and `p` succeeded!). Run B is dropped by `drop_duplicates`, writing permanent `NaN` wind and precipitation into `history/`.
- **Confidence:** **High**
- **Concrete fix:** Add a higher-priority completeness flag `has_full` in `score_targets()` inside the horizon loop (`score.py:100-108`) that checks `yr_t.notna() & wn_t.notna() & yr_w.notna() & wn_w.notna()` (plus `& yr_p.notna() & wn_p.notna()` when `h in PRECIP_HORIZONS`), and sort by `["station", "target", "has_full", "has_both", "dist", "fetched_at"]` (`ascending=[True, True, False, False, True, False]`). Selection remains 100% independent of observations and errors, and is identical on normal complete runs.

### 3. `State.add_obs` never clears Frost observations that MET quality control retroactively downgrades before day finalization
- **Location:** `cloud/store.py:116-125` and `cloud/run.py:59-66`
- **What goes wrong & when:** `frost.collect()` requests `qualities=0,1,2,3,4`, filtering out suspect/rejected readings (`qualityCode` 5, 6, 7 — such as Ormen Lange's failing sensor on 15–16 Oct before MET re-flagged those hours to code 6). Every run re-fetches a 5-day rolling window (`OBS_FETCH_DAYS = 5`). However, `State.add_obs()` merges old and new observations with `df.groupby(["station", "time"]).agg({c: "last" for c in ("t", "w", "p")})` (`store.py:122-123`). In pandas, `GroupBy.agg("last")` **skips `NaN`/`None` values** (and hours with all elements rejected are omitted entirely by `frost.parse_rows`). Thus, if a sensor spikes at `13:00 UTC` under automatic QC code 2 (stored in `obs.csv.gz`) and MET QC downgrades it to code 6 at `17:00 UTC` — **13 hours before the day is finalized** — subsequent Frost refetches cannot erase or nullify the bad value in `obs.csv.gz`, baking the rejected spike permanently into `history/`.
- **Confidence:** **High**
- **Concrete fix:** When `frost.collect()` completes with **zero errors** (`not frost_err` in `run.py:62-66`) for `[fetch_start, fetched]`, treat that response as authoritative for active stations inside `[iso(fetch_start), iso(fetched)]`: replace stored observation rows in `obs.csv.gz` whose `time` falls inside `[iso(fetch_start), iso(fetched)]` and `station` is in active `stations` with the freshly fetched rows, while keeping the additive non-erasing merge fallback whenever `frost_err` is non-empty (partial network failure).

### 4. WeatherNext `latest_init` demands unused day-11–15 assets (`SYNOPTIC_MAX = 360`) and burns ~16–20 serial Earth Engine RPCs per run
- **Location:** `cloud/weathernext.py:31, 60-64, 92-120, 127-128`
- **What goes wrong & when:** Two compounding inefficiencies occur in `latest_init()`:
  1. **Unnecessary 6-hour staleness penalty:** `synoptic = latest_init(source, fetched, 6, SYNOPTIC_MAX, lookback=36)` requires `set(range(1, 361))` (`360` hours = 15 days) to be completely ingested in *both* `0p05deg` and `0p1deg` (`weathernext.py:99`). Yet the pipeline's maximum sampled target is `240 + 3 = 243 h` from `fetched` (~`251–260 h` from `init`; hours `265..360` are never sampled or scored). Whenever Earth Engine is still ingesting hours `270..360` of a newly disseminated 00Z/12Z run (or if a single day-15 asset is missing), `latest_init` rejects the fresh run and falls back to a **6-hour-older initialization**, degrading WeatherNext's 3–10 day lead freshness for no reason.
  2. **14–18 wasted serial `.getInfo()` calls on every run:** WeatherNext dissemination latency is ~7.5–8 hours (`PLAN_FORECAST_ARCHIVE.md §3`), yet `latest_init` probes backwards one step at a time starting at `n = 0` (0–59 minutes ago!), issuing sequential round-trip Earth Engine RPCs for `n = 0, 1, 2, 3, 4, 5, 6, 7` that are guaranteed to return empty sets.
- **Confidence:** **High**
- **Concrete fix:** For each candidate `init`, compute `needed_max = min(SYNOPTIC_MAX, math.ceil(max(HORIZONS) + HORIZON_TOLERANCE + hours_between(fetched, parse(init))))` (typically `~252–258`). Also fetch `(start_time, forecast_hour)` availability across the 36-hour lookback window in **one** metadata query per collection (2 RPCs total instead of ~18) using `ee.Filter.gte("start_time", oldest_init)`.

### 5. `bootstrap_gain` suffers from fixed-winner post-selection optimism bias (in addition to single-day resampling)
- **Location:** `cloud/summarize.py:126-136, 160-168`
- **What goes wrong & when:** Plainly explained: to test whether the 50/50 blend beats *"the better single service"*, `stats()` picks `best` **once** on the full dataset (`best = "yr" if mae_yr <= mae_wn else "wn"`, line 161) and passes `best` as a fixed column into `bootstrap_gain(d, best)`. Inside each bootstrap resample, `gain` divides by `sum(a_best)` rather than `np.minimum(sum(a_yr), sum(a_wn))`. Whenever Yr and WeatherNext have nearly equal overall error (such as 1-day wind `1.612` vs `1.621 m/s`, or 10-day wind `2.759` vs `2.789 m/s`), the *other* model actually has lower error in roughly half of all bootstrap resamples! Dividing by fixed `a_best` whenever `a_best` had an unlucky high-error draw artificially inflates `gain` (by Jensen's inequality, $\mathbb{E}[\min(Y^*, W^*)] < \min(\mathbb{E}[Y^*], \mathbb{E}[W^*])$). Combined with single-day IID resampling (`summarize.py:134`, despite the stale comment on line 164 claiming `"with the same day-block test"`), this labels tiny gains like **10-day wind (`+1.1%`, `2.728` vs `2.759 m/s`)** as `"better"`.
- **Confidence:** **High**
- **Concrete fix:** Inside `bootstrap_gain(d, seed=1, block=None)`, aggregate both `a_yr` and `a_wn` per sorted day, draw 4-day circular block indices via `block_indices(k, rng, block)`, and compute each resample's gain against that resample's actual best single model:
  `best_draw = np.minimum(per_day.a_yr.to_numpy()[idx].sum(1), per_day.a_wn.to_numpy()[idx].sum(1))`
  `gain = 1 - per_day.a_avg.to_numpy()[idx].sum(1) / best_draw`.
  _(Run a before/after table on current `history/` first and record the owner decision in `DECISIONS.md`.)_

### 6. Uncertainty "Range score" (`pinball`) is 50% point-forecast MAE and fabricates a `p50` for Yr
- **Location:** `cloud/summarize.py:206-226, 245-255`
- **What goes wrong & when:** The `"Honest about uncertainty?"` table evaluates each service's 10th–90th percentile band (`p10`–`p90`, target `80%` coverage). Because Yr's `complete` API supplies `p10` and `p90` but **no `p50`**, `quantile_columns()` (`summarize.py:211`) substitutes Yr's post-processed main forecast (`yr_t`) for `p50`, and `pinball()` averages quantile loss across `(0.1, 0.5, 0.9)`. Mathematically, quantile loss at $q = 0.5$ is $0.5 \times |y - f_{0.5}| = 0.5 \times \text{MAE}$, which makes up **~50% of the total sum of the three losses**! On live 24 h temperature (`n = 82,947`), Yr's `p10–p90` coverage is essentially textbook-perfect (**`79.5%`** vs ideal `80%`), whereas WeatherNext is overconfident (**`73.3%`**), yet WeatherNext wins the "Range score" (`0.368` vs `0.390`) heavily helped by its lower point MAE (`p50`) being double-counted inside the uncertainty metric.
- **Confidence:** **High**
- **Concrete fix:** Score the `p10–p90` interval directly using the standard proper **80% Interval (Winkler) Score** on `(p10, p90)` alone — $\text{IS}_{0.80} = (U - L) + 10\max(L - y, 0) + 10\max(y - U, 0)$ (which equals $10 \times (\ell_{0.1} + \ell_{0.9})$) — eliminating the missing-`p50` proxy and separating interval calibration/sharpness cleanly from point MAE.

### 7. Major partial forecast failures (`rows > 0` with `errors > 0`) bypass the 30-minute retry gate, and `yr.py` / `frost.py` have zero transient retries
- **Location:** `cloud/health.py:74-82, 148-151`, `cloud/yr.py:20-33, 103-112`, and `cloud/frost.py:21-35`
- **What goes wrong & when:** `missing_forecasts()` (`health.py:74-79`) only triggers a 30-minute retry if `yr` or `wn` delivered **`0` rows**. If WeatherNext's 48 h `hourly` run succeeds (`1,728` rows) while its `synoptic` run fails (or `0p1deg` wind/rain fails, logging `errors > 0` and `status = "partial"`), `wn_rows > 0`, so `health.due()` considers the run **complete** and sleeps 145 minutes, risking permanent 3–10 day or wind/rain gaps if the next regular slot also blips. Likewise, if station 1 of 48 succeeds in `yr.collect()` (`27` rows) before a brief `api.met.no` 503 drops stations 2–48, `yr.py` makes zero in-run retries and `due()` suppresses the 30-minute retry. `frost.py` also uses bare `requests.get()` without a `Session` or retry backoff.
- **Confidence:** **High**
- **Concrete fix:** (1) Share `openmeteo._get()`'s polite retry helper (2–3 tries with short backoff on `429/5xx`, `Timeout`, `ConnectionError`, `ChunkedEncodingError`) with `yr.fetch()` and `frost.fetch()` (using a `requests.Session()` in `frost.collect()`). (2) In `health.due()`, trigger **one** immediate 30-minute retry if the latest run had `wn` errors (`status == "partial"`) or `yr` missing >10% of active stations, unless the previous run was already a partial-failure retry (<60 min earlier) so a single permanently dead coordinate cannot loop at 30-min cadence.

### 8. Station retirement or addition during an active 4.5-hour Yr archive window raises `ValueError` and breaks slot capture/closure
- **Location:** `cloud/archive.py:114-119`, `cloud/run.py:32-36`, and `cloud/health.py:88-98`
- **What goes wrong & when:** Yr archive slots span 4.5 hours (`08:30–13:00` and `20:30–01:00 UTC`), so two regular 2.5 h runs normally land inside the same slot. Run 1 writes `index.json.gz.fernet` listing the active station network. If a commit changing `config/stations.json` (such as retiring Ormen Lange `SN76933` with `"active": 0`) lands before the window ends, Run 2 hits `elif read_object(path)["stations"] != self.network: raise ValueError("Station network changed inside the archive slot")` (`archive.py:118-119`). `run.py:34` catches it and sets `yr_archive.errors = 1`, preventing missing-station fill or old-slot closure for that run — and if two runs fire inside that window (e.g. via manual dispatch or forecast retry), `persistent_errors()` fails `collect.yml` with a red build alert.
- **Confidence:** **High**
- **Concrete fix:** When `index` already exists for an open slot, adopt the slot's recorded `index_stations = read_object(path)["stations"]` as `self.network` for that slot (filtering incoming `sink` captures to `sid in index_ids`) instead of raising `ValueError`.

### 9. Unconditional `git push` to `main` on runs with no new history files risks discarding `state` on `main` push races — and CI still runs `export` twice
- **Location:** `cloud/persistence.py:95-103, 160-170`, `.github/workflows/collect.yml:78-87`, and `cloud/summarize.py:335-338`
- **What goes wrong & when:** Nearly 9 out of 10 collection runs per day finalize **zero** new `history/` day files (`staged` is empty in `_commit_history`). Yet `persistence.publish()` still fetches, rebases, and executes `git push origin HEAD:refs/heads/main` (`persistence.py:164`) *before* `publish_state()` (`persistence.py:169`). If a human or assistant pushes a commit to `main` in the moments between `fetch` and `push` (or if `main` branch rules ever restrict bot pushes), `git push` fails and aborts before `publish_state()`, throwing away the freshly collected forecasts in memory. Meanwhile, `collect.yml:78` runs `python -m cloud.run all` (which runs the heavy 2,000-resample bootstrap `export`) and then runs `python -m cloud.run export` **a second time** at line 86 — which is also the sole reason `NEXT_STEPS.md` hesitated to add `allow_nan=False` to `summarize.py:336` (*"would stop the run before state is published"*).
- **Confidence:** **High**
- **Concrete fix:** (1) In `persistence.publish()`, only push/fetch-confirm `main` when `_commit_history()` actually created a commit (or unconfirmed local `history/` files exist relative to `state.meta()["finalized_days"]`), and wrap the `fetch → rebase → push` in a 2-attempt retry on non-fast-forward race. (2) Change `collect.yml:78` from `python -m cloud.run all` to `python -m cloud.run collect && python -m cloud.run score` (or a `collect-score` CLI choice), leaving `export` solely at line 86 *after* `publish` — halving export CPU time and making `allow_nan=False` in `summarize.py:336, 390, 408` completely safe.

### 10. CI & schema hygiene gaps: `tests.yml` skips `config/**`, `frost.py` keeps the first conflicting sensor value, and `≥72 h` outer-merge inflates `history/` by ~45% with an undocumented diurnal shift
- **Location:** `.github/workflows/tests.yml:4`, `.github/workflows/collect.yml:56`, `cloud/frost.py:52-63`, `cloud/score.py:90, 99-115`, and `cloud/heights.py:65-66`
- **What goes wrong & when:**
  1. **`tests.yml:4` omits `"config/**"`** from `on.push.paths` (and `pip install -r cloud/requirements-lock.txt` omits `--no-deps`): pushing a `config/stations.json` edit (like retiring a station) directly to `main` runs **zero CI tests** before production `collect.yml` executes.
  2. **`frost.py:55-62` silently picks the first observation instead of excluding conflicts:** `SCORING.md:38` states *"conflicting values at one station/time are excluded"*, but `if element == "air_temperature" and row["t"] is None: row["t"] = value` silently keeps whichever sub-entry appears first if Frost returns two distinct values at `timeSeriesId=0` / `levels=default`.
  3. **45% unpaired `yr=NaN` rows in `history/` & undocumented 24→4 timestamp jump at `72 h`:** Beyond ~60 h, Yr switches from hourly to 6-hourly steps (`00/06/12/18 UTC`), while WeatherNext remains hourly. Because `score.py:90` uses `how="outer"`, `score_targets()` stores 20 unpaired `yr=NaN` hours per station-day across `h ∈ {72, 120, 168, 240}` (~300k+ of the 769k rows in `history/`), and paired verification jumps from **24 hours/day at `≤48 h` to 4 synoptic instants/day at `≥72 h`** (`n = 90,177` at 48 h → `14,492` at 72 h in live `leaderboard.json`), causing a visible diurnal-mix kink in Yr's temperature bias (`+0.59 °C` at 48 h → `+0.51 °C` at 72 h → `+0.60 °C` at 120 h) that is nowhere explained on the page.
  4. **Python loop over 769k rows in `heights.adjusted_t()` (`heights.py:65`):** `[height_diff(s, m, heights) for s, m in zip(...)]` runs 769k Python dict lookups per export when precomputing two 50-entry station maps (`bilinear` vs `nn5km`) via `Series.map()` takes <1 ms.
- **Confidence:** **High**
- **Concrete fix:** Add `"config/**"` to `tests.yml:4` (plus a unit test validating `stations.json` IDs/coordinates against `wn_heights.json`) and `--no-deps` to locked `pip install`; track seen values in `frost.parse_rows()` and nullify `(station, time, element)` if two non-identical values arrive; vectorize `heights.adjusted_t()`; and add a 1-sentence note on the horizon chart explaining the 6-hourly (`4x/day`) target cadence from 3 days out (keep existing `history/` untouched; optionally retain WN+ECMWF hourly rows intentionally or restrict future `≥72 h` rows if storage growth matters).

---

## 4. Track 2: Frontend & Editorial Redesign Spec

### 1. Why the Live Page Looks "AI-Generated" or Stitched-Together Today

Inspecting the live site at `1280×900` (desktop) and `375×812` (mobile) in Light/Dark and `NO`/`EN` reveals **six concrete visual and structural giveaways**:

1. **Two complete websites stacked vertically ("The Frankenstein Seam"):**
   `site/style.css` contains three chronological CSS layers overriding one another (`lines 1–195` September dashboard cards → `lines 197–336` October "journal prototype" with 88px serif numerals → `lines 338–426` November `#simple` layer). When `#details` opens below `"Skjul detaljene ↑"`, the user hits an apology banner (*"De detaljerte tallene er foreløpig bare på engelsk."*), a **second masthead tagline** (*"Two forecasts. The weather has the final say."*), a **second status counter**, a **naming switch** (`Google` → `WeatherNext`), and a **number-format switch** (`1,1 °C` → `1.11 °C`). Worse, clicking any *"Les mer"* link in `"Er dette rettferdig?"` (`site/app.js:1214`) calls `setDetails(true)` with `remember = true`, **permanently locking `localStorage["wx-view"] = "detailed"`** so every returning visitor lands on the 13,764 px hybrid NO+EN scroll.
2. **Scrambled "Mad-Libs" lead prose in `"KORT FORTALT"`:**
   On the live page today (`2026-12-12`), the top serif story block reads:
   > *"Yr treffer best 6 timer fram. / Google treffer best 2 dager fram. / 10 dager fram er det for jevnt til å kåre en vinner. / For i morgen og 5 dager fram er det ulikt for temperatur, vind og regn."*
   Because `renderVerdicts()` (`app.js:1039-1052`) groups columns by enum bucket (`yr`, `weathernext`, `too_close`, `mixed`) rather than chronological time, it scrambles time (`6 h → 2 d → 10 d → 1 d & 5 d`) and completely misses the real headline: **Yr wins at 6 hours, Google takes over temperature from tomorrow all the way to 7 days (and sweeps all three variables at 2 days), and Yr never beats Google beyond 12 hours.**
3. **Repetitive "Kicker + Title + Explainer + Widget + Defensive Disclaimer" rhythm:**
   Nearly every block opens with the same tracked-out 12px uppercase kicker and ends with an italicized/muted methodological disclaimer (*"Beskrivende tall, ikke en vinnertest..."*). Furthermore, `"48 målestasjoner"` in the intro contradicts `"ved 50 stasjoner"` 400 px lower in `"Kuldegrader"` (because retired Wisting and Ormen Lange appear in `views.json` without explanation on the front page).
4. **Raw legal URLs interrupting the primary Norwegian chart:**
   Immediately below the 7-day Oslo chart (`#s-actual-notice`), an introductory meta-sentence (*"Googles vilkår krever denne merknaden på engelsk..."*) precedes three full English legal paragraphs with two raw 110-character URLs (~20 lines tall on mobile!). You *must* keep Google's verbatim English notices adjacent to value charts (`DECISIONS.md`), but the meta-apology sentence and unstyled 13px prose block give it 3× more visual weight than the chart takeaway itself.
5. **Signature "2026 LLM Data-Journalism" styling tropes & scale whiplash:**
   Warm yellow-beige parchment (`#f5f3ec`) + `Newsreader` serif + `DM Sans` + sharp `0px` corners + **88px giant numerals** (`1.16` vs `1.11` in `.competitor .v`) juxtaposed against tiny cramped `12px` verdict cells and a **nearly invisible neutral `"likt"` swatch** (`#e4e7e1` with zero border on `#f5f3ec` paper).
6. **Live CSS layout bugs (Sticky bar bleed + Mobile table overflow):**
   - **Sticky filter bleed:** Leaflet's `.leaflet-container` has no `isolation: isolate` or root `z-index`, so its marker (`z-index: 600`), control (`800`), and `.leaflet-top/.leaflet-bottom` (`1000`) panes escape into the page stacking context and float **on top of** `.controls` (`z-index: 500`, `style.css:91`), while `.seg` (`background: transparent`) and unbordered `.controls` let scrolling headings visually collide with the sticky buttons in both Light and Dark mode.
   - **Mobile overflow:** At `375px` width, `#practical`'s `.event-table` measures `333.9px` inside a `328px` column, wrapping row labels 5 lines deep (*"Forecast / events / that were / false / alarms"*).

---

### 2. Cohesive Two-Mode Architecture (`Oversikt` vs. `Analyse`)

Replace the stacked two-layer hack with **one shared, 100% bilingual (`NO | EN`) visual system** controlled by a clean two-mode switcher right in the masthead (`Oversikt | Analyse` in NO; `Overview | Deep Dive` in EN; URL `?view=analyse`), alongside a shared period pill (`Siste 30 dager | Hele perioden`):

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ ☀ Yr mot Google                         [ Oversikt | Analyse ] [NO|EN] [☾]  │
│   Hvem varsler været best i Norge? · 48 målestasjoner · ● Oppdatert 2 t siden│
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Shared rules across both modes:**
  - **100% translated (`NO` and `EN`):** Every heading, axis label, tooltip, monthly summary, and methodology note switches cleanly via `TXT[LANG]` + `Intl.NumberFormat(locale())`. Verbatim English legal citations stay in `lang="en"` styled as quiet 11.5px figure credits.
  - **One period mental model:** Both modes expose `Siste 30 dager` (winter reality right now!) and `Hele perioden` (all 98+ days), powered by the `"last30"` and `"all"` keys *already exported* in `leaderboard.json` and `views.json`.
  - **Strict statistical honesty preserved:** Only the 95% 4-day block-bootstrap verdict assigns a winner badge/fill; hit rates, daily calendar squares, and station comparisons remain descriptive and explicitly note whenever raw counts diverge from the statistical verdict.
  - **No `localStorage` ambush:** Clicking *"Les mer om rettferdighet"* opens a clean `<details>` methodology drawer in place — it **never** flips the user permanently into `Analyse` mode.

#### Mode A: `Oversikt` (Everyday / "Normie" Mode — Understandable in 30 Seconds)

Designed for an everyday reader on a phone (`~2,400 px` total scroll, zero statistical jargon):

1. **Section 1 — The Scoreboard & Practical Rule of Thumb (Hero)**
   - **Chronological 2-sentence editorial lead** (synthesized left-to-right across time, not by enum bucket):
     - _Example from today's live data:_ **"De neste 6 timene er Yr mest treffsikker på alt. Fra i morgen til 7 dager fram leder Google på temperatur — og om 2 dager leder Google på både temperatur, vind og regn."**
   - **3×6 Scoreboard Matrix** (`6 t`, `12 t`, `I morgen`, `2 dager`, `5 dager`, `7 dager` — adding `7 dager`, where Google clearly wins temperature `-0.20 °C`, instead of jumping straight from `5 d` to noisy `10 d`! `10 d` can appear as the last column on desktop or in `Analyse`). Clicking any cell opens an inline plain-language readout (*"Temperatur for i morgen (siste 30 dager): Google bommet i snitt med 1,4 °C, Yr med 1,5 °C. Yr varslet i snitt 0,8 °C for mildt."*).
   - **Integrated Practical Takeaway Banner** (replaces the orphaned `#s-blend` card):
     - **"Slik bruker du dette:"** *Sjekk **Yr** for været i dag (0–6 t). For morgendagen og helga gir **snittet av Yr og Google** ~11–12 % mindre bom på temperatur og vind enn den beste alene — like presist 24 timer før som Yr alene er 6 timer før.*
2. **Section 2 — "Hvor ofte treffer de?" (Plain-English Hit Rates & Practical Weather Strip)**
   - **Top half (Part D hit rates, 24 h ahead):** 10-segment pill bar + percentage for **Temperatur innenfor ±1 °C** and **Vind innenfor ±2 m/s** (*"Google treffer innenfor 1 grad i X av 10 varsler for i morgen · Yr i Y av 10"*).
   - **Bottom half (3-tab Practical Weather Strip — merges & upgrades `#s-frost`):** Segmented pill `Kuldegrader (< 0 °C)` | `Regntimer (> 0,1 mm)` | `Sterk vind (≥ 10 m/s)` using existing `views.json → practical`! Shows *"Fanget opp"* (10-dot visual) vs *"Falske alarmer (1 av N ganger)"* in plain words.
3. **Section 3 — "Der du bor" (Unified Local Station Explorer)**
   - Combines `#s-actual` (7-day *"Varsel mot fasit"* line chart, Oslo default, major cities grouped first, clean human station labels) **with** that station's local error summary from `views.json → stations` (*"Ved denne stasjonen siste 30 dager: Yr 1,3 °C · Google 1,0 °C i snittfeil"*) and any friendly local terrain note (e.g., *"Fjordbunn: Googles 5 km-rute ligger 318 m høyere enn måleren og blir derfor systematisk for kald uten høydekorreksjon"*).
   - Required Google Earth Engine attribution sits directly below the canvas as a quiet, single-block `11.5px` figure credit (`border-top: 1px solid var(--line); color: var(--ink-3)`) with clean link text — no meta-apology preamble.
4. **Section 4 — "Dag for dag" & "Er testen rettferdig?" (Compact Footer Grid)**
   - **Daily Winner Strip:** Scoped to the selected period (`30 big tappable squares` in `Siste 30 dager`, or compact monthly strips with year labels in `Hele perioden`).
   - **3 Plain Fairness Bullets** + expandable `"Slik måler vi / Kilder og vilkår"` drawer + prominent footer CTA: **`Utforsk kart, alle 8 tidshorisonter og full statistikk i Analyse-modus →`**.

#### Mode B: `Analyse` (Weather Nerd Mode — Full Statistical Depth, High Information Density)

Designed like *Our World in Data* / *Financial Times* / *MET Verification* — zero poster bloat, unified controls:

1. **Sticky Analytical Bar (`position: sticky; top: 0; z-index: 900`):**
   - `Temperatur | Vind | Nedbør` · `Siste 30 dager | Hele perioden` · Horizon quick-focus (`24 t` default for point cards, `Alle 8 horisonter` on curves). Replaces 10+ scattered per-card dropdowns!
2. **Section 1 — Compact 4-Column Verification KPI Strip (Replaces 88px Poster Tiles):**
   - Tabular numerals (`24px` bold, not `88px` serif!) across one crisp horizontal rule grid:
     1. **Yr (MET Norway):** `MAE`, signed `Bias`, `Skill vs. persistence`
     2. **Google WeatherNext 3:** `MAE` (mean & median), signed `Bias`, `Height-adj. MAE` (`t` only)
     3. **50/50 Blend (`Yr + WN`):** `MAE`, `% error reduction vs. best single`, block-bootstrap CI
     4. **Verdict & Cohort:** `Δ MAE (WN − Yr)`, `95% 4-day block-bootstrap CI`, `Paired hours / days / active + retired stations`
3. **Section 2 — Lead-Time Verification Curves (`6 h` to `10 d`):**
   - Side-by-side on desktop (tabbed on mobile): **(Left) Paired Difference `WN − Yr` with 95% Block-Bootstrap Whiskers** (published + height-adjusted / median) and **(Right) Absolute MAE & Signed Bias by Horizon**, with a vertical dashed annotation at `48 h → 72 h` marking Yr's transition from 24 hourly MEPS-postprocessed steps/day to 4 synoptic (`00/06/12/18 UTC`) steps/day. Expandable full numeric table beneath.
4. **Section 3 — Station Network Atlas & Dumbbell Plot (`1.3fr` Map + `1fr` Ranked Dumbbell Chart):**
   - Left: Leaflet map (`#map { isolation: isolate }`) with `Land / Offshore / All` filter pills.
   - Right: **Connected Dot (Dumbbell) Plot** showing the 12 largest station gaps (with `"Vis alle 48 stasjoner"` toggle and `"Publisert | Høydekorrigert"` switch for temperature) — immediately visualizing offshore dominance vs. steep fjord elevation offsets! Clicking any row or map dot opens the 7-day hourly trace & station metadata drawer.
5. **Section 4 — Error Diagnostics: Diurnal Bias, Weather/Terrain Regimes & Model Disagreement:**
   - 2-column analytical grid: **(Left) Signed Bias by Oslo Time-of-Day (`00–06`, `06–12`, `12–18`, `18–24`)** showing night-time cold-pool / warm-bias mechanics; **(Right) Regime Breakdown Table** (freezing/mild/warm, snow/mixed/rain phase, elevation bands) + **Disagreement (`|Yr − WN|`) & Uncertainty Calibration (`p10–p90` coverage, width, 80% Interval Score)**.
6. **Section 5 — Threshold Detection (`POD / FAR / CSI`), Forecast Revisions & Notable-Event Replays:**
   - Responsive threshold cards/table (switching to stacked 2-column comparison rows under `520px` so mobile never overflows!), followed by **Forecast Steadiness (`replay.py` revisions & flip-flops)** and **Storm / Cold-Snap Replays** (`events.json`).
7. **Section 6 — Monthly Cohort Matrix & Methodology / Verbatim Attributions:**
   - Monthly verdict heatmap table (`Sep`, `Oct`, `Nov`, `Dec...` × horizons, rendered client-side in NO/EN from `summary.json.months[].verdicts`) + full fairness caveats & CC BY / Earth Engine citations.

---

### 3. Concrete Visual System & Data Requirements (Vanilla HTML/CSS/JS)

#### Visual Tokens (`site/style.css` clean rewrite — delete the 3 competing legacy strata)
- **Self-hosted typography (`site/vendor/fonts/`, zero Google Fonts network calls):**
  - Primary UI, tables & charts: **`Plus Jakarta Sans`** or **`IBM Plex Sans`** (`400, 500, 600, 700` WOFF2, `font-variant-numeric: tabular-nums` on all tables, KPI strips, and chart axes).
  - Editorial display accent (used *only* for the masthead title and Section 1's 2-sentence lead, capped at `32px` max): **`Source Serif 4`** or **`Newsreader`** (`500` WOFF2).
- **Nordic Crisp Palette (replaces yellow-beige parchment and fixes neutral contrast):**
  - **Light mode:** `--bg: #f6f7f9` (cool Scandinavian newsprint); `--surface: #ffffff`; `--surface-neutral: #e6ebf0` (`"likt"` cell fill with `1px solid #cbd3dc` border — unmistakable contrast!); `--ink: #101820`; `--ink-2: #3f4e5c`; `--ink-3: #667584`; `--line: #d7dfe7`; `--yr: #005aa0` (Nordic ocean blue); `--wn: #c04819` (copper vermilion — colorblind-safe Okabe-Ito pair); `--blend: #197856` (spruce green).
  - **Dark mode:** `--bg: #0d151d`; `--surface: #14212c`; `--surface-neutral: #1f303e`; `--ink: #edf2f7`; `--ink-2: #b0bfcc`; `--ink-3: #7d8f9f`; `--line: #273948`; `--yr: #62b2f5`; `--wn: #f59a6c`; `--blend: #55c89d`.
- **Layout & Bug-Fix Rules:**
  - **No uniform boxed cards:** Separate top-level sections with generous spacing (`padding: 32px 0; border-top: 1px solid var(--line)`), reserving white `--surface` elevation (`border: 1px solid var(--line); border-radius: 6px`) strictly for interactive widgets (Scoreboard Matrix, Station Explorer, Map/Dumbbell canvas).
  - **Fix sticky filter bleed:** `#map { isolation: isolate; }` (traps Leaflet's `z-index: 400–1000` panes inside the map container) + `.sticky-bar { position: sticky; top: 0; z-index: 900; background: var(--bg); border-bottom: 1px solid var(--line); padding: 10px 0; }` with opaque `--surface` segmented controls.
  - **Fix mobile table overflow (`≤520px`):** Replace 4-column wide prose labels in `#practical` with compact row subheaders or `font-size: 13px` 3-column layout (`Metric | Yr | Google`, moving `Height-adjusted` to a toggle pill) so minimum table width stays `≤300px`.

#### Exact Data Requirements: Existing JSON vs. Small Backend Additions

| UI Feature | Mode | Source | Backend change required? |
|---|---|---|---|
| Mode toggle (`Oversikt \| Analyse`) + `Siste 30 dager \| Hele perioden` | Both | `leaderboard.json` & `views.json` (`all`, `last30`) | **None** — `"last30"` is already exported everywhere! |
| Chronological lead story + 3×6 Verdict Matrix (`6h..7d`) + horizon blend tips | `Oversikt` | `leaderboard.json` (`verdict`, `mae_avg`, `avg_gain`, `verdict_avg`) | **None** |
| 3-tab Practical Weather Strip (Frost `<0 °C`, Rain `>0.1 mm`, Strong Wind `≥10 m/s`) | `Oversikt` | `views.json → practical` (`pod`, `far`, `events`) | **None** — all 3 variables are already exported! |
| Unified Local Station Explorer (7-day trace + local MAE + height flag) | `Oversikt` | `recent/<id>.json` + `views.json → stations` + `meta.json` | **None** (optional: clean display names / `public_note` in `config/stations.json`) |
| Station Dumbbell Chart (Top 12 / All 48, Land/Offshore, Published/Height-adj.) | `Analyse` | `views.json → stations` (`yr`, `wn`, `wnh`, `days`) | **None** |
| Bilingual Monthly Cohort Matrix (`Sep..Dec` in `NO` & `EN`) | `Analyse` | `summary.json → months[].verdicts` | **None** — render text/cells in JS from exported verdict keys! |
| **Hit rates within `±1 °C` (temp) & `±2 m/s` (wind)** (Part D) | `Oversikt` & `Analyse` | `leaderboard.json` via `cloud/summarize.py:stats()` | **Small (~8 lines):** export `within_yr`, `within_wn`, `within_avg` (`(\|e\| <= limit).mean()`) + `hit_limits: {"t": 1.0, "w": 2.0}` in `meta.json`. |
| **Retired stations & friendly names in `meta.json`** (fixes `48` vs `50` station count mismatch & raw `SN` IDs) | Both | `cloud/summarize.py:426-431` + `config/stations.json` | **Small (~8 lines):** include `"active": false` stations in `meta.json` (or `meta.retired_stations`) + optional `"public_note"` / clean `"display_name"`. |
| **Pure 80% Interval Score** (replaces `p50`-contaminated `pinball`) | `Analyse` | `cloud/summarize.py:215-255` | **Small (~6 lines):** export `interval_score` using `(p10, p90)` only. |
| **Model Disagreement (`\|Yr − WN\|`) vs. Error & Bracketing table** | `Oversikt` tip & `Analyse` | `cloud/views.py` | **Small (~20 lines):** bin paired 24 h rows by `\|yr − wn\|` (e.g. `<1`, `1–2.5`, `≥2.5 °C`), exporting `n`, `mae_yr`, `mae_wn`, `mae_avg`, and `bracket_rate` (`obs` between `yr` and `wn`). |

---

## 5. Track 3: Product Direction & High-Value Expansions

### 1. More Countries or More Stations?
**Verdict: Stay 100% Norway-only and keep the 48-station network.**
- **Outside the Nordics, "Yr vs. Google" ceases to exist.** Outside MET Norway's Nordic MEPS domain, Yr (`api.met.no`) falls back to post-processed global ECMWF — so adding Germany or the UK just turns the project into "ECMWF vs. Google" while losing the cultural hook that makes every Norwegian reader immediately care.
- **More stations won't shrink your error bars, only your reliability margin.** Your 95% confidence intervals are governed by **synoptic day-to-day autocorrelation across days** (`BLOCK_DAYS = 4`), not spatial sample size across stations. Going from 48 to 150 correlated stations barely narrows day-block CIs while tripling serial `api.met.no` request time, tripling `history/` growth, and fracturing longitudinal consistency with your first 98 days.
- **Do one zero-cost upgrade to the existing 48 stations instead:** Add clean human display names in `config/stations.json` for road/technical stations (e.g. `Fv5957 Giskebrua` → `Giskebrua (Ålesund)`, `E6 Stødi Bru` → `Saltfjellet (E6 Stødi)`, `Karasjok - Markannjarga` → `Karasjok`) so everyday readers recognize places in the dropdown without altering a single station ID or coordinate.

### 2. A 3rd Forecast Provider? (ECMWF AIFS / IFS vs. External Models vs. 2-Way Duel)
**Verdict: Keep `Oversikt` a pure 2-way duel (*Yr mot Google*), and promote the ALREADY-COLLECTED ECMWF `AIFS` and `IFS` columns to a dedicated 4-Model Benchmark section inside `Analyse` (Nerd Mode) right after the February winter rerun. Add zero new external collectors.**
- **Why keep `Oversikt` 2-way:** `"Yr mot Google"` is punchy, memorable, and free of run-age footnotes. Adding two ECMWF columns to the front page blurs the story and tempts readers to average all four (which the October study proved is *worse* than averaging Yr + Google!).
- **Why surfacing `ifs_*` and `aifs_*` in `Analyse` mode is huge value for near-zero cost:** You are *already* collecting 4,416 ECMWF rows every 2.5 hours and storing `ifs_t/w/p` and `aifs_t/w/p` in every `history/` row since 27 Sep (~75 days of 4-model autumn + winter data already in the bank!). For meteorologists, AI researchers, and European tech communities, **"MET Norway (local physics + station post-processing) vs. Google WeatherNext 3 (AI ensemble) vs. ECMWF AIFS (Europe's operational AI) vs. ECMWF IFS HRES (flagship physics)"** — split by **Land vs. Offshore** (where all three global models beat Yr!) and accompanied by each product's measured median **run age at fetch time** (`Yr ~0.6 h · WN ~7.6 h · AIFS ~9.1 h · IFS ~10.1 h`, computed directly from stored `*_issued` timestamps!) — is an extraordinary, fair, one-of-a-kind public benchmark.

### 3. Turning "The Blend Beats Both" Into a Killer Utility (Without Crossing ToS Lines)
The live winter numbers reveal *why* the blend is so strong: at 24 h in `last30`, Yr has a **`+0.81 °C` warm bias** while WeatherNext has a **`−0.29 °C` cold bias**. Because their errors pull in opposite directions, their 50/50 average cuts 12–24 h temperature MAE by **11–13%** (`0.983 °C` all-time at 24 h — **matching Yr's 6-hour-ahead MAE of `0.984 °C`**!).
- **On the public site (100% ToS-safe historical guidance):**
  1. **Lead-Time Trust Bar:** Show plainly when to check Yr (`0–6 h`), when to take the midpoint of Yr + Google (`12 h–3 days` for temperature & wind), and when to lean on Google (`1–7 days` temperature, especially cold winter spells and offshore).
  2. **"Når varslene er uenige" (`|Yr − Google|` Disagreement & Bracketing Card):** Compute from `history/` how error and **bracketing rate** (how often the true observation lands *between* Yr and Google) behave when `|Yr − Google|` is small (`<1 °C`), moderate (`1–2.5 °C`), or large (`≥2.5 °C`). If large disagreement reliably signals 2× higher single-model error and a 50%+ bracketing rate, you give readers a genuinely actionable everyday rule (*"When Yr and Google disagree by 3+ degrees tomorrow, neither is safe — expect the truth in the middle"*) using purely historical verification stats.
- **In `private_forecast/` (strictly local `127.0.0.1` loopback):**
  - Add the **50/50 Blend line** (`(Yr + WN) / 2`) onto the local SVG temperature and wind charts plus a one-line disagreement badge. Zero new data collection, zero public ToS exposure, immediate personal utility.

### 4. Showpiece / Portfolio Value: The 2 Upgrades That Maximize Credibility & Impact
1. **For Norwegian readers, journalists (*NRKbeta*, *Kode24*, *Tek.no*) & LinkedIn:** Add a concise, citable **"Hovedfunn så langt" (3 Empirical Takeaways)** callout box with clean social preview metadata (`og:title`, `og:description`, static `og:image` scoreboard card). Busy editors and LinkedIn readers share *findings* (*"Google's AI beats Yr on Norwegian winter temperatures from day 1 to day 7 — and averaging both 24h ahead gives 6h accuracy"*), not raw dashboards.
2. **For meteorologists & technical hiring managers:** **Replace the obsolete root `SCORING.md` (and archive the retired SQLite sections of `DECISIONS.md`).** Right now lines `1–257` of `SCORING.md` (90% of the file!) document the **deleted local SQLite database and retired pairing rules** (`weathernext_verified_history`, `±3h` cross-fetch matching, `[0,12)/[12,24)` buckets). Any meteorologist or staff engineer clicking from the live site into the GitHub repo to verify your methodology will read rules that do not match `cloud/score.py`! Writing a crisp 2-page `SCORING.md` covering the live cloud architecture (same-fetch operational pairing, interval-end rain alignment, circular 4-day block bootstrap, proper interval scoring, and fail-closed encrypted Git state) turns the repo into a textbook engineering portfolio piece.

---

## 6. Three Things NOT to Build (Trap Ideas to Avoid)

1. **Do NOT build a public "Tomorrow's Super-Forecast / Will It Rain Tomorrow?" live predictor.**
   Publishing future WeatherNext forecast values — or a public 50/50 blend / daily summary from which real-time WeatherNext predictions (<1 hour target age) exist or can be inferred — collides directly with Google's GDM Real-Time Experimental Data Terms of Use (`DECISIONS.md`, 26 Sep & 4 Oct). Even legally aside, it shifts the project from an authoritative, neutral **independent referee** into yet another consumer weather app competing with Yr.no's full hourly UX. Keep future forecasts strictly inside `private_forecast/` on `127.0.0.1`.
2. **Do NOT fit an ML / MOS bias-correction model (or tune valley/seasonal lapse rates) on `history/` and put it on the scoreboard.**
   With ~98 seasonally evolving, spatially correlated days across 48 stations, training a regression/ML post-processor (or tuning calm-night lapse thresholds to minimize past MAE) is a textbook overfitting trap that blurs your role from *auditor* to *contestant*. Meteorologists respect the current fixed textbook `6.5 °C/km` sensitivity line precisely because zero parameters were fitted to the verification data.
3. **Do NOT rewrite `site/` in React/Next.js, add a cloud database, or commit multi-GB twice-daily WeatherNext/ECMWF trajectories (`PLAN_FORECAST_ARCHIVE.md` M2) into Git.**
   Vanilla HTML/CSS/JS with zero build toolchain and `<1 MB` CI-built JSON means this project will still build and run cleanly in 2029 with zero dependency rot and $0/month cost. Likewise, storing 3–5 GB/year of non-delta-compressible Fernet ciphertext in Git repositories will hit GitHub size/checkout limits and create backup headaches; your compact `history/` (`~0.23 GB/year`) + lightweight Yr archive (`~0.33 GB/year`) already captures 95% of the scientific value.

---

## 7. Suggested Phased Execution Plan

Four small, independently shippable stages that follow `AGENTS.md` (application runnable after every commit, zero changes to existing `history/` files, tests green at every checkpoint):

1. **Stage 1 — Backend & CI Hardening (Zero UI or schema changes):**
   - Split `collect.yml` so `collect` + `score` run before `persistence publish` and `export` runs **once** after `publish`; enable `allow_nan=False` on JSON exports; skip `git push` to `main` when no history commit was created (with 1 rebase retry when pushing).
   - Add `"config/**"` to `tests.yml` (with a station-config integrity test) and `--no-deps` to locked `pip install`.
   - Fix `score.finalize` per-variable observation coverage floor, `score_targets` `has_full` run preference, `State.add_obs` clean-window Frost QC replacement, `frost.parse_rows` conflict exclusion, polite HTTP retries in `yr.py`/`frost.py`, `archive.py` mid-slot station-list tolerance, and `weathernext.py` 2-RPC `needed_max` init check.
2. **Stage 2 — Statistical & Export Additions (Additive JSON fields only; current UI keeps working):**
   - After an owner before/after check in `DECISIONS.md`, upgrade `bootstrap_gain` to 4-day circular blocks with dynamic per-resample `min(Yr, WN)` denominator, and replace/supplement `pinball` with the pure 80% Interval Score on `(p10, p90)`.
   - Export Part D hit rates (`±1 °C`, `±2 m/s`), retired station metadata + clean station display labels in `meta.json`, and the 24 h Model Disagreement (`|Yr − WN|`) vs. Error/Bracketing summary in `views.json`.
   - Vectorize `heights.adjusted_t()` and resolve the NumPy generic `Timedelta` deprecation warnings using stdlib `datetime.date` arithmetic.
3. **Stage 3 — Two-Mode Bilingual Webpage Redesign (`Oversikt` | `Analyse`):**
   - Vendor self-hosted WOFF2 fonts in `site/vendor/fonts/`; replace the three legacy `style.css` strata with the unified Nordic Crisp Light/Dark token sheet (fixing `#map { isolation: isolate }`, sticky bar z-index, neutral `"likt"` contrast, and mobile table layout).
   - Build the unified masthead (`Oversikt | Analyse`, `Siste 30 dager | Hele perioden`, `NO | EN`, theme toggle) and full bilingual `TXT` dictionary covering *both* modes (eliminating the `#simple`/`#details` seam, English-only fallback, and `"Les mer"` `localStorage` trap).
   - Ship `Oversikt` (chronological story + 3×6 matrix + blend/trust rule, hit-rate + 3-tab practical weather strip, unified Local Station Explorer, daily strip) and `Analyse` (4-column KPI strip, dual horizon curves with `48h→72h` cadence marker, map + station dumbbell plot, bias/regime/disagreement diagnostics, client-rendered bilingual monthly matrix). Verify at `1280px`, `768px`, `375px`, and `320px` in Light & Dark.
4. **Stage 4 — Documentation, Portfolio Polish & Post-Winter 4-Model Benchmark:**
   - Rewrite root `SCORING.md` for the live cloud pipeline (moving retired SQLite documentation to `legacy/`), add the `"Hovedfunn så langt"` summary & OpenGraph social card, add the 50/50 blend curve to local `private_forecast/`, and — after the scheduled January inversion and February winter reruns — add the 4-Model (`Yr / WeatherNext / AIFS / IFS`) Land vs. Offshore benchmark card to `Analyse` mode.
