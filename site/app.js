/* Yr vs Google WeatherNext — Unified Bilingual Two-Mode Verification Webpage
   Reads small static JSON summaries from data/ (or data_demo/ with ?demo).
   Modes: "oversikt" (everyday editorial summary) and "analyse" (full technical depth). */
(() => {
  "use strict";

  const initialParams = new URLSearchParams(location.search);
  const IS_DEMO_URL = initialParams.has("demo");
  const DATA = window.WX_DATA_BASE || (IS_DEMO_URL ? "data_demo/" : "data/");
  const STALE_H = 8;
  const NO_OBS_H = 48;
  const SILENT_WARN = 0.2;
  const EQUAL_GAP = 0.05;
  const DUMBBELL_TOP = 14;
  const MIN_AGE_POINTS = 100; // Display only. Keep smaller samples in the counts table.
  // Røros, Grønliheia, Karasjok: Google is already too warm, so the height adjustment makes it worse
  // (docs/findings/FINDINGS_WINTER_INVERSION_2026-12-30.md). Text only; the figures are unchanged.
  const ADJ_FAILS_IDS = ["SN10380", "SN33430", "SN97251"];
  const CITY_IDS = ["SN18700", "SN50540", "SN68860", "SN90450"];
  const REGION_ORDER = ["Østlandet", "Sørlandet", "Vestlandet", "Trøndelag", "Nord-Norge", "Havet", "Norge"];
  const RIBBON_H = [6, 24, 48, 120, 168, 240];
  const UNIT = { t: "°C", w: "m/s", p: "mm" };
  const SOURCE_NAME = { yr: "Yr", frost: "Frost", wn: "Google (WeatherNext)", ecmwf: "ECMWF" };

  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };

  function initialMode() {
    const q = (initialParams.get("view") || initialParams.get("mode") || initialParams.get("modus") || initialParams.get("visning") || "").toLowerCase();
    if (["analyse", "analysis", "detailed", "detaljert", "nerd"].includes(q)) return "analyse";
    if (["oversikt", "overview", "simple", "everyday"].includes(q)) return "oversikt";
    return store.get("wx-mode") === "analyse" ? "analyse" : "oversikt";
  }

  function initialLang() {
    const q = initialParams.get("lang");
    if (q === "en" || q === "nb") return q;
    return store.get("wx-lang") === "en" ? "en" : "nb";
  }

  function initialPeriod() {
    const q = initialParams.get("period");
    if (q === "last30" || q === "all") return q;
    return store.get("wx-period") === "last30" ? "last30" : "all";
  }

  let LANG = initialLang();
  let MODE = initialMode();

  const S = {
    period: initialPeriod(),
    // Oversikt state
    cell: null,
    pracVar: "t",
    localVar: "t",
    calVar: "t",
    calDay: null,
    localStation: store.get("wx-station") || CITY_IDS[0],
    // Analyse state
    v: "t",
    anH: 24,
    hView: "diff",      // "diff" | "mae"
    hCohort: "all",     // "all" | "synoptic" | "age"
    stGroup: "all",     // "all" | "land" | "offshore"
    stAdj: "pub",       // "pub" | "adj"
    showAllDb: false,
    station: null,
    eventRegion: "all",
    replay: null,
  };

  let D = {};
  const failed = new Set();
  const charts = {};
  let map = null;
  let mapFitted = false;
  let markers = [];
  let analyseReady = false;
  let analyseDirty = true;
  let oversiktDirty = true;
  let localReq = 0;
  let stationReq = 0;
  let replayReq = 0;

  // ---------------- TRANSLATION DICTIONARY (100% BILINGUAL) ----------------

  const TXT = {
    nb: {
      title: "Yr mot Google",
      tagline: "Hvem varsler været best i Norge?",
      skip: "Hopp til sammenligningen",
      modeGroup: "Visningsmodus",
      modeOversikt: "Oversikt",
      modeAnalyse: "Analyse",
      periodGroup: "Tidsperiode",
      period30: "Siste 30 dager",
      periodAll: "Hele perioden",
      themeDark: "Mørkt",
      themeLight: "Lyst",
      themeToDark: "Bytt til mørkt tema",
      themeToLight: "Bytt til lyst tema",
      demoBanner: "Demodata: syntetiske tall for forhåndsvisning av oppsettet.",
      checkLabel: "Sjekk:",
      noData: "Ingen data publisert ennå.",
      loadError: "Kunne ikke laste dataene. Prøv igjen om litt.",
      collecting: "Samler inn varsler … de første tallene kommer omtrent et døgn etter oppstart.",
      updatedLine: (ago, st, days, span) => `Oppdatert ${ago} · ${st} aktive stasjoner · ${days} dager sjekket${span ? ` (${span})` : ""}`,
      lastFailed: (ago, good) => `Siste innsamling feilet ${ago}.` + (good ? ` Siste vellykkede var ${good}.` : ""),
      stale: ago => `Siste oppdatering var ${ago}. Innsamlingen kan ha stoppet.`,
      failing: names => `${names}: feil to kjøringer på rad. De nyeste varslene kan mangle.`,
      stationsSilent: (ok, all, list) => `${ok} av ${all} aktive stasjoner leverer ferske målinger i historikken (mangler fra ${list}).`,
      since: (name, d) => `${name} siden ${d}`,
      and: "og",
      vars: { t: "Temperatur", w: "Vind", p: "Regn" },
      varsAnalyse: { t: "Temperatur", w: "Vind", p: "Nedbør" },
      varsLower: { t: "temperatur", w: "vind", p: "regn" },
      varsShort: { t: "Temp.", w: "Vind", p: "Regn" },
      hLabel: { 6: "6 timer", 12: "12 timer", 24: "1 døgn", 48: "2 døgn", 72: "3 døgn", 120: "5 døgn", 168: "7 døgn", 240: "10 døgn" },
      hShort: { 6: "6 t", 12: "12 t", 24: "1 d", 48: "2 d", 72: "3 d", 120: "5 d", 168: "7 d", 240: "10 d" },
      hRibbon: { 6: "6 timer", 24: "1 døgn", 48: "2 døgn", 120: "5 døgn", 168: "7 døgn", 240: "10 døgn" },
      hPhrase: { 6: "6 timer fram", 12: "12 timer fram", 24: "1 døgn fram", 48: "2 dager fram", 72: "3 dager fram", 120: "5 dager fram", 168: "7 dager fram", 240: "10 dager fram" },
      regions: {
        "Østlandet": "Østlandet", "Sørlandet": "Sørlandet", "Vestlandet": "Vestlandet",
        "Trøndelag": "Trøndelag", "Nord-Norge": "Nord-Norge", "Havet": "Havet (plattformer)", "Norge": "Øvrige",
      },
      kinds: { city: "by", airport: "flyplass", road: "veistasjon", lighthouse: "fyr", offshore: "plattform", station: "målestasjon" },

      // Oversikt
      ovLeadHeading: "Hvem treffer best?",
      ovIntro: scope => `Alle målestasjoner · ${scope}. Vi sammenlignet Yr og Googles værmodell WeatherNext 3 med målinger i Norge.`,
      scopeAll: (a, b, d) => `hele perioden: ${a} – ${b}, ${d} dager`,
      scope30: (a, b, d) => `siste 30 dager: ${a} – ${b}, ${d} dager`,
      cellWord: { yr: "Yr", weathernext: "Google", too_close: "Likt", not_enough_data: "–" },
      verdictSentence: {
        yr: "Yr traff best.",
        weathernext: "Google traff best.",
        too_close: "Forskjellen er for liten til å kåre en vinner.",
        not_enough_data: "For få dager med data ennå.",
      },
      tableCaption: "Hvem som treffer best etter værtype og hvor langt fram varselet gjelder",
      tableCorner: "Værtype",
      notScored: "ikke målt på denne horisonten",
      keyYr: "Yr treffer best",
      keyWn: "Google treffer best",
      keyEven: "For jevnt til å kåre en vinner",
      keyTap: "Trykk på en rute for å se tallene.",
      cellDetail: (v, h, yr, wn, u, verdict, days, extra) =>
        `${v} ${h}: Yr bommet i snitt med ${yr} ${u}, Google med ${wn} ${u} (${days} dager${extra}). ${verdict}`,
      cellBiasYr: (val, dir) => `, Yr i snitt ${val} ${dir}`,
      cellAgeNote: (ay, aw) => `, modellalder ved lagring ~${ay} t for Yr mot ~${aw} t for Google`,
      rainAmount: "Nedbørsmengde",
      cellRainNote: "Vi bruker Googles medianvarsel.",
      rainZero: value => `Et varsel om 0 mm hver time ville gitt en snittfeil på ${value} mm.`,
      wetQuestion: "Kom det nedbør?",
      wetAnswer: (y, g, fy, fg) => `Av timene med over 0,1 mm nedbør fanget Yr opp ${y} og Google ${g}. Av timene de varslet nedbør, var ${fy} falske alarmer hos Yr og ${fg} hos Google.`,
      biasDir: { t: ["for varmt", "for kaldt"], w: ["for sterkt", "for svakt"], p: ["for vått", "for tørt"] },

      storyTemp: (h, who, gap) => who
        ? (h === 6 ? `${who} traff best på temperaturen seks timer fram.` : `Ett døgn fram var ${who} nærmest, med ${gap} °C lavere snittfeil samlet sett.`)
        : `Temperaturvarslene ${h === 6 ? "seks timer" : "ett døgn"} fram var for jevne til å kåre en vinner.`,
      guidanceTitle: "Hva viste varslene ett døgn fram?",
      guideLandTitle: "Temperatur på land",
      guideLandBody: (yr, wn, share) => `På land bommet Yr i snitt med ca. ${yr} °C og Google med ${wn} °C. Stasjoner til havs sto for ${share} av alle sammenligningene. Vi har ikke testet forskjellen på land separat.`,
      guideMidTitle: "Snittet av de to varslene",
      guideMidBlend: list => `Snittet ga ${list} enn det beste enkeltvarselet i perioden.`,
      guideBlendPart: (p, v) => `${p} lavere feil for ${v}`,
      guideDisagreeTitle: "Når temperaturvarslene sprikte",
      guideDisagreeBody: (share, thr, bracket) =>
        `I ${share} av tilfellene skilte det minst ${thr} °C mellom varslene. Da lå målingen mellom dem i ${bracket} av tilfellene.`,

      // Hit rates & practical strip
      hitsHeading: "Hvor ofte treffer de?",
      hitsSub: scope => `Andel timevarsler ett døgn fram som var nær målingen (${scope}). Beskrivende andeler, ikke en egen vinnertest.`,
      hitTempTitle: "Temperatur ett døgn fram",
      hitWindTitle: "Vind ett døgn fram",
      hitWithin: (lim, u) => `Innenfor ±${lim} ${u}`,
      hitBlendLabel: "Snitt (50/50)",
      hitOutOf10: (k, pct) => `<b>${k} av 10</b> (${pct})`,
      hitCountFoot: (n, days) => `Bygger på ${n} parvise stasjonstimer over ${days} dager.`,
      pracStripHeading: "Når været krysser en grense (24 t fram)",
      pracTabs: { t: "Kuldegrader (< 0 °C)", p: "Regntimer (> 0,1 mm)", w: "Sterk vind (≥ 10 m/s)" },
      pracCaught: (k, pct) => `${k} av 10 fanget opp (${pct})`,
      pracFalseLine: (yrF, wnF) => `Falske alarmer (varslet, men kom ikke): Yr ${yrF} · Google ${wnF}.`,
      oneIn: n => `omtrent 1 av ${n} ganger`,
      never: "aldri",
      almostAlways: "nesten hver gang",
      pracFoot: (ev, days, st, activeSt) =>
        `${ev} målte hendelsestimer over ${days} dager ved ${st} stasjoner` +
        (st > activeSt ? ` (inkluderer ${st - activeSt} nå avsluttede stasjoner fra tidligere i perioden).` : "."),

      // Local explorer
      localHeading: "Hvordan gikk det der du bor?",
      localSub: "Siste 7 dager med time-for-time målinger mot varslene slik de så ut døgnet før.",
      place: "Sted",
      citiesGroup: "De fire største byene",
      nearestMe: "Nærmest meg",
      geoLocating: "Finner nærmeste stasjon …",
      geoUnsupported: "Nettleseren støtter ikke posisjon.",
      geoDenied: "Posisjon ble ikke delt — velg sted i menyen.",
      geoFound: (name, km) => `Valgte ${name} (${km} km unna). Posisjonen sendes aldri fra nettleseren.`,
      measured: "Målt fasit",
      local7dLine: (place, yr, wn, u) =>
        `Siste 7 dager ved <b>${place}</b>: Yr bommet i snitt med <b>${yr} ${u}</b>` +
        (wn == null ? "." : `, Google med <b>${wn} ${u}</b>.`),
      localPeriodLine: (scope, yr, wn, wnh, u, days) =>
        `I ${scope} (${days} dager, 24 t fram): Yr ${yr} ${u} · Google ${wn} ${u}` +
        (wnh != null ? ` (høydekorrigert: ${wnh} ${u}).` : "."),
      localNone: "Ingen ferske 7-dagers tall for denne stasjonen.",
      wnHidden: "Googles enkeltverdier vises ikke her; feilene deres inngår i alle samletall.",
      chartAria7d: name => `Målt og varslet siste 7 dager ved ${name}`,
      flagDz: (dz, dir, exp, cdir) =>
        `Googles 5 km-rute ligger i snitt ${dz} m ${dir} enn måleren her, noe som alene trekker varselet rundt ${exp} °C ${cdir} uten høydekorreksjon.`,
      flagDzWarm: (dz, exp) =>
        `Googles 5 km-rute ligger i snitt ${dz} m høyere enn måleren her, så høydekorreksjonen legger til rundt ${exp} °C. Her hjelper det ikke: Google er allerede for varm i snitt, trolig fordi kald luft samler seg ved bakken. Korreksjonen ga større snittfeil fra 23. oktober til 29. desember 2026.`,
      higher: "høyere",
      lower: "lavere",
      colder: "kaldere",
      warmer: "varmere",
      flagNotes: {
        "Next to Lake Mjøsa, which keeps nights warmer than the model's cell.": "Ligger helt nede ved Mjøsa, som holder nettene mildere enn gjennomsnittet i modellruta.",
        "In the city; urban warmth at night is not in the model's cell.": "Bystasjon; lokal byvarme om natten fanges ikke fullt ut i modellruta.",
        "At sea level at a fjord head; nights are warmer than the model's cell.": "Ligger ved sjøen innerst i en bratt fjord; nettene ved fjorden er mildere enn fjellsidene i modellruta.",
      },

      // Calendar
      calendarHeading: "Dag for dag",
      weekPrev: "Forrige uke",
      weekNext: "Neste uke",
      dayError: "Snittfeil",
      calendarSub: (v, is30) => `${v}, varsel ett døgn fram. Hver rute er ett døgn${is30 ? " de siste 30 dagene" : ""}.`,
      calYr: "Yr nærmest",
      calWn: "Google nærmest",
      calEq: "Omtrent likt (< 5 % forskjell)",
      calNone: "Ingen tall",
      calCount: (y, g, e) => `Yr nærmest ${y} dager · Google nærmest ${g} dager · omtrent likt ${e} dager.`,
      calCloseCall: who => ` ${who} var nærmest flest enkeltdager, men samlet er forskjellen for liten til å kåre en vinner.`,
      calDiverge: (who, best) => ` ${who} hadde flest enkeltdager, men samlet over alle timer bommer ${best} minst.`,
      calNote: "Kalenderen beskriver enkeltdager (under 5 % forskjell i snittfeil regnes som likt). Bare tabellen øverst bruker den statistiske testen.",
      calDayTip: (d, yr, wn, u) => `${d}: Yr ${yr} ${u}, Google ${wn} ${u}`,
      calendarAria: m => `Dager i ${m}`,

      // Fairness
      fairHeading: "Er denne sammenligningen rettferdig?",
      fairBullets: (ageYr, ageWn) => [
        ["Yr har hjemmebane.", "De første 2–3 døgnene finjusterer Yr varslene sine med ferske målinger fra norske værstasjoner, inkludert flere av stasjonene vi kontrollerer mot."],
        ["Alder på varslene.", `Vi hentet begge i samme runde, omtrent seks timer før målingen (±3 timer). Medianalderen på temperaturvarslene var ${ageYr} timer for Yr og ${ageWn} timer for Google. Vi vet ikke hvor mye alderen påvirket resultatet.`],
        ["Google varsler et snitt av mange mulige utfall.", "Gjennomsnittet av et ensemble gir litt lavere snittfeil på temperatur og vind, men sprer lett yr over for mange timer. For regn bruker vi derfor Googles median (det midterste utfallet)."],
        ["5 km-ruter i bratt norsk terreng.", "Googles temperatur gjelder snitthøyden i en rute på rundt 5 km. I dype fjorder og daler ligger ruta ofte flere hundre meter høyere enn stasjonen (~0,65 °C kaldere per 100 m). Vi beholder publiserte tall som hovedmål og viser høydekorrigert temperatur som referanse i Analyse."],
      ],
      chanceNote: "Hver rute i tabellen testes for seg. Når vi gjør mange sammenligninger, kan noen forskjeller skyldes tilfeldigheter.",
      goAnalyse: "Utforsk kart, horisontkurver, modelluenighet og alle tabeller i Analyse →",
      goOversikt: "← Tilbake til Oversikt",

      // Analyse mode
      analyseAria: "Analysevalg",
      focusHorizon: "Horisont",
      anScopeText: (start, end, days, pairs, rainNote) =>
        `${start} – ${end} (UTC) · ${days} dager · ${pairs} parvise stasjonstimer ved valgt horisont${rainNote ? " · regn bruker Googles median" : ""}`,
      anScoreHeading: (v, h) => `Verifikasjon ved ${h} fram — ${v}`,
      anScoreSub: "Gjennomsnittlig absoluttfeil (MAE, lavere er bedre), systematisk skjevhet (bias) og 95 % konfidensintervall med 4-dagers blokk-bootstrap.",
      kpiYr: "Yr (MET Norway)",
      kpiWn: rain => rain ? "Google WeatherNext 3 (median)" : "Google WeatherNext 3",
      kpiBlend: "Midt imellom (50/50-snitt)",
      kpiZeroRain: "Referanse: «Alltid tørt» (0 mm)",
      kpiVerdict: "Forskjell (Google − Yr)",
      kpiAvgErr: u => `${u} snittfeil`,
      kpiBias: b => `Skjevhet: ${b}`,
      kpiHit: (lim, u, p) => `Innenfor ±${lim} ${u}: ${p}`,
      kpiAge: h => `Median modellalder: ${h} t`,
      kpiSkill: s => `Mot «samme som i går»: ${s}`,
      kpiAdj: (v, u) => `Høydekorrigert: ${v} ${u}`,
      kpiMeanAlt: (v, u) => `Gjennomsnittsvarsel: ${v} ${u}`,
      kpiGain: (g, range, vd) => `${g} mot beste enkeltmodell${range ? ` (95 % intervall: ${range})` : ""} · ${vd}`,
      gainLower: p => `${p} lavere feil`,
      gainHigher: p => `${p} høyere feil`,
      gainEven: "Samme feil",
      kpiZeroDesc: "Feil hvis man alltid varsler 0,0 mm regn (~87 % av timene er tørre).",
      kpiCi: (lo, hi, u) => `95 % intervall: ${lo} til ${hi} ${u}`,
      kpiNeedDays: d => `Krever minst ${d} dager for statistisk dom`,
      kpiCohort: (n, d) => `${n} timer over ${d} dager`,
      verdictShort: { yr: "Yr nærmest", weathernext: "Google nærmest", too_close: "For jevnt", not_enough_data: "For få dager" },
      avgVerdict: { better: "klart bedre", worse: "klart svakere", too_close: "for jevnt", not_enough_data: "for få dager" },
      skillSame: "likt",
      skillBetter: p => `${p} % bedre`,
      skillWorse: p => `${p} % svakere`,
      allHorizonsSummary: "Alle tidshorisonter i tabell",
      thAhead: "Fram i tid",
      thAltMedian: "Google median",
      thAltMean: "Google snitt",
      thHeightAdj: "Høydekorr.",
      thBlend: "50/50-snitt",
      thZeroRain: "Alltid 0 mm",
      thDiff: "Forskjell",
      thCi: "95 % intervall",
      thHit: (lim, u) => `±${lim} ${u}`,
      thAge: "Alder",
      thVerdict: "Dom",
      thPersist: "Mot i går",
      hourUnit: "t",
      horizonTableFoot: (u, rain, hasAdj) =>
        `Enhet: ${u}. Forskjell = Google${rain ? " (median)" : ""} − Yr (negativt betyr lavere feil for Google). ` +
        (hasAdj ? "Høydekorrigert temperatur flytter Google til stasjonshøyde med 6,5 °C/km (vårt estimat, kun landstasjoner). " : "") +
        (rain ? "«Alltid 0 mm» viser feilen til et konstant tørt varsel; time-MAE påvirkes sterkt av tørre timer. " : "") +
        "Alder er median tid fra modellkjøringen ble utstedt til vi lagret varselet.",

      // Horizon curves
      horizonHeading: "Feil etter hvor langt fram varselet gjelder",
      hViewDiff: "Forskjell (Google − Yr)",
      hViewMae: "Feilstørrelse (MAE)",
      hCohAll: "Alle timer",
      hCohSyn: "Kun 00/06/12/18 UTC",
      hCohAge: "Etter modellalder",
      horizonSubDiff: "Hvor mye større feil Google hadde enn Yr ved hver tidshorisont. Over null-linjen var Yr nærmere; under var Google nærmere. Strekene viser 95 % usikkerhet.",
      horizonSubSyn: "Samme kurve begrenset til 00, 06, 12 og 18 UTC på alle horisonter — slik at overgangen ved 3 døgn sammenligner nøyaktig samme tider på døgnet.",
      horizonSubMae: "Gjennomsnittlig absoluttfeil (MAE) etter tidshorisont. Lavere kurve er mer treffsikker.",
      horizonSubAge: "Snittfeil etter tid fra modellstart til måletidspunkt (±3 timer). Gruppene kan dekke ulike steder og timer. Vi kan derfor ikke si hvor mye alderen alene betyr.",
      ageCounts: "Antall varsler per aldersgruppe",
      horizonCadenceTag: "Fra 3 d: kun 4×/døgn",
      horizonNoteStd: "Fra og med 3 døgn (72 t) publiserer Yr kun 6-timers steg (00/06/12/18 UTC), så antall par per døgn går fra 24 til 4. Slå på «Kun 00/06/12/18 UTC» for lik døgnmiks hele veien.",
      horizonNoteAge: n => `Utforskende sammenligning. Linjen brytes der modellen har færre enn ${n} varsler. Tallene under viser også små grupper.`,
      horizonShortHidden: (list, minD) => ` Horisonter med færre enn ${minD} dager skjules i grafen (${list}).`,
      seriesPub: "Som publisert",
      seriesAdj: "Høydekorrigert (vårt estimat)",
      seriesMed: "Googles median",
      seriesMean: "Googles snitt",
      seriesBlend: "50/50-snitt (Yr + Google)",
      seriesZero: "Alltid tørt (0 mm)",
      yrCloserTag: "Yr nærmere",
      wnCloserTag: "Google nærmere",
      yAxisDiff: u => `Google feil − Yr feil (${u})`,
      yAxisMae: u => `Gjennomsnittlig feil (${u})`,
      xAxisAge: "Timer siden modellkjøringen ble utstedt",

      // Stations, map & dumbbell
      stationsHeading: "Forskjeller mellom målestasjonene",
      stationsSub: h => `Gjennomsnittlig feil ved hver stasjon (${h} fram). Farger og rekkevidde beskriver observerte forskjeller, ikke statistiske enkeltvinnere.`,
      stationLabel: "Stasjon",
      allStationsOpt: "Alle stasjoner (rangert)",
      grpAll: "Alle",
      grpLand: "Land",
      grpOff: "Havet",
      adjPub: "Publisert",
      adjHeight: "Høydekorrigert",
      mapKeyYr: "Lavere feil hos Yr",
      mapKeyWn: "Lavere feil hos Google",
      mapKeyEq: "Lik feil",
      mapKeyMiss: "Ingen parvise data",
      mapNote: "Zoom med +/−, rullehjul eller to fingre for å skille nærliggende stasjoner. Farger viser observert snittfeil, ikke statistiske vinnertester. En ytre grå ring markerer manglende ferske målinger i ferdigscoret historikk.",
      mapAria: "Stasjonskart over Norge",
      mapSelectAria: (name, meaning) => `Velg ${name}: ${meaning}`,
      patternOffSweep: (who, n) => `Til havs: ${who} har lavere snittfeil ved alle ${n} plattformer.`,
      patternSplit: (label, yr, wn, eq, tot) => `${label}: Yr lavest ved ${yr}, Google ved ${wn}${eq ? `, likt ved ${eq}` : ""} av ${tot}.`,
      landWord: "På land",
      offWord: "Til havs",
      patternTail: (h, minD) => ` (${h} fram, stasjoner med minst ${minD} parvise dager; beskrivende opptelling).`,
      dbTitle: "Stasjoner rangert etter feilforskjell",
      dbShowAll: n => `Vis alle ${n} stasjoner`,
      dbShowTop: n => `Vis de ${n} største utslagene`,
      dbLegend: "Klikk på en rad eller prikk på kartet for 7-dagers forløp og stasjonsdetaljer.",
      retiredNote: list => `Avsluttede stasjoner (inngår fortsatt i historiske samletall): ${list}.`,
      retiredItem: (name, d) => `${name} (siste måling ${d})`,
      backToList: "← Tilbake til stasjonsoversikten",
      elevText: m => `${m} moh.`,
      stErrorLine: (h, yr, wn, wnh, u) =>
        `Snittfeil ${h} fram: <b>Yr ${yr} ${u}</b> · <b>Google ${wn} ${u}</b>` +
        (wnh != null ? ` · Høydekorrigert ${wnh} ${u}` : ""),
      stAdjExplain: "Høydekorrigert temperatur estimerer Google ved stasjonens høyde med standard temperaturfall (6,5 °C/km). Hovedsammenligningen bruker det publiserte varselet.",
      stSilentNote: (d, lastDay) => `Ingen målinger siden ${d} i ferdigscoret historikk til og med ${lastDay}; stasjonen kan ha kommet tilbake etterpå.`,
      st7dCaption: "Siste 7 dager: varsel gitt 1 døgn før mot faktisk måling",
      showHourlyTable: "Vis timeverdier i tabell",
      thTimeUtc: "Tid (UTC)",

      // Diagnostics: Disagreement & Calibration / Rain
      diagHeading: "Modelluenighet, snitt og usikkerhetsintervaller",
      diagSub: "Når kan du stole på ett varsel, når lønner det seg å ta snittet, og treffer 80 %-usikkerhetsbåndene slik de lover?",
      disTitle: "Når Yr og Google er uenige (24 t fram)",
      disSub: u => `Historiske timer gruppert etter hvor mye Yr og Google spriket (|Yr − Google| i ${u}). «Fasit mellom» viser hvor ofte målingen havnet mellom de to varslene.`,
      thGap: u => `Sprik (${u})`,
      thShare: "Andel timer",
      thBracket: "Fasit mellom",
      disRainTitle: "Å treffe regntimer (> 0,1 mm/t)",
      disRainSub: (wet, dry) => `En våt time er over 0,1 mm nedbør. Utvalget har ${wet} våte og ${dry} tørre timer (${hLabelShort()}).`,
      thService: "Tjeneste",
      thPod: "Fanget opp",
      thFar: "Falsk alarm",
      thCsi: "Samlet treff (CSI)",
      thWetMae: "Feil når vått",
      rainCsiFoot: zero => `CSI går fra 0 til 1 (høyere er bedre). Til sammenligning gir «alltid tørt» (0 mm) en total time-MAE på ${zero}, fordi ~87 % av timene er tørre.`,
      calTitle: "Holder usikkerhetsintervallene (p10–p90) det de lover?",
      calSub: "Begge tjenester oppgir et 10.–90.-persentilspenn som ideelt skal fange målingen 80 % av tiden. Intervallskår (Winkler) vurderer kun (p10, p90) uten å blande inn punktfeil; lavere skår er bedre.",
      thInside80: "Innenfor 80 %",
      thWinkler: "Intervallskår (80 %)",
      thWidth: "Gj.sn. bredde",
      thForecasts: "Timer",
      calWindFoot: "Merk om vind: Målestasjoner måler 10-minutters vind på ett utsatt punkt, mens modellene beskriver et 2,5–10 km rutenett. Derfor havner punktmålt vind oftere utenfor p10–p90 (~42–45 %) enn temperatur (~73–80 %).",
      calTempFoot: n => `Intervallskår og bredde sammenlignes på de ${n} timene der begge tjenester leverte fullt intervall.`,

      // Regimes, Bias & Trend
      regimesHeading: "Systematisk skjevhet, værtyper og utvikling over tid",
      regimesSub: h => `Hvordan feilen varierer med tid på døgnet, værregime, nedbørfase og terrenghøyde (${h} fram).`,
      biasHeading: "Hvilken vei bommer de gjennom døgnet?",
      biasSub: (pos, neg) => `Gjennomsnittlig feil med fortegn etter lokal Oslo-tid. Positiv verdi betyr ${pos}, negativ verdi ${neg}.`,
      biasAllHours: (h, yr, wn, adj) => `${h} fram over hele døgnet: <span class="dot yr"></span> Yr <b>${yr}</b> · <span class="dot wn"></span> Google <b>${wn}</b>` + (adj ? ` · høydekorrigert <b>${adj}</b>` : ""),
      biasAboutRight: "omtrent i null",
      biasNote: hasAdj => hasAdj
        ? "Om vinteren danner det seg ofte kuldegroper i daler om natten (inversjon). Det omrissede feltet viser Google etter standard høydekorreksjon (6,5 °C/km)."
        : "Skjevhet viser om modellen drar systematisk til én side; store feil til begge sider kan likevel gi nær null i snitt.",
      thTimeOfDay: "Tid på døgnet (Oslo)",
      thDays: "Dager",
      biasLabels: {
        "Night (00–06)": "Natt (00–06)",
        "Morning (06–12)": "Morgen (06–12)",
        "Day (12–18)": "Dag (12–18)",
        "Evening (18–24)": "Kveld (18–24)",
      },
      patternsHeading: "Værforhold, nedbørfase og terreng",
      patternsSub: "Snittfeil (MAE) delt opp etter målt vær og stasjonshøyde.",
      thSituation: "Forhold",
      patternLabels: {
        "Below freezing": "Kuldegrader (< 0 °C)",
        "0 to 15 °C": "Mildt (0 til 15 °C)",
        "15 °C and above": "Varmt (≥ 15 °C)",
        "Light (< 5 m/s)": "Svak vind (< 5 m/s)",
        "Moderate (5–10 m/s)": "Frisk bris (5–10 m/s)",
        "Strong (≥ 10 m/s)": "Sterk vind (≥ 10 m/s)",
        "Dry hours": "Tørre timer (≤ 0,1 mm)",
        "Wet hours": "Våte timer (> 0,1 mm)",
        "Wet, rain (2 °C and above)": "Vått: regn (≥ 2 °C)",
        "Wet, mixed (0 to 2 °C)": "Vått: sludd (0 til 2 °C)",
        "Wet, snow (0 °C and below)": "Vått: snø (≤ 0 °C)",
        "Heavy (> 2 mm/h)": "Kraftig nedbør (> 2 mm/t)",
        "Lowland (< 200 m)": "Lavland (< 200 moh.)",
        "Hills (200–600 m)": "Åser og daler (200–600 moh.)",
        "Mountain (≥ 600 m)": "Fjell (≥ 600 moh.)",
      },
      inversionNote: "Vintermerknad (sjekk til og med 29. desember 2026): Ved stasjoner som ligger minst 100 m lavere enn Googles rute, ga høydekorreksjonen ingen gevinst på stille netter (< 2 m/s) i desember. Over alle timer kuttet den fortsatt feilen med rundt 0,5 °C. Ved Røros, Grønliheia og Karasjok er Google allerede for varm, og der gjør korreksjonen feilen større.",
      snowGaugeNote: "Nedbørfase anslås fra målt 2 m-temperatur. I vind fanger målere mindre snø enn det som faktisk faller, så snøtimer kan få varslene til å se for våte ut.",
      trendHeading: "Daglig feil over tid",
      trendSub: "Daglig snittfeil (prikker) og 7-dagers glidende snitt (linje, krever minst 3 dager). Hull vises som brudd.",
      yr7d: "Yr (7-dagers snitt)",
      wn7d: name => `${name} (7-dagers snitt)`,
      yrDaily: "Yr (daglig)",
      wnDaily: name => `${name} (daglig)`,
      showTable: "Vis som tabell",
      showDailyTable: "Vis daglige verdier i tabell",
      thUtcDate: "UTC-dato",
      thPairedHours: "Parvise timer",

      // Practical events (Analyse)
      stationsFilter: "Stasjoner",
      optAllSt: "Alle stasjoner",
      optLandSt: "Kun landstasjoner",
      optOffSt: "Kun havplattformer",
      evDesc: {
        t: ["Fanger varslene timer med kuldegrader?", "Lufttemperatur under 0 °C i 2 meters høyde. Teller parvise stasjonstimer, ikke selvstendige frostnetter."],
        w: ["Fanger varslene timer med sterk vind?", "10-minutters middelvind på minst 10 m/s i 10 meters høyde (ikke vindkast)."],
        p: ["Fanger varslene våte timer?", "Mer enn 0,1 mm nedbør på én time (inkludert snø som vannverdi). Googles medianvarsel brukes for ja/nei-grensen."],
      },
      evSummary: (h, n, d, st, ev, evD) => `${h} fram · ${n} parvise timer over ${d} dager ved ${st} stasjoner. ${ev} målte hendelsestimer fordelt på ${evD} dager.`,
      thWhatHappened: "Mål",
      evRowCaught: "Målte hendelser fanget opp (POD)",
      evRowMissed: "Målte hendelser bommet",
      evRowFaCount: "Falske alarmer (antall timer)",
      evRowFar: "Andel varslede hendelser som var falsk alarm (FAR)",
      evRowMae: "Snittfeil under målte hendelser",
      hoursWord: "timer",
      evFoot: "En falsk alarm betyr at varselet krysset grensen, men målingen gjorde det ikke. Beskrivende opptelling av felles timer, ikke en statistisk vinnertest.",

      // Steadiness
      steadyHeading: "Hvor stabile er varslene fra kjøring til kjøring?",
      steadySub: "Hvor mye hvert varsel for samme time og stasjon endret seg fra én tidshorisont til den neste. Mindre endring betyr et mer stabilt varsel — ikke nødvendigvis mer treffsikkert.",
      steadyVerdict: { yr: "Yr mest stabil", weathernext: "Google mest stabil", too_close: "For jevnt", not_enough_data: "For få dager" },
      flipTitle: "Vinglevarsler («flip-flops») per 100 forløp:",
      flipNote: (sz, u, n) => `Et vinglevarsel har flyttet seg minst ${sz} ${u} én vei og minst ${sz} ${u} tilbake igjen over tre horisonter på rad (${n} forløp sjekket).`,
      steadyAxis: u => `Gjennomsnittlig endring (${u})`,
      steadyNote: (minRev, u, yrTow, wnTow) =>
        `Endringer på minst ${minRev} ${u} flyttet varselet nærmere fasit i ${yrTow} av tilfellene for Yr og ${wnTow} for Google (50 % tilsvarer myntkast). ` +
        "Google endrer seg mindre fordi et ensemblesnitt jevner ut svingninger mellom kjøringer, mens Yr justerer de første døgnene løpende med ferske målinger.",
      thStep: "Steg (fra → til)",
      thYrCloserMove: "Yr nærmere fasit",
      thWnCloserMove: "Google nærmere fasit",

      // Replays
      replaysHeading: "Utvalgte uværs- og kuldedøgn",
      replaysSub: "Hva hver tjeneste varslet fra 10 døgn ned til 6 timer før de mest ekstreme målte døgnene hver måned (minst 20 mm døgnnedbør, 15 m/s middelvind på land eller −5 °C; maks 3 per type og måned, valgt utelukkende fra målingene).",
      eventLabel: "Hendelse",
      evTypes: { rain: "Nedbør", wind: "Vind", cold: "Kulde" },
      evLabels: { "Heavy rain": "Kraftig nedbør", "Strong wind": "Sterk vind", "Cold snap": "Kuldebølge" },
      replayLead: (label, st, day, obs, u, what, others) =>
        `<b>${label} ved ${st}, ${day}</b>: målt <b>${obs} ${u}</b> (${what}).` +
        (others ? ` <span class="muted">Også målt: ${others} ${u}.</span>` : ""),
      replayWhatAt: t => `kl. ${t} UTC`,
      replayWhatDay: "døgnsum (UTC)",
      replayBefore: h => `${h} før`,
      replaySumMed: "Sum av Googles timemedianer",
      replayMean: "Google (gjennomsnitt)",
      showReplayTable: "Vis verdier i tabell",
      replayRainFoot: "Hvert punkt summerer de 24 timevarslene for UTC-døgnet, gitt så langt før hver enkelt time. Summen av timemedianer er ikke medianen av døgnsummen.",
      replayPointFoot: "Hvert punkt viser varselet for den samme ekstreme målte timen, gitt så langt på forhånd.",

      // Monthly matrix
      monthlyHeading: "Måned for måned",
      monthlySub: "Statistiske vinnere per kalendermåned (UTC), beregnet med samme 4-dagers blokk-bootstrap og minimum 7 dager i måneden.",
      monthSoFar: m => `${m} så langt`,
      monthSpan: (span, d) => `${span} · ${d} dager scoret`,
      monthRainMeanNote: (line) => `Regn målt med Googles gjennomsnitt: ${line}.`,
      monthAdjNote: (line) => `Høydekorrigert temperatur avviker ved: ${line}.`,

      // Methods & Health
      methodsHeading: "Metode, rettferdighet og drift",
      healthTitle: "Driftsstatus for innsamlingen",
      healthRuns: (r, exp) => `${r} av ${exp} forventede kjøringer siste 48 t`,
      sourceStatus: { ok: "OK", partial: "delvis", error: "feilet", no_data: "ingen nye data", no_access: "venter på tilgang", paused: "pauset" },
      methodsBullets: [
        ["Samme innsamling, ulik modellalder.", "Vi henter varslene i samme runde. Horisonten er tiden fra innsamling til måling (±3 timer). Modellalderen i tabellen viser hvor gamle varslene var da vi hentet dem."],
        ["4-dagers blokk-bootstrap.", "Nærliggende stasjoner og påfølgende dager deler værsystemer. Derfor trekkes 2 000 utvalg i sammenhengende blokker på 4 døgn. En vinner kåres kun når hele 95 %-intervallet ligger på én side av null (etter minst 7 dager)."],
        ["Overgangen mellom 2 og 3 døgn.", "Til og med 48 timer er sammenligningen time for time (24 tidspunkter i døgnet). Fra 72 timer leverer Yr kun 6-timers steg (00, 06, 12 og 18 UTC). Timenedbør verifiseres derfor kun opp til 48 timer."],
        ["Hva med ECMWF (IFS og AIFS)?", "I en kontroll over 29 høstdager (27. sep. – 25. okt. 2026) via Open-Meteo lå både ECMWFs fysikkmodell IFS og KI-modell AIFS bak Yr og WeatherNext på 6–48 timer samlet over nettverket, og AIFS slo IFS. Merk at ECMWF-kjøringene var 9–10 timer gamle ved lagring. En ny vintersjekk kjøres etter vintersesongen; middelverdien på denne siden er kun Yr + Google."],
        ["Historikk og avsluttede stasjoner.", "Ferdigscorede døgn skrives én gang og endres aldri. Når en målestasjon legges ned i Frost (som Wisting og Ormen Lange), tas den ut av aktiv innsamling, men tidligere scorede timer blir stående i historikken."],
      ],

      // Sources & footer
      sourcesTitle: "Kilder, lisenser og vilkår",
      sourcesLead: "Tallene bygger på varsler og målinger fra MET Norway (Yr og Frost, CC BY 4.0) og varsler fra Google (WeatherNext 3). Vilkårene krever at disse merknadene står ordrett på engelsk:",
      openSource: "Åpen kildekode på GitHub",
      footerUpdated: "oppdateres automatisk omtrent hver 2,5 time",
    },

    en: {
      title: "Yr vs Google",
      tagline: "Which forecast gets Norway's weather right?",
      skip: "Skip to the comparison",
      modeGroup: "View mode",
      modeOversikt: "Overview",
      modeAnalyse: "Analysis",
      periodGroup: "Time period",
      period30: "Last 30 days",
      periodAll: "Full period",
      themeDark: "Dark",
      themeLight: "Light",
      themeToDark: "Switch to dark mode",
      themeToLight: "Switch to light mode",
      demoBanner: "Demo data: synthetic numbers for previewing the layout.",
      checkLabel: "Check:",
      noData: "No data published yet.",
      loadError: "Could not load the data. Please try again shortly.",
      collecting: "Collecting forecasts… first scores appear about a day after collection starts.",
      updatedLine: (ago, st, days, span) => `Updated ${ago} · ${st} active stations · ${days} days checked${span ? ` (${span})` : ""}`,
      lastFailed: (ago, good) => `Last collection failed ${ago}.` + (good ? ` Last successful run was ${good}.` : ""),
      stale: ago => `Last updated ${ago}. Collection may have stopped.`,
      failing: names => `${names}: errors twice in a row. Latest forecasts may be missing.`,
      stationsSilent: (ok, all, list) => `${ok} of ${all} active stations have recent measurements in scored history (none from ${list}).`,
      since: (name, d) => `${name} since ${d}`,
      and: "and",
      vars: { t: "Temperature", w: "Wind", p: "Rain" },
      varsAnalyse: { t: "Temperature", w: "Wind", p: "Precipitation" },
      varsLower: { t: "temperature", w: "wind", p: "rain" },
      varsShort: { t: "Temp.", w: "Wind", p: "Rain" },
      hLabel: { 6: "6 hours", 12: "12 hours", 24: "1 day", 48: "2 days", 72: "3 days", 120: "5 days", 168: "7 days", 240: "10 days" },
      hShort: { 6: "6 h", 12: "12 h", 24: "1 d", 48: "2 d", 72: "3 d", 120: "5 d", 168: "7 d", 240: "10 d" },
      hRibbon: { 6: "6 hours", 24: "1 day", 48: "2 days", 120: "5 days", 168: "7 days", 240: "10 days" },
      hPhrase: { 6: "6 hours ahead", 12: "12 hours ahead", 24: "1 day ahead", 48: "2 days ahead", 72: "3 days ahead", 120: "5 days ahead", 168: "7 days ahead", 240: "10 days ahead" },
      regions: {
        "Østlandet": "Eastern Norway", "Sørlandet": "Southern Norway", "Vestlandet": "Western Norway",
        "Trøndelag": "Trøndelag", "Nord-Norge": "Northern Norway", "Havet": "Offshore platforms", "Norge": "Other",
      },
      kinds: { city: "city", airport: "airport", road: "road station", lighthouse: "lighthouse", offshore: "platform", station: "weather station" },

      // Oversikt
      ovLeadHeading: "Who is most accurate?",
      ovIntro: scope => `All stations · ${scope}. We compared Yr and Google’s WeatherNext 3 model with measurements in Norway.`,
      scopeAll: (a, b, d) => `full period: ${a} – ${b}, ${d} days`,
      scope30: (a, b, d) => `last 30 days: ${a} – ${b}, ${d} days`,
      cellWord: { yr: "Yr", weathernext: "Google", too_close: "Even", not_enough_data: "–" },
      verdictSentence: {
        yr: "Yr was closer.",
        weathernext: "Google was closer.",
        too_close: "Too close to call a statistical winner.",
        not_enough_data: "Not enough days of data yet.",
      },
      tableCaption: "Which service is closer, by weather variable and forecast horizon",
      tableCorner: "Weather",
      notScored: "not scored at this horizon",
      keyYr: "Yr is closer",
      keyWn: "Google is closer",
      keyEven: "Too close to call",
      keyTap: "Tap any cell to see the numbers.",
      cellDetail: (v, h, yr, wn, u, verdict, days, extra) =>
        `${v} ${h}: Yr missed by ${yr} ${u} on average, Google by ${wn} ${u} (${days} days${extra}). ${verdict}`,
      cellBiasYr: (val, dir) => `, Yr averages ${val} ${dir}`,
      cellAgeNote: (ay, aw) => `, model run age when saved ~${ay} h for Yr vs ~${aw} h for Google`,
      rainAmount: "Precipitation amount",
      cellRainNote: "We use Google’s median forecast.",
      rainZero: value => `Predicting 0 mm every hour would have given an average error of ${value} mm.`,
      wetQuestion: "Was it wet?",
      wetAnswer: (y, g, fy, fg) => `Yr caught ${y} of hours with more than 0.1 mm of precipitation and Google caught ${g}. Of the wet hours they predicted, ${fy} were false alarms for Yr and ${fg} for Google.`,
      biasDir: { t: ["too warm", "too cold"], w: ["too strong", "too weak"], p: ["too wet", "too dry"] },

      storyTemp: (h, who, gap) => who
        ? (h === 6 ? `${who} was closer on temperature six hours ahead.` : `One day ahead, ${who} had ${gap} °C less temperature error on average across all stations.`)
        : `Temperature forecasts ${h === 6 ? "six hours" : "one day"} ahead were too close to call.`,
      guidanceTitle: "What did the one-day forecasts show?",
      guideLandTitle: "Temperature on land",
      guideLandBody: (yr, wn, share) => `On land, average errors were about ${yr} °C for Yr and ${wn} °C for Google. Offshore sites accounted for ${share} of all one-day temperature comparisons. No separate winner test was run for land.`,
      guideMidTitle: "Averaging both forecasts",
      guideMidBlend: list => `The midpoint had ${list} than the better individual forecast over this period.`,
      guideBlendPart: (p, v) => `${p} lower error for ${v}`,
      guideDisagreeTitle: "When temperatures differed",
      guideDisagreeBody: (share, thr, bracket) =>
        `In ${share} of cases the forecasts differed by at least ${thr} °C. The measurement fell between them in ${bracket} of those cases.`,

      // Hit rates & practical strip
      hitsHeading: "How often are they close?",
      hitsSub: scope => `Share of one-day forecasts close to the hourly measurement (${scope}). Descriptive rates, not a separate significance test.`,
      hitTempTitle: "Temperature one day ahead",
      hitWindTitle: "Wind one day ahead",
      hitWithin: (lim, u) => `Within ±${lim} ${u}`,
      hitBlendLabel: "50/50 midpoint",
      hitOutOf10: (k, pct) => `<b>${k} in 10</b> (${pct})`,
      hitCountFoot: (n, days) => `Based on ${n} paired station-hours across ${days} days.`,
      pracStripHeading: "When weather crosses a threshold (24 h ahead)",
      pracTabs: { t: "Below freezing (< 0 °C)", p: "Wet hours (> 0.1 mm)", w: "Strong wind (≥ 10 m/s)" },
      pracCaught: (k, pct) => `${k} in 10 caught (${pct})`,
      pracFalseLine: (yrF, wnF) => `False alarms (forecast, but did not happen): Yr ${yrF} · Google ${wnF}.`,
      oneIn: n => `about 1 in ${n} times`,
      never: "never",
      almostAlways: "almost every time",
      pracFoot: (ev, days, st, activeSt) =>
        `${ev} observed event-hours across ${days} days at ${st} stations` +
        (st > activeSt ? ` (includes ${st - activeSt} since-retired stations from earlier in the record).` : "."),

      // Local explorer
      localHeading: "How did they do near you?",
      localSub: "Last 7 days of hourly measurements compared with what each forecast predicted the day before.",
      place: "Place",
      citiesGroup: "Major cities",
      nearestMe: "Nearest me",
      geoLocating: "Finding nearest station…",
      geoUnsupported: "Geolocation is not supported in this browser.",
      geoDenied: "Location was not shared — choose a place from the list.",
      geoFound: (name, km) => `Selected ${name} (${km} km away). Your location never leaves the browser.`,
      measured: "Measured",
      local7dLine: (place, yr, wn, u) =>
        `Last 7 days at <b>${place}</b>: Yr missed by <b>${yr} ${u}</b> on average` +
        (wn == null ? "." : `, Google by <b>${wn} ${u}</b>.`),
      localPeriodLine: (scope, yr, wn, wnh, u, days) =>
        `Across ${scope} (${days} days, 24 h ahead): Yr ${yr} ${u} · Google ${wn} ${u}` +
        (wnh != null ? ` (height-adjusted: ${wnh} ${u}).` : "."),
      localNone: "No recent 7-day measurements for this station.",
      wnHidden: "Google's raw forecast values are not displayed here; their errors are included in all scores.",
      chartAria7d: name => `Measured and forecast values over the last 7 days at ${name}`,
      flagDz: (dz, dir, exp, cdir) =>
        `Google's ~5 km grid cell averages ${dz} m ${dir} than this station, making its raw temperature about ${exp} °C ${cdir} from elevation alone.`,
      flagDzWarm: (dz, exp) =>
        `Google's ~5 km grid cell averages ${dz} m higher than this station, so the height adjustment adds about ${exp} °C. That does not help here: Google is already too warm on average, probably because cold air settles near the ground. The adjustment gave a larger average error from 23 October to 29 December 2026.`,
      higher: "higher",
      lower: "lower",
      colder: "colder",
      warmer: "warmer",
      flagNotes: {
        "Next to Lake Mjøsa, which keeps nights warmer than the model's cell.": "Next to Lake Mjøsa, which keeps nights milder than the surrounding model grid cell.",
        "In the city; urban warmth at night is not in the model's cell.": "Urban station; night-time city warmth is not fully resolved in the model grid cell.",
        "At sea level at a fjord head; nights are warmer than the model's cell.": "At sea level at the head of a steep fjord; nights by the water stay milder than the surrounding mountain cell.",
      },

      // Calendar
      calendarHeading: "Day by day",
      weekPrev: "Previous week",
      weekNext: "Next week",
      dayError: "Average error",
      calendarSub: (v, is30) => `${v}, one-day forecasts. Each square is one day${is30 ? " over the last 30 days" : ""}.`,
      calYr: "Yr closer",
      calWn: "Google closer",
      calEq: "About equal (< 5% gap)",
      calNone: "No data",
      calCount: (y, g, e) => `Yr closer on ${y} days · Google closer on ${g} days · about equal on ${e} days.`,
      calCloseCall: who => ` ${who} led on more individual days, but overall the difference is too small to call a winner.`,
      calDiverge: (who, best) => ` ${who} led on more individual days, but across all hours ${best} has the smaller average miss.`,
      calNote: "The calendar describes individual days (an average error gap under 5% counts as about equal). Only the scoreboard at the top assigns statistical winners.",
      calDayTip: (d, yr, wn, u) => `${d}: Yr ${yr} ${u}, Google ${wn} ${u}`,
      calendarAria: m => `Days in ${m}`,

      // Fairness
      fairHeading: "Is this comparison fair?",
      fairBullets: (ageYr, ageWn) => [
        ["Yr plays on home ground.", "For the first 2–3 days, Yr post-processes its forecasts using fresh observations from Norwegian weather stations, including several in this verification network."],
        ["Forecast age.", `For the six-hour comparison we collected both temperature forecasts together, about six hours before measurement (±3 hours). Median run ages were ${ageYr} hours for Yr and ${ageWn} hours for Google. We cannot isolate the effect of age.`],
        ["Google averages many possible outcomes.", "An ensemble mean slightly lowers average temperature and wind error by smoothing extremes, whereas averaging rain scenarios spreads light drizzle across dry hours. For rain we therefore evaluate Google's ensemble median."],
        ["5 km grid squares in steep terrain.", "Google's temperature represents the mean elevation of a ~5 km square. In deep fjords and valleys that cell can sit hundreds of metres above the sensor (~0.65 °C colder per 100 m). Published values remain the primary score; height-adjusted temperature is shown in Analysis."],
      ],
      chanceNote: "Each cell is tested separately. With many comparisons, some apparent leads may arise by chance.",
      goAnalyse: "Explore the station map, lead-time curves, model disagreement and full tables in Analysis →",
      goOversikt: "← Back to Overview",

      // Analyse mode
      analyseAria: "Analysis controls",
      focusHorizon: "Horizon",
      anScopeText: (start, end, days, pairs, rainNote) =>
        `${start} – ${end} (UTC) · ${days} days · ${pairs} paired station-hours at selected horizon${rainNote ? " · rain uses Google's median" : ""}`,
      anScoreHeading: (v, h) => `Verification at ${h} ahead — ${v}`,
      anScoreSub: "Mean absolute error (MAE, lower is better), signed bias, and 95% confidence intervals from 4-day circular block bootstrap.",
      kpiYr: "Yr (MET Norway)",
      kpiWn: rain => rain ? "Google WeatherNext 3 (median)" : "Google WeatherNext 3",
      kpiBlend: "50/50 Midpoint Blend",
      kpiZeroRain: "Reference: “Always dry” (0 mm)",
      kpiVerdict: "Difference (Google − Yr)",
      kpiAvgErr: u => `${u} avg. error`,
      kpiBias: b => `Bias: ${b}`,
      kpiHit: (lim, u, p) => `Within ±${lim} ${u}: ${p}`,
      kpiAge: h => `Median run age: ${h} h`,
      kpiSkill: s => `Vs “same as yesterday”: ${s}`,
      kpiAdj: (v, u) => `Height-adjusted: ${v} ${u}`,
      kpiMeanAlt: (v, u) => `Ensemble mean: ${v} ${u}`,
      kpiGain: (g, range, vd) => `${g} vs best single model${range ? ` (95% interval: ${range})` : ""} · ${vd}`,
      gainLower: p => `${p} lower error`,
      gainHigher: p => `${p} higher error`,
      gainEven: "Same error",
      kpiZeroDesc: "MAE of predicting 0.0 mm every hour (~87% of hours are dry).",
      kpiCi: (lo, hi, u) => `95% range: ${lo} to ${hi} ${u}`,
      kpiNeedDays: d => `Needs at least ${d} days for a verdict`,
      kpiCohort: (n, d) => `${n} hours across ${d} days`,
      verdictShort: { yr: "Yr closer", weathernext: "Google closer", too_close: "Too close", not_enough_data: "Too few days" },
      avgVerdict: { better: "clearly better", worse: "clearly worse", too_close: "too close", not_enough_data: "too few days" },
      skillSame: "same",
      skillBetter: p => `${p}% better`,
      skillWorse: p => `${p}% worse`,
      allHorizonsSummary: "All lead-time horizons in table",
      thAhead: "Lead time",
      thAltMedian: "Google median",
      thAltMean: "Google mean",
      thHeightAdj: "Height-adj.",
      thBlend: "50/50 blend",
      thZeroRain: "Always 0 mm",
      thDiff: "Difference",
      thCi: "95% range",
      thHit: (lim, u) => `±${lim} ${u}`,
      thAge: "Run age",
      thVerdict: "Verdict",
      thPersist: "Vs yesterday",
      hourUnit: "h",
      horizonTableFoot: (u, rain, hasAdj) =>
        `Units: ${u}. Difference = Google${rain ? " (median)" : ""} − Yr (negative means Google had lower error). ` +
        (hasAdj ? "Height-adj. moves Google temperature to station elevation at 6.5 °C/km (our estimate, land stations only). " : "") +
        (rain ? "“Always 0 mm” is the MAE of a constant dry forecast; hourly rain MAE is heavily weighted by dry hours. " : "") +
        "Run age is median hours from model initialization to collection.",

      // Horizon curves
      horizonHeading: "Error by forecast lead time",
      hViewDiff: "Difference (Google − Yr)",
      hViewMae: "Error size (MAE)",
      hCohAll: "All hours",
      hCohSyn: "00/06/12/18 UTC only",
      hCohAge: "By model age",
      horizonSubDiff: "How much larger Google's error was than Yr's at each horizon. Above zero Yr was closer; below zero Google was closer. Bars show the 95% block-bootstrap range.",
      horizonSubSyn: "Same comparison restricted to 00, 06, 12 and 18 UTC at every horizon — keeping an identical diurnal mix across the 48 h → 72 h transition.",
      horizonSubMae: "Mean absolute error (MAE) by lead time. Lower is more accurate.",
      horizonSubAge: "Average error by time from model start to the target hour (±3 hours). Groups can cover different places and hours, so this cannot isolate the effect of age.",
      ageCounts: "Forecast counts by age group",
      horizonCadenceTag: "From 3 d: 4×/day only",
      horizonNoteStd: "From 3 days (72 h) onward, Yr publishes 6-hourly steps only (00/06/12/18 UTC), changing paired density from 24 to 4 targets/day. Switch to “00/06/12/18 UTC only” for a uniform diurnal sample.",
      horizonNoteAge: n => `Exploratory comparison. Each line breaks where that model has fewer than ${n} forecasts. Counts below include small groups.`,
      horizonShortHidden: (list, minD) => ` Horizons with fewer than ${minD} days are omitted from the chart (${list}).`,
      seriesPub: "As published",
      seriesAdj: "Height-adjusted (our estimate)",
      seriesMed: "Google median",
      seriesMean: "Google mean",
      seriesBlend: "50/50 blend (Yr + Google)",
      seriesZero: "Always dry (0 mm)",
      yrCloserTag: "Yr closer",
      wnCloserTag: "Google closer",
      yAxisDiff: u => `Google error − Yr error (${u})`,
      yAxisMae: u => `Mean absolute error (${u})`,
      xAxisAge: "Hours since model run initialization",

      // Stations, map & dumbbell
      stationsHeading: "Across the station network",
      stationsSub: h => `Average error at each station (${h} ahead). Colours and rankings describe observed differences, not statistical single-station winners.`,
      stationLabel: "Station",
      allStationsOpt: "All stations (ranked)",
      grpAll: "All",
      grpLand: "Land",
      grpOff: "Offshore",
      adjPub: "Published",
      adjHeight: "Height-adjusted",
      mapKeyYr: "Lower Yr error",
      mapKeyWn: "Lower Google error",
      mapKeyEq: "Equal error",
      mapKeyMiss: "No paired data",
      mapNote: "Zoom with +/−, scroll wheel or pinch to separate nearby stations. Colours show observed mean error differences, not statistical winner verdicts. An outer grey ring marks no recent observations in finalized history.",
      mapAria: "Station map of Norway",
      mapSelectAria: (name, meaning) => `Select ${name}: ${meaning}`,
      patternOffSweep: (who, n) => `Offshore: ${who} has lower average error at all ${n} platforms.`,
      patternSplit: (label, yr, wn, eq, tot) => `${label}: Yr lower at ${yr}, Google at ${wn}${eq ? `, equal at ${eq}` : ""} of ${tot}.`,
      landWord: "On land",
      offWord: "Offshore",
      patternTail: (h, minD) => ` (${h} ahead, stations with at least ${minD} paired days; descriptive counts).`,
      dbTitle: "Stations ranked by error difference",
      dbShowAll: n => `Show all ${n} stations`,
      dbShowTop: n => `Show top ${n} gaps`,
      dbLegend: "Click any station row or map dot for the 7-day trace and local terrain notes.",
      retiredNote: list => `Retired stations (historical hours remain in aggregate scores): ${list}.`,
      retiredItem: (name, d) => `${name} (last observation ${d})`,
      backToList: "← Back to station ranking",
      elevText: m => `${m} m a.s.l.`,
      stErrorLine: (h, yr, wn, wnh, u) =>
        `Mean error ${h} ahead: <b>Yr ${yr} ${u}</b> · <b>Google ${wn} ${u}</b>` +
        (wnh != null ? ` · Height-adjusted ${wnh} ${u}` : ""),
      stAdjExplain: "Height-adjusted means estimating Google's temperature at the station's elevation using a standard 6.5 °C/km lapse rate. The primary comparison uses the published forecast.",
      stSilentNote: (d, lastDay) => `No measurements since ${d} in finalized history through ${lastDay}; the live station may have recovered since.`,
      st7dCaption: "Last 7 days: 1-day-ahead forecast vs measured weather",
      showHourlyTable: "Show hourly values as table",
      thTimeUtc: "Time (UTC)",

      // Diagnostics: Disagreement & Calibration / Rain
      diagHeading: "Model disagreement, blending and uncertainty ranges",
      diagSub: "When to trust one forecast, when splitting the difference pays off, and whether the 80% uncertainty bands are calibrated.",
      disTitle: "When Yr and Google disagree (24 h ahead)",
      disSub: u => `Historical hours binned by forecast disagreement (|Yr − Google| in ${u}). “Truth between” is how often the observation landed between the two forecasts.`,
      thGap: u => `Gap (${u})`,
      thShare: "Share of hours",
      thBracket: "Truth between",
      disRainTitle: "Catching wet hours (> 0.1 mm/h)",
      disRainSub: (wet, dry) => `A wet hour exceeds 0.1 mm. Sample contains ${wet} wet and ${dry} dry hours (${hLabelShort()}).`,
      thService: "Service",
      thPod: "Caught (POD)",
      thFar: "False alarms",
      thCsi: "Overall skill (CSI)",
      thWetMae: "Error when wet",
      rainCsiFoot: zero => `CSI runs from 0 to 1 (higher is better). For reference, predicting “always dry” (0 mm) yields an overall hourly MAE of ${zero} because ~87% of hours are dry.`,
      calTitle: "Are the p10–p90 uncertainty ranges honest?",
      calSub: "Both services publish a 10th–90th percentile band that should contain the measurement ~80% of the time. The 80% Interval (Winkler) Score evaluates (p10, p90) directly without double-counting point MAE; lower is better.",
      thInside80: "Inside 80%",
      thWinkler: "Interval score (80%)",
      thWidth: "Avg. width",
      thForecasts: "Hours",
      calWindFoot: "Note on wind: Stations measure 10-minute wind at one exposed point while models represent 2.5–10 km grid cells, so point wind measurements fall outside p10–p90 (~42–45% inside) much more often than temperature (~73–80%).",
      calTempFoot: n => `Interval score and width are evaluated on the ${n} common hours where both services supplied a full range.`,

      // Regimes, Bias & Trend
      regimesHeading: "Diurnal bias, weather regimes and error over time",
      regimesSub: h => `How error varies across time of day, weather regime, precipitation phase and elevation (${h} ahead).`,
      biasHeading: "Which way do they miss across the day?",
      biasSub: (pos, neg) => `Mean signed error by local Oslo time. Positive values mean ${pos}; negative values mean ${neg}.`,
      biasAllHours: (h, yr, wn, adj) => `${h} ahead across all hours: <span class="dot yr"></span> Yr <b>${yr}</b> · <span class="dot wn"></span> Google <b>${wn}</b>` + (adj ? ` · height-adjusted <b>${adj}</b>` : ""),
      biasAboutRight: "near zero",
      biasNote: hasAdj => hasAdj
        ? "In winter, cold air often pools in valleys at night (temperature inversions). The outlined bar shows Google after our standard 6.5 °C/km height adjustment."
        : "Signed bias measures systematic lean; large misses in opposite directions can still average near zero.",
      thTimeOfDay: "Time of day (Oslo)",
      thDays: "Days",
      biasLabels: {
        "Night (00–06)": "Night (00–06)",
        "Morning (06–12)": "Morning (06–12)",
        "Day (12–18)": "Day (12–18)",
        "Evening (18–24)": "Evening (18–24)",
      },
      patternsHeading: "Weather conditions, precipitation phase and terrain",
      patternsSub: "Mean absolute error (MAE) split by observed weather and station elevation.",
      thSituation: "Condition",
      patternLabels: {
        "Below freezing": "Below freezing (< 0 °C)",
        "0 to 15 °C": "Mild (0 to 15 °C)",
        "15 °C and above": "Warm (≥ 15 °C)",
        "Light (< 5 m/s)": "Light wind (< 5 m/s)",
        "Moderate (5–10 m/s)": "Moderate wind (5–10 m/s)",
        "Strong (≥ 10 m/s)": "Strong wind (≥ 10 m/s)",
        "Dry hours": "Dry hours (≤ 0.1 mm)",
        "Wet hours": "Wet hours (> 0.1 mm)",
        "Wet, rain (2 °C and above)": "Wet: rain (≥ 2 °C)",
        "Wet, mixed (0 to 2 °C)": "Wet: sleet/mixed (0 to 2 °C)",
        "Wet, snow (0 °C and below)": "Wet: snow (≤ 0 °C)",
        "Heavy (> 2 mm/h)": "Heavy precip (> 2 mm/h)",
        "Lowland (< 200 m)": "Lowland (< 200 m)",
        "Hills (200–600 m)": "Hills & valleys (200–600 m)",
        "Mountain (≥ 600 m)": "Mountain (≥ 600 m)",
      },
      inversionNote: "Winter note (checked through 29 December 2026): At stations at least 100 m below Google's grid cell, the height adjustment gave no gain on calm nights (< 2 m/s) in December. Over all hours it still cut the error by about 0.5 °C. At Røros, Grønliheia and Karasjok, Google is already too warm and the adjustment makes the error larger.",
      snowGaugeNote: "Precipitation phase is estimated from observed 2 m temperature. In wind, gauges catch less snow than falls, which can make snow-hour forecasts appear too wet.",
      trendHeading: "Daily error over time",
      trendSub: "Daily mean absolute error (dots) and 7-calendar-day rolling average (line, min 3 days). Missing dates remain visible as breaks.",
      yr7d: "Yr (7-day mean)",
      wn7d: name => `${name} (7-day mean)`,
      yrDaily: "Yr (daily)",
      wnDaily: name => `${name} (daily)`,
      showTable: "Show as table",
      showDailyTable: "Show daily values as table",
      thUtcDate: "UTC date",
      thPairedHours: "Paired hours",

      // Practical events (Analyse)
      stationsFilter: "Stations",
      optAllSt: "All stations",
      optLandSt: "Land stations only",
      optOffSt: "Offshore platforms only",
      evDesc: {
        t: ["Does it catch below-freezing hours?", "2 m air temperature below 0 °C. Counts shared station-hours rather than independent frost nights."],
        w: ["Does it catch stronger wind?", "10-minute mean wind of at least 10 m/s at 10 m height (not gusts)."],
        p: ["Does it catch wet hours?", "More than 0.1 mm of precipitation in an hour (including snow water equivalent). Google's median is used for yes/no detection."],
      },
      evSummary: (h, n, d, st, ev, evD) => `${h} ahead · ${n} paired hours across ${d} days at ${st} stations. ${ev} observed event-hours across ${evD} days.`,
      thWhatHappened: "Metric",
      evRowCaught: "Observed events caught (POD)",
      evRowMissed: "Observed events missed",
      evRowFaCount: "False alarms (hours)",
      evRowFar: "Share of forecast events that were false alarms (FAR)",
      evRowMae: "Mean error during observed events",
      hoursWord: "hours",
      evFoot: "A false alarm means the forecast crossed the threshold while the observation did not. Descriptive counts on shared hours, not a winner test.",

      // Steadiness
      steadyHeading: "How steady are forecasts from run to run?",
      steadySub: "How much each service's forecast for the same station and hour changed from one horizon to the next. Smaller changes mean a steadier forecast — not necessarily a more accurate one.",
      steadyVerdict: { yr: "Yr steadier", weathernext: "Google steadier", too_close: "Too close", not_enough_data: "Too few days" },
      flipTitle: "Flip-flops per 100 trajectories:",
      flipNote: (sz, u, n) => `A flip-flop moved at least ${sz} ${u} one way and at least ${sz} ${u} back across three consecutive horizons (${n} trajectories checked).`,
      steadyAxis: u => `Mean absolute revision (${u})`,
      steadyNote: (minRev, u, yrTow, wnTow) =>
        `Revisions of at least ${minRev} ${u} moved the forecast closer to the measurement ${yrTow} of the time for Yr and ${wnTow} for Google (50% is a coin toss). ` +
        "Google revises less because an ensemble mean smooths run-to-run swings, whereas Yr updates short leads with fresh station observations.",
      thStep: "Step (from → to)",
      thYrCloserMove: "Yr moved closer",
      thWnCloserMove: "Google moved closer",

      // Replays
      replaysHeading: "Notable storm and cold-snap replays",
      replaysSub: "What each service predicted from 10 days down to 6 hours before the most extreme measured days each month (≥ 20 mm daily rain, ≥ 15 m/s land mean wind, or ≤ −5 °C; up to 3 per type/month, chosen strictly from measurements).",
      eventLabel: "Event",
      evTypes: { rain: "Rain", wind: "Wind", cold: "Cold" },
      evLabels: { "Heavy rain": "Heavy rain", "Strong wind": "Strong wind", "Cold snap": "Cold snap" },
      replayLead: (label, st, day, obs, u, what, others) =>
        `<b>${label} at ${st}, ${day}</b>: measured <b>${obs} ${u}</b> (${what}).` +
        (others ? ` <span class="muted">Also measured: ${others} ${u}.</span>` : ""),
      replayWhatAt: t => `at ${t} UTC`,
      replayWhatDay: "UTC daily total",
      replayBefore: h => `${h} before`,
      replaySumMed: "Sum of Google hourly medians",
      replayMean: "Google (mean)",
      showReplayTable: "Show replay values as table",
      replayRainFoot: "Each point sums the 24 hourly forecasts for the UTC day, each made that far before its hour. A sum of hourly medians differs from the median of a daily total.",
      replayPointFoot: "Each point shows the forecast for the same peak measured hour, issued that far ahead.",

      // Monthly matrix
      monthlyHeading: "Month by month",
      monthlySub: "Statistical verdicts per UTC calendar month, using the same 4-day block bootstrap and 7-day monthly minimum.",
      monthSoFar: m => `${m} so far`,
      monthSpan: (span, d) => `${span} · ${d} scored days`,
      monthRainMeanNote: line => `Rain scored on Google's ensemble mean: ${line}.`,
      monthAdjNote: line => `Height-adjusted temperature differs at: ${line}.`,

      // Methods & Health
      methodsHeading: "Methodology, fairness and operations",
      healthTitle: "Collection pipeline health",
      healthRuns: (r, exp) => `${r} of ${exp} expected runs in last 48 h`,
      sourceStatus: { ok: "OK", partial: "partial", error: "failed", no_data: "no new data", no_access: "awaiting access", paused: "paused" },
      methodsBullets: [
        ["Same collection, different run ages.", "We collect both forecasts together. Lead time runs from collection to measurement (±3 hours). Run age in the table shows how old the forecasts were when collected."],
        ["4-day circular block bootstrap.", "Nearby stations and consecutive days share synoptic weather systems. Confidence intervals resample 2,000 draws of 4-day contiguous blocks. A winner is called only when the full 95% interval excludes zero (minimum 7 days)."],
        ["The 48 h → 72 h cadence step.", "Up to 48 hours, verification covers all 24 hours of the day. From 72 hours onward, Yr supplies 6-hourly steps (00, 06, 12 and 18 UTC). Hourly precipitation is therefore verified only up to 48 hours."],
        ["What about ECMWF (IFS and AIFS)?", "In a 29-day autumn check (27 Sep – 25 Oct 2026) via Open-Meteo, both ECMWF's physics model IFS and AI model AIFS trailed Yr and WeatherNext at 6–48 hours across the network, with AIFS ahead of IFS. Note that ECMWF runs were 9–10 hours old at capture. A full winter check is scheduled after winter; the midpoint blend here uses Yr + Google only."],
        ["Immutable history and retired stations.", "Finalized day files are written once and never edited. When a station ceases reporting in Frost (such as Wisting and Ormen Lange), active collection stops while its historical scored hours remain in aggregate totals."],
      ],

      // Sources & footer
      sourcesTitle: "Sources, licences and terms",
      sourcesLead: "Scores use forecasts and observations from MET Norway (Yr and Frost, CC BY 4.0) and forecasts from Google (WeatherNext 3). Licence terms require the following verbatim notices:",
      openSource: "Open source on GitHub",
      footerUpdated: "updated automatically about every 2.5 hours",
    },
  };

  function hLabelShort() {
    return TXT[LANG].hShort[S.anH] || `${S.anH} h`;
  }

  const t = (key, ...args) => {
    const val = TXT[LANG][key];
    return typeof val === "function" ? val(...args) : val;
  };

  // ---------------- FORMATTING & HELPERS ----------------

  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const locale = () => (LANG === "nb" ? "nb-NO" : "en-GB");

  const num = (x, d = 2) => (x == null || !Number.isFinite(+x))
    ? "–"
    : new Intl.NumberFormat(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }).format(+x);

  const signedNum = (x, d = 2) => {
    if (x == null || !Number.isFinite(+x)) return "–";
    const abs = num(Math.abs(+x), d);
    if (+x === 0) return abs;
    return (+x > 0 ? "+" : "−") + abs;
  };

  const int = x => (x == null || !Number.isFinite(+x)) ? "–" : new Intl.NumberFormat(locale()).format(Math.round(+x));
  const pct = (x, d = 0) => (x == null || !Number.isFinite(+x))
    ? "–"
    : new Intl.NumberFormat(locale(), { style: "percent", minimumFractionDigits: d, maximumFractionDigits: d }).format(+x);

  function blendGain(s) {
    const { avg_gain: gain, avg_gain_lo: lo, avg_gain_hi: hi } = s;
    if (!Number.isFinite(gain)) return "";
    const format = x => pct(x, x && Math.abs(x) < 0.01 ? 1 : 0);
    const estimate = gain === 0 ? t("gainEven") : t(gain > 0 ? "gainLower" : "gainHigher", format(Math.abs(gain)));
    // Keep both bounds in the same direction as the stated change.
    let range = "";
    if (Number.isFinite(lo) && Number.isFinite(hi)) {
      const [a, b] = gain < 0 ? [-hi, -lo] : [lo, hi];
      range = lo < 0 && hi > 0
        ? `${t("gainHigher", format(-lo))} – ${t("gainLower", format(hi))}`
        : `${format(a)}–${format(b)}`;
    }
    return t("kpiGain", estimate, range, t("avgVerdict")[s.verdict_avg] || t("avgVerdict").not_enough_data);
  }

  const fmtDate = (iso, opts = { day: "numeric", month: "short" }, tz = "Europe/Oslo") =>
    new Intl.DateTimeFormat(locale(), { timeZone: tz, ...opts }).format(new Date(iso));

  const utcDay = (d, opts = { day: "numeric", month: "short" }) =>
    d ? fmtDate(d + "T12:00:00Z", opts, "UTC") : "";

  function relTime(iso) {
    if (!iso) return "";
    const min = (Date.now() - Date.parse(iso)) / 6e4;
    const rtf = new Intl.RelativeTimeFormat(LANG, { numeric: "auto" });
    if (min < 60) return rtf.format(-Math.max(1, Math.round(min)), "minute");
    if (min < 48 * 60) return rtf.format(-Math.round(min / 60), "hour");
    return rtf.format(-Math.round(min / 1440), "day");
  }

  const joinList = items => items.length < 2
    ? items.join("")
    : items.slice(0, -1).join(", ") + ` ${t("and")} ` + items[items.length - 1];

  const stLabel = s => s?.label || s?.name || s?.id || "";
  const stRegion = s => s?.region || (s?.offshore ? "Havet" : "Norge");
  const stKind = s => s?.kind || (s?.offshore ? "offshore" : CITY_IDS.includes(s?.id) ? "city" : "station");

  function findStation(id) {
    return (D.meta?.stations || []).find(s => s.id === id)
      || (D.meta?.retired_stations || []).find(s => s.id === id);
  }

  function silentStations() {
    const m = D.meta;
    if (!m?.last_day || !m?.stations) return new Map();
    const end = Date.parse(m.last_day + "T24:00:00Z");
    return new Map(
      m.stations
        .filter(s => s.last_obs && end - Date.parse(s.last_obs) > NO_OBS_H * 36e5)
        .map(s => [s.id, s.last_obs])
    );
  }

  const periodDates = () => D.meta?.periods?.[S.period] || { start: D.meta?.first_day, end: D.meta?.last_day };
  const viewBlock = name => D.views?.[S.period]?.[name] || {};
  const lbBlock = (v, h, per = S.period) => D.leaderboard?.[v]?.[h]?.[per];

  function pickScore(v, s) {
    if (!s) return {};
    return v === "p"
      ? {
          yr: s.mae_yr, wn: s.mae_wn50, alt: s.mae_wn, biasYr: s.bias_yr, biasWn: s.bias_wn50,
          diff: s.diff_50, lo: s.ci_50_lo, hi: s.ci_50_hi, verdict: s.verdict_50,
          altVerdict: s.verdict, skillYr: s.base?.skill_yr, skillWn: s.base?.skill_wn50,
        }
      : {
          yr: s.mae_yr, wn: s.mae_wn, alt: s.mae_wn50, biasYr: s.bias_yr, biasWn: s.bias_wn,
          diff: s.diff, lo: s.ci_lo, hi: s.ci_hi, verdict: s.verdict,
          altVerdict: s.verdict_h, skillYr: s.base?.skill_yr, skillWn: s.base?.skill_wn,
        };
  }

  function skillText(x) {
    if (x == null || !Number.isFinite(+x)) return "–";
    const p = Math.round(Math.abs(+x) * 100);
    if (p === 0) return t("skillSame");
    return +x > 0 ? t("skillBetter", p) : t("skillWorse", p);
  }

  function verdictChip(vd) {
    const cls = vd === "yr" ? "yr" : vd === "weathernext" ? "wn" : "even";
    const dotCls = vd === "yr" ? "vdot-yr" : vd === "weathernext" ? "vdot-wn" : "vdot-even";
    const label = t("verdictShort")[vd] || t("verdictShort").not_enough_data;
    return `<span class="verdict-chip ${cls}"><span class="vdot ${dotCls}" aria-hidden="true"></span>${esc(label)}</span>`;
  }

  function linkify(text) {
    return esc(text).replace(/https?:\/\/[^\s<]+[^\s<.,)]/g, u => `<a href="${u}" rel="noopener">${u}</a>`);
  }

  function wnNoticeHtml() {
    const lines = D.meta?.wn_value_attribution || [];
    return lines.map(linkify).join("<br>");
  }

  function restoreSelection() {
    const variable = (value, fallback = "t") => ["t", "w", "p"].includes(value) ? value : fallback;
    S.v = variable(initialParams.get("var") || initialParams.get("variable") || initialParams.get("v"));
    S.anH = Number(initialParams.get("h") || initialParams.get("horizon")) || 24;
    normalizeHorizon();

    const stations = D.meta?.stations || [];
    const active = id => stations.some(s => s.id === id);
    const station = initialParams.get("station");
    S.station = active(station) ? station : null;
    const place = initialParams.get("place");
    if (active(place)) S.localStation = place;
    if (S.station) S.localStation = S.station;
    if (!active(S.localStation)) S.localStation = CITY_IDS.find(active) || stations[0]?.id;

    // Overview panels can show different variables from the main analysis.
    S.localVar = variable(initialParams.get("local"), S.v);
    S.calVar = variable(initialParams.get("calendar"));
    S.pracVar = variable(initialParams.get("event"));
    const cell = initialParams.get("cell");
    if (cell && /^[twp]:\d+$/.test(cell)) {
      const [v, h] = cell.split(":");
      if (RIBBON_H.includes(+h) && lbBlock(v, h)?.n) S.cell = cell;
    }
  }

  function syncUrl() {
    if (!D.meta?.variables) return;
    // Explicit defaults override a recipient's saved mode, language and period.
    const p = new URLSearchParams({ view: MODE, var: S.v, h: S.anH, period: S.period, lang: LANG });
    if (S.station) p.set("station", S.station);
    else if (S.localStation) p.set("place", S.localStation);
    if (S.localVar !== S.v) p.set("local", S.localVar);
    if (S.calVar !== "t") p.set("calendar", S.calVar);
    if (S.pracVar !== "t") p.set("event", S.pracVar);
    if (S.cell) p.set("cell", S.cell);
    const next = location.pathname + "?" + (IS_DEMO_URL ? "demo&" : "") + p + location.hash;
    try { history.replaceState(history.state, "", next); } catch {}
  }

  function chooseStation(id) {
    S.station = id || null;
    if (S.station) {
      S.localStation = id;
      store.set("wx-station", id);
    }
    syncUrl();
    if (MODE === "analyse") {
      oversiktDirty = true;
      document.getElementById("station-pick").value = S.station || "";
      renderAnStationPanel();
    } else {
      analyseDirty = true;
      renderOvLocal();
    }
  }

  // ---------------- DATA LOADING ----------------

  async function loadData() {
    const names = ["meta", "leaderboard", "health", "summary", "events", "views"];
    const get = n => fetch(DATA + n + ".json")
      .then(r => (r.ok ? r.json() : r.status === 404 ? {} : Promise.reject(new Error(r.status))))
      .catch(() => { failed.add(n); return {}; });
    const got = await Promise.all(names.map(get));
    names.forEach((n, i) => { D[n] = got[i]; });
  }

  // ---------------- SHARED HEADER, MODE, PERIOD, THEME & LANG ----------------

  function syncStaticText() {
    const root = document.documentElement;
    root.lang = LANG;
    root.dataset.mode = MODE;
    document.title = t("title");

    document.querySelectorAll("[data-i18n]").forEach(el => {
      const val = t(el.dataset.i18n);
      if (typeof val === "string") el.textContent = val;
    });

    document.getElementById("mode-switch").setAttribute("aria-label", t("modeGroup"));
    document.querySelectorAll("#mode-switch button").forEach(b => {
      const active = b.dataset.mode === MODE;
      b.setAttribute("aria-checked", active);
      b.tabIndex = active ? 0 : -1;
    });

    document.getElementById("period-switch").setAttribute("aria-label", t("periodGroup"));
    document.getElementById("an-period-seg").setAttribute("aria-label", t("periodGroup"));
    document.querySelectorAll("[data-period]").forEach(b => {
      b.setAttribute("aria-pressed", b.dataset.period === S.period);
    });

    document.querySelectorAll("#lang-seg button").forEach(b => {
      b.setAttribute("aria-pressed", b.dataset.v === LANG);
    });

    document.getElementById("analyse-bar").setAttribute("aria-label", t("analyseAria"));
    document.getElementById("foot-mode-toggle").textContent = MODE === "oversikt" ? t("goAnalyse") : t("goOversikt");

    document.getElementById("mode-oversikt").hidden = MODE !== "oversikt";
    document.getElementById("mode-analyse").hidden = MODE !== "analyse";
    syncThemeButton();
  }

  function renderHeaderStatus() {
    const el = document.getElementById("status");
    const text = document.getElementById("status-text");
    const m = D.meta || {};
    const h = D.health || {};
    let warn = false;
    let msg = "";

    if (!m.variables) {
      warn = failed.has("meta");
      msg = warn ? t("loadError") : t("noData");
    } else if (!m.days) {
      msg = t("collecting");
    } else if (h.last_run_failed) {
      warn = true;
      msg = t("lastFailed", relTime(h.last_run), h.last_success && relTime(h.last_success));
    } else if (h.last_run && (Date.now() - Date.parse(h.last_run)) / 36e5 > STALE_H) {
      warn = true;
      msg = t("stale", relTime(h.last_run));
    } else if (h.failing?.length) {
      warn = true;
      msg = t("failing", joinList(h.failing.map(k => SOURCE_NAME[k] || k)));
    } else {
      const span = m.first_day && m.last_day ? `${utcDay(m.first_day)} – ${utcDay(m.last_day)}` : "";
      msg = t("updatedLine", relTime(h.last_run || m.generated_at), int(m.stations?.length || 0), int(m.days), span);
    }

    el.classList.toggle("warn", warn);
    text.innerHTML = (warn ? `<span class="warn-label">${esc(t("checkLabel"))}</span> ` : "") + esc(msg);

    const sLine = document.getElementById("stations-line");
    const silent = [...silentStations()];
    if (!m.stations?.length || !m.days || !silent.length) {
      sLine.hidden = true;
      return;
    }
    const all = m.stations.length;
    const names = silent.map(([id, last]) => t("since", stLabel(findStation(id)), fmtDate(last)));
    sLine.hidden = false;
    sLine.textContent = t("stationsSilent", all - silent.length, all, joinList(names));
    sLine.classList.toggle("warn", silent.length / all > SILENT_WARN);
  }

  function renderSharedSources() {
    const attrib = document.getElementById("attrib");
    const lines = D.meta?.attribution || [];
    attrib.innerHTML = lines.map(a => `<p>${linkify(a)}</p>`).join("");
  }

  // ---------------- CHART.JS HELPERS ----------------

  function baseChartOptions(yTitle, dec = 2, unitStr = "") {
    const ink2 = css("--ink-2");
    const grid = css("--grid");
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          position: "top",
          align: "start",
          labels: { color: ink2, boxWidth: 14, boxHeight: 3, usePointStyle: false, font: { family: css("--font-sans"), size: 12.5 } },
        },
        tooltip: {
          callbacks: {
            label: c => ` ${c.dataset.label}: ${num(c.parsed.y, dec)}${unitStr ? " " + unitStr : ""}`,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: ink2, font: { family: css("--font-sans"), size: 12 } },
          grid: { display: false },
          border: { color: css("--line") },
        },
        y: {
          beginAtZero: true,
          ticks: { color: ink2, font: { family: css("--font-sans"), size: 12 }, callback: v => num(v, dec) },
          grid: { color: grid },
          border: { display: false },
          title: { display: !!yTitle, text: yTitle, color: ink2, font: { family: css("--font-sans"), size: 12.5 } },
        },
      },
    };
  }

  function lineDataset(label, data, color, extra = {}) {
    return {
      label, data, borderColor: color, backgroundColor: color,
      borderWidth: 2, pointRadius: 3.5, pointHoverRadius: 5.5,
      spanGaps: false, tension: 0.18, ...extra,
    };
  }

  function mountChart(id, config) {
    if (charts[id]) charts[id].destroy();
    const canvas = document.getElementById(id);
    if (!canvas) return;
    canvas.setAttribute("role", "img");
    charts[id] = new Chart(canvas, config);
  }

  function buildSeg(id, items, get, set) {
    const el = document.getElementById(id);
    if (!el) return;
    const cur = String(get());
    el.innerHTML = items.map(([v, label]) =>
      `<button type="button" data-v="${esc(v)}" aria-pressed="${String(v) === cur}">${esc(label)}</button>`
    ).join("");
    el.onclick = e => {
      const b = e.target.closest("button");
      if (!b || b.dataset.v === String(get())) return;
      set(b.dataset.v);
      const now = String(get());
      [...el.children].forEach(c => c.setAttribute("aria-pressed", c.dataset.v === now));
    };
  }

  // =========================================================================
  // MODE A: OVERSIKT (Everyday Editorial View)
  // =========================================================================

  function periodPhrase() {
    const d = periodDates();
    const spanDays = d.start && d.end
      ? Math.round((Date.parse(d.end + "T00:00:00Z") - Date.parse(d.start + "T00:00:00Z")) / 864e5) + 1
      : 0;
    const days = S.period === "all" ? (D.meta?.days || spanDays) : (lbBlock("t", 24)?.days || spanDays);
    const a = utcDay(d.start);
    const b = utcDay(d.end);
    return S.period === "last30" ? t("scope30", a, b, int(days)) : t("scopeAll", a, b, int(days));
  }

  function renderOvVerdicts() {
    document.getElementById("ov-intro").textContent = t("ovIntro", periodPhrase());
    const sentences = [];
    for (const h of [6, 24]) {
      const score = lbBlock("t", h);
      const verdict = score?.verdict;
      if (!score?.n || !["yr", "weathernext", "too_close"].includes(verdict)) continue;
      const gap = Math.abs(score.diff);
      if (h === 24 && verdict !== "too_close" && !Number.isFinite(gap)) continue;
      const winner = { yr: "Yr", weathernext: "Google" }[verdict];
      sentences.push(t("storyTemp", h, winner, num(gap, gap < 0.01 ? 3 : 2)));
    }
    document.getElementById("ov-story").innerHTML = sentences.length ? `<p>${esc(sentences.join(" "))}</p>` : "";

    const vars = ["t", "w", "p"];
    const cols = RIBBON_H.filter(h => vars.some(v => lbBlock(v, h)?.n));
    const verdictOf = (v, h) => {
      const s = lbBlock(v, h);
      return s?.n ? (pickScore(v, s).verdict || "not_enough_data") : null;
    };

    const clsMap = { yr: "v-yr", weathernext: "v-wn", too_close: "v-even", not_enough_data: "v-even" };
    const dotMap = { yr: "vdot-yr", weathernext: "vdot-wn", too_close: "vdot-even", not_enough_data: "vdot-even" };

    const table = document.getElementById("verdict-table");
    table.innerHTML = `
      <caption class="sr-only">${esc(t("tableCaption"))}</caption>
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">${esc(t("tableCorner"))}</span></th>
          ${cols.map(h => `<th scope="col"><span class="long">${esc(t("hRibbon")[h])}</span><span class="short" aria-hidden="true">${esc(t("hShort")[h])}</span></th>`).join("")}
        </tr>
      </thead>
      <tbody>
        ${vars.map(v => `
          <tr>
            <th scope="row"><span class="long">${esc(v === "p" ? t("rainAmount") : t("vars")[v])}</span><span class="short" aria-hidden="true">${esc(t("varsShort")[v])}</span></th>
            ${cols.map(h => {
              const vd = verdictOf(v, h);
              if (!vd) {
                return `<td class="v-none"><span title="${esc(t("notScored"))}">–</span><span class="sr-only">${esc(t("notScored"))}</span></td>`;
              }
              const key = `${v}:${h}`;
              const word = t("cellWord")[vd];
              const aria = `${v === "p" ? t("rainAmount") : t("vars")[v]}, ${t("hPhrase")[h]}: ${t("verdictSentence")[vd]}`;
              return `<td>
                <button type="button" class="vcell ${clsMap[vd]}" data-cell="${key}" aria-pressed="${S.cell === key}" aria-label="${esc(aria)}">
                  <span class="vdot ${dotMap[vd]}" aria-hidden="true"></span>
                  <span class="vword">${esc(word)}</span>
                </button>
              </td>`;
            }).join("")}
          </tr>
        `).join("")}
      </tbody>`;

    table.onclick = e => {
      const b = e.target.closest(".vcell");
      if (!b) return;
      S.cell = S.cell === b.dataset.cell ? null : b.dataset.cell;
      if (S.cell) {
        const [v, h] = S.cell.split(":");
        S.v = v;
        S.anH = Number(h);
        normalizeHorizon();
        analyseDirty = true;
      }
      syncUrl();
      table.querySelectorAll(".vcell").forEach(c => c.setAttribute("aria-pressed", c.dataset.cell === S.cell));
      renderOvCellDetail();
    };

    document.getElementById("verdict-key").innerHTML = `
      <span><span class="vdot vdot-yr" aria-hidden="true"></span>${esc(t("keyYr"))}</span>
      <span><span class="vdot vdot-wn" aria-hidden="true"></span>${esc(t("keyWn"))}</span>
      <span><span class="vdot vdot-even" aria-hidden="true"></span>${esc(t("keyEven"))}</span>`;

    renderOvCellDetail();
    renderOvGuidance();
  }

  function renderOvCellDetail() {
    const el = document.getElementById("verdict-detail");
    const [v, hStr] = (S.cell || ":").split(":");
    const h = +hStr;
    const s = S.cell && lbBlock(v, h);
    el.hidden = !s?.n;
    if (el.hidden) { el.textContent = ""; return; }

    const p = pickScore(v, s);
    const dec = v === "p" ? 3 : 2;
    let extra = "";
    if (v === "t" && p.biasYr != null && Math.abs(p.biasYr) >= 0.4) {
      extra += t("cellBiasYr", `${num(Math.abs(p.biasYr), 1)} ${UNIT[v]}`, t("biasDir").t[p.biasYr > 0 ? 0 : 1]);
    }
    if (h === 6 && s.age_yr_h != null && s.age_wn_h != null) {
      extra += t("cellAgeNote", num(s.age_yr_h, 1), num(s.age_wn_h, 1));
    }
    const base = t(
      "cellDetail",
      v === "p" ? t("rainAmount") : t("vars")[v],
      t("hPhrase")[h],
      num(p.yr, dec),
      num(p.wn, dec),
      UNIT[v],
      t("verdictSentence")[p.verdict || "not_enough_data"],
      int(s.days),
      extra
    );
    el.textContent = base;
    if (v !== "p") return;
    el.append(" ", t("cellRainNote"));
    if (Number.isFinite(s.mae_zero)) el.append(" ", t("rainZero", num(s.mae_zero, 3)));
    const wet = viewBlock("practical")?.p?.[h]?.all;
    const rates = [wet?.yr?.pod, wet?.wn?.pod, wet?.yr?.far, wet?.wn?.far];
    if (rates.every(Number.isFinite)) {
      const line = document.createElement("p");
      const question = document.createElement("strong");
      question.textContent = t("wetQuestion");
      line.append(question, " ", t("wetAnswer", ...rates.map(rate => pct(rate))));
      el.append(line);
    }
  }

  // Reconstruct approximate land errors from rounded station means, weighting
  // each paired hour equally. Never infer a land verdict from the network test.
  function landSummary() {
    const total = lbBlock("t", 24)?.n;
    let land = 0, offshore = 0, yr = 0, wn = 0;
    for (const [id, row] of Object.entries(viewBlock("stations")?.t?.[24] || {})) {
      const sea = findStation(id)?.offshore;
      if (!row.n) continue;
      if (typeof sea !== "boolean") return "";
      if (sea) offshore += row.n;
      else {
        if (!Number.isFinite(row.yr) || !Number.isFinite(row.wn)) return "";
        land += row.n;
        yr += row.n * row.yr;
        wn += row.n * row.wn;
      }
    }
    if (!land || !offshore || land + offshore !== total) return "";
    return t("guideLandBody", num(yr / land), num(wn / land), pct(offshore / total));
  }

  function renderOvGuidance() {
    const el = document.getElementById("ov-guidance");
    const blendParts = ["t", "w"]
      .map(v => [v, lbBlock(v, 24)])
      .filter(([, s]) => s?.n && s.verdict_avg === "better" && Number.isFinite(s.avg_gain) && s.avg_gain > 0)
      .map(([v, s]) => t("guideBlendPart", pct(s.avg_gain), t("varsLower")[v]));

    const gap = viewBlock("disagreement")?.t?.find(bin => bin.lo > 0 && bin.hi == null);
    const items = [
      [t("guideLandTitle"), landSummary()],
      [t("guideMidTitle"), blendParts.length && t("guideMidBlend", joinList(blendParts))],
      [t("guideDisagreeTitle"), Number.isFinite(gap?.share) && Number.isFinite(gap?.bracket)
        && t("guideDisagreeBody", pct(gap.share), num(gap.lo, 1), pct(gap.bracket))],
    ].filter(([, body]) => body);
    el.hidden = !items.length;
    el.innerHTML = `
      <h3 class="guidance-title">${esc(t("guidanceTitle"))}</h3>
      <ul class="guidance-list">${items.map(([title, body]) =>
        `<li><strong>${esc(title)}</strong>${esc(body)}</li>`).join("")}</ul>`;
  }

  function renderOvHits() {
    document.getElementById("ov-hits-sub").textContent = t("hitsSub", periodPhrase());
    const body = document.getElementById("ov-hits-body");
    const cards = [
      ["t", t("hitTempTitle"), D.meta?.hit_limits?.t ?? 1],
      ["w", t("hitWindTitle"), D.meta?.hit_limits?.w ?? 2],
    ].map(([v, title, lim]) => {
      const s = lbBlock(v, 24);
      if (!s?.n || s.hit_yr == null || s.hit_wn == null) return "";
      const rows = [
        ["Yr", s.hit_yr, "--yr", "dot yr", false],
        ["Google", s.hit_wn, "--wn", "dot wn", false],
        ...(s.hit_avg != null ? [[t("hitBlendLabel"), s.hit_avg, "--blend", "dot blend", true]] : []),
      ];
      return `
        <div class="hit-panel">
          <div class="hit-head">
            <h3>${esc(title)}</h3>
            <span class="hit-limit">${esc(t("hitWithin", num(lim, 0), UNIT[v]))}</span>
          </div>
          <div class="hit-rows">
            ${rows.map(([name, val, token, dotCls, isBlend]) => `
              <div class="hit-row">
                <span class="hit-provider${isBlend ? " is-blend" : ""}"><span class="${dotCls}" aria-hidden="true"></span>${esc(name)}</span>
                <span class="hit-bar-track" aria-hidden="true"><span class="hit-bar-fill" style="width:${Math.round(val * 100)}%;background:var(${token})"></span></span>
                <span class="hit-val">${t("hitOutOf10", Math.round(val * 10), pct(val))}</span>
              </div>
            `).join("")}
          </div>
          <p class="fine-note muted">${esc(t("hitCountFoot", int(s.n), int(s.days)))}</p>
        </div>`;
    }).filter(Boolean);

    body.innerHTML = cards.join("");
    body.hidden = !cards.length;
    renderOvPracticalStrip();
  }

  function renderOvPracticalStrip() {
    const wrap = document.getElementById("ov-practical");
    buildSeg(
      "ov-prac-var",
      [["t", t("pracTabs").t], ["p", t("pracTabs").p], ["w", t("pracTabs").w]],
      () => S.pracVar,
      v => { S.pracVar = v; syncUrl(); renderOvPracticalStrip(); }
    );
    const g = viewBlock("practical")?.[S.pracVar]?.["24"]?.all;
    const body = document.getElementById("ov-prac-body");
    if (!g?.events || g.yr?.pod == null || g.wn?.pod == null) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;

    const dots10 = (rate, cls) => {
      const k = Math.round(rate * 10);
      return `<span class="dots10" aria-hidden="true">${
        Array.from({ length: 10 }, (_, i) => `<span class="dot10 ${i < k ? cls : ""}"></span>`).join("")
      }</span>`;
    };

    const oneIn = far => {
      if (far == null) return "–";
      if (far === 0) return t("never");
      const n = Math.round(1 / far);
      return n <= 1 ? t("almostAlways") : `${t("oneIn", int(n))} (${pct(far)})`;
    };

    body.innerHTML = `
      <div class="prac-rows">
        ${[["yr", "Yr"], ["wn", "Google"]].map(([p, name]) => `
          <div class="prac-row">
            <span class="prac-name">${esc(name)}</span>
            ${dots10(g[p].pod, p)}
            <span class="prac-desc">${esc(t("pracCaught", Math.round(g[p].pod * 10), pct(g[p].pod)))}</span>
          </div>
        `).join("")}
      </div>
      <p class="prac-false">${esc(t("pracFalseLine", oneIn(g.yr.far), oneIn(g.wn.far)))}</p>
      <p class="fine-note muted">${esc(t("pracFoot", int(g.events), int(g.days), int(g.stations), D.meta?.stations?.length || 48))}</p>`;
  }

  function populateOvStationSelect() {
    const sel = document.getElementById("ov-station");
    const stations = D.meta?.stations || [];
    const optLabel = s => {
      const lbl = stLabel(s);
      const k = stKind(s);
      if (k === "city" || k === "station") return lbl;
      const kWord = t("kinds")[k];
      if (!kWord || lbl.toLowerCase().includes(kWord.toLowerCase())) return lbl;
      return `${lbl} · ${kWord}`;
    };
    const opt = s => `<option value="${esc(s.id)}" ${s.id === S.localStation ? "selected" : ""}>${esc(optLabel(s))}</option>`;

    const cities = CITY_IDS.map(id => stations.find(s => s.id === id)).filter(Boolean);
    const groups = [];
    if (cities.length) {
      groups.push(`<optgroup label="${esc(t("citiesGroup"))}">${cities.map(opt).join("")}</optgroup>`);
    }
    for (const reg of REGION_ORDER) {
      const list = stations
        .filter(s => !CITY_IDS.includes(s.id) && stRegion(s) === reg)
        .sort((a, b) => stLabel(a).localeCompare(stLabel(b), "nb"));
      if (list.length) {
        groups.push(`<optgroup label="${esc(t("regions")[reg] || reg)}">${list.map(opt).join("")}</optgroup>`);
      }
    }
    sel.innerHTML = groups.join("");
    sel.onchange = () => {
      document.getElementById("ov-geo-msg").textContent = "";
      chooseStation(sel.value);
    };
  }

  function terrainNoteText(station, v) {
    if (v !== "t" || !station?.flag) return "";
    const f = station.flag;
    const parts = [];
    if (f.dz > 0 && f.expected != null && ADJ_FAILS_IDS.includes(station.id)) {
      parts.push(t("flagDzWarm", int(f.dz), num(Math.abs(f.expected), 1)));
    } else if (f.dz != null && f.expected != null) {
      parts.push(t(
        "flagDz",
        int(Math.abs(f.dz)),
        f.dz >= 0 ? t("higher") : t("lower"),
        num(Math.abs(f.expected), 1),
        f.expected < 0 ? t("colder") : t("warmer")
      ));
    }
    if (f.note) {
      parts.push(t("flagNotes")[f.note] || f.note);
    }
    return parts.join(" ");
  }

  async function renderOvLocal() {
    const req = ++localReq;
    document.getElementById("ov-local-sub").textContent = t("localSub");
    populateOvStationSelect();
    buildSeg(
      "ov-local-var",
      ["t", "w", "p"].map(v => [v, t("vars")[v]]),
      () => S.localVar,
      v => {
        S.localVar = S.v = v;
        normalizeHorizon();
        analyseDirty = true;
        syncUrl();
        renderOvLocal();
      }
    );

    const v = S.localVar;
    const station = findStation(S.localStation);
    let rec = null;
    try {
      rec = await fetch(`${DATA}recent/${S.localStation}.json`).then(r => (r.ok ? r.json() : null));
    } catch {}
    if (req !== localReq) return;

    const summaryEl = document.getElementById("ov-local-summary");
    const frameEl = document.getElementById("ov-local-frame");
    const noticeEl = document.getElementById("ov-local-notice");
    const obs = rec?.[`obs_${v}`];
    const yr = rec?.[`yr_${v}`];
    const wn = rec?.[v === "p" ? "wn_p_p50" : `wn_${v}`];

    if (!rec || !obs?.some(x => x != null)) {
      frameEl.hidden = true;
      summaryEl.innerHTML = `<p>${esc(t("localNone"))}</p>`;
      if (charts["ov-local-chart"]) { charts["ov-local-chart"].destroy(); delete charts["ov-local-chart"]; }
      return;
    }

    frameEl.hidden = false;
    const hasWn = !!wn?.some(x => x != null);
    const traceMae = series => {
      const errs = obs
        .map((o, i) => (o != null && yr?.[i] != null && (!hasWn || wn[i] != null) ? Math.abs(series[i] - o) : null))
        .filter(x => x != null);
      return errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null;
    };

    const dec = v === "p" ? 2 : 1;
    const lines = [`<p>${t("local7dLine", esc(stLabel(station)), num(traceMae(yr), dec), hasWn ? num(traceMae(wn), dec) : null, UNIT[v])}</p>`];

    const stStat = viewBlock("stations")?.[v]?.["24"]?.[S.localStation];
    if (stStat?.yr != null && stStat?.wn != null) {
      const scopeName = S.period === "last30" ? t("period30").toLowerCase() : t("periodAll").toLowerCase();
      const wnh = v === "t" && stStat.wnh != null && stStat.wnh !== stStat.wn ? num(stStat.wnh, dec) : null;
      lines.push(`<p>${esc(t("localPeriodLine", scopeName, num(stStat.yr, dec), num(stStat.wn, dec), wnh, UNIT[v], int(stStat.days)))}</p>`);
    }

    const flagNote = terrainNoteText(station, v);
    if (flagNote) {
      lines.push(`<p class="local-terrain-note">${esc(flagNote)}</p>`);
    }
    summaryEl.innerHTML = lines.join("");

    const datasets = [
      lineDataset(t("measured"), obs, css("--obs"), { pointRadius: 0, borderWidth: 2.6 }),
      lineDataset("Yr", yr, css("--yr"), { pointRadius: 0, borderWidth: 1.9 }),
    ];
    if (hasWn) {
      datasets.push(lineDataset("Google", wn, css("--wn"), { pointRadius: 0, borderWidth: 1.9 }));
      noticeEl.setAttribute("lang", "en");
      noticeEl.innerHTML = wnNoticeHtml();
    } else {
      noticeEl.setAttribute("lang", LANG);
      noticeEl.textContent = t("wnHidden");
    }

    const opts = baseChartOptions(UNIT[v], dec, UNIT[v]);
    opts.scales.y.beginAtZero = v !== "t";
    opts.scales.y.ticks.callback = x => num(x, v === "p" ? 1 : 0);
    const dayTicks = rec.time.map(x =>
      fmtDate(x, { hour: "2-digit", hourCycle: "h23" }) === "00" ? fmtDate(x, { weekday: "short", day: "numeric" }) : ""
    );
    Object.assign(opts.scales.x.ticks, { autoSkip: false, maxRotation: 0, callback: (_, i) => dayTicks[i] || null });
    opts.scales.x.grid = { display: true, color: c => (dayTicks[c.index] ? css("--grid") : "transparent") };

    document.getElementById("ov-local-chart").setAttribute("aria-label", t("chartAria7d", stLabel(station)));
    mountChart("ov-local-chart", {
      type: "line",
      options: opts,
      data: {
        labels: rec.time.map(x => fmtDate(x, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })),
        datasets,
      },
    });
  }

  function wireNearestButton() {
    const btn = document.getElementById("ov-geo");
    const msg = document.getElementById("ov-geo-msg");
    btn.onclick = () => {
      if (!navigator.geolocation) {
        msg.textContent = t("geoUnsupported");
        return;
      }
      msg.textContent = t("geoLocating");
      navigator.geolocation.getCurrentPosition(
        pos => {
          const { latitude, longitude } = pos.coords;
          const rad = Math.PI / 180;
          const distKm = s => {
            const dLat = (s.lat - latitude) * rad;
            const dLon = (s.lon - longitude) * rad;
            const a = Math.sin(dLat / 2) ** 2 + Math.cos(latitude * rad) * Math.cos(s.lat * rad) * Math.sin(dLon / 2) ** 2;
            return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          };
          let best = null;
          let bestKm = Infinity;
          for (const s of D.meta?.stations || []) {
            const km = distKm(s);
            if (km < bestKm) { bestKm = km; best = s; }
          }
          if (best) {
            msg.textContent = t("geoFound", stLabel(best), int(bestKm));
            chooseStation(best.id);
          }
        },
        () => { msg.textContent = t("geoDenied"); },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
      );
    };
  }

  function renderOvCalendar() {
    const v = S.calVar;
    const is30 = S.period === "last30";
    buildSeg(
      "ov-cal-var",
      ["t", "w", "p"].map(k => [k, t("vars")[k]]),
      () => S.calVar,
      val => { S.calVar = val; syncUrl(); renderOvCalendar(); }
    );
    document.getElementById("ov-cal-sub").textContent = t("calendarSub", t("vars")[v], is30);

    const rows = viewBlock("trend")?.[v]?.["24"] || [];
    const byDay = new Map(rows.map(r => [r.day, r]));
    const { start, end } = periodDates();
    const kindOf = r => {
      if (!r || r.yr == null || r.wn == null) return "none";
      const gap = (r.wn - r.yr) / Math.max(r.yr, r.wn, 1e-9);
      return gap >= EQUAL_GAP ? "yr" : gap <= -EQUAL_GAP ? "wn" : "eq";
    };

    const allDays = [];
    const months = new Map();
    const count = { yr: 0, wn: 0, eq: 0 };

    if (start && end) {
      for (let ts = Date.parse(start + "T00:00:00Z"); ts <= Date.parse(end + "T00:00:00Z"); ts += 864e5) {
        const day = new Date(ts).toISOString().slice(0, 10);
        const r = byDay.get(day);
        const k = kindOf(r);
        if (k !== "none") count[k]++;
        const entry = { day, r, k };
        allDays.push(entry);
        if (!months.has(day.slice(0, 7))) months.set(day.slice(0, 7), []);
        months.get(day.slice(0, 7)).push(entry);
      }
    }

    const dec = v === "p" ? 3 : 2;
    const labels = { yr: t("calYr"), wn: t("calWn"), eq: t("calEq"), none: t("calNone") };
    const dayTip = x => x.k !== "none"
      ? t("calDayTip", utcDay(x.day), num(x.r.yr, dec), num(x.r.wn, dec), UNIT[v])
      : `${utcDay(x.day)}: ${labels.none}`;
    const square = x => {
      const tip = dayTip(x);
      return `<span role="listitem" class="cal-day c-${x.k}" data-day="${x.day}" title="${esc(tip)}" aria-label="${esc(`${tip} (${labels[x.k]})`)}"></span>`;
    };

    const calEl = document.getElementById("calendar");
    if (is30) {
      calEl.innerHTML = `<div class="cal-strip-30" role="list" aria-label="${esc(t("period30"))}">${allDays.map(square).join("")}</div>`;
    } else {
      calEl.innerHTML = [...months].map(([ym, list]) => {
        const shortM = utcDay(ym + "-15", { month: "short" });
        const fullM = utcDay(ym + "-15", { month: "long", year: "numeric" });
        const pad = +list[0].day.slice(8) - 1;
        return `
          <div class="cal-row">
            <span class="cal-month" aria-hidden="true">${esc(shortM)}</span>
            <div class="cal-days" role="list" aria-label="${esc(t("calendarAria", fullM))}">
              ${'<span class="cal-pad"></span>'.repeat(pad)}${list.map(square).join("")}
            </div>
          </div>`;
      }).join("");
    }

    renderWeekPicker(allDays, dayTip, labels);
    document.getElementById("calendar-key").innerHTML = ["yr", "wn", "eq", "none"]
      .map(k => `<span><span class="cal-day c-${k}" aria-hidden="true"></span>${esc(labels[k])}</span>`)
      .join("");

    let summary = t("calCount", int(count.yr), int(count.wn), int(count.eq));
    const s24 = lbBlock(v, 24);
    const verdict = s24?.n ? pickScore(v, s24).verdict : null;
    const rawLeader = count.yr > count.wn ? "yr" : count.wn > count.yr ? "weathernext" : null;
    const who = k => (k === "yr" ? "Yr" : "Google");
    if (rawLeader && verdict === "too_close") summary += t("calCloseCall", who(rawLeader));
    else if (rawLeader && (verdict === "yr" || verdict === "weathernext") && verdict !== rawLeader) {
      summary += t("calDiverge", who(rawLeader), who(verdict));
    }
    document.getElementById("calendar-count").textContent = summary;
    document.getElementById("calendar-note").textContent = t("calNote");
  }

  // Seven-day pages count back from the latest scored date, in UTC.
  function renderWeekPicker(days, dayTip, labels) {
    const picker = document.getElementById("week-picker");
    picker.hidden = !days.length;
    if (!days.length) return;
    const calendar = document.getElementById("calendar");
    const prev = document.getElementById("week-prev");
    const next = document.getElementById("week-next");
    const strip = document.getElementById("week-days");
    const select = (index, focus = false) => {
      const selected = days[index];
      S.calDay = selected.day;
      const end = days.length - Math.floor((days.length - 1 - index) / 7) * 7;
      const start = Math.max(0, end - 7);
      const week = days.slice(start, end);
      prev.disabled = start === 0;
      next.disabled = end === days.length;
      prev.onclick = () => select(Math.max(0, index - 7));
      next.onclick = () => select(Math.min(days.length - 1, index + 7));
      document.getElementById("week-range").textContent = `${utcDay(week[0].day)} – ${utcDay(week.at(-1).day)}`;
      strip.innerHTML = week.map((x, i) => `
        <button type="button" data-index="${start + i}" aria-pressed="${x === selected}"
                aria-label="${esc(dayTip(x))} (${esc(labels[x.k])})">
          <span class="cal-day c-${x.k}"></span>${Number(x.day.slice(-2))}
        </button>`).join("");
      calendar.querySelector(".selected")?.classList.remove("selected");
      calendar.querySelector(`[data-day="${selected.day}"]`)?.classList.add("selected");
      document.getElementById("day-caption").textContent = selected.k === "none" ? dayTip(selected)
        : `${t("dayError")} · ${dayTip(selected)} · ${labels[selected.k]}`;
      if (focus) strip.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    };
    strip.onclick = e => {
      const button = e.target.closest("button");
      if (button) select(+button.dataset.index, true);
    };
    calendar.onclick = e => {
      const index = days.findIndex(x => x.day === e.target.dataset.day);
      if (index >= 0) select(index);
    };
    const initial = days.findIndex(x => x.day === S.calDay);
    select(initial < 0 ? days.length - 1 : initial);
  }

  function renderOvFair() {
    const s6 = lbBlock("t", 6);
    const bullets = t("fairBullets", num(s6?.age_yr_h, 1), num(s6?.age_wn_h, 1));
    if (s6?.age_yr_h == null || s6?.age_wn_h == null) bullets.splice(1, 1);
    document.getElementById("fair-list").innerHTML = bullets
      .map(([lead, body]) => `<li><b>${esc(lead)}</b> ${esc(body)}</li>`)
      .join("");
    document.getElementById("chance-note").textContent = t("chanceNote");
  }

  function renderOversikt() {
    const ok = !!D.meta?.variables && !!D.meta?.days;
    document.querySelectorAll("#mode-oversikt > .ed-section").forEach(sec => { sec.hidden = !ok; });
    if (!ok) return;
    renderOvVerdicts();
    renderOvHits();
    renderOvLocal();
    renderOvCalendar();
    renderOvFair();
    oversiktDirty = false;
  }

  // =========================================================================
  // MODE B: ANALYSE (Technical / Weather Nerd Verification View)
  // =========================================================================

  const isRain = () => S.v === "p";
  const varUnit = () => UNIT[S.v];
  const varDec = () => (isRain() ? 3 : 2);
  const availHorizons = () => (isRain() ? D.meta?.precip_horizons : D.meta?.horizons) || [24];
  const wnDisplayName = () => (isRain() ? "Google (median)" : "Google");

  function normalizeHorizon() {
    const hs = availHorizons();
    if (!hs.includes(S.anH)) S.anH = hs.includes(24) ? 24 : (hs[0] || 24);
    if (isRain()) S.hCohort = "all";
  }

  function syncAnalyseControls() {
    buildSeg(
      "var-seg",
      ["t", "w", "p"].map(k => [k, t("varsAnalyse")[k]]),
      () => S.v,
      v => {
        S.v = v;
        renderAnalyse();
      }
    );

    const hSel = document.getElementById("an-h");
    const hs = availHorizons();
    hSel.innerHTML = hs.map(h => `<option value="${h}" ${h === S.anH ? "selected" : ""}>${esc(t("hLabel")[h])}</option>`).join("");
    hSel.onchange = () => { S.anH = +hSel.value; renderAnalyse(); };

    const d = periodDates();
    const s = lbBlock(S.v, S.anH);
    document.getElementById("an-scope").textContent = d.start
      ? t("anScopeText", d.start, d.end, int(s?.days || D.meta?.days || 0), int(s?.n || 0), isRain())
      : "";
  }

  function renderAnScoreboard() {
    const h = S.anH;
    const s = lbBlock(S.v, h);
    document.getElementById("an-score-h").textContent = t("anScoreHeading", t("varsAnalyse")[S.v].toLowerCase(), t("hLabel")[h]);
    document.getElementById("an-score-sub").textContent = t("anScoreSub");

    const kpi = document.getElementById("kpi-strip");
    if (!s?.n) {
      kpi.innerHTML = `<div class="kpi-cell" style="grid-column:1/-1"><p class="empty">${esc(t("noData"))}</p></div>`;
    } else {
      const p = pickScore(S.v, s);
      const dec = varDec();
      const u = varUnit();
      const lim = D.meta?.hit_limits?.[S.v];

      const yrCell = `
        <div class="kpi-cell">
          <p class="kpi-label"><span class="dot yr" aria-hidden="true"></span>${esc(t("kpiYr"))}</p>
          <div class="kpi-value">${num(p.yr, dec)} <small>${esc(t("kpiAvgErr", u))}</small></div>
          <p class="kpi-meta">${esc(t("kpiBias", `${signedNum(p.biasYr, dec)} ${u}`))}</p>
          ${lim != null && s.hit_yr != null ? `<p class="kpi-meta">${esc(t("kpiHit", num(lim, 0), u, pct(s.hit_yr, 1)))}</p>` : ""}
          ${p.skillYr != null ? `<p class="kpi-meta">${esc(t("kpiSkill", skillText(p.skillYr)))}</p>` : ""}
          ${s.age_yr_h != null ? `<p class="kpi-meta muted">${esc(t("kpiAge", num(s.age_yr_h, 1)))}</p>` : ""}
        </div>`;

      const wnCell = `
        <div class="kpi-cell">
          <p class="kpi-label"><span class="dot wn" aria-hidden="true"></span>${esc(t("kpiWn", isRain()))}</p>
          <div class="kpi-value">${num(p.wn, dec)} <small>${esc(t("kpiAvgErr", u))}</small></div>
          <p class="kpi-meta">${esc(t("kpiBias", `${signedNum(p.biasWn, dec)} ${u}`))}</p>
          ${S.v === "t" && s.mae_wnh != null ? `<p class="kpi-meta">${esc(t("kpiAdj", num(s.mae_wnh, dec), u))}</p>` : ""}
          ${isRain() && p.alt != null ? `<p class="kpi-meta">${esc(t("kpiMeanAlt", num(p.alt, dec), u))}</p>` : ""}
          ${lim != null && s.hit_wn != null ? `<p class="kpi-meta">${esc(t("kpiHit", num(lim, 0), u, pct(s.hit_wn, 1)))}</p>` : ""}
          ${s.age_wn_h != null ? `<p class="kpi-meta muted">${esc(t("kpiAge", num(s.age_wn_h, 1)))}</p>` : ""}
        </div>`;

      let thirdCell = "";
      if (!isRain() && s.mae_avg != null) {
        thirdCell = `
          <div class="kpi-cell">
            <p class="kpi-label"><span class="dot blend" aria-hidden="true"></span>${esc(t("kpiBlend"))}</p>
            <div class="kpi-value">${num(s.mae_avg, dec)} <small>${esc(t("kpiAvgErr", u))}</small></div>
            <p class="kpi-meta">${esc(blendGain(s))}</p>
            ${lim != null && s.hit_avg != null ? `<p class="kpi-meta">${esc(t("kpiHit", num(lim, 0), u, pct(s.hit_avg, 1)))}</p>` : ""}
          </div>`;
      } else {
        thirdCell = `
          <div class="kpi-cell">
            <p class="kpi-label"><span class="vdot vdot-even" aria-hidden="true"></span>${esc(t("kpiZeroRain"))}</p>
            <div class="kpi-value">${num(s.mae_zero, dec)} <small>${esc(t("kpiAvgErr", u))}</small></div>
            <p class="kpi-meta">${esc(t("kpiZeroDesc"))}</p>
          </div>`;
      }

      const ciLine = p.lo != null
        ? t("kpiCi", signedNum(p.lo, dec), signedNum(p.hi, dec), u)
        : t("kpiNeedDays", D.meta?.min_days_for_verdict || 7);

      const fourthCell = `
        <div class="kpi-cell">
          <p class="kpi-label">${esc(t("kpiVerdict"))}</p>
          <div class="kpi-value">${signedNum(p.diff, dec)} <small>${esc(u)}</small></div>
          <p class="kpi-meta">${verdictChip(p.verdict)}</p>
          <p class="kpi-meta">${esc(ciLine)}</p>
          <p class="kpi-meta muted">${esc(t("kpiCohort", int(s.n), int(s.days)))}</p>
        </div>`;

      kpi.innerHTML = yrCell + wnCell + thirdCell + fourthCell;
    }

    renderAnHorizonTable();
  }

  function renderAnHorizonTable() {
    const b = D.leaderboard?.[S.v] || {};
    const hs = availHorizons().filter(h => b[h]?.[S.period]?.n);
    const el = document.getElementById("horizon-table");
    if (!hs.length) { el.innerHTML = ""; return; }

    const rain = isRain();
    const dec = varDec();
    const u = varUnit();
    const hasAdj = S.v === "t" && hs.some(h => b[h][S.period].mae_wnh != null);
    const lim = D.meta?.hit_limits?.[S.v];
    const hasHit = lim != null && hs.some(h => b[h][S.period].hit_yr != null);
    const hasAge = hs.some(h => b[h][S.period].age_yr_h != null);

    el.innerHTML = `
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>${esc(t("thAhead"))}</th>
              <th>${esc(t("thVerdict"))}</th>
              <th>Yr</th>
              <th>${esc(wnDisplayName())}</th>
              <th>${esc(rain ? t("thAltMean") : t("thAltMedian"))}</th>
              ${hasAdj ? `<th>${esc(t("thHeightAdj"))}</th>` : ""}
              <th>${esc(rain ? t("thZeroRain") : t("thBlend"))}</th>
              <th>${esc(t("thDiff"))}</th>
              <th>${esc(t("thCi"))}</th>
              ${hasHit ? `<th>${esc(t("thHit", num(lim, 0), u))}</th>` : ""}
              ${hasAge ? `<th>${esc(t("thAge"))}</th>` : ""}
              <th>${esc(t("thPersist"))}</th>
            </tr>
          </thead>
          <tbody>
            ${hs.map(h => {
              const s = b[h][S.period];
              const p = pickScore(S.v, s);
              const ci = p.lo == null ? "–" : `${signedNum(p.lo, dec)} … ${signedNum(p.hi, dec)}`;
              const refCol = rain ? num(s.mae_zero, dec) : num(s.mae_avg, dec);
              const hitCol = hasHit ? `${pct(s.hit_yr)} / ${pct(s.hit_wn)}` : "";
              const hu = t("hourUnit");
              const ageCol = hasAge ? `${num(s.age_yr_h, 1)} ${hu} / ${num(s.age_wn_h, 1)} ${hu}` : "";
              const persistCol = `${skillText(p.skillYr)} / ${skillText(p.skillWn)}`;
              return `<tr${h === S.anH ? ' style="background:var(--surface-tint)"' : ""}>
                <td><b>${esc(t("hShort")[h])}</b></td>
                <td>${verdictChip(p.verdict)}</td>
                <td>${num(p.yr, dec)}</td>
                <td>${num(p.wn, dec)}</td>
                <td>${num(p.alt, dec)}</td>
                ${hasAdj ? `<td>${num(s.mae_wnh, dec)}</td>` : ""}
                <td>${refCol}</td>
                <td>${signedNum(p.diff, dec)}</td>
                <td>${esc(ci)}</td>
                ${hasHit ? `<td>${esc(hitCol)}</td>` : ""}
                ${hasAge ? `<td>${esc(ageCol)}</td>` : ""}
                <td>${esc(persistCol)}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
      <p class="fine-note muted">${esc(t("horizonTableFoot", u, rain, hasAdj))}</p>`;
  }

  // Horizon chart plugins: zero backdrop, 95% bootstrap whiskers, and 48h->72h cadence marker
  const diffBackdropPlugin = {
    id: "diffBackdrop",
    beforeDatasetsDraw(c) {
      const { ctx, chartArea: a, scales: { y } } = c;
      if (!y) return;
      const z = y.getPixelForValue(0);
      ctx.save();
      ctx.fillStyle = css("--yr") + "10";
      ctx.fillRect(a.left, a.top, a.width, Math.max(0, z - a.top));
      ctx.fillStyle = css("--wn") + "10";
      ctx.fillRect(a.left, z, a.width, Math.max(0, a.bottom - z));
      ctx.font = `600 12px ${css("--font-sans")}`;
      const drawTag = (txt, color, yy, base) => {
        ctx.textBaseline = base;
        ctx.fillStyle = color;
        ctx.fillText("●", a.left + 8, yy);
        ctx.fillStyle = css("--ink-2");
        ctx.fillText(txt, a.left + 22, yy);
      };
      drawTag(c.options.plugins._yrTag || "Yr", css("--yr"), a.top + 8, "top");
      drawTag(c.options.plugins._wnTag || "Google", css("--wn"), a.bottom - 8, "bottom");
      ctx.restore();
    },
  };

  const whiskersPlugin = {
    id: "whiskers",
    afterDatasetsDraw(c) {
      const { ctx, scales: { x, y } } = c;
      c.data.datasets.forEach((ds, j) => {
        if (!c.isDatasetVisible(j)) return;
        ds.data.forEach(p => {
          if (!p || p.lo == null || p.hi == null) return;
          const px = x.getPixelForValue(p.x);
          const lo = y.getPixelForValue(p.lo);
          const hi = y.getPixelForValue(p.hi);
          ctx.save();
          ctx.strokeStyle = ds.secondary ? css("--ink-3") : (p.v === "yr" ? css("--yr") : p.v === "weathernext" ? css("--wn") : css("--even"));
          ctx.lineWidth = ds.secondary ? 1.2 : 2;
          if (ds.secondary) ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(px, lo);
          ctx.lineTo(px, hi);
          ctx.moveTo(px - 4.5, lo);
          ctx.lineTo(px + 4.5, lo);
          ctx.moveTo(px - 4.5, hi);
          ctx.lineTo(px + 4.5, hi);
          ctx.stroke();
          ctx.restore();
        });
      });
    },
  };

  const cadenceMarkerPlugin = {
    id: "cadenceMarker",
    afterDatasetsDraw(c) {
      const idx = c.options.plugins._cadenceSplitIdx;
      if (idx == null || idx < 0) return;
      const { ctx, chartArea: a, scales: { x } } = c;
      const px = x.getPixelForValue(idx);
      if (px <= a.left || px >= a.right) return;
      ctx.save();
      ctx.strokeStyle = css("--line-strong");
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(px, a.top);
      ctx.lineTo(px, a.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = css("--ink-3");
      ctx.font = `500 11.5px ${css("--font-sans")}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(c.options.plugins._cadenceLabel || "", px + 6, a.top + 6);
      ctx.restore();
    },
  };

  function renderAnHorizons() {
    const sec = document.getElementById("horizons");
    const b = D.leaderboard?.[S.v] || {};
    const allH = availHorizons().filter(h => b[h]?.[S.period]?.n);
    sec.hidden = !allH.length;
    if (!allH.length) return;

    buildSeg(
      "horizon-view",
      [["diff", t("hViewDiff")], ["mae", t("hViewMae")]],
      () => S.hView,
      val => {
        S.hView = val;
        if (val === "diff" && S.hCohort === "age") S.hCohort = "all";
        renderAnHorizons();
      }
    );

    const cohortEl = document.getElementById("horizon-cohort");
    const hasSyn = !isRain() && Object.keys(viewBlock("synoptic")?.[S.v] || {}).length > 0;
    const hasAge = !isRain() && (viewBlock("by_age")?.[S.v] || []).length > 0;
    if (isRain() || (!hasSyn && !hasAge)) {
      cohortEl.hidden = true;
      S.hCohort = "all";
    } else {
      cohortEl.hidden = false;
      const items = [["all", t("hCohAll")]];
      if ((S.hCohort === "age" && !hasAge) || (S.hCohort === "synoptic" && !hasSyn)) S.hCohort = "all";
      if (hasSyn) items.push(["synoptic", t("hCohSyn")]);
      if (hasAge) items.push(["age", t("hCohAge")]);
      buildSeg("horizon-cohort", items, () => S.hCohort, val => {
        S.hCohort = val;
        if (val === "age") S.hView = "mae";
        renderAnHorizons();
      });
    }

    const minD = D.meta?.min_days_for_verdict || 7;
    const H = allH.filter(h => b[h][S.period].days >= minD);
    const short = allH.filter(h => !H.includes(h));
    const shortMsg = short.length
      ? t("horizonShortHidden", short.map(h => `${t("hShort")[h]} (${b[h][S.period].days} d)`).join(", "), minD)
      : "";

    const idx48 = H.indexOf(48);
    const idx72 = H.indexOf(72);
    const cadenceIdx = S.hCohort === "all" && idx48 >= 0 && idx72 === idx48 + 1 ? idx48 + 0.5 : null;

    const counts = document.getElementById("age-counts");
    counts.hidden = S.hCohort !== "age";
    if (S.hCohort === "age") {
      document.getElementById("horizon-sub").textContent = t("horizonSubAge");
      document.getElementById("horizon-note").textContent = t("horizonNoteAge", int(MIN_AGE_POINTS));
      document.getElementById("horizon-legend").innerHTML = "";
      const rows = viewBlock("by_age")?.[S.v] || [];
      const labels = rows.map(r => `${r.age_h} ${t("hourUnit")}`);
      counts.innerHTML = `<table>
        <caption>${esc(t("ageCounts"))}</caption>
        <thead><tr><th>${esc(t("thAge"))}</th><th>Yr</th><th>Google</th></tr></thead>
        <tbody>${rows.map((r, i) => `<tr><th scope="row">${esc(labels[i])}</th><td>${int(r.n_yr ?? 0)}</td><td>${int(r.n_wn ?? 0)}</td></tr>`).join("")}</tbody>
      </table>`;
      const series = (key, count) => rows.map(r => r[count] >= MIN_AGE_POINTS ? r[key] ?? null : null);
      const ds = [
        lineDataset("Yr", series("yr", "n_yr"), css("--yr")),
        lineDataset("Google", series("wn", "n_wn"), css("--wn")),
      ];
      if (S.v === "t" && rows.some(r => r.wnh != null)) {
        ds.push(lineDataset(t("seriesAdj"), series("wnh", "n_wn"), css("--ink-3"), {
          borderWidth: 1.4, pointRadius: 2.8, borderDash: [3, 3], pointStyle: "triangle", backgroundColor: css("--surface"),
        }));
      }
      const opts = baseChartOptions(t("yAxisMae", varUnit()), varDec(), varUnit());
      opts.plugins.tooltip.callbacks.afterBody = points => {
        const row = rows[points[0]?.dataIndex];
        return row ? `Yr: ${int(row.n_yr ?? 0)} · Google: ${int(row.n_wn ?? 0)}` : "";
      };
      opts.scales.x.title = { display: true, text: t("xAxisAge"), color: css("--ink-2"), font: { family: css("--font-sans"), size: 12.5 } };
      mountChart("horizon-chart", { type: "line", options: opts, data: { labels, datasets: ds } });
      return;
    }

    if (S.hView === "diff") {
      const useSyn = S.hCohort === "synoptic";
      document.getElementById("horizon-sub").textContent = useSyn ? t("horizonSubSyn") : t("horizonSubDiff");
      document.getElementById("horizon-note").textContent = (isRain() ? "" : t("horizonNoteStd")) + shortMsg;

      const synMap = viewBlock("synoptic")?.[S.v] || {};
      const series = isRain()
        ? [
            { label: t("seriesMed"), get: h => [b[h][S.period].diff_50, b[h][S.period].ci_50_lo, b[h][S.period].ci_50_hi, b[h][S.period].verdict_50], shape: "circle" },
            { label: t("seriesMean"), get: h => [b[h][S.period].diff, b[h][S.period].ci_lo, b[h][S.period].ci_hi, b[h][S.period].verdict], shape: "rect" },
          ]
        : useSyn
          ? [
              { label: `${t("seriesPub")} (00/06/12/18 UTC)`, get: h => [synMap[h]?.diff ?? null, null, null, b[h][S.period].verdict], shape: "circle" },
              ...(S.v === "t" ? [{
                label: t("seriesAdj"),
                get: h => [synMap[h]?.mae_wnh != null && synMap[h]?.mae_yr != null ? synMap[h].mae_wnh - synMap[h].mae_yr : null, null, null, b[h][S.period].verdict_h],
                shape: "triangle",
              }] : []),
            ]
          : [
              { label: t("seriesPub"), get: h => [b[h][S.period].diff, b[h][S.period].ci_lo, b[h][S.period].ci_hi, b[h][S.period].verdict], shape: "circle" },
              ...(S.v === "t" ? [{
                label: t("seriesAdj"),
                get: h => [b[h][S.period].diff_h, b[h][S.period].ci_h_lo, b[h][S.period].ci_h_hi, b[h][S.period].verdict_h],
                shape: "triangle",
              }] : []),
            ];

      const k = series.length;
      const step = 0.22;
      const datasets = series.map((ser, j) => {
        const data = H.map((h, i) => {
          const [y, lo, hi, v] = ser.get(h);
          return y == null ? null : { x: i + (j - (k - 1) / 2) * step, y, lo, hi, v, h };
        }).filter(Boolean);
        const secondary = ser.shape === "triangle";
        const colors = data.map(p => secondary ? css("--ink-3") : (p.v === "yr" ? css("--yr") : p.v === "weathernext" ? css("--wn") : css("--even")));
        return {
          label: ser.label,
          data,
          showLine: useSyn && !secondary,
          borderColor: css("--ink-3"),
          borderWidth: secondary ? 1.2 : 2,
          pointStyle: ser.shape,
          pointRadius: secondary ? 4.5 : 6.5,
          pointHoverRadius: 8,
          secondary,
          pointBorderColor: colors,
          pointBackgroundColor: j === 0 ? colors : css("--surface"),
        };
      });

      const shapeMark = (shape, hollow) => shape === "triangle"
        ? `<span class="shape${hollow ? " hollow" : ""}">▲</span>`
        : `<span class="mark ${shape}${hollow ? " hollow" : ""}"></span>`;

      document.getElementById("horizon-legend").innerHTML =
        series.map((x, j) => `<span>${shapeMark(x.shape, j > 0)}${esc(x.label)}</span>`).join("") +
        `<span><span class="dot yr"></span>${esc(t("keyYr"))}</span>` +
        `<span><span class="dot wn"></span>${esc(t("keyWn"))}</span>` +
        `<span><span class="vdot vdot-even"></span>${esc(t("keyEven"))}</span>`;

      const vals = datasets.flatMap(d => d.data.flatMap(p => [p.y, p.lo, p.hi])).filter(x => x != null).map(Math.abs);
      const raw = Math.max(isRain() ? 0.02 : 0.08, ...vals) * 1.15;
      const tick = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2].find(s => s >= raw / 3) || 5;
      const m = Math.ceil(raw / tick) * tick;

      const dec = varDec();
      const opts = baseChartOptions(t("yAxisDiff", varUnit()), dec, varUnit());
      opts.plugins.legend.display = false;
      opts.plugins._yrTag = t("yrCloserTag");
      opts.plugins._wnTag = t("wnCloserTag");
      opts.plugins._cadenceSplitIdx = cadenceIdx;
      opts.plugins._cadenceLabel = t("horizonCadenceTag");
      opts.interaction = { mode: "nearest", axis: "x", intersect: false };
      opts.plugins.tooltip.callbacks = {
        title: items => `${t("hLabel")[items[0].raw.h]}`,
        label: c => {
          const p = c.raw;
          const lines = [` ${c.dataset.label}: ${signedNum(p.y, dec)} ${varUnit()}`];
          if (p.lo != null) lines.push(` 95%: ${signedNum(p.lo, dec)} … ${signedNum(p.hi, dec)} · ${t("verdictShort")[p.v] || ""}`);
          return lines;
        },
      };
      opts.scales.x = {
        type: "linear",
        min: -0.5,
        max: H.length - 0.5,
        grid: { display: false },
        border: { color: css("--line") },
        afterBuildTicks: sc => { sc.ticks = H.map((_, i) => ({ value: i })); },
        ticks: { color: css("--ink-2"), autoSkip: false, callback: v => t("hShort")[H[v]] ?? "" },
      };
      Object.assign(opts.scales.y, { beginAtZero: false, min: -m, max: m });
      opts.scales.y.ticks = { color: css("--ink-2"), stepSize: tick, callback: v => signedNum(v, tick < 0.05 ? 3 : tick < 0.5 ? 2 : 1) };
      opts.scales.y.grid = { color: c => (c.tick.value === 0 ? css("--ink-3") : css("--grid")), lineWidth: c => (c.tick.value === 0 ? 1.4 : 1) };

      mountChart("horizon-chart", {
        type: "scatter",
        options: opts,
        data: { datasets },
        plugins: [diffBackdropPlugin, whiskersPlugin, cadenceMarkerPlugin],
      });
    } else {
      const useSyn = S.hCohort === "synoptic";
      const synMap = viewBlock("synoptic")?.[S.v] || {};
      document.getElementById("horizon-sub").textContent = useSyn ? t("horizonSubSyn") : t("horizonSubMae");
      document.getElementById("horizon-note").textContent = (isRain() ? "" : t("horizonNoteStd")) + shortMsg;
      document.getElementById("horizon-legend").innerHTML = "";

      const getVal = (h, k) => useSyn ? (synMap[h]?.[k] ?? null) : (b[h][S.period][k] ?? null);
      const ds = [
        lineDataset("Yr", H.map(h => getVal(h, "mae_yr")), css("--yr")),
        lineDataset(isRain() ? t("seriesMed") : "Google", H.map(h => getVal(h, isRain() ? "mae_wn50" : "mae_wn")), css("--wn")),
      ];
      if (isRain()) {
        ds.push(lineDataset(t("seriesMean"), H.map(h => b[h][S.period].mae_wn ?? null), css("--wn"), {
          borderDash: [5, 4], pointStyle: "rectRot", backgroundColor: css("--surface"),
        }));
        if (H.some(h => b[h][S.period].mae_zero != null)) {
          ds.push(lineDataset(t("seriesZero"), H.map(h => b[h][S.period].mae_zero ?? null), css("--ink-3"), {
            borderWidth: 1.4, borderDash: [2, 3], pointRadius: 2.5,
          }));
        }
      } else {
        if (!useSyn && H.some(h => b[h][S.period].mae_avg != null)) {
          ds.push(lineDataset(t("seriesBlend"), H.map(h => b[h][S.period].mae_avg ?? null), css("--blend"), {
            borderWidth: 1.8, borderDash: [4, 3], pointRadius: 3,
          }));
        }
        if (S.v === "t" && H.some(h => getVal(h, "mae_wnh") != null)) {
          ds.push(lineDataset(t("seriesAdj"), H.map(h => getVal(h, "mae_wnh")), css("--ink-3"), {
            borderWidth: 1.3, pointRadius: 2.8, borderDash: [2, 3], pointStyle: "triangle", backgroundColor: css("--surface"),
          }));
        }
      }

      const opts = baseChartOptions(t("yAxisMae", varUnit()), varDec(), varUnit());
      opts.plugins._cadenceSplitIdx = cadenceIdx;
      opts.plugins._cadenceLabel = t("horizonCadenceTag");
      mountChart("horizon-chart", {
        type: "line",
        options: opts,
        data: { labels: H.map(h => t("hShort")[h]), datasets: ds },
        plugins: [cadenceMarkerPlugin],
      });
    }
  }

  // ---------------- ANALYSE: STATIONS MAP & RANKED DUMBBELL PLOT ----------------

  function resizeMapMarkers() {
    if (!map) return;
    const size = Math.max(8, Math.min(12, 8 + map.getZoom() - 5));
    map.getContainer().style.setProperty("--station-dot-size", `${size}px`);
    for (const m of markers) {
      if (m instanceof L.CircleMarker) m.setRadius(size / 2 + 3);
    }
  }

  function wnStationErr(r) {
    if (!r) return null;
    if (S.v === "t" && S.stAdj === "adj" && r.wnh != null) return r.wnh;
    return r.wn;
  }

  function renderAnStations() {
    document.getElementById("an-st-sub").textContent = t("stationsSub", t("hLabel")[S.anH]);

    buildSeg(
      "st-group-seg",
      [["all", t("grpAll")], ["land", t("grpLand")], ["offshore", t("grpOff")]],
      () => S.stGroup,
      val => { S.stGroup = val; renderAnStations(); }
    );

    const adjEl = document.getElementById("st-adj-seg");
    adjEl.hidden = S.v !== "t";
    if (S.v !== "t") S.stAdj = "pub";
    else {
      buildSeg(
        "st-adj-seg",
        [["pub", t("adjPub")], ["adj", t("adjHeight")]],
        () => S.stAdj,
        val => { S.stAdj = val; renderAnStations(); }
      );
    }

    const allStations = D.meta?.stations || [];
    const filteredStations = allStations.filter(s =>
      S.stGroup === "all" ? true : S.stGroup === "offshore" ? !!s.offshore : !s.offshore
    );

    const picker = document.getElementById("station-pick");
    picker.innerHTML = `<option value="">${esc(t("allStationsOpt"))}</option>` +
      [...allStations]
        .sort((a, b) => stLabel(a).localeCompare(stLabel(b), "nb"))
        .map(s => `<option value="${esc(s.id)}">${esc(stLabel(s))}</option>`)
        .join("");
    picker.value = S.station || "";
    picker.onchange = () => chooseStation(picker.value);

    document.getElementById("map-key").innerHTML = `
      <span><i class="map-marker map-marker-yr" aria-hidden="true"></i> ${esc(t("mapKeyYr"))}</span>
      <span><i class="map-marker map-marker-wn" aria-hidden="true"></i> ${esc(t("mapKeyWn"))}</span>
      <span><i class="map-marker map-marker-equal" aria-hidden="true"></i> ${esc(t("mapKeyEq"))}</span>
      <span><i class="map-marker map-marker-missing" aria-hidden="true"></i> ${esc(t("mapKeyMiss"))}</span>`;
    document.getElementById("map-note").textContent = t("mapNote");
    document.getElementById("map").setAttribute("aria-label", t("mapAria"));

    const fitMapToNorway = () => {
      if (!map || !allStations.length) return;
      const box = map.getContainer();
      if (!box || box.clientWidth < 40 || box.clientHeight < 40) return;
      map.invalidateSize({ animate: false });
      map.fitBounds(allStations.map(s => [s.lat, s.lon]), {
        paddingTopLeft: [16, 16],
        paddingBottomRight: [16, (map.attributionControl.getContainer()?.offsetHeight || 20) + 12],
        animate: false,
      });
      mapFitted = true;
    };

    if (!map && allStations.length) {
      map = L.map("map", { scrollWheelZoom: true, touchZoom: true, zoomSnap: 0.25 }).setView([64.5, 13], 4);
      map.on("zoomend", resizeMapMarkers);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 10,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      fitMapToNorway();
    } else if (map && (!mapFitted || map.getZoom() < 3)) {
      fitMapToNorway();
    }
    requestAnimationFrame(() => {
      if (map && (!mapFitted || map.getZoom() < 3)) fitMapToNorway();
    });

    if (map) {
      markers.forEach(m => m.remove());
      markers = [];
      const stStats = viewBlock("stations")?.[S.v]?.[S.anH] || {};
      const silent = silentStations();
      const dec = varDec();

      for (const s of filteredStations) {
        const r = stStats[s.id];
        const wnVal = wnStationErr(r);
        const quiet = silent.get(s.id);
        let kind = "missing";
        let tip = `<b>${esc(stLabel(s))}</b><br>${esc(t("mapKeyMiss"))}`;

        if (r && r.yr != null && wnVal != null) {
          const d = wnVal - r.yr;
          kind = d > 0 ? "yr" : d < 0 ? "wn" : "equal";
          tip = `<b>${esc(stLabel(s))}</b><br>Yr ${num(r.yr, dec)} · Google ${num(wnVal, dec)} ${varUnit()}<br>${int(r.n)} ${esc(t("hourUnit"))} · ${int(r.days)} d`;
        }
        if (quiet) {
          tip += `<br>${esc(t("since", "–", fmtDate(quiet)))}`;
          markers.push(L.circleMarker([s.lat, s.lon], {
            radius: 7, weight: 1, color: css("--ink-3"), fill: false, interactive: false,
          }).addTo(map));
        }
        const choose = () => chooseStation(s.id);
        const m = L.marker([s.lat, s.lon], {
          title: stLabel(s),
          alt: stLabel(s),
          icon: L.divIcon({
            className: "map-marker-target",
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            html: `<span class="map-marker map-marker-${kind}" aria-hidden="true"></span>`,
          }),
        }).bindTooltip(tip).on("click", choose).addTo(map);

        const icon = m.getElement();
        if (icon) {
          const meaning = { yr: t("mapKeyYr"), wn: t("mapKeyWn"), equal: t("mapKeyEq"), missing: t("mapKeyMiss") }[kind];
          icon.setAttribute("aria-label", t("mapSelectAria", stLabel(s), meaning));
          icon.addEventListener("keydown", e => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.stopPropagation();
            choose();
          });
        }
        markers.push(m);
      }
      resizeMapMarkers();
    }

    renderAnMapPattern();
    renderAnStationPanel();
  }

  function renderAnMapPattern() {
    const stStats = viewBlock("stations")?.[S.v]?.[S.anH] || {};
    const minD = D.meta?.min_days_for_verdict || 7;
    const eligible = (D.meta?.stations || []).filter(s =>
      typeof s.offshore === "boolean" &&
      Number.isFinite(stStats[s.id]?.yr) &&
      Number.isFinite(wnStationErr(stStats[s.id])) &&
      stStats[s.id].days >= minD
    );

    const parts = [[true, t("offWord")], [false, t("landWord")]].map(([isOff, label]) => {
      const list = eligible.filter(s => s.offshore === isOff).map(s => stStats[s.id]);
      if (!list.length) return "";
      const yr = list.filter(r => r.yr < wnStationErr(r)).length;
      const wn = list.filter(r => wnStationErr(r) < r.yr).length;
      const eq = list.length - yr - wn;
      if (isOff && (yr === list.length || wn === list.length)) {
        return t("patternOffSweep", wn === list.length ? "Google" : "Yr", int(list.length));
      }
      return t("patternSplit", label, int(yr), int(wn), eq ? int(eq) : 0, int(list.length));
    }).filter(Boolean);

    const el = document.getElementById("map-pattern");
    el.hidden = !parts.length;
    el.textContent = parts.length ? parts.join(" ") + t("patternTail", t("hShort")[S.anH], int(minD)) : "";
  }

  function renderDumbbellPanel(el) {
    const stStats = viewBlock("stations")?.[S.v]?.[S.anH] || {};
    const minD = D.meta?.min_days_for_verdict || 7;
    const dec = S.v === "p" ? 2 : 2;
    const rows = (D.meta?.stations || [])
      .filter(s => S.stGroup === "all" ? true : S.stGroup === "offshore" ? !!s.offshore : !s.offshore)
      .map(s => {
        const r = stStats[s.id];
        const wnVal = wnStationErr(r);
        return r && r.yr != null && wnVal != null && (r.days || 0) >= minD
          ? { s, yr: r.yr, wn: wnVal, diff: Math.abs(wnVal - r.yr) }
          : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.diff - a.diff);

    if (!rows.length) {
      el.innerHTML = `<p class="empty">${esc(t("noData"))}</p>`;
      return;
    }

    const maxVal = Math.max(...rows.flatMap(r => [r.yr, r.wn]), 0.01) * 1.06;
    const shown = S.showAllDb ? rows : rows.slice(0, DUMBBELL_TOP);
    const pos = x => Math.max(3, Math.min(97, (x / maxVal) * 100));

    const retired = D.meta?.retired_stations || [];
    const retiredHtml = retired.length
      ? `<p class="retired-note">${esc(t("retiredNote", joinList(retired.map(s => t("retiredItem", stLabel(s), s.last_obs ? fmtDate(s.last_obs) : "–")))))}</p>`
      : "";

    el.innerHTML = `
      <div class="dumbbell-head">
        <h3>${esc(t("dbTitle"))}</h3>
        <span class="fine-note muted" style="margin:0"><span class="dot yr"></span> Yr · <span class="dot wn"></span> Google (${esc(varUnit())})</span>
      </div>
      <p class="fine-note muted" style="margin:0 0 10px">${esc(t("dbLegend"))}</p>
      <div class="dumbbell-list">
        ${shown.map(({ s, yr, wn }) => {
          const pYr = pos(yr);
          const pWn = pos(wn);
          const left = Math.min(pYr, pWn);
          const width = Math.max(1, Math.abs(pWn - pYr));
          const leader = yr < wn ? "yr" : wn < yr ? "wn" : "";
          const dzTag = S.v === "t" && S.stAdj === "pub" && s.flag?.dz
            ? `<span class="db-tag" title="Δh">${s.flag.dz > 0 ? "+" : ""}${int(s.flag.dz)}m</span>`
            : s.offshore ? `<span class="db-tag">${esc(LANG === "nb" ? "hav" : "sea")}</span>` : "";
          return `
            <button type="button" class="db-row" data-id="${esc(s.id)}">
              <span class="db-name">${esc(stLabel(s))}${dzTag}</span>
              <span class="db-track" aria-hidden="true">
                <span class="db-axis"></span>
                <span class="db-seg ${leader}" style="left:${left}%;width:${width}%"></span>
                <span class="db-pt yr" style="left:${pYr}%"></span>
                <span class="db-pt wn" style="left:${pWn}%"></span>
              </span>
              <span class="db-vals">${num(yr, dec)} / ${num(wn, dec)}</span>
            </button>`;
        }).join("")}
      </div>
      <div class="db-more-wrap">
        ${rows.length > DUMBBELL_TOP ? `<button type="button" class="btn-subtle" id="db-toggle">${esc(S.showAllDb ? t("dbShowTop", DUMBBELL_TOP) : t("dbShowAll", rows.length))}</button>` : ""}
      </div>
      ${retiredHtml}`;

    el.onclick = e => {
      const row = e.target.closest(".db-row");
      if (row) {
        chooseStation(row.dataset.id);
        return;
      }
      if (e.target.closest("#db-toggle")) {
        S.showAllDb = !S.showAllDb;
        renderDumbbellPanel(el);
      }
    };
  }

  async function renderAnStationPanel() {
    const req = ++stationReq;
    const el = document.getElementById("station-panel");
    const station = (D.meta?.stations || []).find(s => s.id === S.station);
    if (!station) {
      if (charts["station-chart"]) { charts["station-chart"].destroy(); delete charts["station-chart"]; }
      renderDumbbellPanel(el);
      return;
    }

    const st = viewBlock("stations")?.[S.v]?.[S.anH]?.[station.id];
    let rec = null;
    try {
      rec = await fetch(`${DATA}recent/${station.id}.json`).then(r => (r.ok ? r.json() : null));
    } catch {}
    if (req !== stationReq) return;

    const dec = varDec();
    const u = varUnit();
    const wnh = S.v === "t" && st?.wnh != null && st.wnh !== st.wn ? num(st.wnh, dec) : null;
    const flagNote = terrainNoteText(station, S.v);
    const quiet = silentStations().get(station.id);

    const metaBits = [
      station.elev != null ? t("elevText", int(station.elev)) : null,
      t("regions")[stRegion(station)] || station.county,
      t("kinds")[stKind(station)],
    ].filter(Boolean);

    el.innerHTML = `
      <button type="button" class="back-btn" id="st-back">${esc(t("backToList"))}</button>
      <h3>${esc(stLabel(station))}</h3>
      <p class="fine-note muted" style="margin:0 0 8px">${esc(metaBits.join(" · "))}</p>
      <p style="margin:0 0 8px;font-size:14px">${t("stErrorLine", esc(t("hLabel")[S.anH]), num(st?.yr, dec), num(st?.wn, dec), wnh, esc(u))}</p>
      ${wnh ? `<p class="fine-note muted" style="margin:0 0 8px">${esc(t("stAdjExplain"))}</p>` : ""}
      ${flagNote ? `<div class="note-callout station-caveat">${esc(flagNote)}</div>` : ""}
      ${quiet ? `<div class="note-callout">${esc(t("stSilentNote", fmtDate(quiet), D.meta?.last_day || ""))}</div>` : ""}
      <p class="fine-note muted" style="margin:8px 0 6px">${esc(t("st7dCaption"))}</p>
      <div class="chart" id="st-chart-box"><canvas id="station-chart"></canvas></div>
      <footer class="figure-credit" id="st-chart-notice"></footer>
      <details class="table-drawer" id="st-table-drawer">
        <summary>${esc(t("showHourlyTable"))}</summary>
        <div id="station-table"></div>
      </details>`;

    el.querySelector("#st-back").onclick = () => chooseStation(null);

    if (!rec || !rec[`obs_${S.v}`]?.some(x => x != null)) {
      el.querySelector("#st-chart-box").hidden = true;
      el.querySelector("#st-table-drawer").hidden = true;
      return;
    }

    const wnVals = rec[isRain() ? "wn_p_p50" : `wn_${S.v}`];
    const hasWn = !!wnVals?.some(x => x != null);
    const ds = [
      lineDataset(t("measured"), rec[`obs_${S.v}`], css("--obs"), { pointRadius: 0, borderWidth: 2.2 }),
      lineDataset("Yr", rec[`yr_${S.v}`], css("--yr"), { pointRadius: 0, borderWidth: 1.8 }),
    ];
    const noticeEl = el.querySelector("#st-chart-notice");
    if (hasWn) {
      ds.push(lineDataset(wnDisplayName(), wnVals, css("--wn"), { pointRadius: 0, borderWidth: 1.8 }));
      noticeEl.setAttribute("lang", "en");
      noticeEl.innerHTML = wnNoticeHtml();
    } else {
      noticeEl.setAttribute("lang", LANG);
      noticeEl.textContent = t("wnHidden");
    }

    const opts = baseChartOptions(u, S.v === "p" ? 2 : 1, u);
    opts.scales.y.beginAtZero = S.v !== "t";
    opts.scales.x.ticks.maxTicksLimit = 7;
    mountChart("station-chart", {
      type: "line",
      options: opts,
      data: { labels: rec.time.map(x => x.slice(5, 10) + " " + x.slice(11, 13) + "h"), datasets: ds },
    });

    document.getElementById("station-table").innerHTML = `
      <div class="table-scroll">
        <table>
          <thead><tr><th>${esc(t("thTimeUtc"))}</th><th>${esc(t("measured"))} (${esc(u)})</th><th>Yr</th>${hasWn ? `<th>${esc(wnDisplayName())}</th>` : ""}</tr></thead>
          <tbody>
            ${rec.time.map((ts, i) => `
              <tr>
                <td>${esc(ts.slice(0, 16).replace("T", " "))}</td>
                <td>${num(rec[`obs_${S.v}`]?.[i], S.v === "p" ? 2 : 1)}</td>
                <td>${num(rec[`yr_${S.v}`]?.[i], S.v === "p" ? 2 : 1)}</td>
                ${hasWn ? `<td>${num(wnVals[i], S.v === "p" ? 2 : 1)}</td>` : ""}
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  // ---------------- ANALYSE: DIAGNOSTICS (DISAGREEMENT, CALIBRATION, RAIN) ----------------

  function renderAnDiagnostics() {
    const disBox = document.getElementById("disagreement-box");
    const calBox = document.getElementById("calibration-box");
    const u = varUnit();
    const dec = varDec();

    if (isRain()) {
      const rain = viewBlock("rain")?.[S.anH];
      const s = lbBlock("p", S.anH);
      const rows = [["yr", "Yr", "yr"], ["wn50", t("seriesMed"), "wn"], ["wn", t("seriesMean"), "wn"]];
      disBox.innerHTML = !rain ? `<p class="empty">${esc(t("noData"))}</p>` : `
        <h3>${esc(t("disRainTitle"))}</h3>
        <p class="fine-note muted" style="margin:0 0 10px">${esc(t("disRainSub", int(rain.wet_hours), int(rain.dry_hours)))}</p>
        <div class="table-scroll">
          <table>
            <thead><tr><th>${esc(t("thService"))}</th><th>${esc(t("thPod"))}</th><th>${esc(t("thFar"))}</th><th>${esc(t("thCsi"))}</th><th>${esc(t("thWetMae"))}</th></tr></thead>
            <tbody>
              ${rows.filter(([k]) => rain[k]).map(([k, name, dot]) => `
                <tr>
                  <td><span class="dot ${dot}"></span> ${esc(name)}</td>
                  <td>${pct(rain[k].pod)}</td>
                  <td>${pct(rain[k].far)}</td>
                  <td>${num(rain[k].csi, 3)}</td>
                  <td>${num(rain[k].wet_mae, 2)} mm</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
        <p class="fine-note muted">${esc(t("rainCsiFoot", `${num(s?.mae_zero, 3)} mm`))}</p>`;
      calBox.innerHTML = "";
      calBox.hidden = true;
      document.querySelector("#an-diagnostics .two-col").style.gridTemplateColumns = "1fr";
      return;
    }

    document.querySelector("#an-diagnostics .two-col").style.gridTemplateColumns = "";
    calBox.hidden = false;

    const dis = viewBlock("disagreement")?.[S.v] || [];
    disBox.innerHTML = !dis.length ? `<p class="empty">${esc(t("noData"))}</p>` : `
      <h3>${esc(t("disTitle"))}</h3>
      <p class="fine-note muted" style="margin:0 0 10px">${esc(t("disSub", u))}</p>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>${esc(t("thGap", u))}</th>
              <th>${esc(t("thShare"))}</th>
              <th>Yr</th>
              <th>Google</th>
              <th>${esc(t("thBlend"))}</th>
              <th>${esc(t("thBracket"))}</th>
            </tr>
          </thead>
          <tbody>
            ${dis.map(b => `
              <tr>
                <td><b>${esc(b.label.replace(".", LANG === "nb" ? "," : "."))}</b></td>
                <td>${pct(b.share)}</td>
                <td>${num(b.mae_yr, 2)}</td>
                <td>${num(b.mae_wn, 2)}</td>
                <td><b>${num(b.mae_avg, 2)}</b></td>
                <td>${pct(b.bracket)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;

    const cal = viewBlock("calibration")?.[S.v]?.[S.anH];
    calBox.innerHTML = !(cal && (cal.yr || cal.wn)) ? `<p class="empty">${esc(t("noData"))}</p>` : `
      <h3>${esc(t("calTitle"))}</h3>
      <p class="fine-note muted" style="margin:0 0 10px">${esc(t("calSub"))}</p>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>${esc(t("thService"))}</th>
              <th>${esc(t("thInside80"))}</th>
              <th>${esc(t("thWinkler"))}</th>
              <th>${esc(t("thWidth"))}</th>
              <th>${esc(t("thForecasts"))}</th>
            </tr>
          </thead>
          <tbody>
            ${[["yr", "Yr"], ["wn", "Google"]].filter(([p]) => cal[p]).map(([p, name]) => `
              <tr>
                <td><span class="dot ${p}"></span> ${esc(name)}</td>
                <td><b>${pct(cal[p].inside, 1)}</b></td>
                <td>${num(cal.q?.[p]?.interval_score ?? cal.q?.[p]?.pinball, dec)}</td>
                <td>${cal.q?.[p]?.width == null ? "–" : `${num(cal.q[p].width, 1)} ${u}`}</td>
                <td>${int(cal[p].n)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
      <p class="fine-note muted">${esc(S.v === "w" ? t("calWindFoot") : t("calTempFoot", int(cal.q?.n || 0)))}</p>`;
  }

  // ---------------- ANALYSE: BIAS, PATTERNS & TREND ----------------

  function biasPhrase(x) {
    if (x == null || !Number.isFinite(+x)) return "–";
    if (Math.abs(+x) < 0.005) return t("biasAboutRight");
    return `${num(Math.abs(+x), varDec())} ${varUnit()} ${t("biasDir")[S.v][+x > 0 ? 0 : 1]}`;
  }

  function renderAnRegimes() {
    document.getElementById("an-reg-sub").textContent = t("regimesSub", t("hLabel")[S.anH]);
    const u = varUnit();
    const dec = varDec();

    // 1. Diurnal Bias
    const blocks = (viewBlock("bias")?.[S.v]?.[S.anH] || []).filter(b => b.n);
    const wnKey = isRain() ? "bias_wn50" : "bias_wn";
    const hasAdj = S.v === "t" && blocks.some(b => b.bias_wnh != null);
    const [posWord, negWord] = t("biasDir")[S.v];
    document.getElementById("bias-sub").textContent = t("biasSub", posWord, negWord);

    const sH = lbBlock(S.v, S.anH);
    document.getElementById("bias-lead").innerHTML = sH?.n
      ? t("biasAllHours", esc(t("hShort")[S.anH]), esc(biasPhrase(sH.bias_yr)), esc(biasPhrase(pickScore(S.v, sH).biasWn)),
          hasAdj && sH.bias_wnh != null ? esc(biasPhrase(sH.bias_wnh)) : "")
      : "";

    if (blocks.length) {
      const raw = Math.max(isRain() ? 0.01 : 0.06, ...blocks.flatMap(b => [b.bias_yr, b[wnKey], hasAdj ? b.bias_wnh : 0].map(x => Math.abs(x || 0)))) * 1.15;
      const tick = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2].find(s => s >= raw / 2) || 5;
      const lim = Math.ceil(raw / tick) * tick;
      const opts = baseChartOptions(`${u}`, dec, u);
      opts.indexAxis = "y";
      opts.interaction = { mode: "index", axis: "y", intersect: false };
      opts.scales = {
        x: {
          beginAtZero: false,
          min: -lim,
          max: lim,
          ticks: { color: css("--ink-2"), stepSize: tick, callback: v => signedNum(v, tick < 0.01 ? 3 : tick < 0.1 ? 2 : 1) },
          grid: { color: c => (c.tick.value === 0 ? css("--ink-3") : css("--grid")) },
          border: { display: false },
        },
        y: {
          ticks: { color: css("--ink-2"), autoSkip: false },
          grid: { display: false },
          border: { color: css("--line") },
        },
      };
      const barDs = (label, key, color, extra = {}) => ({
        label,
        data: blocks.map(b => b[key]),
        backgroundColor: color,
        borderColor: color,
        borderRadius: 2,
        barPercentage: 0.82,
        categoryPercentage: 0.72,
        ...extra,
      });
      mountChart("bias-chart", {
        type: "bar",
        options: opts,
        data: {
          labels: blocks.map(b => t("biasLabels")[b.label] || b.label),
          datasets: [
            barDs("Yr", "bias_yr", css("--yr")),
            barDs(wnDisplayName(), wnKey, css("--wn")),
            ...(hasAdj ? [barDs(t("seriesAdj"), "bias_wnh", "transparent", { borderColor: css("--wn"), borderWidth: 1.8 })] : []),
          ],
        },
      });
    }

    document.getElementById("bias-note").textContent = t("biasNote", hasAdj);
    document.getElementById("bias-table").innerHTML = !blocks.length ? "" : `
      <div class="table-scroll">
        <table>
          <thead><tr><th>${esc(t("thTimeOfDay"))}</th><th>Yr</th><th>${esc(wnDisplayName())}</th>${hasAdj ? `<th>${esc(t("thHeightAdj"))}</th>` : ""}<th>${esc(t("thForecasts"))}</th><th>${esc(t("thDays"))}</th></tr></thead>
          <tbody>
            ${blocks.map(b => `
              <tr>
                <td>${esc(t("biasLabels")[b.label] || b.label)}</td>
                <td>${signedNum(b.bias_yr, dec)}</td>
                <td>${signedNum(b[wnKey], dec)}</td>
                ${hasAdj ? `<td>${signedNum(b.bias_wnh, dec)}</td>` : ""}
                <td>${int(b.n)}</td>
                <td>${int(b.days)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;

    // 2. Weather & Terrain Regimes
    document.getElementById("patterns-sub").textContent = t("patternsSub");
    const patRows = viewBlock("patterns")?.[S.v]?.[S.anH] || [];
    const maxPat = Math.max(...patRows.flatMap(r => [r.mae_yr || 0, r.mae_wn || 0]), 0.01);
    const bar = (x, token) => x == null ? "" :
      `<span class="inline-bar" style="width:${Math.max(2, Math.round((56 * x) / maxPat))}px;background:var(${token})"></span>`;

    const extraFoot = S.v === "t" ? t("inversionNote") : isRain() ? t("snowGaugeNote") : "";
    document.getElementById("patterns").innerHTML = !patRows.length ? `<p class="empty">${esc(t("noData"))}</p>` : `
      <div class="table-scroll">
        <table>
          <thead><tr><th>${esc(t("thSituation"))}</th><th>${esc(t("thForecasts"))}</th><th>Yr</th><th>${esc(wnDisplayName())}</th><th>${esc(t("thDiff"))}</th></tr></thead>
          <tbody>
            ${patRows.map(r => `
              <tr>
                <td>${esc(t("patternLabels")[r.label] || r.label)}</td>
                <td>${int(r.n)}</td>
                <td>${num(r.mae_yr, dec)}${bar(r.mae_yr, "--yr")}</td>
                <td>${num(r.mae_wn, dec)}${bar(r.mae_wn, "--wn")}</td>
                <td>${signedNum(r.diff, dec)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
      ${extraFoot ? `<p class="fine-note muted">${esc(extraFoot)}</p>` : ""}`;

    // 3. Daily Trend
    renderAnTrend();
  }

  function rollingMean(arr, k = 7) {
    return arr.map((v, i) => {
      if (v == null) return null;
      const win = arr.slice(Math.max(0, i - k + 1), i + 1).filter(x => x != null);
      return win.length >= Math.min(k, 3) ? win.reduce((a, b) => a + b, 0) / win.length : null;
    });
  }

  function renderAnTrend() {
    const trendEl = document.getElementById("trend");
    const rows = viewBlock("trend")?.[S.v]?.[S.anH] || [];
    trendEl.hidden = !rows.length;
    if (!rows.length) return;

    const byDay = new Map(rows.map(r => [r.day, r]));
    const { start, end } = periodDates();
    const series = [];
    if (start && end) {
      for (let ts = Date.parse(start + "T00:00:00Z"); ts <= Date.parse(end + "T00:00:00Z"); ts += 864e5) {
        const day = new Date(ts).toISOString().slice(0, 10);
        series.push(byDay.get(day) || { day, n: 0, yr: null, wn: null });
      }
    }
    const yr = series.map(r => r.yr);
    const wn = series.map(r => r.wn);
    const wnName = wnDisplayName();
    const dec = varDec();

    mountChart("trend-chart", {
      type: "line",
      options: baseChartOptions(t("yAxisMae", varUnit()), dec, varUnit()),
      data: {
        labels: series.map(r => r.day.slice(5)),
        datasets: [
          lineDataset(t("yr7d"), rollingMean(yr), css("--yr"), { pointRadius: 0 }),
          lineDataset(t("wn7d", wnName), rollingMean(wn), css("--wn"), { pointRadius: 0 }),
          lineDataset(t("yrDaily"), yr, css("--yr") + "55", { borderWidth: 0, pointRadius: 2.8, showLine: false }),
          lineDataset(t("wnDaily", wnName), wn, css("--wn") + "55", { borderWidth: 0, pointRadius: 2.8, showLine: false }),
        ],
      },
    });

    document.getElementById("trend-table").innerHTML = `
      <div class="table-scroll">
        <table>
          <thead><tr><th>${esc(t("thUtcDate"))}</th><th>${esc(t("thPairedHours"))}</th><th>Yr</th><th>${esc(wnName)}</th></tr></thead>
          <tbody>
            ${series.map(r => `<tr><td>${esc(r.day)}</td><td>${int(r.n)}</td><td>${num(r.yr, dec)}</td><td>${num(r.wn, dec)}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  // ---------------- ANALYSE: THRESHOLD EVENTS, STEADINESS & REPLAYS ----------------

  function renderAnPractical() {
    const sec = document.getElementById("practical");
    const regSel = document.getElementById("event-region");
    regSel.innerHTML = [
      ["all", t("optAllSt")],
      ["land", t("optLandSt")],
      ["offshore", t("optOffSt")],
    ].map(([v, l]) => `<option value="${v}" ${v === S.eventRegion ? "selected" : ""}>${esc(l)}</option>`).join("");
    regSel.onchange = () => { S.eventRegion = regSel.value; renderAnPractical(); };

    const [heading, desc] = t("evDesc")[S.v];
    document.getElementById("practical-heading").textContent = heading;
    document.getElementById("practical-sub").textContent = desc;

    const allGroups = viewBlock("practical")?.[S.v] || {};
    const anyData = Object.values(allGroups).some(gr => Object.values(gr).some(g => g.n));
    sec.hidden = !anyData;
    if (!anyData) return;

    const g = allGroups[S.anH]?.[S.eventRegion];
    const body = document.getElementById("practical-body");
    if (!g?.n) {
      body.innerHTML = `<p class="empty">${esc(t("noData"))}</p>`;
      return;
    }

    const bar = (x, token) => x == null ? "" :
      `<span class="rate-bar" aria-hidden="true"><span style="width:${Math.round(x * 100)}%;background:var(--${token})"></span></span>`;

    const cols = [["yr", "Yr", "yr"], ["wn", wnDisplayName(), "wn"]];
    if (g.wnh) cols.push(["wnh", t("thHeightAdj"), "ink-3"]);

    const rows = [
      [t("evRowCaught"), (p, tok) => `<b>${pct(p.pod)}</b> <span class="event-count">(${int(p.hits)})</span>${bar(p.pod, tok)}`],
      [t("evRowMissed"), p => `${int(p.misses)} ${esc(t("hoursWord"))}`],
      [t("evRowFaCount"), p => `${int(p.false_alarms)} ${esc(t("hoursWord"))}`],
      [t("evRowFar"), (p, tok) => `<b>${pct(p.far)}</b>${bar(p.far, tok)}`],
      [t("evRowMae"), p => `${num(p.event_mae, varDec())} ${esc(varUnit())}`],
    ];

    body.innerHTML = `
      <p class="fine-note muted" style="margin:0 0 10px">${esc(t("evSummary", t("hLabel")[S.anH], int(g.n), int(g.days), int(g.stations), int(g.events), int(g.event_days)))}</p>
      <div class="table-scroll">
        <table class="event-table">
          <thead><tr><th>${esc(t("thWhatHappened"))}</th>${cols.map(([, title]) => `<th>${esc(title)}</th>`).join("")}</tr></thead>
          <tbody>
            ${rows.map(([label, fn]) => `<tr><td>${esc(label)}</td>${cols.map(([k, , tok]) => `<td>${fn(g[k], tok)}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
      <p class="fine-note muted">${esc(t("evFoot"))}</p>`;
  }

  function renderAnSteadiness() {
    const sec = document.getElementById("steady");
    const st = viewBlock("steadiness")?.[S.v];
    const all = (st?.steps || []).filter(s => s.n);
    sec.hidden = !all.length;
    if (!all.length) return;

    const minD = D.meta?.min_days_for_verdict || 7;
    const steps = all.filter(s => s.days >= minD);
    const wnName = wnDisplayName();
    const u = varUnit();
    const dec = varDec();

    const f = st.flip || {};
    document.getElementById("steady-flip").innerHTML = f.n ? `
      <span><b>${esc(t("flipTitle"))}</b></span>
      <span><span class="dot yr"></span>Yr <b>${num(f.yr, 1)}</b></span>
      <span><span class="dot wn"></span>${esc(wnName)} <b>${num(f.wn, 1)}</b></span>
      <span class="muted">${esc(t("flipNote", num(f.size, 1), u, int(f.n)))}</span>` : "";

    const stepShort = s => `${t("hShort")[s.from]} → ${t("hShort")[s.to]}`;
    const opts = baseChartOptions(t("steadyAxis", u), dec, u);
    opts.indexAxis = "y";
    opts.interaction = { mode: "index", axis: "y", intersect: false };
    opts.scales = {
      x: opts.scales.y,
      y: {
        ...opts.scales.x,
        ticks: {
          color: css("--ink-2"),
          autoSkip: false,
          callback: (_, i) => `${stepShort(steps[i])} (${t("steadyVerdict")[steps[i].steadier] || ""})`,
        },
      },
    };

    const barDs = (label, key, color) => ({
      label,
      data: steps.map(s => s[key].rev),
      backgroundColor: color,
      borderRadius: 2,
      barPercentage: 0.8,
      categoryPercentage: 0.72,
    });

    mountChart("steady-chart", {
      type: "bar",
      options: opts,
      data: { labels: steps.map(stepShort), datasets: [barDs("Yr", "yr", css("--yr")), barDs(wnName, "wn", css("--wn"))] },
    });

    const pctRange = xs => {
      const vals = xs.filter(x => x != null);
      if (!vals.length) return "–";
      const lo = Math.round(Math.min(...vals) * 100);
      const hi = Math.round(Math.max(...vals) * 100);
      return lo === hi ? `${lo} %` : `${lo}–${hi} %`;
    };
    const minRev = { t: 0.2, w: 0.5, p: 0.1 }[S.v];
    document.getElementById("steady-note").textContent = t(
      "steadyNote",
      num(minRev, 1),
      u,
      pctRange(steps.map(s => s.yr.toward)),
      pctRange(steps.map(s => s.wn.toward))
    );

    document.getElementById("steady-table").innerHTML = `
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>${esc(t("thStep"))}</th>
              <th>Yr</th>
              <th>${esc(wnName)}</th>
              <th>${esc(t("thDiff"))}</th>
              <th>${esc(t("thCi"))}</th>
              <th>${esc(t("thVerdict"))}</th>
              <th>${esc(t("thYrCloserMove"))}</th>
              <th>${esc(t("thWnCloserMove"))}</th>
              <th>${esc(t("thForecasts"))}</th>
            </tr>
          </thead>
          <tbody>
            ${all.map(s => `
              <tr>
                <td>${esc(stepShort(s))}</td>
                <td>${num(s.yr.rev, dec)}</td>
                <td>${num(s.wn.rev, dec)}</td>
                <td>${signedNum(s.diff, dec)}</td>
                <td>${s.ci_lo == null ? "–" : `${signedNum(s.ci_lo, dec)} … ${signedNum(s.ci_hi, dec)}`}</td>
                <td>${esc(t("steadyVerdict")[s.steadier] || "")}</td>
                <td>${pct(s.yr.toward)}</td>
                <td>${pct(s.wn.toward)}</td>
                <td>${int(s.n)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function translateReplayWhat(what) {
    if (!what) return "";
    const m = what.match(/^at (\d\d:\d\d) UTC$/);
    if (m) return t("replayWhatAt", m[1]);
    if (what.toLowerCase().includes("day")) return t("replayWhatDay");
    return what;
  }

  async function renderAnReplays() {
    const req = ++replayReq;
    const sec = document.getElementById("replays");
    const d = periodDates();
    const list = (D.events || []).filter(e => (!d.start || e.day >= d.start) && (!d.end || e.day <= d.end));
    sec.hidden = !list.length;
    if (!list.length) return;

    document.getElementById("replays-sub").textContent = t("replaysSub");
    const sel = document.getElementById("replay-pick");
    if (!S.replay || !list.some(e => e.id === S.replay)) S.replay = list[0].id;
    sel.innerHTML = list.map(e => {
      const st = stLabel(findStation(e.station));
      const typ = t("evTypes")[e.type] || e.type;
      const more = e.n_stations > 1 ? ` (+${e.n_stations - 1})` : "";
      return `<option value="${esc(e.id)}" ${e.id === S.replay ? "selected" : ""}>${esc(e.day)} · ${esc(typ)} · ${esc(st)} ${num(e.value, 1)} ${esc(e.unit)}${esc(more)}</option>`;
    }).join("");
    sel.onchange = () => { S.replay = sel.value; renderAnReplays(); };

    let r = null;
    try {
      r = await fetch(`${DATA}events/${S.replay}.json`).then(x => (x.ok ? x.json() : null));
    } catch {}
    if (req !== replayReq) return;

    const body = document.getElementById("replay-body");
    if (!r) {
      body.innerHTML = `<p class="empty">${esc(t("loadError"))}</p>`;
      return;
    }

    const pts = r.points || [];
    const others = (r.stations || []).slice(1, 7).map(s => `${esc(stLabel(findStation(s.station)))} ${num(s.value, 1)}`).join(", ");
    const evLabel = t("evLabels")[r.label] || r.label;
    const stName = stLabel(findStation(r.station));

    body.innerHTML = `
      <p style="margin:0 0 10px;font-size:15px">${t("replayLead", esc(evLabel), esc(stName), esc(r.day), num(r.observed, 1), esc(r.unit), esc(translateReplayWhat(r.what)), others)}</p>
      <div class="surface-frame chart-frame">
        <div class="chart"><canvas id="replay-chart"></canvas></div>
        <footer class="figure-credit" id="replay-notice">${r.wn_shown ? wnNoticeHtml() : esc(t("wnHidden"))}</footer>
      </div>
      <details class="table-drawer">
        <summary>${esc(t("showReplayTable"))}</summary>
        <div id="replay-table"></div>
      </details>
      <p class="fine-note muted">${esc(r.type === "rain" ? t("replayRainFoot") : t("replayPointFoot"))}</p>`;

    if (r.wn_shown) body.querySelector("#replay-notice").setAttribute("lang", "en");

    const labels = pts.map(p => t("replayBefore", t("hShort")[p.h] || `${p.h} h`));
    const ds = [
      lineDataset("Yr", pts.map(p => p.yr), css("--yr")),
      lineDataset(t("measured"), pts.map(() => r.observed), css("--obs"), {
        borderDash: [6, 4], pointRadius: pts.length === 1 ? 5 : 0, pointStyle: "crossRot",
      }),
    ];
    if (r.wn_shown) {
      ds.splice(1, 0, lineDataset(t("replayMean"), pts.map(p => p.wn), css("--wn")));
      if (pts.some(p => p.wn50 != null)) {
        ds.splice(2, 0, lineDataset(t("replaySumMed"), pts.map(p => p.wn50), css("--wn"), {
          borderDash: [5, 4], pointStyle: "rectRot", backgroundColor: css("--surface"),
        }));
      }
    }
    const opts = baseChartOptions(r.unit, 1, r.unit);
    opts.scales.y.beginAtZero = r.type !== "cold";
    mountChart("replay-chart", { type: "line", options: opts, data: { labels, datasets: ds } });

    document.getElementById("replay-table").innerHTML = `
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>${esc(t("thAhead"))}</th>
              <th>${esc(t("measured"))} (${esc(r.unit)})</th>
              <th>Yr</th>
              ${r.wn_shown ? `<th>${esc(t("replayMean"))}</th>${r.type === "rain" ? `<th>${esc(t("replaySumMed"))}</th>` : ""}` : ""}
            </tr>
          </thead>
          <tbody>
            ${pts.map(p => `
              <tr>
                <td>${esc(t("hLabel")[p.h] || `${p.h} h`)}</td>
                <td>${num(r.observed, 1)}</td>
                <td>${num(p.yr, 1)}</td>
                ${r.wn_shown ? `<td>${num(p.wn, 1)}</td>${r.type === "rain" ? `<td>${num(p.wn50, 1)}</td>` : ""}` : ""}
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  // ---------------- ANALYSE: CLIENT-RENDERED BILINGUAL MONTHLY MATRIX ----------------

  function renderAnMonthly() {
    const sec = document.getElementById("monthly");
    const months = D.summary?.months || [];
    const hs = D.summary?.horizons || [6, 24, 48, 72, 120];
    sec.hidden = !months.length;
    if (!months.length) return;

    document.getElementById("monthly-sub").textContent = t("monthlySub");
    const cellHtml = vd => {
      if (!vd) return `<span class="muted">–</span>`;
      if (vd === "not_enough_data") return `<span class="muted">${esc(t("cellWord").not_enough_data)}</span>`;
      const cls = vd === "yr" ? "yr" : vd === "weathernext" ? "wn" : "even";
      const dot = vd === "yr" ? "vdot-yr" : vd === "weathernext" ? "vdot-wn" : "vdot-even";
      return `<span class="verdict-chip ${cls}"><span class="vdot ${dot}" aria-hidden="true"></span>${esc(t("cellWord")[vd])}</span>`;
    };

    document.getElementById("monthly-body").innerHTML = `
      <div class="month-cards">
        ${months.map(m => {
          const mName = capFirst(utcDay(m.month + "-15", { month: "long", year: "numeric" }));
          const title = m.in_progress ? t("monthSoFar", mName) : mName;
          const span = `${utcDay(m.first_day)} – ${utcDay(m.last_day)}`;
          const v = m.verdicts || {};

          // Notes for height-adjusted temperature divergence and rain ensemble mean
          const adjDiffs = hs.filter(h => v.t_adj?.[h] && v.t_adj[h] !== "not_enough_data" && v.t_adj[h] !== v.t?.[h]);
          const adjLine = adjDiffs.length
            ? `<p class="fine-note muted">${esc(t("monthAdjNote", adjDiffs.map(h => `${t("hShort")[h]} (${t("cellWord")[v.t_adj[h]]})`).join(", ")))}</p>`
            : "";

          const rainHs = hs.filter(h => v.p?.[h]);
          const meanLine = rainHs.length
            ? `<p class="fine-note muted">${esc(t("monthRainMeanNote", rainHs.map(h => `${t("hShort")[h]}: ${t("cellWord")[v.p[h].mean] || "–"}`).join(", ")))}</p>`
            : "";

          return `
            <div class="month-block">
              <div class="month-block-head">
                <h3>${esc(title)}</h3>
                <span class="fine-note muted" style="margin:0">${esc(t("monthSpan", span, int(m.days)))}</span>
              </div>
              <div class="table-scroll">
                <table class="month-matrix">
                  <thead>
                    <tr>
                      <th>${esc(t("tableCorner"))}</th>
                      ${hs.map(h => `<th>${esc(t("hShort")[h])}</th>`).join("")}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>${esc(t("vars").t)}</td>
                      ${hs.map(h => `<td>${cellHtml(v.t?.[h])}</td>`).join("")}
                    </tr>
                    <tr>
                      <td>${esc(t("vars").w)}</td>
                      ${hs.map(h => `<td>${cellHtml(v.w?.[h])}</td>`).join("")}
                    </tr>
                    <tr>
                      <td>${esc(t("vars").p)} <span class="muted">(median)</span></td>
                      ${hs.map(h => `<td>${v.p?.[h] ? cellHtml(v.p[h].median) : '<span class="muted">–</span>'}</td>`).join("")}
                    </tr>
                  </tbody>
                </table>
              </div>
              ${adjLine}
              ${meanLine}
            </div>`;
        }).join("")}
      </div>`;
  }

  function capFirst(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  }

  // ---------------- ANALYSE: PIPELINE HEALTH & METHODOLOGY ----------------

  function renderAnMethods() {
    const h = D.health || {};
    const hp = document.getElementById("health-panel");
    if (!h.generated_at) {
      hp.hidden = true;
    } else {
      hp.hidden = false;
      const parts = [];
      let warn = false;
      if (h.last_run) {
        const ageH = (Date.now() - Date.parse(h.last_run)) / 36e5;
        if (h.last_run_failed || ageH > STALE_H) warn = true;
        parts.push(`${t("healthTitle")}: ${relTime(h.last_run)}`);
      }
      for (const k of ["yr", "wn", "frost", "ecmwf"]) {
        const src = h.sources?.[k];
        if (!src) continue;
        if (src.status === "error" || src.status === "partial") warn = true;
        const stWord = t("sourceStatus")[src.status] || src.status;
        parts.push(`${SOURCE_NAME[k]}: ${stWord}`);
      }
      if (h.expected_48h) {
        if (h.expected_48h - h.runs_48h > 2) warn = true;
        parts.push(t("healthRuns", int(Math.min(h.runs_48h, h.expected_48h)), int(h.expected_48h)));
      }
      hp.classList.toggle("warn", warn);
      hp.textContent = parts.join(" · ");
    }

    document.getElementById("methods-list").innerHTML = t("methodsBullets")
      .map(([lead, body]) => `<li><b>${esc(lead)}</b> ${esc(body)}</li>`)
      .join("");
  }

  function renderAnalyse() {
    if (!D.meta?.variables) return;
    normalizeHorizon();
    syncUrl();
    syncAnalyseControls();
    renderAnScoreboard();
    renderAnHorizons();
    renderAnStations();
    renderAnDiagnostics();
    renderAnRegimes();
    renderAnPractical();
    renderAnSteadiness();
    renderAnReplays();
    renderAnMonthly();
    renderAnMethods();
    analyseReady = true;
    analyseDirty = false;
    if (map) requestAnimationFrame(() => map.invalidateSize());
  }

  // ---------------- ORCHESTRATION & EVENTS ----------------

  function renderActiveMode() {
    syncStaticText();
    renderHeaderStatus();
    renderSharedSources();
    if (MODE === "oversikt") {
      renderOversikt();
    } else {
      renderAnalyse();
    }
  }

  function setMode(next, remember = true) {
    if (next !== "oversikt" && next !== "analyse") return;
    MODE = next;
    if (remember) store.set("wx-mode", MODE);
    syncUrl();
    syncStaticText();
    if (MODE === "oversikt" && oversiktDirty) renderOversikt();
    if (MODE === "analyse" && (!analyseReady || analyseDirty)) renderAnalyse();
    else if (MODE === "analyse" && map) {
      requestAnimationFrame(() => {
        map.invalidateSize({ animate: false });
        if (!mapFitted || map.getZoom() < 3) {
          const allStations = D.meta?.stations || [];
          if (allStations.length) {
            map.fitBounds(allStations.map(s => [s.lat, s.lon]), {
              paddingTopLeft: [16, 16],
              paddingBottomRight: [16, (map.attributionControl.getContainer()?.offsetHeight || 20) + 12],
              animate: false,
            });
            mapFitted = true;
          }
        }
      });
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function setPeriod(next) {
    if (next !== "all" && next !== "last30" || next === S.period) return;
    S.period = next;
    store.set("wx-period", S.period);
    syncUrl();
    oversiktDirty = true;
    analyseDirty = true;
    renderActiveMode();
  }

  function setLang(next) {
    if (next !== "nb" && next !== "en" || next === LANG) return;
    LANG = next;
    store.set("wx-lang", LANG);
    syncUrl();
    oversiktDirty = true;
    analyseDirty = true;
    renderActiveMode();
  }

  // Theme controls
  const themeBtn = document.getElementById("theme-toggle");
  const sysDark = matchMedia("(prefers-color-scheme: dark)");
  let explicitTheme = ["light", "dark"].includes(store.get("wx-theme"));

  function syncThemeButton() {
    const isDark = document.documentElement.dataset.theme === "dark";
    themeBtn.textContent = t(isDark ? "themeLight" : "themeDark");
    themeBtn.setAttribute("aria-label", t(isDark ? "themeToLight" : "themeToDark"));
  }

  themeBtn.onclick = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    explicitTheme = true;
    store.set("wx-theme", next);
    syncThemeButton();
    oversiktDirty = true;
    analyseDirty = true;
    renderActiveMode();
  };

  sysDark.addEventListener("change", e => {
    if (explicitTheme) return;
    document.documentElement.dataset.theme = e.matches ? "dark" : "light";
    syncThemeButton();
    oversiktDirty = true;
    analyseDirty = true;
    renderActiveMode();
  });

  // Mode switch clicks + keyboard radiogroup navigation
  const modeSwitch = document.getElementById("mode-switch");
  modeSwitch.onclick = e => {
    const b = e.target.closest("button[data-mode]");
    if (b && b.dataset.mode !== MODE) setMode(b.dataset.mode);
  };
  modeSwitch.onkeydown = e => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const next = MODE === "oversikt" ? "analyse" : "oversikt";
    setMode(next);
    modeSwitch.querySelector(`button[data-mode="${next}"]`)?.focus();
  };

  document.getElementById("go-analyse").onclick = () => setMode("analyse");
  document.getElementById("foot-mode-toggle").onclick = () => setMode(MODE === "oversikt" ? "analyse" : "oversikt");

  // Shared period toggles (header + Analyse sticky bar)
  document.getElementById("period-switch").onclick = e => {
    const b = e.target.closest("button[data-period]");
    if (b) setPeriod(b.dataset.period);
  };
  document.getElementById("an-period-seg").onclick = e => {
    const b = e.target.closest("button[data-period]");
    if (b) setPeriod(b.dataset.period);
  };

  // Language switch
  document.getElementById("lang-seg").onclick = e => {
    const b = e.target.closest("button[data-v]");
    if (b) setLang(b.dataset.v);
  };

  wireNearestButton();
  syncStaticText();

  loadData().then(() => {
    restoreSelection();
    syncUrl();
    if (D.meta?.demo) {
      document.querySelector(".site-header").insertAdjacentHTML(
        "afterbegin",
        `<p class="demo-banner">${esc(t("demoBanner"))}</p>`
      );
    }
    renderActiveMode();
  });
})();
