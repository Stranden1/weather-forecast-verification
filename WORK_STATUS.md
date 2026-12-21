# Work status

## Winter test 2027 evaluation script — 2026-12-21

**Done**
- Added `cloud/winter_test.py`, which carries out the approved rules in `DECISIONS.md`, and `cloud/tests/test_winter_test.py` (17 tests).
- Checked against the live export of 21 Dec: with the page's stations, row counts, blend gains, gap share and rain counts are identical.
- Trial run on 5 Sep – 20 Dec 2026 recorded in `DECISIONS.md` with three clarifications; no rule changed.
- No collection, scoring, page, workflow or `history/` changes.

**Remaining:** Push before 1 Jan 2027. In early April, once 31 Mar is scored: `git pull`, then `python -m cloud.winter_test --env-file .env`, and report all six results.
