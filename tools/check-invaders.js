// Usage: node tools/check-invaders.js
// Plays every stage of INVADERS in headless Chromium: a sweeping scripted player per stage
// (clear time + mid-play screenshot), an idle player per stage (time to first hit), and a
// high-difficulty run with upgrades. Fails on console errors.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, 'shots', 'invaders'); fs.mkdirSync(shots, { recursive: true });
const url = q => 'file://' + path.join(__dirname, '..', 'index.html') + '?' + q;
const errors = [];
async function open(browser, q) {
  const page = await browser.newPage({ viewport: { width: 980, height: 560 } });
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(q + ': ' + m.text()); });
  page.on('pageerror', e => errors.push(q + ': pageerror: ' + e.message));
  await page.addInitScript(() => {   // records what the game writes: kill counter, Breaking change banner
    window.__kills = []; window.__bc = 0;
    const ft = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...a) {
      if (typeof t === 'string') {
        let m = /^kills=(\d+)/.exec(t) || /^invaders (\d+) /.exec(t);
        if (m) { const k = +m[1]; if (window.__kills[window.__kills.length - 1] !== k) window.__kills.push(k); }
        if (t.indexOf('BREAKING CHANGE') >= 0) window.__bc++;
      }
      return ft.call(this, t, ...a);
    };
  });
  await page.goto(url(q)); await page.waitForTimeout(300);
  if (await page.evaluate(() => FV.debug.state) === 'title') await page.keyboard.press('Space');
  for (let i = 0; i < 80 && await page.evaluate(() => FV.debug.state) !== 'play'; i++) await page.waitForTimeout(100);
  return page;
}
const st = p => p.evaluate(() => ({ s: FV.debug.state, l: FV.debug.run.lives, sc: FV.debug.run.score }));
const NAMES = ['alpha', 'beta', 'test', 'pre'];

async function sweep(browser, q, shotName, limit) {
  const page = await open(browser, q);
  const t0 = Date.now(); await page.keyboard.down('Space');
  let dir = 'ArrowLeft', shot = false, end;
  while (Date.now() - t0 < limit) {
    end = await st(page);
    if (end.s !== 'play') break;
    await page.keyboard.down(dir); await page.waitForTimeout(800); await page.keyboard.up(dir);
    dir = dir === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    if (shotName && !shot && Date.now() - t0 > 5000) { await page.screenshot({ path: path.join(shots, shotName + '.png') }); shot = true; }
  }
  const secs = (Date.now() - t0) / 1000;
  for (let i = 0; i < 40 && (await st(page)).s === 'cleared'; i++) await page.waitForTimeout(100);
  end = await st(page);
  await page.close();
  return { secs, ...end };
}

