# Work status

## Stage 1 backend, data safety and CI hardening — 2026-12-13

**Done (tested locally, ready to rebase & push once approved)**
- Completed blind 3-model December 2026 review (`BRIEF_REVIEW_2026-12.md`, `docs/reviews/REVIEW_2026-12_{opus,gpt,gemini}.md`).
- **Workflow & CI (`collect.yml`, `tests.yml`, `cloud/run.py`, `cloud/summarize.py`):**
  - Split `collect-score` (before `publish`) from `export` (once, strictly after `publish`) and enabled `allow_nan=False` on all JSON exports.
  - Scoped `WX_STATE_KEY` and `GH_TOKEN` to only the Python steps that need them; switched locked installs to `pip install --no-deps -r cloud/requirements-lock.txt`.
  - Expanded `tests.yml` to watch `config/**` and `private_forecast/**`, run `private_forecast/tests`, and check `node --check site/app.js`.
- **Data integrity (`cloud/score.py`, `cloud/store.py`, `cloud/frost.py`, `cloud/yr.py`):**
  - Added per-variable early-finalization floors (`t ≥ 75%`, `w ≥ 60%`, `p ≥ 40%`) on the full network so a lagging Frost `PRECIP` response waits up to the 72 h deadline instead of sealing 0% rain.
  - Added `has_full` run-pairing priority (both providers have `t`, `w`, and `p` inside `PRECIP_HORIZONS`) ahead of `has_both`.
  - Added clean-window Frost QC revocation in `State.add_obs()` on zero-error fetches and conflict exclusion in `frost.parse_rows()`.
  - Added polite retries on `429/5xx`/network errors in `yr.py` and `frost.py` (with `requests.Session`).
- **Operational efficiency & resilience (`cloud/weathernext.py`, `cloud/health.py`, `cloud/persistence.py`, `cloud/archive.py`):**
  - Replaced serial Earth Engine init polling with 2-RPC `hours_since()` plus dynamic `synoptic_needed_max()` (dropping unused day 11–15 requirements).
  - Added bounded partial-outage fast retries (`MAX_PARTIAL_RETRIES = 2`) in `health.due()` with Yr station coverage counts.
  - Skipped redundant `git push` to `main` in `persistence.publish()` when no new history commit exists, with a 1-retry fetch+rebase on concurrent `main` push races.
  - Made `archive.Capture` adopt an open slot's station index if stations are retired/added mid-slot (still failing closed on policy or coordinate changes).
- **Tests:** Added `cloud/tests/test_stage1_hardening.py`, workflow/config checks in `test_dependencies.py`, and mid-slot archive tests; all cloud tests, `private_forecast/tests`, and `node --check site/app.js` pass.

**Remaining:** Rebase & push Stage 1 (plus the December review files) to `origin/main` when approved, then collect owner decisions for Stage 2 (stats/exports) and Stage 3 (two-mode bilingual webpage redesign).
