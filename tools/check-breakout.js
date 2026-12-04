// Usage: node tools/check-breakout.js "game=breakout&level=5&perks=..." [mode]  mode: bot (default) | lose
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
if (process.argv[2] === 'cards') {   // node tools/check-breakout.js cards  : all four stages x each card, effects asserted
  (async () => {
    const shots = path.join(__dirname, 'shots', 'breakout'); fs.mkdirSync(shots, { recursive: true });
    const browser = await chromium.launch(); let bad = 0;
    const fail = (m) => { bad++; console.log('FAIL', m); };
    const sets = { none: '', merge: 'breakout_merge', reload: 'breakout_reload', off: 'breakout_offbyone', all: 'breakout_merge,breakout_reload,breakout_offbyone' };
    for (const [name, perks] of Object.entries(sets).filter(([n]) => !process.argv[3] || n === process.argv[3])) for (const lvl of [1, 2, 3, 4]) {
      const page = await browser.newPage({ viewport: { width: 980, height: 560 } });
      const errors = [];
      page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
      page.on('pageerror', e => errors.push('pageerror: ' + e.message));
      await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?game=breakout&level=' + lvl + '&projects=1&mut=none&bo_test=1' + (perks ? '&perks=' + perks : ''));
      await page.waitForTimeout(300);
      if (await page.evaluate(() => FV.debug.state) === 'title') await page.keyboard.press('Space');
      await page.waitForFunction(() => FV.debug.state === 'play', null, { timeout: 8000 });
      const info = () => page.evaluate(() => ({ pads: window.__bo.pads.length, pw: window.__bo.pw, reloads: window.__bo.reloads, broken: window.__bo.broken, bricks: window.__bo.bricks, lives: FV.debug.run.lives, balls: window.__bo.balls.length, st: FV.debug.state }));
      const i0 = await info();
      const hasM = /merge|all/.test(name), hasR = /reload|all/.test(name), hasO = /off|all/.test(name);
      if ((i0.pads === 2) !== hasM) fail(name + ' L' + lvl + ' paddles ' + i0.pads);
      if ((i0.reloads === 1) !== hasR) fail(name + ' L' + lvl + ' reloads ' + i0.reloads);
      if (hasO && i0.pw > 80) fail(name + ' L' + lvl + ' paddle not narrower ' + i0.pw);
      if (name === 'none' && i0.pw < 90) fail('none paddle width ' + i0.pw);
      // bot plays 5s; check scoring doubles and focus is sane
      await page.evaluate(() => { window.__bot = setInterval(() => { const t = window.__bo; let b = null; for (const x of t.balls) if (!b || x.y > b.y) b = x; if (b) t.px = b.x - t.pw / 2 + Math.sin(performance.now() / 400) * t.pw * 0.3; }, 16); });
      await page.waitForTimeout(6000);
      const f = await page.evaluate(() => { const f = FV.debug.game.instance ? FV.debug.game.instance.focus() : null; return f; }).catch(() => null);
      await page.screenshot({ path: path.join(shots, 'card-' + name + '-L' + lvl + '.png') });
      const i1 = await info();
      if (hasO && i1.st === 'play' && i1.broken > 0 && i1.broken % 2 !== 0 && lvl === 1) fail(name + ' L1 broken ' + i1.broken + ' not even');
      if (i1.broken > 0 && i1.st === 'play') {
        const per = i1.broken / Math.max(1, 10 * (lvl === 1 ? 4 : 5) - i1.bricks);
        if (hasO && lvl === 1 && per < 1.9) fail(name + ' L1 ratio ' + per);
      }
      // lose test: park paddle(s) in the corner so the ball falls
      if (hasR || name === 'none') {
        await page.evaluate(() => { clearInterval(window.__bot); });
        const l0 = (await info()).lives; let sawReload = false, droppedBeforeLife = false;
        const t0 = Date.now();
        while (Date.now() - t0 < 14000) {
          await page.evaluate(() => { window.__bo.px = hasMerge() ? 300 : 0; function hasMerge() { return window.__bo.pads.length === 2; } });
          const i = await info();
          if (i.reloads === 0 && hasR) sawReload = true;
          if (i.lives < l0 || i.st !== 'play') break;
          await page.waitForTimeout(100);
        }
        const i2 = await info();
        if (hasR && !sawReload) fail(name + ' L' + lvl + ' hot reload never triggered');
        console.log(name, 'L' + lvl, 'reload test: lives', l0, '->', i2.lives, 'reloadsLeft', i2.reloads);
      }
      console.log(name, 'L' + lvl, JSON.stringify(i1), errors.length ? 'ERRORS ' + errors.join(' | ') : 'ok');
      if (errors.length) bad++;
      await page.close();
    }
    await browser.close(); process.exit(bad ? 1 : 0);
  })();
} else (async () => {
  const query = (process.argv[2] || 'game=breakout') + '&bo_test=1';
  const mode = process.argv[3] || 'bot';
  const shots = path.join(__dirname, 'shots', 'breakout'); fs.mkdirSync(shots, { recursive: true });
  const tag = (process.argv[4] || mode);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?' + query);
  await page.waitForTimeout(300);
  if (await page.evaluate(() => FV.debug.state) === 'title') await page.keyboard.press('Space');
  await page.waitForTimeout(3200);
  console.log('state', await page.evaluate(() => FV.debug.state));
  const lives0 = await page.evaluate(() => FV.debug.run.lives);
  if (mode === 'bot') {
    // Bot: teleport paddle under lowest descending ball (with an offset so it varies angles).
    await page.evaluate(() => { window.__botTimer = setInterval(() => { const t = window.__bo; if (!t) return;
      let b = null; for (const x of t.balls) if (!b || x.y > b.y) b = x; if (b) t.px = b.x - t.pw / 2 + Math.sin(performance.now() / 400) * t.pw * 0.35; }, 16); });
    const t0 = Date.now(); let shot = 0;
    while (Date.now() - t0 < 90000) {
      const st = await page.evaluate(() => FV.debug.state);
      if (st !== 'play') { console.log('left play ->', st, 'after', ((Date.now() - t0) / 1000).toFixed(1), 's'); break; }
      if (shot++ === 8) await page.screenshot({ path: path.join(shots, tag + '-play.png') });
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(shots, tag + '-after.png') });
    console.log('final state', await page.evaluate(() => FV.debug.state));
  } else {
    // lose: park the paddle in a corner and wait
    await page.evaluate(() => { window.__bo.px = 0; });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shots, tag + '-serve.png') });
    await page.evaluate(() => { window.__bo.px = 0; });
    const t0 = Date.now();
    while (Date.now() - t0 < 8000 && await page.evaluate(() => FV.debug.run.lives) === lives0) { await page.evaluate(() => { window.__bo.px = 0; }); await page.waitForTimeout(100); }
    console.log('lives', lives0, '->', await page.evaluate(() => FV.debug.run.lives), 'balls', await page.evaluate(() => window.__bo.balls.length));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(shots, tag + '-reserve.png') });
  }
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
