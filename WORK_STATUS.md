# Work status

## Height-adjustment note at three stations — 2026-12-30

**Done**
- The owner kept the height-adjusted line and approved a note (`DECISIONS.md`, 30 Dec). Røros, Grønliheia and Karasjok now say, in Norwegian and English, that the adjustment does not help there. This replaces the text that implied Google is too cold at those stations.
- The winter note under Patterns now gives the 30 Dec result instead of the early December check.
- Corrected the 30 Dec findings: the "three stations" figures had left out Røros (cell now 70 m above, limit 100 m). Measured alone, Røros is also worse with the adjustment: +0.11 °C [+0.05, +0.17]. All three together: +0.19 °C.
- Text only: no scoring, data, collection or `history/` changes.
- 241 cloud tests and 8 private-forecast tests pass, plus `node --check`. Checked locally in the browser in both views and both languages, with no console errors. `tests/scorecard_ui_test.cjs` was not run.

**Remaining:** Push after the owner's OK, then check the live page.
