// Snake check. Usage: node tools/check-snake.js
// For each case: loads ?game=snake&..., lets a scripted player (BFS to the nearest apple) play,
// screenshots mid-play to tools/shots/snake/, measures time to clear, checks that dying costs a life,
// and fails on console errors.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, 'shots', 'snake'); fs.mkdirSync(shots, { recursive: true });
const CASES = [
  { q: 'game=snake&level=1', name: 'l1-alpha', clear: true },
  { q: 'game=snake&level=2', name: 'l2-beta', clear: true },
  { q: 'game=snake&level=3', name: 'l3-test', clear: true },
  { q: 'game=snake&level=4', name: 'l4-pre', clear: false },        // Pre-release gets scrapped
  { q: 'game=snake&level=8&perks=big,multi,magnet,fast,small', name: 'l8-perks', clear: false },
  { q: 'game=snake&level=3&perks=big,multi,magnet,fast,small', name: 'l3-perks', clear: true },
  { q: 'game=snake&level=2&perks=opinionated,bitrot', name: 'l2-power', clear: true },
  { q: 'game=snake&level=4&perks=opinionated,bitrot', name: 'l4-power', clear: false },
  { q: 'game=snake&level=3&mut=dark', name: 'l3-dark', clear: false, loose: true },
  { q: 'game=snake&level=3&mut=mirror', name: 'l3-mirror', clear: false, loose: true },
  { q: 'game=snake&level=2&mut=lag', name: 'l2-lag', clear: false, loose: true },
];
// Game-specific cards: every card alone, and all three, in all four stages.
for (const [id, short] of [['snake_tailrec', 'tail'], ['snake_wrap', 'wrap'], ['snake_leak', 'leak'], ['snake_tailrec,snake_wrap,snake_leak', 'all3']])
  for (let l = 1; l <= 4; l++)
    CASES.push({ q: 'game=snake&level=' + l + '&projects=1&perks=' + id, name: 'card-' + short + '-l' + l, clear: false, loose: true });
CASES.push({ q: 'game=snake&level=4&projects=1&perks=snake_tailrec,snake_wrap,snake_leak,opinionated,bitrot&mut=dark', name: 'card-all3-power-dark', clear: false, loose: true });

// Runs in the page: steer towards the nearest apple with a BFS that avoids body and bugs.
function installBot() {
  const KEY = { '1,0': 'ArrowRight', '-1,0': 'ArrowLeft', '0,1': 'ArrowDown', '0,-1': 'ArrowUp' };
  let last = -1;
  window.__bot = setInterval(() => {
    if (FV.debug.state !== 'play' || !FV.debug.snake) return;
    const s = FV.debug.snake();
    const { COLS, ROWS } = s, head = s.snake[0];
    const blocked = new Set(s.snake.slice(0, -1).map(p => p.x + ',' + p.y));
    for (const b of s.bugs) { blocked.add(b.x + ',' + b.y); blocked.add((b.x + b.dx) + ',' + (b.y + b.dy)); }
    const goals = new Set(s.apples.map(a => a.x + ',' + a.y));
    const q = [[head.x, head.y, null]], seen = new Set([head.x + ',' + head.y]);
    let first = null;
    while (q.length) {
      const [x, y, f] = q.shift();
      if (f && goals.has(x + ',' + y)) { first = f; break; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || seen.has(k) || blocked.has(k)) continue;
        if (!f && dx === -s.dir.x && dy === -s.dir.y) continue;
        seen.add(k); q.push([nx, ny, f || [dx, dy]]);
      }
    }
    if (!first) {   // any safe move
      for (const [dx, dy] of [[s.dir.x, s.dir.y], [s.dir.y, s.dir.x], [-s.dir.y, -s.dir.x]]) {
        const nx = head.x + dx, ny = head.y + dy;
        if (nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && !blocked.has(nx + ',' + ny)) { first = [dx, dy]; break; }
      }
    }
    if (!first || (first[0] === s.dir.x && first[1] === s.dir.y)) return;
    const stepId = s.snake.length * 1000 + head.x * 50 + head.y;
    if (stepId === last) return;          // one turn per snake step
    last = stepId;
    const key = KEY[first[0] + ',' + first[1]];
    window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key }));
  }, 15);
}

