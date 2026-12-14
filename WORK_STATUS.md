# Work status

## Stage 3 unified bilingual editorial scorecard — 2026-12-14

**Done (committed and pushed)**
- Replaced the stacked `#simple` / English `#details` layout in `site/` with one unified bilingual (`NO | EN`) two-mode editorial scorecard (**`Oversikt | Analyse`**) using self-hosted `Source Sans 3` and `Source Serif 4` fonts (`site/vendor/fonts/`), shared period controls (`Siste 30 dager | Hele perioden`), isolated Leaflet stacking (`#map { isolation: isolate }`), Part D hit rates, model disagreement & blend guidance, station dumbbell plot, and bilingual client-rendered monthly summaries.
- Applied all six findings from [REVIEW_2026-12_astra.md](docs/reviews/REVIEW_2026-12_astra.md): `"Alle målestasjoner"` / `WeatherNext 3` lead precision, weighted land error note, 3-decimal 6 h rain amounts paired with wet POD/FAR, tighter 24 h blend & disagreement copy, single mobile period selector + verdict column before horizontal scroll + tappable week picker (`#week-picker`), sparse-bin breaks (`n < 100`) with `#age-counts`, and shareable URL state (`view`, `var`, `h`, `station`, `period`, `lang`).
- Verified with `cloud/tests/test_stage3_site.py`, `cloud/tests/test_dependencies.py`, `node --check site/app.js`, and headless Chrome checks (`tests/scorecard_ui_test.cjs`) at 1280, 375 and 320 px in both languages and themes.

**Remaining:** Watch the next `collect.yml` run deploy the new Stage 3 site to GitHub Pages (or trigger a manual run). Stage 4 (`SCORING.md` rewrite, social preview, `private_forecast/` blend + "Next split across 0 °C", and post-winter 4-model panel) remains open.
