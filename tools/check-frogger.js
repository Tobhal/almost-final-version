const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, 'shots', 'frogger'); fs.mkdirSync(shots, { recursive: true });
async function open(browser, query) {
  const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?' + query + '&frogtest=1');
  await page.waitForTimeout(300);
  if (await page.evaluate(() => FV.debug.state) === 'title') await page.keyboard.press('Space');
  await page.waitForTimeout(3200);
  return { page, errors };
}
// in-page bot: hops up when the cell ahead is clear for the next ~0.6 s
const BOT = `(() => {
  const d = window.__frogger; const bot = { stop: false };
  const dispatch = (t, k) => window.dispatchEvent(new KeyboardEvent(t, { code: k, key: k, bubbles: true }));
  function clear(row, x, hit, T) {
    const lane = d.lanes.find(l => l.row === row); if (!lane) return true;
    const sp = lane.base * d.spd;
    for (const c of lane.cars) for (let t = 0; t <= T; t += 0.05) {
      const cx = c.x + lane.dir * sp * t;
      for (const off of [0, -d.loop, d.loop]) if (cx + off < x + hit/2 + 6 && cx + off + c.w > x - hit/2 - 6) return false;
    }
    return true;
  }
  setInterval(() => {
    if (bot.stop || d.cd > 0) return;
    const x = d.gx * d.CELL + d.CELL / 2, press = k => { dispatch('keydown', k); setTimeout(() => dispatch('keyup', k), 30); };
    if (!clear(d.gy, x, d.hit, 0.5)) {                      // about to be hit where we stand: go up if clear, else retreat
      if (clear(d.gy - 1, x, d.hit, 0.4)) press('ArrowUp'); else if (d.gy < 11 && clear(d.gy + 1, x, d.hit, 0.4)) press('ArrowDown');
      return;
    }
    if (clear(d.gy - 1, x, d.hit, 0.7)) press('ArrowUp');
  }, 20);
  window.__bot = bot;
})()`;
(async () => {
  const browser = await chromium.launch();
  let fail = false;
  // 1. bot clears each stage, timed; screenshot mid-play
  for (const lv of [1, 2, 3, 4]) {
    const { page, errors } = await open(browser, 'game=frogger&level=' + lv);
    await page.evaluate(BOT);
    const t0 = Date.now(); let state;
    for (let i = 0; i < 400; i++) {
      await page.waitForTimeout(250); state = await page.evaluate(() => FV.debug.state); if (state === 'perk' || (lv === 4 && state !== 'play')) break;
      if (i === 24) await page.screenshot({ path: path.join(shots, 'stage' + lv + '.png') });
    }
    const lives = await page.evaluate(() => FV.debug.run.lives);
    console.log('bot level' + lv + ':', state, 'secs', ((Date.now() - t0) / 1000).toFixed(1), 'lives', lives);
    const cr = await page.evaluate(() => window.__frogger ? window.__frogger.crossings : -1); if (lv === 4) console.log('  (pre-release is scrapped by the engine; crossings done', cr, ')'); else if (state !== 'perk') fail = true;
    if (errors.length) { fail = true; console.log(errors); }
    await page.close();
  }
  // 2. blind walking costs a life
  {
    const { page, errors } = await open(browser, 'game=frogger');
    const l0 = await page.evaluate(() => FV.debug.run.lives);
    await page.keyboard.down('ArrowUp');
    let l1 = l0;
    for (let i = 0; i < 60 && l1 === l0; i++) { await page.waitForTimeout(200); l1 = await page.evaluate(() => FV.debug.run.lives); }
    await page.keyboard.up('ArrowUp');
    console.log('blind walk lives', l0, '->', l1, 'gy', await page.evaluate(() => window.__frogger.gy));
    if (l1 >= l0) fail = true;
    if (errors.length) { fail = true; console.log(errors); }
  }
  // 3. no console errors at high difficulty with perks, every polish, and no global hook without the flag
  for (const lv of [1, 2, 3, 4, 8]) {
    const { page, errors } = await open(browser, 'game=frogger&level=' + lv + '&perks=big,multi,magnet,fast,small');
    for (const k of ['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown']) { await page.keyboard.down(k); await page.waitForTimeout(150); await page.keyboard.up(k); }
    await page.waitForTimeout(500);
    if (lv === 8) await page.screenshot({ path: path.join(shots, 'level8.png') });
    console.log('level', lv, 'perks ok, state', await page.evaluate(() => FV.debug.state));
    if (errors.length) { fail = true; console.log(errors); }
    await page.close();
  }
  {
    const page = await browser.newPage();
    await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?game=frogger');
    await page.waitForTimeout(500);
    const has = await page.evaluate(() => 'FV' in window && typeof window.__frogger !== 'undefined');
    console.log('hook without flag:', has); if (has) fail = true;
    await page.close();
  }
  // 4. game-specific cards: no console errors in every stage with each card and all three; screenshot of each
  const CARDS = ['frogger_jaywalk', 'frogger_rush', 'frogger_zebra'];
  for (const set of [...CARDS.map(c => [c]), CARDS]) {
    for (const lv of [1, 2, 3, 4]) {
      const { page, errors } = await open(browser, 'game=frogger&level=' + lv + '&projects=1&perks=' + set.join(','));
      await page.evaluate(BOT);
      await page.keyboard.down('Space'); await page.waitForTimeout(700); await page.keyboard.up('Space');
      await page.waitForTimeout(900);
      const info = await page.evaluate(() => ({ s: FV.debug.state, r: window.__frogger.rush, j: window.__frogger.jay, z: window.__frogger.zebra }));
      await page.screenshot({ path: path.join(shots, 'cards-' + (set.length === 3 ? 'all' : set[0].replace('frogger_', '')) + '-L' + lv + '.png') });
      console.log('cards', set.map(c => c.replace('frogger_', '')).join('+'), 'L' + lv, JSON.stringify(info));
      if (!info.r === !set.includes('frogger_rush') && !info.j === !set.includes('frogger_jaywalk') && !info.z === !set.includes('frogger_zebra')) { /* flags match */ } else { fail = true; console.log('card flags wrong'); }
      if (errors.length) { fail = true; console.log(errors); }
      await page.close();
    }
  }
  // 5. effects, driven with the test hook (tp = teleport the frog onto a cell)
  // park every vehicle on the far side, moving away from column 8, so a teleported frog is not hit by accident
  const PARK = `(() => { for (const l of window.__frogger.lanes) l.cars.forEach((c, k) => { c.x = l.dir > 0 ? 540 + k * 4 : 90 - k * 4; }); })()`;
  const overlapCar = (rowIdx) => `(() => { const d = window.__frogger, l = d.lanes[${rowIdx}]; d.tp(l.row, 8); const c = l.cars[0]; c.x = d.px - c.w / 2; return l.row; })()`;
  for (const lv of [1, 2, 3, 4]) {
    // jaywalk: first hit throws forward, second costs a life
    {
      const { page, errors } = await open(browser, 'game=frogger&level=' + lv + '&projects=1&perks=frogger_jaywalk');
      const lives0 = await page.evaluate(() => FV.debug.run.lives);
      const row = await page.evaluate(overlapCar(2)); await page.waitForTimeout(150);
      const a = await page.evaluate(() => ({ lives: FV.debug.run.lives, gy: window.__frogger.gy, used: window.__frogger.jayUsed }));
      if (lv === 3) await page.screenshot({ path: path.join(shots, 'effect-jaywalk.png') });
      await page.waitForTimeout(900);
      const row2 = await page.evaluate(overlapCar(3)); await page.waitForTimeout(200);
      const b = await page.evaluate(() => FV.debug.run.lives);
      const ok = a.lives === lives0 && a.gy === row - 1 && a.used && b === lives0 - 1;
      console.log('jaywalk L' + lv, 'lives', lives0, '->', a.lives, '->', b, 'gy', row, '->', a.gy, ok ? 'ok' : 'FAIL'); if (!ok) fail = true;
      if (errors.length) { fail = true; console.log(errors); }
      await page.close();
    }
    // without the card the same hit costs a life
    {
      const { page } = await open(browser, 'game=frogger&level=' + lv + '&projects=1');
      const lives0 = await page.evaluate(() => FV.debug.run.lives);
      await page.evaluate(overlapCar(2)); await page.waitForTimeout(150);
      const l1 = await page.evaluate(() => FV.debug.run.lives);
      console.log('baseline hit L' + lv, lives0, '->', l1, l1 === lives0 - 1 ? 'ok' : 'FAIL'); if (l1 !== lives0 - 1) fail = true;
      await page.close();
    }
    // rush: more vehicles, a crossing counts double (progress and score)
    {
      const base = await open(browser, 'game=frogger&level=' + lv + '&projects=1');
      const rushed = await open(browser, 'game=frogger&level=' + lv + '&projects=1&perks=frogger_rush');
      const count = p => p.evaluate(() => window.__frogger.lanes.reduce((n, l) => n + l.cars.length, 0));
      const cross = async p => {
        const s0 = await p.evaluate(() => FV.debug.run.score);
        await p.evaluate(PARK); await p.evaluate(() => window.__frogger.tp(1, 8)); await p.keyboard.down('ArrowUp'); await p.waitForTimeout(450); await p.keyboard.up('ArrowUp');
        return p.evaluate(s0 => ({ c: window.__frogger.crossings, s: FV.debug.run.score - s0 }), s0);
      };
      const nb = await count(base.page), nr = await count(rushed.page), cb = await cross(base.page), cr = await cross(rushed.page);
      if (lv === 3) await rushed.page.screenshot({ path: path.join(shots, 'effect-rush.png') });
      const ok = nr >= nb * 1.6 && cr.c > cb.c && cr.s >= cb.s * 2 - 1;
      console.log('rush L' + lv, 'vehicles', nb, '->', nr, 'crossing progress', cb.c, '->', cr.c, 'score', cb.s, '->', cr.s, ok ? 'ok' : 'FAIL'); if (!ok) fail = true;
      for (const o of [base, rushed]) { if (o.errors.length) { fail = true; console.log(o.errors); } await o.page.close(); }
    }
    // zebra: holding Space brakes the lane, the meter drains, locks, recharges
    {
      const { page, errors } = await open(browser, 'game=frogger&level=' + lv + '&projects=1&perks=frogger_zebra');
      await page.evaluate(PARK); await page.evaluate(() => { const d = window.__frogger; d.tp(d.LANES[2], 8); });
      const before = await page.evaluate(() => window.__frogger.lanes.find(l => l.row === window.__frogger.gy).br);
      await page.keyboard.down('Space'); await page.waitForTimeout(500);
      const mid = await page.evaluate(() => { const d = window.__frogger; return { br: d.lanes.find(l => l.row === d.gy).br, on: d.zOn, m: d.zMeter }; });
      if (lv === 3) await page.screenshot({ path: path.join(shots, 'effect-zebra.png') });
      await page.waitForTimeout(1200);
      const empty = await page.evaluate(() => { const d = window.__frogger; return { br: d.lanes.find(l => l.row === d.gy).br, on: d.zOn, m: d.zMeter }; });
      await page.keyboard.up('Space'); await page.waitForTimeout(2000);
      const back = await page.evaluate(() => window.__frogger.zMeter);
      const ok = before > 0.95 && mid.br < 0.3 && mid.on && empty.m < 0.3 && !empty.on && empty.br > 0.9 && back > 0.4;
      console.log('zebra L' + lv, 'br', before.toFixed(2), '->', mid.br.toFixed(2), 'meter', mid.m.toFixed(2), '->', empty.m.toFixed(2), '-> recharge', back.toFixed(2), ok ? 'ok' : 'FAIL'); if (!ok) fail = true;
      if (errors.length) { fail = true; console.log(errors); }
      await page.close();
    }
  }
  // 6. mutators, with and without the cards: mirror, lag, dark
  for (const mut of ['mirror', 'lag', 'dark']) {
    for (const lv of [2, 3, 4]) {
      const { page, errors } = await open(browser, 'game=frogger&level=' + lv + '&projects=1&mut=' + mut + '&perks=' + CARDS.join(','));
      await page.evaluate(BOT); await page.waitForTimeout(2500);
      const m = await page.evaluate(() => FV.debug.mutator && FV.debug.mutator.id);
      if (lv === 3 || mut === 'dark') await page.screenshot({ path: path.join(shots, 'mut-' + mut + '-L' + lv + '.png') });
      console.log('mut', mut, 'L' + lv, 'active:', m, errors.length ? errors : 'no errors'); if (errors.length) fail = true;
      await page.close();
    }
  }
  console.log(fail ? 'FAIL' : 'OK');
  await browser.close(); process.exit(fail ? 1 : 0);
})();
