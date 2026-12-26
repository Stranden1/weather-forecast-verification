# Work status

## Long-range forecast storage built, not switched on — 2026-12-26

**Done (on branch `claude/long-range-storage`, not merged)**
- Added `cloud/longrange.py` and `.github/workflows/longrange.yml`: a daily encrypted copy of MET's 21-day forecast and ECMWF EC46 for the active stations, on a separate branch of the private archive repo.
- Added 25 tests. All 248 cloud tests, 8 private-viewer tests and the JS syntax check pass on GitHub (run 51991168655).
- Wrote `PLAN_LONG_RANGE.md` and recorded the owner's decisions in `DECISIONS.md`.
- No existing code, page, workflow or `history/` file was changed.

**Not tested:** a real run. The public APIs were checked with the same requests, but nothing has been written to the private archive.

**Remaining:** Owner OK to merge and set `WX_LONGRANGE_ENABLED=1`, then one manual run and a check after 7 days. The winter test evaluation script is still needed by early April.
