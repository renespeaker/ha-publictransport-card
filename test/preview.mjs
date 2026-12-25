// Vorschau-Bilder mit Beispieldaten: node test/preview.mjs  → docs/vorschau*.png
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const card = readFileSync('dist/ha-publictransport-card.js', 'utf8');
const fixture = readFileSync('test/fixture.mjs', 'utf8').replace(/^export /gm, '');
const all = [
  ['docs/vorschau.png', false, []],
  ['docs/vorschau-dunkel.png', true, []],
  ['docs/vorschau-liniennetz.png', false, ['[data-a=page][data-v=netz]', '[data-a=sel][data-v="7"]', '.veh .bahn button']],
  ['docs/vorschau-liniennetz-dunkel.png', true, ['[data-a=page][data-v=netz]']],
];
if (process.env.EXTRA) {
  all.push([`${process.env.EXTRA}/platz.png`, false, ['[data-a=start][data-v="2"]', '[data-a=dest][data-v="7"]']]);
  all.push([`${process.env.EXTRA}/board.png`, true, ['[data-a=right][data-v=board]', '[data-a=day][data-v="1"]']]);
}
const browser = await chromium.launch();
await Promise.all(all.map(async ([file, dark, clicks]) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1024 }, deviceScaleFactor: Number(process.env.DSF || 1), timezoneId: 'Europe/Berlin', locale: 'de-DE' });
  const page = await ctx.newPage();
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('Browser:', m.text()));
  page.on('pageerror', (e) => console.log('Fehler:', e.message));
  await page.route('http://karte.test/', (r) => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><div id="w" style="width:1280px;height:1024px"></div>' }));
  await page.goto('http://karte.test/');
  await page.addScriptTag({ content: `${fixture}
    window.fetch = async (u) => ({ ok: true, json: async () => answer(u) });` });
  await page.addScriptTag({ content: card });
  await page.evaluate((d) => {
    const el = document.createElement('ha-publictransport-card');
    el.setConfig(CONFIG);
    el._now = () => NOW;
    document.getElementById('w').appendChild(el);
    el.hass = { themes: { darkMode: d }, config: { latitude: CONFIG.starts[0].lat - 0.0022, longitude: CONFIG.starts[0].lon + 0.0045 } };
  }, dark);
  await page.waitForTimeout(1500);
  for (const c of clicks) {
    await page.locator(c).first().click({ force: true });
    await page.waitForTimeout(1300);
  }
  const over = await page.evaluate(() => {
    const r = document.querySelector('ha-publictransport-card').shadowRoot;
    return [...r.querySelectorAll('.stage *')].filter((e) => !e.closest('.map') && !e.closest('svg') && e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== 'inline')
      .concat([...r.querySelectorAll('.c,.dir,.zl,.ll')].filter((e) => !e.matches('.map') && e.scrollHeight > e.clientHeight + 1)).map((e) => `${e.className}: ${e.textContent.slice(0, 40)}`);
  });
  if (over.length) console.log(`${file}: abgeschnitten`, over);
  await page.screenshot({ path: file });
  await ctx.close();
  console.log(file);
}));
await browser.close();
