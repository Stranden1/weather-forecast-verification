# Plan: visual long-range forecast, scored against "normal"

_Proposal written 2026-12-26 by Claude. **Not approved. Nothing is built.** This file is the only change on
its branch. If the owner approves it, record the decisions in `DECISIONS.md` and update `NEXT_STEPS.md`._

## Kort på norsk

- **Hva:** en egen side med et langtidsvarsel. Dag for dag i tre uker, deretter bare «varmere eller kaldere
  enn normalt» per uke til rundt seks uker.
- **Det nye:** siden viser også hvor godt varselet har truffet. Spørsmålet er om det er bedre enn å gjette
  normalen.
- **Først:** lagre varslene hver dag. Uten lagring kan vi ikke måle treffsikkerheten senere.
- **Trygt:** egen jobb og egen side. Vintertesten, `history/` og dagens innsamling røres ikke.
- **Du må bestemme:** fem spørsmål nederst, hvert med en anbefaling.

## Goal

1. Show what the next weeks look like in Norway without pretending to know more than we do.
2. Find out, over at least a year, how far ahead the forecast beats simply guessing the normal.

This is not a new Yr vs. Google contest. WeatherNext 3 stops at 15 days, and this project keeps its future
values private, so **WeatherNext is never part of this page**.

## What to show

