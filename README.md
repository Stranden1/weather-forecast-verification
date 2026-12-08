# Weather Forecast Verification: Yr vs. Google WeatherNext 3

An automated, serverless verification pipeline comparing **Yr (MET Norway)** against **Google WeatherNext 3** across **48 active Norwegian weather stations**, scored against measured **MET Frost** observations for temperature, wind speed, and hourly precipitation.

**Live bilingual scorecard (Norwegian / English):**
https://stranden1.github.io/weather-forecast-verification/

---

## Snapshot of findings (5 Sep – 6 Dec 2026)

Over **93 scored days** (**724,514 scored rows**, **81 paired 1-day-ahead days**), a clear pattern has emerged:

| Horizon | Temperature (Yr vs. WeatherNext) | Wind speed | Hourly rain |
|---|---|---|---|
| **6 hours** | **Yr ahead** (`0.97` vs. `1.07 °C`) | **Yr ahead** (`1.49` vs. `1.57 m/s`) | **Yr ahead** |
| **1 day** | **WeatherNext ahead** (`1.09` vs. `1.14 °C`) | Too close (`1.59` vs. `1.61 m/s`) | Too close |
| **2 days** | **WeatherNext ahead** (`1.14` vs. `1.27 °C`) | **WeatherNext ahead** (`1.70` vs. `1.75 m/s`) | **WeatherNext ahead** |
| **5 days** | **WeatherNext ahead** (`1.48` vs. `1.68 °C`) | Too close (`2.13` vs. `2.08 m/s`) | — |
| **10 days** | Too close (`2.81` vs. `2.74 °C`) | Too close (`2.76` vs. `2.79 m/s`) | — |

- **Blending beats both:** A simple 50/50 average of Yr and WeatherNext at 1 day reduces Mean Absolute Error (MAE) by **~11% on temperature** (`0.97 °C`) and **~9% on wind** (`1.46 m/s`) compared to the better single model.
- **Winter shift (last 30 days, Nov–Dec):** WeatherNext's 1-day temperature lead widened (`1.31` vs. `1.43 °C`) as Yr's warm bias increased to `+0.79 °C` (vs. WeatherNext `−0.26 °C`).
- **Below freezing (< 0 °C, 1 day, 14,277 hours):** WeatherNext has lower freezing-hour error (`2.03` vs. `2.36 °C`) and catches 90% of frost hours (17% false alarms) vs. Yr's 78% (7% false alarms).
- **Elevation & winter inversions:** Applying a `6.5 °C/km` lapse-rate height adjustment cuts WeatherNext's overall error by `−0.45 °C` at stations sitting ≥100 m below the model grid cell, but introduces warm bias on calm winter nights at inland cold-air-pool valleys (Røros, Karasjok, Grønliheia) — tracked monthly in `work/winter-inversion/`.

---

## How it works ($0/month serverless architecture)

```text
  Yr Locationforecast API ─────┐
  Google Earth Engine (WN 3) ──┼──> GitHub Actions (~every 2.5 h)
  Open-Meteo (ECMWF IFS/AIFS) ─┤        │
  MET Frost Observations ──────┘        ├──> Encrypted working state (`state` branch)
                                        ├──> Immutable encrypted daily files (`history/`)
                                        ├──> Private twice-daily Yr raw archive
                                        └──> Static JSON exports ──> GitHub Pages (`site/`)
```

- **Automated collection:** Triggered via an external 30-minute timer plus an hourly GitHub Actions fallback, gated to collect every 2.5 hours once a complete run (both Yr and WeatherNext) succeeds. Failed forecast runs automatically retry on the next 30-minute tick.
- **Immutable encrypted history:** Once a UTC day has sufficient observations, scored rows are gzip-compressed, Fernet-encrypted (`WX_STATE_KEY`), committed once to `history/`, and verified against remote bytes before pending state is pruned.
- **Static zero-framework frontend:** `site/` is vanilla HTML, CSS, and JavaScript reading precomputed JSON aggregates — fast on mobile and desktop, with a plain-language Norwegian front page, English toggle, interactive station map, and full expert drill-down.

---

## Engineering & statistical highlights

- **Fair, paired verification:** Forecasts are matched only when collected *before* the target hour, on identical station/target pairs within comparable lead-time windows (`±3 h`), using Frost quality codes `0–4` (excluding model-filled `qualityCode 6` sensor dropouts).
- **Autocorrelation-aware verdicts:** Because neighboring weather days are correlated (lag-1 ρ ≈ 0.34), verdicts use a **circular 4-day block bootstrap** (2,000 resamples, 95% interval) rather than naive independent-day resampling.
- **Pre-registered decisions:** Scoring rules, station retirements, and methodology changes are logged in [DECISIONS.md](DECISIONS.md) before evaluating results, preventing post-hoc tuning.
- **Terms compliance & privacy:** Public exports enforce a 1-hour age gate on WeatherNext values and retain required attribution. Future forecast comparisons stay strictly local in `private_forecast/` (loopback-only, no network bind).
- **Reliability & CI:** All 34 runtime dependencies are pinned in `cloud/requirements-lock.txt` and verified by **199 automated unit tests** in `cloud/tests/` on every code push (`tests.yml`).

---

## Repository layout

| Path | Purpose |
|---|---|
| `cloud/` | Live collectors (`yr.py`, `weathernext.py`, `frost.py`, `openmeteo.py`), scoring, block-bootstrap statistics, encryption, export, and 199 unit tests |
| `site/` | Bilingual static scorecard web app published to GitHub Pages |
| `config/` | Shared Norwegian station network (`stations.json`) and elevation metadata |
| `history/` | Immutable encrypted daily scored CSVs (never rewritten) |
| `.github/workflows/` | Scheduled collection/publish (`collect.yml`) and CI test suite (`tests.yml`) |
| `private_forecast/` | Local-only loopback viewer for comparing future Yr vs. WeatherNext snapshots ([PRIVATE_FORECAST.md](PRIVATE_FORECAST.md)) |
| `project_hq/` | Local read-only browser for project status and decision logs |
| `docs/` | Completed findings, outside code reviews, and archived plans |
| `legacy/` | Retired local Streamlit/SQLite collector (kept for reference only) |

Key project docs: [PROJECT_STATUS.md](PROJECT_STATUS.md) · [DECISIONS.md](DECISIONS.md) · [SCORING.md](SCORING.md) · [SETUP_CLOUD.md](SETUP_CLOUD.md) · [PLAN_WEBPAGE.md](PLAN_WEBPAGE.md) · [CHANGELOG.md](CHANGELOG.md)

---

## Running locally

### Unit tests
```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s cloud/tests -t .
```

### Private future-forecast viewer (local loopback only)
```powershell
git fetch origin state
.\.venv\Scripts\python.exe -B -m private_forecast
# Open http://127.0.0.1:8765
```

### Project HQ docs viewer
```powershell
.\.venv\Scripts\python.exe -B project_hq\run.py
# Open http://127.0.0.1:8510
```

---

## Data sources & attribution

- **Yr / MET Norway** — Locationforecast 2.0 API (`api.met.no`)
- **MET Frost** — Norwegian Meteorological Institute observation API (`frost.met.no`)
- **Google WeatherNext 3** — Experimental forecast datasets accessed via Google Earth Engine (`projects/gcp-public-data-weathernext/assets/weathernext_3_0_0_*`)
- **ECMWF IFS / AIFS** — Accessed via Open-Meteo for periodic four-product reference comparisons
