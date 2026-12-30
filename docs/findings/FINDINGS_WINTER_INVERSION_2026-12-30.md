# Calm-night check of the height adjustment: winter rerun — 2026-12-30 (Claude)

The "January run" for the 23 Oct decision (`DECISIONS.md`, "Winter readiness"), on days through
29 Dec 2026. Method, station groups and night/calm definitions are unchanged from
`FINDINGS_WINTER_INVERSION_2026-10-23.md`. Read-only; nothing on the page or in scoring changed.
Scripts and aggregate output are local (`work/winter-inversion/`: `analyze.py`, `periods.py`, `roros.py`).

**Corrected later on 30 Dec:** the first version said its "three named stations" rows covered Røros. They
covered only Grønliheia and Karasjok: with the sampling used since late September, Røros' cell is 70 m
above the station, below the 100 m limit. Røros is now measured separately; the conclusion holds.

"Gain" is MAE(adjusted) − MAE(WeatherNext) in °C; **negative means the adjustment helps**. Bias is
forecast − observed. Horizons 6/12/24/48 h pooled. Period intervals: 95%, circular 4-day blocks.

## Result

Stations whose model cell is 100 m or more above them (12 stations at first; 11 after Røros dropped out
with the sampling change in late September):

| Calm nights | Days | WN | Adjusted | Gain [95%] | Bias WN / adjusted |
|---|---|---|---|---|---|
| 15 Sep – 22 Oct | 38 | 1.63 | 1.48 | −0.16 [−0.25, −0.02] | −0.25 / +0.93 |
| 23 Oct – 30 Nov | 39 | 2.24 | 2.21 | −0.04 [−0.11, +0.04] | +0.26 / +1.36 |
| 1 – 29 Dec | 29 | 2.20 | 2.20 | 0.00 [−0.19, +0.20] | +0.33 / +1.45 |

Over all hours the adjustment still helps this group clearly: −0.53 [−0.60, −0.46] in December.

**The problem sits at three inland stations.** The 23 Oct study named Røros, E134 Grønliheia and
Karasjok from days through 22 Oct. Days since then are therefore a fair check of that choice:

| 23 Oct – 29 Dec (68 days) | Calm nights: gain [95%] | All hours: gain [95%] | All-hours bias WN / adjusted |
|---|---|---|---|
| The three named stations | +0.35 [+0.29, +0.41] | +0.19 [+0.14, +0.24] | +1.39 / +2.00 |
| – Røros alone (cell 70 m above) | +0.26 [+0.19, +0.32] | +0.11 [+0.05, +0.17] | +1.37 / +1.83 |
| – Grønliheia and Karasjok | +0.39 [+0.30, +0.47] | +0.23 [+0.16, +0.30] | +1.40 / +2.08 |
| The other nine (100 m or more) | −0.30 [−0.45, −0.12] | −0.64 [−0.69, −0.58] | −1.69 / −0.43 |

- At the named three, published WeatherNext is already too warm, so warming it further is wrong at
  all hours, not only on calm nights. Karasjok alone is borderline over all hours (+0.11 [0.00, +0.23]).
- At the other nine the adjustment helps as intended, most at Sunndalsøra (−1.76), Vangsnes (−0.84),
  Langfjordbotn (−0.78) and Revsbotn (−0.70).
- Over all land stations the gain is −0.144 °C. Leaving the three unadjusted would make it −0.160.

## Options for the owner

The owner chose option 1 on 30 Dec 2026.

1. **Keep the line and add a note at the three stations (recommended).** The line stays one fixed
   textbook rule with nothing fitted to our data, and readers see where it fails.
2. **Leave the three unadjusted.** Slightly lower error (0.016 °C over all land stations), but it makes
   hand-picked exceptions and changes published adjusted figures.
3. **No adjustment on calm nights.** Not recommended: it would remove a real gain at the other nine
   stations, and "calm" here uses the measured wind, which a forecast does not have.

## Limits

- "Calm" is wind only; clear and cloudy calm nights are mixed. Snåsa and Dividalen have no wind
  observations, so they have no calm nights here.
- Station figures are descriptive. No lapse rate or rule was fitted.
- The winter test (Jan–Mar 2027) uses published WeatherNext only and is not affected.
