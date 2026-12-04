// Engine feature checks: mutator, appeal (denied and granted), shop, patch-notes game over, day-one patch.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const shots = path.join(__dirname, 'shots', 'engine'); fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 980, height: 600 }, deviceScaleFactor: 1 });
  const errors = [], fails = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const url = q => 'file://' + path.join(__dirname, '..', 'index.html') + '?' + q;
  const ev = (f, a) => page.evaluate(f, a);
  const st = () => ev(() => FV.debug.state);
  const shot = n => page.screenshot({ path: path.join(shots, n + '.png') });
  const waitState = async (s, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await st() === s) return; await page.waitForTimeout(40); } throw new Error('timeout waiting for ' + s + ' (state ' + await st() + ')'); };
  const check = (name, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!ok) fails.push(name); };
  const mash = async n => { for (let i = 0; i < n; i++) { await page.keyboard.press('Space'); await page.waitForTimeout(40); } };

  // 1. forced mutator shows on the splash and is in force
  await page.goto(url('game=snake&level=2&mut=mirror&perks=life,shield,fast'));
  await waitState('intro'); await shot('mutator-intro');
  check('mutator on splash', (await page.textContent('#overlay')).includes('Mirrored build'));
  await waitState('play'); await page.waitForTimeout(400); await shot('mirror-play');
  check('mutator in force', await ev(() => FV.debug.mutator) === 'mirror');

  // 2. appeal denied: project is binned as usual
  await ev(() => { FV.debug.appeal(false); FV.debug.scrap(); });
  await waitState('scrap'); await mash(6); await page.waitForTimeout(150); await shot('appeal-denied');
  check('appeal denied', await ev(() => FV.debug.appealState.result) === 'denied');
  await waitState('play', 12000);
  check('next project started', await ev(() => FV.debug.run.scrapped === 1 && FV.debug.run.stage === 0));

  // 3. appeal granted: same stage resumes, one upgrade lost, then scrapped after the pick
  const before = await ev(() => FV.debug.run.perks.length);
  await ev(() => { FV.debug.appeal(true); FV.debug.scrap(); });
  await waitState('scrap'); await mash(6); await page.waitForTimeout(300); await shot('appeal-granted');
  check('appeal granted', await ev(() => FV.debug.appealState.result) === 'granted');
  await waitState('play');
  check('resumed same project, reprieve on, one upgrade lost', await ev(b => FV.debug.run.scrapped === 1 && FV.debug.run.reprieve === true && FV.debug.run.perks.length === b - 1, before));
  await page.waitForTimeout(700); await ev(() => FV.debug.win());
  await waitState('perk'); await shot('perk-reprieve');
  // 4. shop on that screen
  await ev(() => { FV.debug.run.score = 2000; });
  await page.keyboard.press('r'); await page.waitForTimeout(100);
  check('reroll costs 150', await ev(() => FV.debug.run.score) === 1850);
  const lives = await ev(() => FV.debug.run.lives);
  await page.keyboard.press('b'); await page.waitForTimeout(100);
  check('life costs 500 and adds a life', await ev(l => FV.debug.run.score === 1350 && FV.debug.run.lives === l + 1, lives));
  await shot('shop');
  // menu navigation: nothing is preselected, movement keys select, Enter or Space confirms
  const owned = await ev(() => FV.debug.run.perks.length);
  await page.keyboard.press('Space'); await page.waitForTimeout(100);
  check('Space with nothing selected does nothing', await st() === 'perk');
  await page.keyboard.press('j'); await page.keyboard.press('j'); await page.keyboard.press('k'); await page.waitForTimeout(100);
  check('vim keys move the selection', await ev(() => { const it = Array.from(document.querySelectorAll('#overlay .card, #overlay .shopbtn:not(:disabled)')); return it.findIndex(e => e.classList.contains('sel')); }) === 0);
  await shot('menu-selected');
  await page.waitForTimeout(450); await page.keyboard.press('Enter');
  await waitState('scrap'); await page.waitForTimeout(300); await shot('scrap-again');
  check('Enter picked the selected card', await ev(o => FV.debug.run.perks.length === o + 1, owned));
  await mash(6);
  check('no second appeal', await ev(() => FV.debug.appealState.result) === null);
  await waitState('play', 12000);
  check('scrapped after the reprieve', await ev(() => FV.debug.run.scrapped === 2));

  // 5. patch-notes game over
  for (let i = 0; i < 30 && await st() === 'play'; i++) { await ev(() => FV.debug.hurt()); await page.waitForTimeout(1150); }
  check('game over', await st() === 'over');
  check('patch notes shown', (await page.textContent('#overlay')).includes('Patch notes'));
  await shot('patch-notes');
  await page.waitForTimeout(600); await page.keyboard.press('Space'); await page.waitForTimeout(300);
  check('Space restarts from game over', await st() !== 'over' && await ev(() => FV.debug.run.scrapped) === 0);

  // 5b. vim keys reach the games: in Snake, 'k' must turn the snake upwards and 'h' then left
  await page.goto(url('game=snake&mut=none&projects=1'));
  await waitState('play');
  await page.keyboard.press('k'); await page.waitForTimeout(400);
  const up = await ev(() => FV.debug.snake().dir);
  await page.keyboard.press('h'); await page.waitForTimeout(400);
  const left = await ev(() => FV.debug.snake().dir);
  check("vim keys steer the snake (k = up, h = left)", up.y === -1 && left.x === -1, { up, left });

  // 6. shipping, then the day-one patch loop
  await page.goto(url('game=snake&projects=1&mut=none'));
  for (let i = 0; i < 4; i++) {
    await waitState('play'); await page.waitForTimeout(300); await ev(() => FV.debug.win());
    if (i < 3) { await waitState('perk'); await page.keyboard.press('1'); }
  }
  await waitState('win'); await shot('win');
  await page.waitForTimeout(3600); await shot('day-one');
  check('day-one patch shown', (await page.textContent('#overlay')).includes('REQUIRED'));
  await page.keyboard.press('Space'); await waitState('intro');
  check('loop started, harder', await ev(() => FV.debug.run.loop === 1 && FV.debug.run.perks.length === 3));

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  await browser.close(); process.exit(errors.length || fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