| Period | Content | Source |
|---|---|---|
| Days 1–21 | Daily mean temperature with a 10–90% band; chance of precipitation | MET `subseasonal/1.0` (the data behind Yr's 21-day forecast) |
| Weeks 4–6 | Deviation from normal per week, and the share of ensemble members above normal | ECMWF EC46 via Open-Meteo |
| Beyond week 6 | Nothing in the first version | ECMWF SEAS5 is available, but only new once a month |

### Display rules

- **Never join the two sources with a line.** They are on different levels (see the check below). MET is shown
  in °C; EC46 only as a deviation from its own normal.
- No weather symbols or single-number headlines after day 10. Show the range.
- 40–60% above normal is written as "no clear signal" ("ingen klar retning"), in a neutral colour.
- Say on the page that this is a tendency, not a forecast for one particular day.
- Norwegian first, English toggle, attribution to MET, ECMWF and Open-Meteo, as on the current page.

## What was checked on 26 Dec 2026

One read-only test with public APIs and the 48 active stations:

| Check | Result |
|---|---|
| MET coverage | 48 of 48, offshore included |
| EC46 coverage | 48 of 48, in one request |
| MET length | 26 days returned; the documentation promises 21, so plan for 21 |
| EC46 age | The 25 Dec 00 UTC run became available at 20:59 UTC, about 21 hours later |
| Level difference, week of 4 Jan (MET − EC46) | Median +1.2 °C, from −1.5 (Karasjok) to +6.1 °C (Vangsnes) |
| Size, compressed and encrypted | MET about 43 MB/year; EC46 members about 160 MB/year with temperature and rain |

The level difference is expected: MET adjusts to a 1 km grid, while EC46 is a raw 36 km grid. It is one week
from one day, so it shows that the sources must not be mixed, not the size of a lasting bias.

**Not checked:**

- Which stations have long enough Frost series for a normal (needs the Frost key).
- Whether Open-Meteo's `past_days` identifies which run a value came from. It returned values back to 24 Nov,
  but without a run time they cannot be used to score a given lead time.
- Whether old MET subseasonal forecasts can be fetched anywhere. Assume they cannot.
- How Open-Meteo counts a 46-day ensemble request against the 10,000 calls/day limit.

## What research says to expect

- Bias-corrected ECMWF temperature forecasts had skill up to about three weeks in some European regions and
  seasons ([EGU 2017](https://ui.adsabs.harvard.edu/abs/2017EGUGA..1914578M/abstract)).
- In weeks 3–6 the skill is modest, especially in the north
  ([Korhonen et al. 2020](https://acp.copernicus.org/articles/20/8441/2020/)).
- MET staff asked for normals and better evaluation of the 21-day forecast
  ([METinfo 33/2025](https://www.met.no/publikasjoner/met-info/_/attachment/inline/ac7005fb-a7c6-4727-b240-37fe2866479c:b11f9425969629dbd5411e6490e247dc771adefa/21-dagers%20varsel%20p%C3%A5%20Yr%20-%20Fra%20forskning%20til%20tjeneste%2033_2025.pdf)).

A likely honest result is "useful for two to three weeks, close to a coin toss after that". The page must work
with that answer too.

## How to score it

Draft only. Fix the final rules in `DECISIONS.md` **before** the first score is calculated.

| # | Question | Measure | Compared with |
|---|---|---|---|
| 1 | How far ahead does MET beat the normal on temperature? | MAE of daily mean, days 1–3, 4–7, 8–14 and 15–21 | Always forecasting the normal |
| 2 | Is MET's 10–90% band honest? | Share of days inside the band | 80% |
| 3 | Is MET's rain chance useful? | Brier score, more than 0.5 mm in 24 h | How often it normally rains |
| 4 | Does EC46 know if a week will be warmer than normal? | Brier score, weeks 2–6 | How often such weeks have been warm in recent years |

- **The normal must follow the warming climate.** Against 1991–2020, "warmer than normal" would win too easily.
  Suggested normal: the station's last 20 years, smoothed over ±15 days. Stations with fewer than 10 years are
  shown but not scored against the normal.
- **EC46 needs care in test 4.** Its deviation is from the model's own normal, so the observation must be compared
  with the station's normal, not with EC46's °C value.
- **Few independent cases.** Neighbouring stations share weather and forecasts overlap, so a year gives only about
  52 weeks. Use whole weeks as the unit, in blocks of several weeks.
- **No verdict before 52 target weeks.** Early figures may be shown from 26 weeks, labelled as preliminary.
- Observations can be fetched from Frost afterwards. Only the forecasts must be saved now.

## Technical outline

- **New files only:** `cloud/longrange.py`, its tests, and `.github/workflows/longrange.yml`.
- **Once a day**, with one later retry. The first complete response per source and UTC day is kept and never
  replaced. A missing day is recorded as missing.
- Store the untouched response, fetch time and the source's run or update time.
- Encrypt with `WX_STATE_KEY` and reuse the write-once method from `cloud/archive.py`.
- Follow MET's terms: identify the client, cache, spread the 48 requests, stay far below 20 per second.
- Off by default behind a repository variable, like the Yr archive was.

### What it must not touch

- `history/`, the `state` branch, `cloud/score.py`, `collect.yml` and the collection gate.
- The winter test 2027 (1 Jan – 31 Mar): its stations, rules, rows and results.
- A failure here must never fail or delay the main collection.

**To undo:** turn the variable off. Nothing else depends on it.

## Stages

Each stage needs the owner's OK before the next one starts.

- [ ] **1. Save forecasts.** Build, test on a branch, then enable. Check after 7 days that every day is complete.
- [ ] **2. Normals.** Count stations with long enough Frost series and build the normals. Read-only.
- [ ] **3. Page prototype.** Built from saved forecasts, shown only to the owner.
- [ ] **4. Publish.** A separate page with one link from the front page. This is the first stage that touches
  `site/` and the export step; a missing long-range file must leave the rest of the page unchanged.
- [ ] **5. Score.** Rules fixed first. Preliminary after 26 weeks, verdict after 52.

Only stage 1 is urgent: every day without saving is a day that can never be scored.

## Risks

| Risk | Answer |
|---|---|
| Readers take it as a precise forecast | Ranges, "no clear signal", no symbols after day 10 |
| It turns out no better than the normal | Publish that; it is a real finding |
| MET or Open-Meteo changes or stops the service | Keep raw responses and record the date; show the page without that part |
| The private archive grows too large | About 0.2 GB/year on top of the Yr archive; review the size after six months |
| It takes time from the winter test script | That script is due in early April and comes first if they compete |

## Questions for the owner

1. **Start saving in January?** Recommended: yes. It is small, separate and cannot be done afterwards.
2. **Where?** Recommended: the existing private `yr-archive` repo, in its own folder `forecast/longrange/v1/`.
   The alternative is a new private repo.
3. **EC46 rain as well as temperature?** Recommended: temperature only at first. It roughly halves the EC46 size,
   and rain weeks ahead is the weakest part. MET's rain chance is saved either way.
4. **Public or private page?** Recommended: private prototype first, then public if you like it.
5. **Anything beyond six weeks?** Recommended: not in the first version.
