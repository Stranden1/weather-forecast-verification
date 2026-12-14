# Yr mot Google · 14 December 2026

Reviewed local Stage 3 in Chrome at 1280, 375 and 320 px, both modes, NO/EN and light/dark. Used the 5 Sep–12 Dec export (99 days). External map tiles were blocked. The private viewer review covered source only.

## Stage 3, ranked by reader impact

1. **The lead sounds like today’s forecast.** “De neste 6 timene” and “Over the next 6 hours” promise a whole window. The test samples forecasts saved roughly six hours ahead. Drop the repeated sweep of all three variables and the instruction “Sjekk Yr”. Try “Yr traff best på temperaturen seks timer fram. Ett døgn fram var Google litt nærmere samlet sett.” Name WeatherNext once and avoid implying the Google app was tested.

2. **Google’s 24-hour lead nearly disappears on land.** Temperature error averaged 1.17 °C for Yr and 1.12 °C for Google across 87 paired days. On land it was about **1.29 vs 1.30 °C**. Offshore sites supplied 23,312 of 93,624 comparisons. Label the headline “Alle målestasjoner”. Recheck this winter before changing offshore copy. I weighted rounded station errors in `views.json` by paired hours, retaining retired sites in the network total. The land split is descriptive.

3. **Tap Regn → 6 t and both say 0.12 mm, yet Yr wins.** Show three decimals here. Yr averaged 0.115 mm error, matching “always dry” at displayed precision, versus Google’s 0.121. Call this “Nedbørsmengde”. For “Kom det nedbør?” show that Yr caught 74% of wet hours and Google 88%. Of their wet forecasts, 48% and 55% respectively were false alarms.

4. **The guidance overstates the evidence.** The 11% temperature and 9% wind gains shown under “I morgen og 2–3 dager fram” come from 24 h alone. Analyse pairs −11% with a positive interval. Write “11 % lavere feil (10–13 %)”. The “3,1×” compares large gaps with gaps under 1 °C, averages both models’ errors and has a hard floor of 2× in `renderOvGuidance`. Try “I 11 % av tilfellene skilte det minst 2,5 °C mellom varslene. Da var målingen mellom dem to av tre ganger.”

5. **Mobile gives controls more space than results.** At 375 px in Norwegian, Analyse asks for the period twice and the first score starts 781 px down. Keep one period row. Put verdict beside lead time before the 905 px table scrolls sideways. In both themes the 6–8 px calendar squares hide dates behind hover. Add a tappable week and a selected-day caption. Keep the desktop typography and blue/orange labels.

6. **“Equal model age” suggests matched samples.** At 36 h the chart compares 11 Yr temperature forecasts with 20,133 Google forecasts. Show counts and break sparse lines. These groups cannot establish how much freshness explains Yr’s lead.

## Stage 4 and beyond

- **Make one result reproducible.** Link the README to a dated, key-free example in `SCORING.md`. Test a synthetic pair from same-fetch selection through display rounding. Include the four-day blend calculation, which the document still calls single-day. Generate the snapshot from one export. Even the 99-day status and export disagree on Yr’s six-hour temperature error (0.98 vs 0.991 °C).
- **Make a finding shareable.** Reloading six-hour precipitation resets Analyse to one-day temperature. Preserve variable, horizon, station and period in the URL. Pair a dated snapshot with a link to today’s equivalent view.
- **Show what averaging hides.** At 24 h Google caught 2,003 more below-freezing station-hours than Yr and issued 2,075 more false alarms. Show that trade-off publicly. In the private viewer, add “Next split across 0 °C” beside “Largest gap”. Keep both originals beside the midpoint, skip missing hours and keep future values local.
