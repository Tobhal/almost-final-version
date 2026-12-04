// Artillery check. Usage: node tools/check-artillery.js [only-case-name]
// A scripted player (aims with the game's own trajectory prediction, dodges marked landing spots) plays each
// case; screenshots go to tools/shots/artillery/. Also: standing still costs a life where there is return
// fire, each game card has its effect, allowed mutators run without errors. Fails on console errors.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, 'shots', 'artillery'); fs.mkdirSync(shots, { recursive: true });
const URL = 'file://' + path.join(__dirname, '..', 'index.html') + '?';
const only = process.argv[2];

const CASES = [
  { q: 'game=artillery&level=1&projects=1&mut=none', name: 'l1-alpha', clear: true },
  { q: 'game=artillery&level=2&projects=1&mut=none', name: 'l2-beta', clear: true },
  { q: 'game=artillery&level=3&projects=1&mut=none', name: 'l3-test', clear: true },
  { q: 'game=artillery&level=4&projects=1&mut=none', name: 'l4-pre', clear: true, win: true },
  { q: 'game=artillery&level=8&perks=big,multi,magnet,fast,small', name: 'l8-perks', clear: false },
  { q: 'game=artillery&level=3&projects=1&perks=big,multi,magnet,fast,small&mut=none', name: 'l3-perks', clear: true },
];
const MUTS = ['mirror', 'minify', 'scope', 'leak', 'lag', 'debug', 'weekend', 'crunchweek', 'freeze', 'logo', 'intern'];

function installBot() {
  const press = (key, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key }));
  const held = {};
  const hold = (key, on) => { if (!!held[key] !== on) { held[key] = on; press(key, on); } };
  let plan = null;
  window.__bot = setInterval(() => {
    if (FV.debug.state !== 'play' || !FV.debug.artillery) { for (const k in held) hold(k, false); return; }
    const a = FV.debug.artillery();
    // dodge: any marked landing spot too close
    const threat = a.enemy.find(e => Math.abs(e.tx - a.cannon.x) < 62);
    if (threat) {
      let dir = a.cannon.x < threat.tx ? -1 : 1;
      if (a.cannon.x < 60 && dir < 0) dir = 1; if (a.cannon.x > 175 && dir > 0) dir = -1;
      hold('ArrowLeft', dir < 0); hold('ArrowRight', dir > 0);
      plan = null;
    } else { hold('ArrowLeft', false); hold('ArrowRight', false); }
    if (!a.charging) {
      if (!plan) {
        const alive = a.targets.filter(t => t.alive).sort((p, q) => p.x - q.x);
        outer: for (const t of alive) {
          for (const ang of [a.angle, 45, 55, 65, 35]) {
            let best = null;
            for (let p = 0.22; p <= 0.99; p += 0.01) {
              const r = a.sim(ang, p);
              if (r.hit && r.end) { const d = Math.abs(r.end.x - t.x); if (!best || d < best.d) best = { a: ang, p, d }; }
            }
            if (best) { plan = best; break outer; }
          }
        }
        if (!plan) plan = { a: 50, p: 0.6, d: 0 };
      }
      const da = plan.a - a.angle;
      hold('ArrowUp', da > 0.6); hold('ArrowDown', da < -0.6);
      if (Math.abs(da) <= 0.6 && a.cooldown <= 0 && !threat) hold(' ', true);
    } else {
      hold('ArrowUp', false); hold('ArrowDown', false);
      if (plan && a.chargeDir > 0 && a.charge >= plan.p - 0.006) { hold(' ', false); plan = null; }
      if (!plan) hold(' ', false);
    }
  }, 12);
}

async function open(browser, q) {
  const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(URL + q);
  await page.waitForFunction(() => FV.debug && FV.debug.state === 'play', null, { timeout: 9000 });
  return { page, errors };
}