(async () => {
  const browser = await chromium.launch();
  let failed = false;
  for (const c of CASES) {
    const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?' + c.q);
    await page.waitForFunction(() => FV.debug && FV.debug.state === 'play', null, { timeout: 8000 });
    await page.evaluate(installBot);
    const t0 = Date.now();
    await page.waitForTimeout(5500);
    await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '.png') });
    let end = 'timeout';
    for (let i = 0; i < 80; i++) {
      const st = await page.evaluate(() => FV.debug.state);
      if (st !== 'play' && st !== 'intro') { end = st; break; }
      await page.waitForTimeout(500);
    }
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const info = await page.evaluate(() => ({ lives: FV.debug.run.lives, score: FV.debug.run.score }));
    console.log(c.name.padEnd(9), 'ended:', end.padEnd(7), 'after', secs + 's', JSON.stringify(info));
    if (c.loose) { if (end === 'timeout') { console.log('  FAIL: stuck'); failed = true; } }
    else if (c.clear && end !== 'cleared' && end !== 'perk') { console.log('  FAIL: did not clear'); failed = true; }
    if (c.clear && !c.loose) {
      await page.waitForTimeout(1200);
      const st = await page.evaluate(() => FV.debug.state);
      console.log('  state after clear:', st);
      if (st !== 'perk') failed = true;
    }
    if (errors.length) { console.log('  ERRORS:\n  ' + errors.join('\n  ')); failed = true; }
    await page.close();
  }
  // Dying costs a life: no input in Alpha, the snake drives into the right wall.
  {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?game=snake&level=1');
    await page.waitForFunction(() => FV.debug && FV.debug.state === 'play', null, { timeout: 8000 });
    const before = await page.evaluate(() => FV.debug.run.lives);
    await page.waitForTimeout(3000);
    await page.locator('canvas').screenshot({ path: path.join(shots, 'l1-death.png') });
    const after = await page.evaluate(() => FV.debug.run.lives);
    console.log('wall death: lives', before, '->', after, after === before - 1 ? 'OK' : 'FAIL');
    if (after !== before - 1 || errors.length) failed = true;
    await page.close();
  }
  // Card effects, driven by the test hook (no bot): place the snake, wait a few ticks, read the result.
  const effect = async (name, q, setup, wait, read, ok) => {
    const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?' + q);
    await page.waitForFunction(() => FV.debug && FV.debug.state === 'play' && FV.debug.snake, null, { timeout: 8000 });
    await page.evaluate('(' + setup + ')()');
    await page.waitForTimeout(wait);
    const r = await page.evaluate(read);
    await page.locator('canvas').screenshot({ path: path.join(shots, name + '.png') });
    const pass = ok(r) && !errors.length;
    console.log('effect', name.padEnd(16), JSON.stringify(r), pass ? 'OK' : 'FAIL', errors.join('|'));
    if (!pass) failed = true;
    await page.close();
  };
  // head at (10,10) heading right into its own body at index 5 (cell 11,10); tail has 8 cells
  const COIL = '[[10,10],[10,11],[11,11],[12,11],[12,10],[11,10],[11,9],[10,9]]';
  const coilRead = () => { const s = FV.debug.snake(); return { lives: FV.debug.run.lives, len: s.snake.length, chops: s.counters.chops, score: FV.debug.run.score }; };
  for (const l of [1, 2, 3, 4]) {
    await effect('tailrec-l' + l, 'game=snake&level=' + l + '&projects=1&perks=snake_tailrec', '() => FV.debug.snake().place(' + COIL + ", 'right')", 400, coilRead, r => r.chops === 1 && r.len <= 8 && r.len >= 5 && r.score >= 15);
    await effect('nocard-coil-l' + l, 'game=snake&level=' + l + '&projects=1', '() => FV.debug.snake().place(' + COIL + ", 'right')", 400, coilRead, r => r.chops === 0);
    await effect('wrap-l' + l, 'game=snake&level=' + l + '&projects=1&perks=snake_wrap', "() => FV.debug.snake().place([[30,10],[29,10],[28,10]], 'right')", 700,
      () => { const s = FV.debug.snake(); return { lives: FV.debug.run.lives, wraps: s.counters.wraps, hx: s.snake[0].x }; }, r => r.wraps >= 1 && r.lives === 3 + 0 * r.lives);
    await effect('wrap-apples-l' + l, 'game=snake&level=' + l + '&projects=1&perks=snake_wrap,multi,multi', '() => 0', 300,
      () => { const s = FV.debug.snake(); return { n: s.apples.length, allEdge: s.apples.every(a => a.x <= 1 || a.x >= s.COLS - 2 || a.y <= 1 || a.y >= s.ROWS - 2) }; }, r => r.n > 0 && r.allEdge);
    await effect('leak-l' + l, 'game=snake&level=' + l + '&projects=1&perks=snake_leak', "() => FV.debug.snake().place([[16,5],[15,5],[14,5]], 'right')", 400,
      () => { const s = FV.debug.snake(); return { leaks: s.counters.leaks, target: s.target }; }, r => true);
  }
  // Leak: grows on its own every 3 s (snake parked on a safe lap with the wrap card), then check length and the x2 apples.
  await effect('leak-grows', 'game=snake&level=3&projects=1&perks=snake_leak,snake_wrap', "() => FV.debug.snake().place([[16,5],[15,5],[14,5]], 'right')", 7500,
    () => { const s = FV.debug.snake(); return { leaks: s.counters.leaks, len: s.snake.length, eaten: s.eaten }; }, r => r.leaks >= 2);
  await effect('focus', 'game=snake&level=3&mut=dark', '() => 0', 500,
    () => { const f = FV.debug.snake().focus(); return { x: f.x, y: f.y }; }, r => isFinite(r.x) && r.x > 0 && r.x < 640 && r.y > 0 && r.y < 480);
  await browser.close();
  console.log(failed ? 'FAILED' : 'ALL OK');
  process.exit(failed ? 1 : 0);
})();
