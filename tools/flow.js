// Full-run flow test. Clears stages with FV.debug.win(), picks upgrades, lets every scrap play out,
// then restarts and checks game over. Usage: node tools/flow.js [path-to-html] [real]
// With "real" as the last argument, Pre-release is left to scrap itself (time cap) instead of being forced.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const args = process.argv.slice(2);
  const real = args.includes('real');
  const file = args.find(a => a !== 'real') || path.join(__dirname, '..', 'index.html');
  const shots = path.join(__dirname, 'shots', 'flow'); fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const st = () => page.evaluate(() => FV.debug.state);
  const shot = name => page.screenshot({ path: path.join(shots, name + '.png') });
  await page.goto('file://' + file);
  await page.waitForTimeout(300);
  console.log('games:', await page.evaluate(() => FV.games.map(g => g.id).join(',')), '| perks:', await page.evaluate(() => FV.perks.length));
  await shot('title');
  await page.keyboard.press('Space');
  const seen = []; let prev = '', picks = 0, scrapShots = 0, badOffers = [];
  const SCRAPS = 6;                                  // the run is endless: stop after this many scraps
  const t0 = Date.now();
  while (Date.now() - t0 < 400000) {
    const s = await st();
    if (s !== prev) {
      const label = await page.evaluate(() => FV.debug.game + ' ' + FV.debug.stage);
      if (s === 'play') seen.push(label);
      if (s === 'scrap') seen.push('SCRAPPED');
      if (s === 'intro' && seen.length < 6) await shot('intro-' + label.replace(/\W+/g, '_'));
      prev = s;
    }
    if (s === 'win') break;
    if (s === 'over') throw new Error('unexpected game over at ' + seen.join(' > '));
    if (seen.filter(x => x === 'SCRAPPED').length >= SCRAPS && s === 'play') break;
    if (s === 'play') {
      await page.evaluate(() => { FV.debug.run.lives = Math.max(FV.debug.run.lives, 3); });   // nobody is steering
      await page.waitForTimeout(500);
      const first = await page.evaluate(() => FV.debug.run.project === 0 && FV.debug.stage === 'Pre-release');
      if (seen.length <= 5) await shot('play-' + seen.length);
      if (!(real && first)) await page.evaluate(() => FV.debug.win());
      else { await page.evaluate(() => { FV.debug.run.lives = 9; }); await page.waitForTimeout(400); }   // let the engine scrap the first project by itself
    } else if (s === 'perk') {
      if (picks === 0) await shot('perk');
      badOffers.push(await page.evaluate(() => FV.debug.offer.filter(id => FV.perks.find(p => p.id === id).tag === 'bad').length + '/' + FV.debug.offer.length));
      if (picks++ % 2) await page.click('.card >> nth=0'); else await page.keyboard.press('1');
      await page.waitForTimeout(80);
    } else if (s === 'scrap' && scrapShots < 6) {
      await shot('scrap-' + (++scrapShots)); await page.waitForTimeout(420);
    } else await page.waitForTimeout(60);
  }
  await shot('late');
  console.log('sequence:', seen.join(' > '));
  console.log('bad cards per offer:', badOffers.join(' '));
  console.log('state:', await st(), await page.evaluate(() => JSON.stringify({ lives: FV.debug.run.lives, score: FV.debug.run.score, scrapped: FV.debug.run.scrapped, stages: FV.debug.run.stagesPlayed, perks: FV.debug.run.perks.length, stats: FV.debug.run.stats })));
  // the only way out: run out of lives
  for (let i = 0; i < 60 && await st() !== 'over'; i++) {
    if (await st() === 'play') await page.evaluate(() => { FV.debug.run.lives = Math.min(FV.debug.run.lives, 1); FV.debug.hurt(); });
    await page.waitForTimeout(300);
  }
  console.log('after losing the last life:', await st(), '|', (await page.textContent('#overlay')).replace(/\s+/g, ' ').slice(0, 260));
  await shot('over');
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