(async () => {
  const browser = await chromium.launch();
  let failed = false;
  const fail = msg => { console.log('  FAIL: ' + msg); failed = true; };

  for (const c of CASES) {
    if (only && only !== c.name) continue;
    const { page, errors } = await open(browser, c.q);
    await page.evaluate(installBot);
    const t0 = Date.now();
    await page.waitForTimeout(6000);
    await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '.png') });
    let end = 'timeout';
    for (let i = 0; i < 120; i++) {
      const st = await page.evaluate(() => FV.debug.state);
      if (st !== 'play' && st !== 'intro') { end = st; break; }
      if (c.win) { const sm = await page.evaluate(() => FV.debug.artillery && FV.debug.artillery().slowmo); if (sm > 0.6 && sm < 1.2) await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '-killcam.png') }); }
      await page.waitForTimeout(250);
    }
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const info = await page.evaluate(() => ({ lives: FV.debug.run.lives, score: FV.debug.run.score, mut: FV.debug.mutator }));
    console.log(c.name.padEnd(9), 'ended:', end.padEnd(8), 'after', secs + 's', JSON.stringify(info));
    if (c.clear) {
      if (!['cleared', 'perk', 'win'].includes(end)) fail('did not clear');
      await page.waitForTimeout(1300);
      const st = await page.evaluate(() => FV.debug.state);
      console.log('  state after clear:', st);
      if (st !== (c.win ? 'win' : 'perk')) fail('expected ' + (c.win ? 'win' : 'perk'));
    }
    if (errors.length) { console.log('  ERRORS:\n  ' + errors.join('\n  ')); failed = true; }
    await page.close();
  }

  if (!only || only === 'still') {
    // Standing still: no input. Alpha has no return fire; Beta/Test/Pre should cost a life.
    for (const lv of [1, 2, 3, 4]) {
      const { page, errors } = await open(browser, 'game=artillery&projects=1&mut=none&level=' + lv);
      const before = await page.evaluate(() => FV.debug.run.lives);
      await page.waitForTimeout(11000);
      const after = await page.evaluate(() => FV.debug.run.lives);
      const ok = lv === 1 ? after === before : after < before;
      console.log('stand still level', lv, 'lives', before, '->', after, ok ? 'OK' : 'FAIL');
      if (!ok || errors.length) { failed = true; if (errors.length) console.log(errors.join('\n')); }
      if (lv === 2) await page.locator('canvas').screenshot({ path: path.join(shots, 'l2-still.png') });
      await page.close();
    }
  }

  if (!only || only === 'cards') {
    // artillery_debug: the line is drawn in Beta. cluster: shells split. ricochet: shells bounce.
    const checks = [
      { id: 'artillery_debug', lv: 2, test: a => a.lineDrawn && a.showLine },
      { id: 'artillery_cluster', lv: 3, test: a => a.splits > 0 && a.maxShells >= 3 },
      { id: 'artillery_ricochet', lv: 3, test: a => a.bounces > 0 },
      { id: 'none', lv: 2, test: a => !a.lineDrawn && a.splits === 0 && a.bounces === 0 },   // control
    ];
    for (const k of checks) {
      const { page, errors } = await open(browser, 'game=artillery&projects=1&mut=none&level=' + k.lv + (k.id !== 'none' ? '&perks=' + k.id : ''));
      await page.evaluate(installBot);
      await page.waitForTimeout(5000);
      const a = await page.evaluate(() => { const a = FV.debug.artillery(); delete a.sim; return a; });
      const ok = k.test(a);
      await page.locator('canvas').screenshot({ path: path.join(shots, 'card-' + k.id + '.png') });
      console.log('card', k.id.padEnd(20), ok ? 'OK' : 'FAIL', JSON.stringify({ line: a.lineDrawn, splits: a.splits, maxShells: a.maxShells, bounces: a.bounces, kills: a.kills }));
      if (!ok || errors.length) { failed = true; if (errors.length) console.log(errors.join('\n')); }
      await page.close();
    }
  }

  if (!only || only === 'muts') {
    for (const m of MUTS) {
      const { page, errors } = await open(browser, 'game=artillery&projects=1&level=3&mut=' + m);
      await page.evaluate(installBot);
      await page.waitForTimeout(7000);
      const info = await page.evaluate(() => ({ st: FV.debug.state, mut: FV.debug.mutator, kills: FV.debug.artillery ? FV.debug.artillery().kills : -1 }));
      if (m === 'mirror' || m === 'lag') await page.locator('canvas').screenshot({ path: path.join(shots, 'mut-' + m + '.png') });
      console.log('mutator', m.padEnd(11), JSON.stringify(info), errors.length ? 'ERRORS' : 'ok');
      if (errors.length) { console.log('  ' + errors.join('\n  ')); failed = true; }
      await page.close();
    }
  }
  await browser.close();
  console.log(failed ? 'FAILED' : 'ALL OK');
  process.exit(failed ? 1 : 0);
})();
