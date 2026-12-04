// Stack check. Usage: node tools/check-stack.js
// Cases: clears each stage with a scripted player, screenshots mid-play to tools/shots/stack/, measures time
// to clear, checks a miss costs a life, each card's effect, mutators, and fails on console errors.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, 'shots', 'stack'); fs.mkdirSync(shots, { recursive: true });
const CASES = [
  { q: 'game=stack&level=1&projects=1', name: 'l1-alpha', clear: true },
  { q: 'game=stack&level=2&projects=1', name: 'l2-beta', clear: true },
  { q: 'game=stack&level=3&projects=1', name: 'l3-test', clear: true },
  { q: 'game=stack&level=4&projects=1', name: 'l4-pre', clear: true },
  { q: 'game=stack&level=8&perks=big,multi,magnet,fast,small', name: 'l8-perks', clear: false },
  { q: 'game=stack&level=3&projects=1&mut=lag', name: 'l3-lag', clear: true },
  { q: 'game=stack&level=4&projects=1&mut=dark', name: 'l4-dark', clear: true },
  { q: 'game=stack&level=3&projects=1&mut=mirror', name: 'l3-mirror', clear: true },
  { q: 'game=stack&level=4&projects=1&perks=stack_scaffold,stack_plumb,stack_leverage', name: 'l4-cards', clear: true },
];

// Runs in the page. `err` = how many px off the bot is willing to drop (so it makes slices on purpose).
function installBot(err, lagMs) {
  window.__bot = setInterval(() => {
    if (FV.debug.state !== 'play' || !FV.debug.stack) return;
    const s = FV.debug.stack();
    if (s.lock > 0 || s.done) return;
    const dx = s.sx - s.tx + s.dir * s.speed * (lagMs || 0) / 1000;   // lead the block when inputs are late
    const step = s.speed / 60 * 1.2;
    if (Math.abs(dx - err) <= Math.max(step, 3)) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));
    }
  }, 8);
}

(async () => {
  const browser = await chromium.launch();
  let failed = false;
  const open = async (q, errors) => {
    const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
    page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?' + q);
    await page.waitForFunction(() => FV.debug && FV.debug.state === 'play' && FV.debug.stack, null, { timeout: 8000 });
    return page;
  };
  for (const c of CASES) {
    const errors = [];
    const page = await open(c.q, errors);
    await page.evaluate(`(${installBot.toString()})(...${JSON.stringify([c.name.includes('l1') ? 5 : 3, c.name.includes('lag') ? 110 : 0])})`);
    void ([c.name.includes('l1') ? 5 : 3, c.name.includes('lag') ? 110 : 0]);
    const t0 = Date.now();
    let shot = false, end = 'timeout';
    for (let i = 0; i < 120; i++) {
      await page.waitForTimeout(250);
      if (!shot && Date.now() - t0 > 7000) { shot = true; await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '.png') }); }
      const st = await page.evaluate(() => FV.debug.state);
      if (st !== 'play') { end = st; break; }
    }
    if (!shot) await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '.png') }).catch(() => {});
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const info = await page.evaluate(() => ({ lives: FV.debug.run.lives, score: FV.debug.run.score }));
    console.log(c.name.padEnd(10), 'ended:', end.padEnd(8), 'after', secs + 's', JSON.stringify(info));
    if (c.clear && end !== 'cleared' && end !== 'perk' && end !== 'win') { console.log('  FAIL: did not clear'); failed = true; }
    if (errors.length) { console.log('  ERRORS:\n  ' + errors.join('\n  ')); failed = true; }
    await page.close();
  }
  // A miss costs a life: wait for the block to be furthest from the tower, then drop.
  for (const lvl of [1, 3]) {
    const errors = [];
    const page = await open('game=stack&level=' + lvl, errors);
    const before = await page.evaluate(() => FV.debug.run.lives);
    await page.evaluate(() => { window.__m = setInterval(() => { const s = FV.debug.stack(); if (s.lock <= 0 && Math.abs(s.sx - s.tx) > s.sw + 6) { window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' })); } }, 8); });
    await page.waitForTimeout(3500);
    await page.evaluate(() => clearInterval(window.__m));
    const after = await page.evaluate(() => FV.debug.run.lives);
    const ok = after < before && !errors.length;
    console.log('miss l' + lvl, 'lives', before, '->', after, ok ? 'OK' : 'FAIL', errors.join('|'));
    if (!ok) failed = true;
    await page.close();
  }
  // Card effects: drop once at a chosen offset and read the result.
  const effect = async (name, q, off, read, ok) => {
    const errors = [];
    const page = await open(q, errors);
    await page.evaluate(o => {
      window.__before = FV.debug.stack();
      window.__e = setInterval(() => { const s = FV.debug.stack(); if (s.lock > 0) return;
        const step = s.speed / 60 * 1.1;
        if (Math.abs((s.sx - s.tx) - o) <= step) { clearInterval(window.__e); window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' })); } }, 4);
    }, off);
    await page.waitForTimeout(2500);
    const r = await page.evaluate(() => ({ b: window.__before, a: FV.debug.stack() }));
    const pass = ok(r) && !errors.length;
    console.log('effect', name.padEnd(18), read(r), pass ? 'OK' : 'FAIL', errors.join('|'));
    if (!pass) failed = true;
    await page.close();
  };
  for (const l of [1, 2, 3, 4]) {
    const q = 'game=stack&projects=1&level=' + l;
    if (l >= 2) {
      await effect('plain-slice-l' + l, q, 40, r => 'topW ' + r.a.topW.toFixed(1), r => Math.abs(r.a.topW - (r.b.topW - 40)) < 8 && r.a.n === 2);
      await effect('scaffold-l' + l, q + '&perks=stack_scaffold', 40, r => 'topW ' + r.a.topW.toFixed(1), r => Math.abs(r.a.topW - (r.b.topW - 20)) < 8 && r.a.n === 2);
    }
    await effect('leverage-l' + l, q + '&perks=stack_leverage', 0, r => 'base ' + r.b.base.toFixed(0) + ' count ' + r.a.count, r => r.b.base < 150 && r.a.count === 2);
    if (l >= 2) {
      await effect('plumb-l' + l, q + '&perks=stack_plumb', 0, r => 'tol ' + r.b.tol + ' streak ' + r.a.streak, r => r.b.tol === (l >= 3 ? 10 : 6) && (l < 3 || r.a.streak === 1));
      await effect('noplumb-l' + l, q, 0, r => 'tol ' + r.b.tol, r => r.b.tol === (l >= 3 ? 4 : 0));
    }
  }
  console.log(failed ? 'FAILED' : 'ALL OK');
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
