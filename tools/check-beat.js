// BEAT check. Usage: node tools/check-beat.js
// A scripted player presses the right arrow as each note reaches the line. For each case it
// screenshots mid-play to tools/shots/beat/, measures time to clear and fails on console errors.
// Also: idling costs a life, a single miss does not, the three cards work, allowed mutators run,
// and every scheduled music event lands on its slot of the beat clock.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, 'shots', 'beat'); fs.mkdirSync(shots, { recursive: true });
const URL = 'file://' + path.join(__dirname, '..', 'index.html') + '?';
const KEYS = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'];

// In the page: press each note's key when it reaches the line. opts.skip = note ids to leave alone.
function installBot(opts) {
  const KEYS = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'];
  const done = new Set();
  window.__skipped = 0;
  window.__bot = setInterval(() => {
    if (FV.debug.state !== 'play' || !FV.debug.beat) return;
    const b = FV.debug.beat();
    for (const n of b.notes) {
      if (done.has(n.id) || n.t - b.songTime > 0.012) continue;
      done.add(n.id);
      if (n.lane === b.demo) continue;
      if (opts.skipFirst && window.__skipped < opts.skipFirst && n.t > 2) { window.__skipped++; continue; }
      if (opts.space) { window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' })); continue; }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: KEYS[n.lane] }));
      setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: KEYS[n.lane] })), 40);
    }
  }, 4);
}

async function open(browser, q) {
  const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(URL + q);
  await page.waitForFunction(() => FV.debug && FV.debug.state === 'play', null, { timeout: 8000 });
  return { page, errors };
}
const peek = page => page.evaluate(() => { const b = FV.debug.beat(); delete b.audio; delete b.notes; return Object.assign(b, { lives: FV.debug.run.lives, state: FV.debug.state }); });

// Every music event must be played on the update step that crosses its slot (at most one 1/60 step late).
function checkAudio(log, label) {
  const sched = log.filter(e => e.kind !== 'lead' && e.kind !== 'thud');
  const late = sched.map(e => e.at - e.due);
  const worst = Math.max(0, ...late), early = Math.min(0, ...late);
  const kinds = {};
  for (const e of sched) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  const offBeat = sched.filter(e => (e.kind === 'click' || e.kind === 'kick') && ((e.slot % 2) + 2) % 2 !== 0).length;
  const ok = sched.length === 0 ? null : worst <= 1 / 60 + 1e-6 && early >= -1e-9 && offBeat === 0;
  console.log('  audio ' + label + ': ' + sched.length + ' scheduled ' + JSON.stringify(kinds) +
    ' lateness max ' + (worst * 1000).toFixed(1) + 'ms', ok === null ? '(silent)' : ok ? 'OK' : 'FAIL');
  return ok !== false;
}

