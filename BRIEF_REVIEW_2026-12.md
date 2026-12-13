# Brief: Multi-Model Project Review & Redesign Critique (December 2026)

_Written 2026-12-12. Designed to be run independently (blind) by different models — e.g., Claude Opus and GPT/Codex — before synthesizing a single phased plan. Read `AGENTS.md` first; all standing rules apply._

---

## 1. What this project is

An automated, $0/month serverless verification pipeline comparing **Yr (MET Norway)** against **Google WeatherNext 3** across **48 active Norwegian weather stations**, scored against measured **MET Frost** observations (temperature, wind speed, and hourly precipitation). **ECMWF IFS and AIFS** (via Open-Meteo) are also collected into `history/` for reference comparisons.

- **Live bilingual webpage (NO / EN):** https://stranden1.github.io/weather-forecast-verification/
- **Repository:** https://github.com/Stranden1/weather-forecast-verification
- **Data volume (as of Dec 2026):** 95+ scored days (5 Sep 2026 onward), 724k+ scored rows, >3,100 GitHub Actions runs, 199 passing unit tests.

### Owner's goal for this review

The backend pipeline works reliably and the data has uncovered genuinely interesting findings (Yr wins at 6 h, WeatherNext pulls ahead at 1–7 days especially in winter due to Yr's warm bias, and a simple Yr + WeatherNext blend cuts error by ~9–11%).

Now the owner wants to level up from *"working hobby pipeline"* to **something genuinely polished and worth showing publicly** (to everyday Norwegian readers, on LinkedIn/tech communities, and on a portfolio/CV):

1. **Catch any remaining backend, statistical, or operational blind spots.**
2. **Redesign the webpage so it looks genuinely professional and NOT "AI-generated"**, with a clean separation between **everyday readers ("normies")** who do not understand MAE/bias/bootstraps and **weather nerds** who want the full statistical depth.
3. **Give honest product direction** on what (if anything) is actually worth adding next — and what to deliberately skip.

---

## 2. What is live (review this)

- `cloud/`: collectors (`yr.py`, `weathernext.py`, `frost.py`, `openmeteo.py`), scoring (`score.py`), block-bootstrap summaries (`summarize.py`, `views.py`, `monthly.py`, `replay.py`), elevation adjustment (`heights.py`), persistence/encryption (`persistence.py`, `store.py`, `history_crypto.py`), Yr archive (`archive*.py`), health/gate (`health.py`), and 199 unit tests (`cloud/tests/`).
- `site/`: vanilla HTML/CSS/JS public scorecard (`index.html`, `app.js`, `style.css`; Chart.js and Leaflet in `site/vendor/`). Live JSON is built in CI and deployed to GitHub Pages (not stored in Git).
- `.github/workflows/`: `collect.yml` (collection, scoring, archive, Pages deploy) and `tests.yml` (CI tests on locked deps).
- `config/`: `stations.json` (48 active, 2 retired: Wisting and Ormen Lange) and `wn_heights.json`.
- `private_forecast/` & `project_hq/`: small local loopback tools.
- `PROJECT_STATUS.md`, `DECISIONS.md`, `NEXT_STEPS.md`, `SCORING.md`, `PLAN_WEBPAGE.md`, `PLAN_FORECAST_ARCHIVE.md`.

Ignore `legacy/` (retired local PC app; its SQLite DB is lost) and older files in `docs/` unless you need historical context.

---

## 3. Hard rules (do not break)

- **Written report ONLY — make zero code, config, workflow, or doc edits in this round.**
- **Blind review:** Do NOT read any other `docs/reviews/REVIEW_2026-12_*.md` file while writing yours.
- **Never touch `history/`** (encrypted, immutable — the only scoring record). **Never read, print, or log `.env` or `WX_STATE_KEY`.**
- **Respect real constraints:**
  - Keep the $0/month serverless GitHub Actions + GitHub Pages architecture (do not suggest paid servers, managed databases, or rewriting `site/` in React/Next.js unless there is an overwhelming reason — vanilla HTML/CSS/JS is an asset here).
  - Respect Google WeatherNext's terms: public WeatherNext values require a 1-hour target-age gate and required attribution; future WeatherNext forecasts must stay strictly private (`private_forecast/`).
  - Preserve scientific integrity: never suggest tuning metrics/thresholds on the same period used to judge them, and never remove fairness caveats (though plainer wording is very welcome).

---

## 4. What we want from you (3 tracks)

Write one structured Markdown report saved to:
- `docs/reviews/REVIEW_2026-12_<your-model-name>.md` (e.g., `REVIEW_2026-12_opus.md` or `REVIEW_2026-12_gpt.md`).

### Track 1 — Backend, Data Integrity, Operations & Statistics

Inspect `cloud/`, `.github/workflows/`, `config/`, and `private_forecast/`. Look for **real bugs, silent failure modes, statistical traps, security/CI gaps, or worthwhile simplifications**.

For every finding, state:
- **Location** (`file:line`)
- **What goes wrong & when** (concrete failure scenario)
- **Confidence** (High / Medium / Speculative)
- **Concrete fix** (small and surgical)

Rank findings by impact. Skip formatting/style nitpicks.

### Track 2 — Frontend & Editorial Redesign ("Less AI-Like", Normies vs. Weather Nerds)

Load or inspect the live page (`https://stranden1.github.io/weather-forecast-verification/` — both desktop and mobile if possible, plus `site/index.html`, `site/style.css`, `site/app.js`). Critique it with the eye of a **senior newspaper graphics editor / product designer** (think *NRKbeta*, *VG*, *Financial Times*, *Yr.no*, *Our World in Data*).

Specifically address:
1. **Why it currently looks "AI-generated" or stitched-together:** Point to exact visual/structural giveaways (card soup, typographic hierarchy, color usage, the seam between the Norwegian simple layer and the collapsed English expert layer, chart presentation, opening impression).
2. **A clean two-mode architecture:** Design a cohesive visual system with two clear modes selectable right in the header (both sharing the same design language and both working in Norwegian + English):
   - **Everyday / "Normie" mode:** Understandable in 30 seconds by someone who does *not* know what MAE, bias, or a 95% confidence interval is. Answers: *"Who wins right now vs. tomorrow vs. next week?", "How often are they right?", "How did they do in my city?", "What should I actually check?"*
   - **Weather Nerd mode:** Keeps all statistical depth (horizon curves, confidence intervals, signed bias, calibration, freezing/rain breakdowns, height-adjustment / inversion diagnostics, forecast revisions, storm replays) without cluttering the front page.
3. **Concrete design spec (buildable in vanilla HTML/CSS/JS):**
   - Typography, spacing, color palette (light & dark mode), and how to eliminate uniform bordered cards.
   - Exact section order for both modes (what moves up, what moves into Nerd mode, what gets merged or cut).
   - Data requirements: clearly separate what can be built from **existing exported JSON** vs. small new fields needed in `cloud/summarize.py` / `cloud/views.py` (such as Part D hit rates within 1 °C / 2 m/s, dumbbell chart, or horizon-specific blend recommendations).

### Track 3 — Product Strategy & High-Value Expansions (No Bloat)

Give a sharp, opinionated assessment of **where this project gains real value next** — and **what NOT to build**. Specifically weigh in on:
1. **More countries or more stations?** (Owner's instinct: stay Norway-only and keep 48 stations. Agree or disagree, and why?)
2. **A 3rd forecast provider?** Evaluate surfacing **ECMWF AIFS / IFS** (already collected in `history/` via Open-Meteo — *"Yr vs. Google AI vs. Europe's AI"*, factoring in run-age fairness) vs. adding any external model vs. keeping it a clean 2-way duel.
3. **Turning "the blend beats both" into a killer feature or practical utility:** E.g., prominent blend/trust guidance on the page, testing model disagreement (`|Yr − WeatherNext|`) as an uncertainty/confidence indicator, daily *"will it rain/freeze tomorrow?"* summaries, or a private daily briefing.
4. **Showpiece / portfolio value:** What **1–2 concrete upgrades** would most increase the project's credibility and impact when shown to Norwegian readers, meteorologists, or technical hiring managers?

---

## 5. Already done or already known (do NOT re-report)

Since the November 12 review (`docs/reviews/REVIEW_2026-11_fable.md`), the following are **already fixed and live**:
- Complete-run gate (`MIN_GAP_MIN = 145`) that retries on the next 30-min tick if Yr or WeatherNext delivered 0 rows (Part A).
- Locked CI dependencies in `cloud/requirements-lock.txt` with `test_dependencies.py` (Part A).
- Notable days capped at 3 per type per calendar month; 7 unread legacy JSON exports removed; download failure messaging fixed (Part A).
- Verdict confidence intervals upgraded to **circular 4-day block bootstrap** (`BLOCK_DAYS = 4`) to account for day-to-day autocorrelation (Part B).
- Initial Norwegian front page (`lang="nb"`, `NO | EN` toggle) and split health/station status lines (Part C).
- GitHub Pages deploy retry after 60 s in `collect.yml` (cut failures from ~20/week to 2 in ~488 runs).
- **Ormen Lange (`SN76933`)** retired (`active: 0`) on 8 Dec after 51 missing days; **Ytterøyane Fyr (`SN57770`)** recovered on 23 Nov and stays active.
- December winter-inversion analysis completed (8 Dec); height-adjusted line stays unchanged until the January rerun.
- `README.md` rewritten for external visitors.

Already tracked in `NEXT_STEPS.md` (mention only if you have a sharper design or priority take on them):
- Part D (hit rates within 1 °C / 2 m/s, icon rows, dumbbell chart) and translating detailed cards to Norwegian.
- January winter-inversion rerun and February four-product ECMWF winter rerun.
- Independent offline backup recovery test for `WX_STATE_KEY` + `history/`.
- Known pandas/NumPy deprecation warnings.

---

## 6. Required output structure

Keep the report direct, specific, and jargon-light where possible (explain statistical or architectural terms plainly when introducing them — the owner appreciates clear plain-English explanations alongside technical precision):

1. **Executive Summary** (5 bullets max — your honest overall verdict on the project today).
2. **Top 5 Highest-Leverage Improvements** (ranked across backend, frontend, and product, with rough effort: Small / Medium / Large).
3. **Track 1: Backend, Data & Statistics Findings** (ranked, with `file:line`).
4. **Track 2: Frontend & Editorial Redesign Spec** (what looks AI-made today → concrete new visual system & Normie vs. Weather Nerd layout).
5. **Track 3: Product Direction** (countries/stations, 3rd provider, blend/disagreement, portfolio impact).
6. **3 Things NOT to Build** (trap ideas to avoid).
7. **Suggested Phased Execution Plan** (3–4 small, safe stages that keep the live pipeline running uninterrupted).

---

## 7. How to inspect locally (read-only)

- Run tests (optional, ~1–2 min): `.\.venv\Scripts\python.exe -B -m unittest discover -s cloud/tests -t .`
- Live site JSON endpoints (public):
  - `https://stranden1.github.io/weather-forecast-verification/data/meta.json`
  - `https://stranden1.github.io/weather-forecast-verification/data/health.json`
  - `https://stranden1.github.io/weather-forecast-verification/data/leaderboard.json`
  - `https://stranden1.github.io/weather-forecast-verification/data/views.json`
  - `https://stranden1.github.io/weather-forecast-verification/data/summary.json`
  - `https://stranden1.github.io/weather-forecast-verification/data/events.json`
- Do **not** rely on local `site/data/` (it may be stale or absent; live URL has current 95+ day data).
