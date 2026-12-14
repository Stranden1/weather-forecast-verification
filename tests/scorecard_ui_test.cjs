/* Optional browser regression check: node tests/scorecard_ui_test.cjs DATA_DIR [SCREENSHOT_DIR].
   Requires Playwright on NODE_PATH (or installed locally); uses existing Chrome/Edge on Windows.
   Only reads the site/data fixtures and writes optional screenshots. No collection or deployment.
   WX_TEST_MAP_TILES=1 permits OpenStreetMap tiles; self-hosted WOFF2 fonts need zero network. */
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

async function main() {
  assert(process.argv[2], 'Provide a disposable exported data directory.');
  const data = path.resolve(process.argv[2]);
  const site = path.resolve(__dirname, '../site');
  const shots = process.argv[3] && path.resolve(process.argv[3]);
  if (shots) await fs.mkdir(shots, { recursive: true });
  const meta = JSON.parse(await fs.readFile(path.join(data, 'meta.json'), 'utf8'));
  const leaderboard = JSON.parse(await fs.readFile(path.join(data, 'leaderboard.json'), 'utf8'));
  const views = JSON.parse(await fs.readFile(path.join(data, 'views.json'), 'utf8'));
  const events = JSON.parse(await fs.readFile(path.join(data, 'events.json'), 'utf8'));
  const errors = [];
  const station = meta.stations.find(s => s.id !== 'SN18700').id;
  const click = (page, selector) => page.locator(selector).click();
  const params = page => new URL(page.url()).searchParams;
  const clean = text => text.replace(/\s/g, '');
  const percent = x => new Intl.NumberFormat('en-GB', { style: 'percent' }).format(x);

  async function checkOverview(page, lang, period) {
    const nb = lang === 'nb';
    const format = (x, digits) => new Intl.NumberFormat(nb ? 'nb-NO' : 'en-GB', {
      minimumFractionDigits: digits, maximumFractionDigits: digits
    }).format(x);
    const scope = views[period];
    assert.match(await page.innerText('#ov-intro'), nb ? /Alle målestasjoner/ : /All stations/);
    assert.match(await page.innerText('#ov-intro'), /WeatherNext 3/);
    assert.doesNotMatch(await page.innerText('#ov-story'), /De neste|next 6|tomorrow|i morgen/i);
    const guidance = clean(await page.innerText('#ov-guidance'));
    assert.doesNotMatch(guidance, /SjekkYr|CheckYr|×|2–3/);
    const gap = scope.disagreement.t.find(r => r.hi === null);
    if (gap) {
      assert(guidance.includes(percent(gap.share)));
      assert(guidance.includes(percent(gap.bracket)));
    }
    const land = meta.stations.filter(s => s.offshore === false)
      .map(s => scope.stations.t[24][s.id]).filter(Boolean);
    const n = land.reduce((sum, r) => sum + r.n, 0);
    for (const key of ['yr', 'wn']) {
      const mean = land.reduce((sum, r) => sum + r[key] * r.n, 0) / n;
      assert(guidance.includes(format(mean, 2) + '°C'), 'Weighted land error missing for ' + key);
    }
    for (const variable of ['t', 'w']) {
      const score = leaderboard[variable][24][period];
      if (score.verdict_avg === 'better') assert(guidance.includes(percent(score.avg_gain)));
    }
    await click(page, '[data-cell="p:6"]');
    const detail = clean(await page.innerText('#verdict-detail'));
    const rain = leaderboard.p[6][period];
    assert.match(detail, nb ? /Nedbørsmengde/ : /Precipitationamount/);
    for (const amount of [rain.mae_yr, rain.mae_wn50, rain.mae_zero]) {
      assert(detail.includes(format(amount, 3) + 'mm'), 'Rain amounts must retain three decimals');
    }
    const wet = scope.practical.p[6].all;
    if ([wet.yr.pod, wet.wn.pod, wet.yr.far, wet.wn.far].every(Number.isFinite)) {
      const answer = clean(await page.innerText('#verdict-detail p'));
      for (const rate of [wet.yr.pod, wet.wn.pod, wet.yr.far, wet.wn.far]) assert(answer.includes(percent(rate)));
    }
    await click(page, '[data-cell="p:6"]');
    await click(page, '[data-cell="t:24"]');
    await click(page, '[data-cell="t:24"]');
    const latest = await page.innerText('#day-caption');
    assert.equal(await page.locator('#week-days button').count(), 7);
    assert(await page.isDisabled('#week-next'));
    await click(page, '#week-prev');
    assert.notEqual(await page.innerText('#day-caption'), latest);
    await click(page, '#week-next');
    assert.equal(await page.innerText('#day-caption'), latest);
    await page.locator('#week-days button').first().click();
    assert.notEqual(await page.innerText('#day-caption'), latest);
    assert.equal(await page.locator('#calendar .selected').count(), 1);
    await page.locator('#week-days button').last().click();
  }

  async function checkAnalysis(page, lang, width) {
    assert.equal(await page.locator('[data-period]:visible').count(), 2, 'Exactly one period selector');
    const verdict = page.locator('#horizon-table tbody tr:first-child td:nth-child(2) .verdict-chip');
    const box = await verdict.boundingBox();
    assert(box && box.x + box.width <= width, 'Verdict visible before horizontal scrolling');
    if (width <= 375) {
      const y = await page.locator('.kpi-value').first().evaluate(el => el.getBoundingClientRect().top + scrollY);
      assert(y < 740, 'First score buried below controls at ' + y);
    }
    const score = leaderboard.t[24].all;
    if (score.avg_gain > 0 && score.avg_gain_lo > 0) {
      const gain = clean(await page.locator('#kpi-strip .kpi-cell').nth(2).innerText());
      assert(gain.includes(percent(score.avg_gain) + (lang === 'nb' ? 'laverefeil' : 'lowererror')));
      assert(gain.includes(percent(score.avg_gain_lo) + '–' + percent(score.avg_gain_hi)));
    }
    await click(page, '#horizon-cohort [data-v="age"]');
    const rows = views.all.by_age.t;
    const counts = await page.locator('#age-counts tbody tr').evaluateAll(trs =>
      trs.map(tr => Array.from(tr.querySelectorAll('td'), td => Number(td.textContent.replace(/\D/g, '')))));
    assert.deepEqual(counts, rows.map(r => [r.n_yr || 0, r.n_wn || 0]));
    const lines = await page.locator('#horizon-chart').evaluate(el =>
      Chart.getChart(el).data.datasets.map(ds => ({ data: ds.data, span: ds.spanGaps })));
    for (const [idx, key] of ['yr', 'wn', 'wnh'].entries()) {
      if (idx === 2 && !rows.some(r => r.wnh != null)) continue;
      assert.equal(lines[idx].span, false);
      assert.deepEqual(lines[idx].data, rows.map(r =>
        r[key === 'yr' ? 'n_yr' : 'n_wn'] >= 100 ? r[key] ?? null : null));
    }
    await click(page, '#horizon-view [data-v="diff"]');
    assert(await page.isHidden('#age-counts'));
  }

  const server = http.createServer(async (req, res) => {
    try {
      const relative = decodeURIComponent(req.url.split('?')[0]);
      const root = relative.startsWith('/data/') ? data : site;
      const file = path.resolve(root, relative.startsWith('/data/') ? relative.slice(6) : relative.slice(1) || 'index.html');
      if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
      const buffer = await fs.readFile(file);
      res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
      res.end(buffer);
    } catch { res.writeHead(404); res.end(); }
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.WX_BROWSER_EXECUTABLE ||
    ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  let browser;
  try {
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    const layouts = [];
    for (const [name, width, height] of [['desktop', 1280, 900], ['mobile', 375, 812], ['narrow', 320, 812]]) {
      for (const colorScheme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport: { width, height }, colorScheme });
        const page = await context.newPage();
        page.setDefaultTimeout(7000);
        await page.route('**/*', route => {
          const request = route.request().url();
          if (request.startsWith(url) || (process.env.WX_TEST_MAP_TILES === '1' && request.startsWith('https://tile.openstreetmap.org/'))) return route.continue();
          return route.abort();
        });
        page.on('pageerror', error => errors.push(error.message));

        // 1. Check Oversikt (NO & EN)
        await page.goto(url + '/', { waitUntil: 'networkidle' });
        await page.waitForSelector('#verdict-table .vcell');
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.locator('html').getAttribute('data-theme'), colorScheme, 'First visit follows system theme');
        assert.equal(await page.locator('html').getAttribute('data-mode'), 'oversikt');
        const ovLayout = await page.evaluate(() => ({
          width: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
          tableY: document.getElementById('verdict-table').getBoundingClientRect().top,
        }));
        assert(ovLayout.scrollWidth <= width + 1, `${name} oversikt (${colorScheme}): horizontal overflow (${ovLayout.scrollWidth} > ${width})`);
        assert(ovLayout.tableY < height, `${name} oversikt: verdict table visible on first screen`);
        if (shots) {
          await page.screenshot({ path: path.join(shots, `${name}-${colorScheme}-oversikt-no.png`), fullPage: true });
        }

        await checkOverview(page, 'nb', 'all');
        await click(page, '#mode-switch [data-mode="analyse"]');
        await checkAnalysis(page, 'nb', width);
        await click(page, '#mode-switch [data-mode="oversikt"]');
        await click(page, '#lang-seg button[data-v="en"]');
        await click(page, '#period-switch button[data-period="last30"]');
        assert((await page.innerText('#mode-switch button[data-mode="oversikt"]')).includes('Overview'));
        await checkOverview(page, 'en', 'last30');
        await page.selectOption('#ov-station', station);
        assert.equal(params(page).get('station'), station);

        await click(page, '#mode-switch [data-mode="analyse"]');
        await page.waitForSelector('#kpi-strip .kpi-cell');
        assert.equal(await page.locator('html').getAttribute('data-mode'), 'analyse');
        assert.equal(await page.locator('#an-period-seg button[data-period="last30"]').getAttribute('aria-pressed'), 'true');
        assert.equal(await page.inputValue('#station-pick'), station);
        await click(page, '#an-period-seg [data-period="all"]');
        await checkAnalysis(page, 'en', width);
        await click(page, '#st-back');
        assert(!params(page).has('station'));
        const anLayout = await page.evaluate(() => ({
          width: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        }));
        assert(anLayout.scrollWidth <= width + 1, `${name} analyse (${colorScheme}): horizontal overflow (${anLayout.scrollWidth} > ${width})`);

        // Map zoom controls unobstructed (#map { isolation: isolate })
        await page.locator('#map').scrollIntoViewIfNeeded();
        const zoom = page.locator('.leaflet-control-zoom-in');
        const target = await zoom.boundingBox();
        assert(target.width >= 44 && target.height >= 44, 'Map zoom has a 44 px touch target');
        assert(await zoom.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), 'Map zoom is not covered by sticky filters');

        if (events.length) {
          await page.locator('#an-period-seg button[data-period="all"]').click();
          await page.waitForSelector('#replay-chart');
          if (meta.publish_forecast_values) {
            assert((await page.locator('#replay-notice').textContent()).includes('WeatherNext 3'));
          }
        }
        if (shots) {
          await page.evaluate(() => scrollTo(0, 0));
          await page.screenshot({ path: path.join(shots, `${name}-${colorScheme}-analyse-en.png`), fullPage: true });
        }

        // A shared analysis must survive a reload, including a non-default station.
        await click(page, '#an-period-seg [data-period="last30"]');
        await click(page, '#var-seg [data-v="p"]');
        await page.selectOption('#an-h', '6');
        await page.selectOption('#station-pick', station);
        const shared = page.url();
        for (const [key, value] of Object.entries({ view: 'analyse', var: 'p', h: '6', station, period: 'last30', lang: 'en' })) {
          assert.equal(params(page).get(key), value);
        }
        await page.reload();
        await page.waitForSelector('#station-panel #st-back');
        assert.equal(page.url(), shared);
        assert.equal(await page.inputValue('#an-h'), '6');
        assert.equal(await page.inputValue('#station-pick'), station);
        assert.equal(await page.getAttribute('#var-seg [aria-pressed="true"]', 'data-v'), 'p');
        assert.equal(await page.getAttribute('#an-period-seg [aria-pressed="true"]', 'data-period'), 'last30');
        await click(page, '#mode-switch [data-mode="oversikt"]');
        await click(page, '#period-switch [data-period="all"]');
        await click(page, '#lang-seg [data-v="nb"]');
        await click(page, '[data-cell="p:6"]');
        const overview = page.url();
        // Give the recipient conflicting defaults and follow the original link.
        await click(page, '#mode-switch [data-mode="analyse"]');
        await click(page, '#an-period-seg [data-period="last30"]');
        await click(page, '#lang-seg [data-v="en"]');
        await page.goto(overview);
        await page.waitForSelector('#verdict-detail');
        assert.equal(await page.getAttribute('html', 'lang'), 'nb');
        assert.equal(await page.inputValue('#ov-station'), station);
        assert.equal(await page.getAttribute('#period-switch [aria-pressed="true"]', 'data-period'), 'all');
        await page.goto(url + '/?view=analyse&var=p&h=240&station=unknown&period=all#an-scoreboard');
        await page.waitForSelector('#kpi-strip .kpi-cell');
        assert.equal(await page.inputValue('#an-h'), '24', 'Unsupported rain horizon falls back safely');
        assert.equal(await page.inputValue('#station-pick'), '');
        assert.equal(new URL(page.url()).hash, '#an-scoreboard');
        assert(!params(page).has('station'));
        layouts.push({ name, colorScheme, ovLayout, anLayout });
        await context.close();
      }
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ layouts, errors, screenshots: shots || null }));
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
