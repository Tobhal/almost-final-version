// TRIAGE check. Usage: node tools/check-triage.js
// Runs a scripted sorter (reaction time ~0.4 s) through each stage, screenshots mid-play to tools/shots/triage/,
// measures time to clear, checks that ignoring the belt costs a life, that each card works, that mutators run.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, 'shots', 'triage'); fs.mkdirSync(shots, { recursive: true });
const URL = 'file://' + path.join(__dirname, '..', 'index.html') + '?';
const CASES = [
  { q: 'game=triage&level=1&projects=1&mut=none', name: 'l1-alpha', clear: true },
  { q: 'game=triage&level=2&projects=1&mut=none', name: 'l2-beta', clear: true },
  { q: 'game=triage&level=3&projects=1&mut=none', name: 'l3-test', clear: true },
  { q: 'game=triage&level=4&projects=1&mut=none', name: 'l4-pre', clear: true },
  { q: 'game=triage&level=8&projects=1&mut=none&perks=big,multi,magnet,fast,small', name: 'l8-perks', clear: true },
  { q: 'game=triage&level=3&projects=1&mut=none&perks=big,multi,magnet,fast', name: 'l3-big', clear: true },
  { q: 'game=triage&level=3&projects=1&mut=none&perks=small,slow', name: 'l3-small', clear: true },
  { q: 'game=triage&level=4&projects=1&mut=none&perks=opinionated,bitrot,triage_hotfix', name: 'l4-power', clear: true },
  { q: 'game=triage&level=3&projects=1&mut=mirror', name: 'm-mirror', clear: false, bot: false },
  { q: 'game=triage&level=3&projects=1&mut=lag', name: 'm-lag', clear: true },
  { q: 'game=triage&level=3&projects=1&mut=dark', name: 'm-dark', clear: true },
  { q: 'game=triage&level=2&projects=1&mut=leak', name: 'm-leak', clear: true },
];
function installBot(wait) {
  let last = 0;
  window.__bot = setInterval(() => {
    if (FV.debug.state !== 'play' || !FV.debug.triage) return;
    const s = FV.debug.triage(), f = s.active;
    if (!f || performance.now() - last < wait) return;
    last = performance.now();
    const key = f.dest < 0 ? 'ArrowLeft' : 'ArrowRight';
    window.dispatchEvent(new KeyboardEvent('keydown', { key })); window.dispatchEvent(new KeyboardEvent('keyup', { key }));
  }, 20);
}
const press = (page, key) => page.evaluate(k => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })); window.dispatchEvent(new KeyboardEvent('keyup', { key: k })); }, key);
async function open(q) {
  const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  await page.goto(URL + q);
  await page.waitForFunction(() => FV.debug && FV.debug.state === 'play', null, { timeout: 9000 });
  return page;
}
let browser, failed = false;
const fail = m => { console.log('  FAIL: ' + m); failed = true; };
(async () => {
  browser = await chromium.launch();
  for (const c of CASES) {
    const page = await open(c.q);
    if (c.bot !== false) await page.evaluate(installBot, 400);
    const t0 = Date.now();
    await page.waitForTimeout(6500);
    await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '.png') });
    let end = 'timeout';
    for (let i = 0; i < 120; i++) {
      const st = await page.evaluate(() => FV.debug.state);
      if (st !== 'play' && st !== 'intro') { end = st; break; }
      await page.waitForTimeout(250);
    }
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const info = await page.evaluate(() => ({ lives: FV.debug.run.lives, score: FV.debug.run.score, mut: FV.debug.mutator }));
    console.log(c.name.padEnd(9), 'ended:', end.padEnd(7), 'after', secs + 's', JSON.stringify(info));
    if (c.clear && end !== 'perk' && end !== 'cleared' && end !== 'win') fail('did not clear');
    if (page.errors.length) fail('ERRORS ' + page.errors.join(' | '));
    await page.close();
  }
  // ignoring the belt costs a life (Alpha: any bug reaching PROD; Beta: a critical)
  for (const lvl of [1, 2]) {
    const page = await open('game=triage&projects=1&mut=none&level=' + lvl);
    const before = await page.evaluate(() => FV.debug.run.lives);
    let after = before;
    for (let i = 0; i < 90 && after === before; i++) { await page.waitForTimeout(500); after = await page.evaluate(() => FV.debug.run.lives); }
    console.log('ignore l' + lvl + ': lives', before, '->', after, 'in', 'about', (page.__n = 0), 's');
    if (after >= before) fail('ignoring cost no life');
    await page.waitForTimeout(600);
    const s = await page.evaluate(() => FV.debug.triage());
    console.log('  belt after hit:', s.tickets.length, 'tickets');
    if (page.errors.length) fail('ERRORS ' + page.errors.join(' | '));
    await page.close();
  }
  // cards
  {   // stamp: Space sorts the front ticket, then cools down
    const page = await open('game=triage&projects=1&mut=none&level=3&perks=triage_stamp');
    await page.waitForFunction(() => FV.debug.triage().active, null, { timeout: 15000 });
    const a = await page.evaluate(() => FV.debug.triage().sorted);
    await press(page, ' '); await page.waitForTimeout(250);
    const b = await page.evaluate(() => FV.debug.triage());
    console.log('stamp: sorted', a, '->', b.sorted, 'cooldown', b.stampCd.toFixed(1));
    if (b.sorted !== a + 1 && b.sorted !== a + 2) fail('stamp did nothing'); if (b.stampCd < 5) fail('no cooldown');
    if (page.errors.length) fail('ERRORS ' + page.errors.join(' | '));
    await page.close();
  }
  {   // ml: with no input, tickets get sorted by themselves
    const page = await open('game=triage&projects=1&mut=none&level=3&perks=triage_ml');
    await page.waitForTimeout(12000);
    const s = await page.evaluate(() => FV.debug.triage());
    console.log('ml: sorted by itself after 12 s:', s.sorted, 'lives', await page.evaluate(() => FV.debug.run.lives));
    if (s.sorted < 1) fail('ml sorted nothing');
    if (page.errors.length) fail('ERRORS ' + page.errors.join(' | '));
    await page.close();
  }
  {   // hotfix: throwing a bug left sorts more than one when several bugs are on the belt
    const page = await open('game=triage&projects=1&mut=none&level=3&perks=triage_hotfix,triage_hotfix');
    let best = 0;
    await page.evaluate(() => {
      window.__hf = 0; window.__last = 0;
      setInterval(() => {
        const s = FV.debug.triage(); if (FV.debug.state !== 'play') return;
        const f = s.active; if (!f) return;
        const bugs = s.tickets.filter(t => t.dest < 0).length;
        if (f.dest < 0 && bugs >= 3 && performance.now() - window.__last > 500) { window.__before = s.sorted; window.__last = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' })); setTimeout(() => { window.__hf = Math.max(window.__hf, FV.debug.triage().sorted - window.__before); }, 60); }
        else if (f.dest > 0 && performance.now() - window.__last > 450) { window.__last = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' })); }
        else if (f.dest < 0 && performance.now() - window.__last > 450 && bugs < 3) { window.__last = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' })); }
      }, 20);
    });
    await page.waitForTimeout(14000);
    best = await page.evaluate(() => window.__hf);
    console.log('hotfix: most tickets sorted by one throw:', best);
    if (best < 2) fail('hotfix never chained (could be luck of the belt)');
    if (page.errors.length) fail('ERRORS ' + page.errors.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log(failed ? 'FAILED' : 'ALL OK');
  process.exit(failed ? 1 : 0);
})();