const CARDS = ['invaders_friendlyfire', 'invaders_deadcode', 'invaders_breaking'];
// Scripted player for a card: hold Space, sweep left/right (or stand still), screenshot a few times.
async function cardRun(browser, q, name, ms, still) {
  const page = await open(browser, q);
  const l0 = (await st(page)).l, t0 = Date.now(); await page.keyboard.down('Space');
  let dir = 'ArrowLeft', n = 0, lost = null, o;
  while (Date.now() - t0 < ms) {
    o = await st(page); if (o.s !== 'play') break;
    if (o.l < l0 && lost === null) lost = (Date.now() - t0) / 1000;
    if (still) await page.waitForTimeout(250);
    else { await page.keyboard.down(dir); await page.waitForTimeout(400); await page.keyboard.up(dir); dir = dir === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft'; }
    if (name && (Date.now() - t0) > 1500 * (n + 1) && n < 4) { await page.screenshot({ path: path.join(shots, name + '-' + n + '.png') }); n++; }
  }
  const d = await page.evaluate(() => ({ kills: window.__kills, bc: window.__bc }));
  const e = await st(page); await page.close();
  let maxJump = 0; for (let i = 1; i < d.kills.length; i++) maxJump = Math.max(maxJump, d.kills[i] - d.kills[i - 1]);
  return { lost, lives: e.l, state: e.s, maxJump, bc: d.bc, kills: d.kills.length };
}
async function cardChecks(browser) {
  for (let lv = 1; lv <= 4; lv++) {
    for (const c of CARDS.concat([CARDS.join(',')])) {
      const q = 'game=invaders&projects=1&level=' + lv + '&perks=' + c;
      const r = await cardRun(browser, q, c.length < 25 ? c.replace('invaders_', '') + '-L' + lv : 'all-L' + lv, 12000, false);
      console.log('card', c.replace(/invaders_/g, ''), 'L' + lv, JSON.stringify(r));
    }
  }
  // effects, isolated in Alpha (enemies do not shoot there, nothing else can hurt or add kills)
  const base = await cardRun(browser, 'game=invaders&projects=1&level=1', null, 12000, false);
  const ff = await cardRun(browser, 'game=invaders&projects=1&level=1&perks=invaders_friendlyfire', null, 8000, true);
  const dc = await cardRun(browser, 'game=invaders&projects=1&level=1&perks=invaders_deadcode', null, 14000, false);
  const bc = await cardRun(browser, 'game=invaders&projects=1&level=1&perks=invaders_breaking', null, 8000, true);
  console.log('baseline A', JSON.stringify(base)); console.log('friendly fire A (standing still)', JSON.stringify(ff));
  console.log('dead code A', JSON.stringify(dc)); console.log('breaking A', JSON.stringify(bc));
  if (base.lost !== null) errors.push('baseline Alpha lost a life');
  if (base.maxJump > 1 || base.bc) errors.push('baseline Alpha shows card behaviour');
  if (ff.lost === null) errors.push('friendly fire never hurt a standing player');
  if (dc.maxJump < 2) errors.push('dead code never removed an extra invader');
  if (!bc.bc) errors.push('breaking change never fired');
  for (const lv of [2, 3, 4]) for (const m of ['mirror', 'lag']) {
    const r = await cardRun(browser, 'game=invaders&projects=1&level=' + lv + '&mut=' + m + '&perks=' + CARDS.join(','), null, 6000, false);
    console.log('mut', m, 'L' + lv, JSON.stringify(r));
  }
}

(async () => {
  const browser = await chromium.launch();
  if (process.argv[2] === 'cards') { await cardChecks(browser); console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors'); await browser.close(); process.exit(errors.length ? 1 : 0); }
  const results = [];
  // projects=1 makes the first project the last one, so Pre-release is not scrapped mid-test.
  for (let lv = 1; lv <= 4; lv++) {
    const r = await sweep(browser, 'game=invaders&projects=1&level=' + lv, lv + '-' + NAMES[lv - 1], 90000);
    results.push(r);
    console.log('sweep level', lv, NAMES[lv - 1], r.secs.toFixed(1) + 's', JSON.stringify(r));
  }
  for (let lv = 1; lv <= 4; lv++) {
    const page = await open(browser, 'game=invaders&projects=1&level=' + lv);
    const t1 = Date.now(); const l0 = (await st(page)).l; let o;
    const limit = lv === 1 ? 25000 : 60000;
    while (Date.now() - t1 < limit) { o = await st(page); if (o.l < l0 || o.s !== 'play') break; await page.waitForTimeout(400); }
    o = await st(page);
    console.log('idle level', lv, o.l < l0 ? 'first hit after ' + ((Date.now() - t1) / 1000).toFixed(1) + 's' : 'no hit in ' + limit / 1000 + 's', JSON.stringify(o));
    await page.close();
  }
  const r8 = await sweep(browser, 'game=invaders&level=8&perks=big,multi,magnet,fast,small', 'level8-perks', 60000);
  console.log('level 8 + perks', r8.secs.toFixed(1) + 's', JSON.stringify(r8));
  const r5 = await sweep(browser, 'game=invaders&level=5', null, 60000);
  console.log('level 5', r5.secs.toFixed(1) + 's', JSON.stringify(r5));
  await cardChecks(browser);
  const ok = results.slice(0, 3).every(r => r.s === 'perk');
  if (!ok) errors.push('a scripted sweep did not reach the upgrade screen in levels 1-3');
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
