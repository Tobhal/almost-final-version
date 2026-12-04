// Every game x every stage: load, mash keys for a few seconds, fail on console errors, save a screenshot.
// Usage: node tools/check-all.js [gameId ...] [-- extra query]   e.g. node tools/check-all.js stack beat -- "mut=mirror"
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const args = process.argv.slice(2), sep = args.indexOf('--');
  const ids = (sep < 0 ? args : args.slice(0, sep));
  const extra = sep < 0 ? 'mut=none' : args[sep + 1];
  const shots = path.join(__dirname, 'shots', 'all'); fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 980, height: 600 }, deviceScaleFactor: 1 });
  let errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const base = 'file://' + path.join(__dirname, '..', 'index.html');
  await page.goto(base); await page.waitForTimeout(200);
  const games = ids.length ? ids : await page.evaluate(() => FV.games.map(g => g.id));
  let bad = 0;
  const keys = ['ArrowLeft', 'Space', 'ArrowUp', 'ArrowRight', 'Space', 'ArrowDown'];
  for (const id of games) for (let lvl = 1; lvl <= 4; lvl++) {
    errors = [];
    await page.goto(base + '?game=' + id + '&level=' + lvl + '&projects=1&' + extra);
    const t0 = Date.now();
    while (await page.evaluate(() => FV.debug.state) !== 'play' && Date.now() - t0 < 6000) await page.waitForTimeout(50);
    for (let i = 0; i < 30; i++) {
      const k = keys[i % keys.length];
      await page.keyboard.down(k); await page.waitForTimeout(110); await page.keyboard.up(k); await page.waitForTimeout(50);
      if (i === 14) await page.screenshot({ path: path.join(shots, id + '-' + lvl + '.png'), clip: { x: 20, y: 20, width: 660, height: 520 } });
    }
    const info = await page.evaluate(() => ({ state: FV.debug.state, lives: FV.debug.run.lives, score: FV.debug.run.score, mut: FV.debug.mutator }));
    console.log((errors.length ? 'FAIL ' : 'ok   ') + id + ' stage ' + lvl + '  ' + JSON.stringify(info) + (errors.length ? '\n     ' + errors.slice(0, 3).join('\n     ') : ''));
    if (errors.length) bad++;
  }
  await browser.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