(async () => {
  const browser = await chromium.launch();
  let failed = false;
  const fail = m => { console.log('  FAIL: ' + m); failed = true; };

  // 1. Scripted player clears each stage.
  const CASES = [
    { q: 'game=beat&level=1&projects=1&mut=none', name: 'l1-alpha', end: ['perk'] },
    { q: 'game=beat&level=2&projects=1&mut=none', name: 'l2-beta', end: ['perk'] },
    { q: 'game=beat&level=3&projects=1&mut=none', name: 'l3-test', end: ['perk'] },
    { q: 'game=beat&level=4&projects=1&mut=none', name: 'l4-pre', end: ['win'] },
    { q: 'game=beat&level=8&projects=1&mut=none&perks=big,multi,magnet,fast,small', name: 'l8-perks', end: ['win', 'perk'] },
    { q: 'game=beat&level=4&projects=1&mut=none&perks=multi,multi,opinionated', name: 'l4-chords', end: ['win'] },
  ];
  for (const c of CASES) {
    const { page, errors } = await open(browser, c.q);
    await page.evaluate(installBot, {});
    const t0 = Date.now();
    await page.waitForTimeout(6500);
    await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '.png') });
    let end = 'timeout', lateShot = false;
    for (let i = 0; i < 100; i++) {
      const st = await page.evaluate(() => FV.debug.state);
      if (!lateShot && st === 'play' && (await page.evaluate(() => FV.debug.beat().fever))) {
        lateShot = true; await page.locator('canvas').screenshot({ path: path.join(shots, c.name + '-fever.png') });
      }
      if (st !== 'play' && st !== 'intro') { end = st; break; }
      await page.waitForTimeout(250);
    }
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const info = await peek(page);
    const audio = await page.evaluate(() => FV.debug.beat().audio);
    console.log(c.name.padEnd(10), 'ended:', end.padEnd(8), 'after', secs + 's',
      JSON.stringify({ bpm: +info.bpm.toFixed(1), hits: info.hits, misses: info.misses, strays: info.strays, target: info.target, lives: info.lives }));
    if (!checkAudio(audio, c.name)) failed = true;
    await page.waitForTimeout(1300);
    const st = await page.evaluate(() => FV.debug.state);
    if (!c.end.includes(st)) fail('expected ' + c.end.join('/') + ', got ' + st);
    if (info.misses > 2) fail('scripted player missed ' + info.misses);
    if (errors.length) fail('errors:\n  ' + errors.join('\n  '));
    await page.close();
  }

  // 2. Doing nothing costs a life, eventually.
  {
    const { page, errors } = await open(browser, 'game=beat&level=1&mut=none');
    const before = await page.evaluate(() => FV.debug.run.lives);
    let t = 0, after = before;
    while (t < 15000 && after === before) { await page.waitForTimeout(250); t += 250; after = await page.evaluate(() => FV.debug.run.lives); }
    const info = await peek(page);
    console.log('idle: lives', before, '->', after, 'after ~' + (t / 1000).toFixed(1) + 's play, misses', info.misses, after === before - 1 ? 'OK' : 'FAIL');
    if (after !== before - 1 || errors.length) failed = true;
    await page.close();
  }
  // 3. A single miss does not.
  {
    const { page, errors } = await open(browser, 'game=beat&level=3&projects=1&mut=none');
    await page.evaluate(installBot, { skipFirst: 1 });
    await page.waitForTimeout(6000);
    const info = await peek(page);
    console.log('single miss: misses', info.misses, 'stability', info.stability.toFixed(2), 'lives', info.lives,
      info.misses === 1 && info.lives === 3 ? 'OK' : 'FAIL');
    if (info.misses !== 1 || info.lives !== 3 || errors.length) failed = true;
    await page.close();
  }

  // 4. Cards.
  {
    // Demo mode: with no input at all, the demo lane's notes are hit by themselves.
    const { page, errors } = await open(browser, 'game=beat&level=2&mut=none&perks=beat_demo');
    await page.waitForTimeout(5000);
    await page.locator('canvas').screenshot({ path: path.join(shots, 'card-demo.png') });
    const info = await peek(page);
    console.log('beat_demo: idle hits', info.hits, 'misses', info.misses, info.hits > 0 ? 'OK' : 'FAIL');
    if (!(info.hits > 0) || errors.length) failed = true;
    await page.close();
  }
  {
    const base = await open(browser, 'game=beat&level=2&mut=none');
    const b0 = await peek(base.page); await base.page.close();
    const { page, errors } = await open(browser, 'game=beat&level=2&mut=none&perks=beat_doubletime');
    await page.evaluate(installBot, {});
    await page.waitForTimeout(5000);
    const info = await peek(page);
    const ratio = info.bpm / b0.bpm, per = info.progress / Math.max(1, info.hits);
    console.log('beat_doubletime: bpm', b0.bpm.toFixed(1), '->', info.bpm.toFixed(1), '(x' + ratio.toFixed(2) + '), progress per hit', per.toFixed(2),
      Math.abs(ratio - 1.4) < 0.01 && per >= 2 ? 'OK' : 'FAIL');
    if (Math.abs(ratio - 1.4) > 0.01 || per < 2 || errors.length) failed = true;
    await page.close();
  }
  {
    // Press any key: only Space is pressed; it hits roughly one note per bar.
    const { page, errors } = await open(browser, 'game=beat&level=3&mut=none&perks=beat_anykey,shield,shield,shield');
    await page.evaluate(installBot, { space: true });
    await page.waitForTimeout(6000);
    await page.locator('canvas').screenshot({ path: path.join(shots, 'card-anykey.png') });
    const info = await peek(page);
    const bars = Math.max(0, info.songTime) / (info.beatDur * 4);
    console.log('beat_anykey: space-only hits', info.hits, 'over', bars.toFixed(1), 'bars', info.hits > 0 && info.hits <= Math.ceil(bars) + 1 ? 'OK' : 'FAIL');
    if (!(info.hits > 0) || info.hits > Math.ceil(bars) + 1 || errors.length) failed = true;
    await page.close();
  }

  // 5. Allowed mutators run without errors (scripted player, a few seconds each).
  for (const [m, lvl] of [['leak', 3], ['crunchweek', 3], ['freeze', 2], ['minify', 2], ['scope', 2], ['logo', 4], ['weekend', 4], ['intern', 3], ['debug', 1]]) {
    const { page, errors } = await open(browser, 'game=beat&projects=1&level=' + lvl + '&mut=' + m);
    await page.evaluate(installBot, {});
    await page.waitForTimeout(7000);
    const mut = await page.evaluate(() => FV.debug.mutator);
    const info = await peek(page);
    console.log('mut ' + m.padEnd(10), 'active:', mut, 'hits', info.hits, 'misses', info.misses, errors.length ? 'ERRORS' : 'OK');
    if (errors.length) { console.log('  ' + errors.join('\n  ')); failed = true; }
    await page.close();
  }

  await browser.close();
  console.log(failed ? 'FAILED' : 'ALL OK');
  process.exit(failed ? 1 : 0);
})();
