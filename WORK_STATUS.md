# Work status

## Scoring waits while Frost is down — 2027-01-01

**Done**
- `cloud/score.py`: `finalize()` holds finished days while the latest Frost fetch failed, until the existing 72 h limit (`DECISIONS.md`, 1 Jan).
- Two new tests in `cloud/tests/test_finalization.py`; all 243 cloud tests pass. A replay of the 1 Jan outage on a copy of the real saved state holds 31 Dec at 07:37 UTC and seals it at 12:37 with 89.3% coverage.
- No `history/` changes. 31 Dec stays as scored (87.4%).

**Remaining:** Not pushed, so GitHub still runs the old code. Also unpushed: the station notes, the calm-night rerun and the recovery-test record (30 Dec). Merge `origin/main` (daily data commits) first, then push after the owner's OK and check the next run and the live page.
