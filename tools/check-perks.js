// Upgrade checks. Usage: node tools/check-perks.js
// 1. perks.js loads without console errors; every apply() gives finite stats at every stage.
// 2. Each upgrade with hooks is driven through a real run (FV.debug.win/hurt/scrap) and its effect asserted.
// 3. Cards gated by available() never show before the first scrap, and do show after it.
// 4. Screenshots of the upgrade screen with the longest name and description, in tools/shots/perks/.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const INDEX = 'file://' + path.join(__dirname, '..', 'index.html');
const shots = path.join(__dirname, 'shots', 'perks'); fs.mkdirSync(shots, { recursive: true });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) failures++; };

(async () => {
  const browser = await chromium.launch();
  const perkErrors = [], gameErrors = [];
  async function open(query) {
    const page = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 1 });
    page.on('console', m => {
      if (m.type() !== 'error' || /ERR_FILE_NOT_FOUND/.test(m.text())) return;
      (/upgrade "|perks\.js/.test(m.text()) ? perkErrors : gameErrors).push(query + ': ' + m.text());
    });
    page.on('pageerror', e => {
      const where = (e.stack || '') + e.message;
      (/perks\.js/.test(where) ? perkErrors : /games\//.test(where) ? gameErrors : perkErrors).push(query + ': pageerror ' + e.message);
    });
    await page.goto(INDEX + (query ? '?' + query : ''));
    await page.waitForTimeout(250);
    return page;
  }
  const ev = (page, fn, arg) => page.evaluate(fn, arg);
  // Wait for a state, keeping the player alive (games keep playing unattended).
  async function waitState(page, want, ms = 8000) {
    const t = Date.now();
    while (Date.now() - t < ms) {
      const s = await ev(page, () => { if (FV.debug.run && FV.debug.run.lives < 2 && !window.__keepLow) FV.debug.run.lives = 9; return FV.debug.state; });
      if (s === want) return true;
      await page.waitForTimeout(50);
    }
    return false;
  }
  // Clear the current stage and pick card `pick` (0-based) if an offer appears; ends in 'play' of the next stage.
  async function clearStage(page, pickId) {
    await waitState(page, 'play');
    await ev(page, () => FV.debug.win());
    const t = Date.now();
    while (Date.now() - t < 6000) {
      const s = await ev(page, () => FV.debug.state);
      if (s === 'perk') {
        const i = pickId ? await ev(page, id => FV.debug.offer.indexOf(id), pickId) : 0;
        await page.keyboard.press(String(Math.max(0, i) + 1));
      }
      if (s === 'intro' || s === 'win') break;
      await page.waitForTimeout(40);
    }
    await waitState(page, 'play');
  }
  async function toScrap(page) {   // from wherever we are in project 0, clear to Pre-release and scrap it
    while (await ev(page, () => FV.debug.run.stage) < 3) await clearStage(page);
    await ev(page, () => FV.debug.scrap());
    await waitState(page, 'play', 10000);
  }
  const stats = page => ev(page, () => FV.debug.run.stats);
  // Test-only: offer nothing but 'Backup restored' (+1 life), so picks made on the way do not change stats.
  const onlyLife = page => ev(page, () => FV.perks.forEach(p => { if (p.id !== 'life') p.available = () => false; }));
  const hurtWait = async (page) => { const r = await ev(page, () => FV.debug.hurt()); await page.waitForTimeout(2300); return r; };

  // ------------------------------------------------------------ 1. load + apply
  console.log('1. load and apply');
  let page = await open('');
  const report = await ev(page, () => {
    const out = { count: FV.perks.length, bad: [], ids: FV.perks.map(p => p.id) };
    const base = () => ({ playerSpeed: 1, worldSpeed: 1, goal: 1, size: 1, multi: 1, magnet: 0, power: 0, luck: 0,
      shield: 0, scoreMult: 1, grace: 1, tempo: 1, choices: 3 });
    for (const p of FV.perks) {
      if (!p.apply) continue;
      for (const stage of [0, 1, 2, 3]) for (const lives of [1, 3, 6]) for (const scrapped of [0, 2]) {
        const run = { stage, lives, scrapped, stagesPlayed: 9, score: 0, project: scrapped, perks: [p.id, 'multi', 'multi', 'crunch', 'debt'], memo: {} };
        const s = base();
        try { for (let k = 0; k < (p.max || 3); k++) p.apply(s, run); } catch (e) { out.bad.push(p.id + ' threw: ' + e.message); continue; }
        for (const [k, v] of Object.entries(s)) if (typeof v !== 'number' || !isFinite(v)) out.bad.push(p.id + '.' + k + ' = ' + v);
      }
    }
    const req = ['life', 'shield', 'fast', 'slowworld', 'scope', 'big', 'small', 'multi', 'magnet', 'crunch', 'debt', 'overclock'];
    out.missing = req.filter(id => !out.ids.includes(id));
    out.dupes = out.ids.filter((id, i) => out.ids.indexOf(id) !== i);
    out.longName = FV.perks.reduce((a, p) => p.name.length > a.name.length ? p : a).id;
    out.longDesc = FV.perks.reduce((a, p) => p.desc.length > a.desc.length ? p : a).id;
    out.spoilers = FV.perks.filter(p => !p.available || p.available({ scrapped: 0, perks: ['multi', 'life'], lives: 3 }))
      .filter(p => /scrap|cancel|next game|new project|project|alpha/i.test(p.name + ' ' + p.desc)).map(p => p.id);
    return out;
  });
  ok(report.count >= 28 && report.count <= 32, report.count + ' upgrades registered');
  ok(!report.bad.length, 'every apply() runs and gives finite numbers ' + report.bad.join('; '));
  ok(!report.missing.length && !report.dupes.length, 'original 12 ids present, no duplicate ids');
  ok(!report.spoilers.length, 'no visible card mentions scrapping, projects or Alpha ' + report.spoilers.join(','));
  console.log('  longest name:', report.longName, '| longest desc:', report.longDesc);
  await page.close();

  // ------------------------------------------------------------ 2. hooks in real runs
  console.log('2. hooks');
  // friday: coin flip at pick
  page = await open('game=snake&perks=friday');
  let lives = await ev(page, () => FV.debug.run.lives);
  ok(lives === 5 || lives === 2, 'Deploy on a Friday: lives ' + lives + ' (5 or 2)');
  await page.waitForTimeout(3400);
  await page.close();

  // stage-dependent apply + bitrot + roadmap + marketing + polish
  page = await open('game=snake&perks=bitrot,roadmap,marketing,polish');
  await onlyLife(page);
  await waitState(page, 'play');
  let s = await stats(page);
  ok(s.power === 2 && s.worldSpeed === 1 && s.shield === 0, 'Alpha: bitrot +2 power, roadmap inactive, polish off (' + s.power + ',' + s.worldSpeed + ',' + s.shield + ')');
  ok(Math.abs(s.scoreMult - 0.75) < 1e-9, 'Marketing budget x0.75 outside Pre-release');
  await clearStage(page, 'life'); await clearStage(page, 'life'); s = await stats(page);
  ok(Math.abs(s.worldSpeed - 1.08 * 0.8) < 1e-9, 'Test: bitrot +8% world and polish -20% (' + s.worldSpeed + ')');
  await clearStage(page, 'life'); s = await stats(page);
  ok(s.shield === 1 && s.power === 3 && Math.abs(s.scoreMult - 2) < 1e-9, 'Pre-release: roadmap kicked in, marketing x2 (' + s.shield + ',' + s.power + ',' + s.scoreMult + ')');
  await page.close();

  // pipeline: clean clears shorten, a hit resets
  page = await open('game=snake&perks=pipeline');
  await onlyLife(page);
  await clearStage(page); s = await stats(page);
  ok(Math.abs(s.goal - 0.9 * 0.8) < 1e-9, 'Green pipeline: one clean stage -> goal x0.9 (' + s.goal + ')');
  await clearStage(page); s = await stats(page);
  ok(Math.abs(s.goal - 0.8 * 0.8) < 1e-9, 'Green pipeline: two clean stages -> goal x0.8');
  await hurtWait(page);
  ok(await ev(page, () => FV.debug.run.memo.pipeline.streak) === 0, 'Green pipeline: a hit resets the streak');
  await page.close();

  // abtest: one of the two, and stays the same through the stage
  page = await open('game=snake&perks=abtest');
  await waitState(page, 'play'); s = await stats(page);
  ok(s.worldSpeed === 0.75 || s.worldSpeed === 1.25, 'A/B test: world ' + s.worldSpeed);
  await page.close();

  // copypaste, loadbalancer, stakeholder/opinionated (choices are shown as cards)
  page = await open('game=snake&perks=multi,copypaste,loadbalancer,stakeholder,stakeholder,opinionated');
  await waitState(page, 'play'); s = await stats(page);
  ok(await ev(page, () => FV.debug.run.perks.filter(p => p === 'multi').length) === 2, 'Copied from Stack Overflow: second Duplicate key installed');
  ok(s.multi === 3 && s.power === 2 + 1, 'Load balancer: +1 power per Duplicate key (power ' + s.power + ')');
  ok(s.choices === 4, 'Stakeholder x2 + Opinionated: 4 choices (' + s.choices + ')');
  await ev(page, () => FV.debug.win()); await waitState(page, 'perk');
  ok((await ev(page, () => FV.debug.offer.length)) === 4, '4 cards on the upgrade screen');
  await page.close();

  // skeleton + backoff: read lives at stage start
  page = await open('game=frogger&perks=skeleton,backoff');
  await waitState(page, 'play');
  await ev(page, () => { window.__keepLow = true; FV.debug.run.lives = 1; FV.debug.win(); });
  await waitState(page, 'perk'); await page.keyboard.press('1'); await page.waitForTimeout(300);
  s = await stats(page);
  ok(s.power >= 2 && s.luck >= 2 && Math.abs(s.grace - 2.5) < 1e-9, 'Skeleton crew + Exponential backoff on 1 life (power ' + s.power + ', luck ' + s.luck + ', grace ' + s.grace + ')');
  await page.close();

  // duck: lives lost == hits - floor(hits/3), whoever caused the hits
  page = await open('game=frogger&perks=duck');
  await waitState(page, 'play');
  await ev(page, () => { window.__keepLow = true; FV.debug.run.lives = 20; });
  for (let i = 0; i < 6; i++) await hurtWait(page);
  let r = await ev(page, () => ({ lives: FV.debug.run.lives, hits: FV.debug.run.memo.duck.hits }));
  ok(r.hits >= 6 && 20 - r.lives === r.hits - Math.floor(r.hits / 3), 'Rubber duck: ' + r.hits + ' hits cost ' + (20 - r.lives) + ' lives');
  await page.close();

  // rollback: shield first, then the last-life hit is ignored once, then the run ends
  page = await open('game=frogger&perks=rollback,shield,duck');
  await waitState(page, 'play');
  await ev(page, () => { window.__keepLow = true; FV.debug.run.lives = 1; FV.debug.run.memo.duck = { hits: 0 }; });
  await hurtWait(page);
  r = await ev(page, () => ({ lives: FV.debug.run.lives, used: (FV.debug.run.memo.rollback || {}).used || 0, shield: FV.debug.shield }));
  ok(r.lives === 1 && r.used === 0 && r.shield === 0, 'Rollback: not spent while a shield is left (' + JSON.stringify(r) + ')');
  await hurtWait(page);
  r = await ev(page, () => ({ lives: FV.debug.run.lives, used: FV.debug.run.memo.rollback.used, state: FV.debug.state }));
  ok(r.lives === 1 && r.used === 1, 'Rollback: last-life hit ignored (' + JSON.stringify(r) + ')');
  await hurtWait(page);   // third hit: the duck takes it, rollback must not double-spend
  r = await ev(page, () => ({ lives: FV.debug.run.lives, used: FV.debug.run.memo.rollback.used, state: FV.debug.state }));
  ok(r.lives === 1 && r.used === 1, 'Rubber duck took hit 3, Rollback not spent twice (' + JSON.stringify(r) + ')');
  await ev(page, () => FV.debug.hurt());
  await page.waitForTimeout(200);
  ok(await ev(page, () => FV.debug.state) === 'over', 'then the next hit ends the run');
  await page.close();

  // scrap hooks: severance, womm, postmortem
  page = await open('perks=severance,womm,postmortem');
  await onlyLife(page);
  while (await ev(page, () => FV.debug.run.stage) < 3) await clearStage(page);
  const livesBefore = await ev(page, () => FV.debug.run.lives);
  await ev(page, () => { window.__keepLow = true; FV.debug.scrap(); });
  await waitState(page, 'play', 10000);
  r = await ev(page, () => ({ lives: FV.debug.run.lives, stats: FV.debug.run.stats, game: FV.debug.game }));
  ok(r.lives === Math.max(livesBefore, 3) + 1, 'Severance package: refill + 1 life after the scrap (' + livesBefore + ' -> ' + r.lives + ')');
  ok(r.stats.shield === 2, 'Works on my machine: +2 shield in the new Alpha (' + r.stats.shield + ')');
  ok(r.stats.luck === 1 && r.stats.scoreMult === 1.25, 'Lessons learned after one scrap: luck ' + r.stats.luck + ', score x' + r.stats.scoreMult);
  console.log('  new game after scrap:', r.game);
  await page.close();

  // pivot: turns into two random upgrades at the scrap, whose onPick runs
  page = await open('perks=pivot');
  await toScrap(page);
  r = await ev(page, () => FV.debug.run.perks.slice());
  ok(!r.includes('pivot') && r.length === 5, 'Pivot turned into 2 upgrades (3 picks + 2): ' + r.join(','));
  await page.close();

  // ------------------------------------------------------------ 3. gating
  console.log('3. hidden until the first scrap');
  page = await open('');
  const gate = await ev(page, () => {
    const hidden = FV.perks.filter(p => p.available && !p.available({ scrapped: 0, perks: ['multi', 'life'], lives: 3 })).map(p => p.id);
    const scrapGated = FV.perks.filter(p => p.available && !p.available({ scrapped: 0, perks: ['multi', 'life'], lives: 3 }) &&
      p.available({ scrapped: 1, perks: ['multi', 'life'], lives: 3 })).map(p => p.id);
    // max out every card that is visible before a scrap except 'life', so the offer pool is tiny
    const fill = [];
    for (const p of FV.perks) if (!hidden.includes(p.id) && p.id !== 'life' && p.id !== 'copypaste') for (let i = 0; i < (p.max || 3); i++) fill.push(p.id);
    return { hidden, scrapGated, fill };
  });
  console.log('  scrap-gated:', gate.scrapGated.join(', '));
  await page.close();
  page = await open('game=snake&perks=' + gate.fill.join(','));
  await ev(page, () => { window.__keepLow = false; });
  const offers = [];
  for (let i = 0; i < 3; i++) {
    await waitState(page, 'play'); await ev(page, () => FV.debug.win());
    await waitState(page, 'perk', 4000);
    offers.push(await ev(page, () => FV.debug.offer.slice()));
    await page.keyboard.press('1');
  }
  const pre = [].concat(...offers);
  ok(pre.length > 0 && !pre.some(id => gate.scrapGated.includes(id)), 'offers before the scrap: ' + offers.map(o => o.join('/')).join(' | '));
  await waitState(page, 'play'); await ev(page, () => FV.debug.scrap()); await waitState(page, 'play', 10000);
  await ev(page, () => FV.debug.win()); await waitState(page, 'perk', 4000);
  const post = await ev(page, () => FV.debug.offer.slice());
  ok(post.some(id => gate.scrapGated.includes(id)), 'offer after the scrap: ' + post.join('/'));
  await page.screenshot({ path: path.join(shots, 'offer-after-scrap.png') });
  await page.close();

  // ------------------------------------------------------------ 4. screenshots with the longest texts
  console.log('4. screenshots');
  page = await open('');
  const only = [report.longName, report.longDesc, 'life'];
  const fill2 = await ev(page, only => {
    const f = [];
    for (const p of FV.perks) if (!only.includes(p.id)) for (let i = 0; i < (p.max || 3); i++) f.push(p.id);
    return f.concat(['life']);    // last pick 'life', so copypaste has something to copy
  }, only);
  await page.close();
  page = await open('game=snake&perks=' + fill2.join(','));
  for (const name of ['alpha', 'beta', 'test']) {
    await waitState(page, 'play'); await ev(page, () => FV.debug.win()); await waitState(page, 'perk', 4000);
    const o = await ev(page, () => FV.debug.offer.slice());
    const fits = await ev(page, () => [...document.querySelectorAll('.card')].every(c => c.scrollWidth <= c.clientWidth + 1) &&
      document.getElementById('overlay').scrollHeight <= document.getElementById('overlay').clientHeight + 1);
    ok(fits, 'cards fit (' + name + '): ' + o.join('/'));
    await page.screenshot({ path: path.join(shots, 'offer-' + name + '.png') });
    await page.keyboard.press(String(1 + Math.max(0, o.indexOf('life'))));
  }
  await page.close();

  // five cards (the most Stakeholder input allows), the five longest descriptions
  page = await open('');
  const fill3 = await ev(page, () => {
    const longest = FV.perks.filter(p => !p.available && p.id !== 'stakeholder').sort((a, b) => b.desc.length - a.desc.length).slice(0, 5).map(p => p.id);
    const f = [];
    for (const p of FV.perks) if (!longest.includes(p.id) && p.id !== 'opinionated') for (let i = 0; i < (p.max || 3); i++) f.push(p.id);
    return f;
  });
  await page.close();
  page = await open('game=snake&perks=' + fill3.join(','));
  await waitState(page, 'play'); await ev(page, () => FV.debug.win()); await waitState(page, 'perk', 4000);
  const o5 = await ev(page, () => FV.debug.offer.slice());
  const fits5 = await ev(page, () => { const ov = document.getElementById('overlay'), r = ov.getBoundingClientRect();
    return [...document.querySelectorAll('.card')].every(c => { const b = c.getBoundingClientRect(); return b.top >= r.top - 1 && b.bottom <= r.bottom + 1; }); });
  ok(o5.length === 5 && fits5, 'five long cards fit inside the playfield: ' + o5.join('/'));
  await page.screenshot({ path: path.join(shots, 'offer-five.png') });
  await page.close();

  await browser.close();
  console.log(perkErrors.length ? 'UPGRADE ERRORS:\n' + perkErrors.join('\n') : 'no upgrade errors');
  if (gameErrors.length) console.log('game errors (not from perks.js):\n' + [...new Set(gameErrors)].slice(0, 8).join('\n'));
  if (perkErrors.length) failures++;
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
