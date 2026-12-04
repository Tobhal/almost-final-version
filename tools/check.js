// Smoke test. Usage: node tools/check.js [query-string]   e.g. node tools/check.js "game=snake&level=3"
// Loads index.html, fails on console errors, saves screenshots to tools/shots/.
// FV.debug (state, run, game, win()) is available in the page for scripted checks.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const query = process.argv[2] || '';
  const shots = path.join(__dirname, 'shots'); fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + (query ? '?' + query : ''));
  await page.waitForTimeout(300);
  if (await page.evaluate(() => FV.debug.state) === 'title') await page.keyboard.press('Space');
  await page.waitForTimeout(3200);                       // intro splash
  console.log('state:', await page.evaluate(() => FV.debug.state), 'game:', await page.evaluate(() => FV.debug.game));
  // wiggle around for a few seconds
  const keys = ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space'];
  for (let i = 0; i < 24; i++) {
    const k = keys[i % keys.length];
    await page.keyboard.down(k); await page.waitForTimeout(120); await page.keyboard.up(k);
    if (i === 8) await page.screenshot({ path: path.join(shots, 'play.png') });
  }
  console.log('after play:', await page.evaluate(() => JSON.stringify({ state: FV.debug.state, lives: FV.debug.run.lives, score: FV.debug.run.score })));
  await page.screenshot({ path: path.join(shots, 'end.png') });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
