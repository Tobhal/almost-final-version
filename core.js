/* Final Version: engine.
 *
 * The story: a project (a game) is taken through its release stages, Alpha > Beta > Test >
 * Pre-release, with an upgrade pick after each stage. Each stage looks, sounds and plays more
 * finished than the last. Before the project can become the Final Version it is scrapped
 * mid-play, and a different game starts again at a rough Alpha. Upgrades and lives carry over.
 * By default this never ends: nothing ever ships, the upgrade offers turn into bad cards, and the
 * run lasts until the player is out of lives.
 * The player is never told how many projects there are, which games are coming, or when the
 * next scrap will land.
 *
 * The engine owns the run (lives, score, upgrades, project order), the screens, the HUD and the
 * per-stage presentation (palette, effects, sound, tester feedback, stage mutators). Games,
 * upgrades and mutators plug in through FV.registerGame / registerPerk / registerMutator.
 * See GAME_API.md.
 */
(function () {
  'use strict';

  const W = 640, H = 480, STEP = 1 / 60;
  const STAGES = ['Alpha', 'Beta', 'Test', 'Pre-release'];
  const STAGE_KEYS = ['alpha', 'beta', 'test', 'pre'];
  const LAST_STAGE = STAGES.length - 1;

  const CONFIG = {
    startLives: 3,
    firstGame: 'snake',       // the game the run pretends to be about
    projects: 0,              // 0 = endless: projects are scrapped until the player dies. N > 0: the Nth project ships
    difficultyCap: 3,         // ctx.difficulty never goes above this
    badFrom: 4,               // upgrade offers start turning bad after this many stages (the first project stays clean)
    badStep: 0.06,            // ... each further stage adds this chance per offered card, until every card is a bad one
    topUpLives: 3,            // lives are topped back up to this after a scrap; one fewer after every second scrap
    perkChoices: 3,
    gameCardChance: 0.65,     // chance that one offered card belongs to the game being played
    rerollCost: 150,          // score to reroll the offered cards; rises by rerollStep per use in a run
    rerollStep: 100,
    lifeCost: 500,            // score for +1 life on the upgrade screen; rises by lifeStep per use
    lifeStep: 250,
    stageGoalScale: 0.8,      // stage length: share of a game's full-size goal needed per stage
    stageDifficulty: 0.15,    // difficulty added per stage within a project
    projectDifficulty: 0.2,   // difficulty added per scrapped project
    loopDifficulty: 0.4,      // difficulty added per day-one-patch loop
    mutatorChance: [0.35, 0.6],     // chance of a stage mutator: in the first project, in later ones
    earlyScrap: [0, 0.2, 0.3, 0.5], // from the second project on: chance the scrap lands in Alpha/Beta/Test/Pre-release
    introFirst: 3.0,          // seconds of splash before the very first stage
    introStage: 1.8,          // ... before a later stage of the same game
    introScrap: 1.6,          // ... before the first stage of a new game (kept short on purpose)
    scrapFrom: 0.45,          // the doomed stage is interrupted at a random progress between these two
    scrapTo: 0.8,
    scrapMinSeconds: 7,       // ... but never before this much play
    scrapMaxSeconds: 22,      // ... and never later than this
    scrapSeconds: 2.9,        // length of the "thrown in the bin" animation
    appealPresses: 6,         // Space presses during that animation needed to lodge an appeal
    appealChance: 0.34,       // ... and the chance the steering group listens
    chatterEvery: [3.5, 6.5], // seconds between tester comments
  };

  // One palette per stage. Games must take every colour from ctx.colors so they change with it.
  const PALETTES = [
    // Alpha: programmer art. White shapes, loud placeholder colours.
    { bg: '#101010', panel: '#1c1c1c', line: '#2b2b2b', text: '#e8e8e8', dim: '#8c8c8c',
      green: '#e8e8e8', red: '#ff00ff', amber: '#ffff00', blue: '#b4b4b4', purple: '#00ffff', debug: '#ff00ff' },
    // Beta: flat, fully saturated, straight out of the colour picker.
    { bg: '#000000', panel: '#141414', line: '#262626', text: '#ffffff', dim: '#8a8a8a',
      green: '#00e000', red: '#ff2020', amber: '#ffd000', blue: '#2080ff', purple: '#b040ff', debug: '#ff00ff' },
    // Test: the designed palette.
    { bg: '#0b0d12', panel: '#12151d', line: '#1d222e', text: '#d7dce6', dim: '#7b8496',
      green: '#4ade80', red: '#f87171', amber: '#fbbf24', blue: '#60a5fa', purple: '#c084fc', debug: '#ff00ff' },
    // Pre-release: the designed palette on a deeper background (the engine adds glow on top).
    { bg: '#070912', panel: '#10131c', line: '#1b2030', text: '#e6eaf2', dim: '#7f89a0',
      green: '#4ade80', red: '#fb7185', amber: '#fbbf24', blue: '#60a5fa', purple: '#c084fc', debug: '#ff00ff' },
  ];
  const colors = Object.assign({}, PALETTES[2]);   // FV.colors: the designed palette, for reference

  const STAGE_BLURB = [
    'Friends and family only. Please do not share.',
    'Open beta. Strangers are playing it now.',
    'Feature complete. QA is watching.',
    'Last stage before the Final Version.',
  ];
  const WATERMARK = ['ALPHA 0.1 - DO NOT SHARE', 'BETA 0.5', 'TEST BUILD', 'RELEASE CANDIDATE'];
  const CHATTER_LABEL = ['Friends say', 'Beta testers say', 'QA tickets', 'Press previews'];
  // Used alongside a game's own comments (game.chatter = [alpha[], beta[], test[], pre[]]).
  const DEFAULT_CHATTER = [
    ['Mum: Very nice, dear.', 'Jonas: is it supposed to look like this?', 'Ida: cool!! what do I do', 'Dad: How do I close it?',
     'Jonas: found a bug. several actually', 'Ida: can you add a horse'],
    ['user8841: crashes on my fridge', 'xX_Lars_Xx: too easy', 'user112: too hard', 'bugreport: sound is weird',
     'forum: when is the full release?', 'user77: refund (it was free)'],
    ['QA-1042: works as designed', 'QA-1043: works, but should it?', 'QA-1051: cannot reproduce', 'QA-1060: reproduced. sorry',
     'QA-1077: typo in a place nobody looks', 'QA-1090: passed on second attempt'],
    ['"A triumph." - a blog', '"Finally." - Everyone', '"9/10, would wait again"', '"Day-one purchase."',
     '"The Final Version is nearly here."', '"Nothing can stop this release."'],
  ];

  const util = {
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    rand: (a, b) => a + Math.random() * (b - a),
    randInt: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
    pick: arr => arr[Math.floor(Math.random() * arr.length)],
    shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    // Rectangles are {x, y, w, h} with x,y the top-left corner.
    overlap: (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y,
    circleRect(cx, cy, r, rect) {
      const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
      const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
      return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) <= r * r;
    },
  };

  // Shown while a project goes in the bin. {NEXT} is the title of the game that replaces it.
  const SCRAP_REASONS = [
    'Management played it for ten seconds. "Can it be more like {NEXT}?"',
    'The client changed their mind. They want {NEXT} now.',
    'New strategy deck just dropped. We are a {NEXT} company now.',
    'Feedback from the steering group: "Love it. Make it {NEXT}."',
    'Market research says nobody wants this. They want {NEXT}.',
    'A competitor shipped {NEXT}. We are pivoting. Effective immediately.',
    'The CEO\'s nephew prefers {NEXT}. Decision made.',
  ];
  const SCRAP_AGAIN = 'The steering group reconsidered. Then it reconsidered again.';

  const FV = window.FV = {
    W, H, CONFIG, STAGES, PALETTES, colors, util,
    games: [], perks: [], mutators: [],
    registerGame(def) { FV.games.push(def); },
    registerPerk(def) { FV.perks.push(def); },
    registerMutator(def) { FV.mutators.push(def); },
    boot,
  };

  // ---------------------------------------------------------------- debug
  // index.html?game=breakout   every project is that game
  // index.html?level=6         start at that stage, counting 4 per project (6 = second project, Beta)
  // index.html?perks=a,b,b     start with these upgrades
  // index.html?projects=2      ship after this many projects
  // index.html?mut=mirror      force this stage mutator on every stage (mut=none for never)
  const params = new URLSearchParams(location.search);
  const DEBUG = {
    game: params.get('game'),
    level: Math.max(1, parseInt(params.get('level') || '1', 10)),
    perks: (params.get('perks') || '').split(',').filter(Boolean),
    mut: params.get('mut'),
    appeal: null,             // set through FV.debug.appeal(true/false) to force the outcome
  };
  if (params.get('projects')) CONFIG.projects = parseInt(params.get('projects'), 10);

  // ---------------------------------------------------------------- input
  const KEYS = {
    ArrowLeft: 'left', a: 'left', A: 'left', h: 'left', H: 'left',       // arrows, WASD and vim's HJKL
    ArrowRight: 'right', d: 'right', D: 'right', l: 'right', L: 'right',
    ArrowUp: 'up', w: 'up', W: 'up', k: 'up', K: 'up',
    ArrowDown: 'down', s: 'down', S: 'down', j: 'down', J: 'down',
    ' ': 'action',
  };
  const held = {}, pressedNow = {};
  const input = {
    get left() { return !!held.left; },
    get right() { return !!held.right; },
    get up() { return !!held.up; },
    get down() { return !!held.down; },
    get action() { return !!held.action; },
    // True for one update step after the key goes down.
    pressed(name) { return !!pressedNow[name]; },
  };
  function clearPressed() { for (const k in pressedNow) delete pressedNow[k]; }

  // ---------------------------------------------------------------- state
  let canvas, g, snap, el = {};
  let state = 'title';      // title | intro | play | cleared | perk | scrap | over | win
  let stateTime = 0, introLength = 0;
  let run = null;
  let current = null;       // { def, instance, ctx }
  let polish = 0;           // 0..3, the stage of the current project; drives look, effects and sound
  let pal = PALETTES[0];
  let mut = null;           // the stage mutator in force, or null
  let shieldLeft = 0, graceTime = 0, hitPause = 0;
  let playTime = 0, progress = 0, scrapArmed = false, scrapAt = 1, scrapReason = '';
  let appeal = { presses: 0, result: null, at: 0, lost: '' };
  let flash = { color: null, time: 0 };
  let toast = { text: '', time: 0 }, pendingToast = '';
  let perkOffer = [];
  let patchShown = false;
  let acc = 0, last = 0, fps = 60;
  let chatterIn = 0, lastChatter = '';
  let menuSel = -1;         // which menu item the movement keys have selected (-1: none yet)

  const perkById = id => FV.perks.find(p => p.id === id);
  const gameById = id => FV.games.find(d => d.id === id);
  const countPerk = id => run.perks.filter(p => p === id).length;
  const stageName = () => STAGES[run.stage];
  const currentGameId = () => run.order[run.project].id;
  const isLastProject = () => CONFIG.projects > 0 && run.project >= run.order.length - 1;
  // A card that belongs to a game other than the one being played is legacy code: owned, but inert.
  const isLegacy = p => !!p.game && p.game !== currentGameId();
  const firstProject = () => run.project === 0 && run.loop === 0;

  function say(text, time) {
    if (state === 'play') toast = { text: String(text), time: time || 1.8 };
    else pendingToast = String(text);          // shown when play starts
  }

  function baseStats() {
    return {
      // read by games
      playerSpeed: 1, worldSpeed: 1, goal: 1, size: 1, multi: 1, magnet: 0, power: 0, luck: 0,
      // handled by the engine
      shield: 0, scoreMult: 1, grace: 1, tempo: 1, choices: CONFIG.perkChoices,
    };
  }
  function computeStats() {
    const s = baseStats();
    for (const id of run.perks) { const p = perkById(id); if (p && p.apply && !isLegacy(p)) p.apply(s, run); }
    if (mut && mut.apply) mut.apply(s, run);
    s.playerSpeed = util.clamp(s.playerSpeed, 0.5, 2.5);
    s.worldSpeed = util.clamp(s.worldSpeed, 0.4, 2);
    s.goal = util.clamp(s.goal, 0.4, 2) * CONFIG.stageGoalScale;
    s.size = util.clamp(s.size, 0.5, 2);
    s.multi = util.clamp(Math.round(s.multi), 1, 4);
    s.magnet = util.clamp(Math.round(s.magnet), 0, 3);
    s.power = util.clamp(Math.round(s.power), 0, 3);
    s.luck = util.clamp(Math.round(s.luck), 0, 3);
    s.shield = util.clamp(Math.round(s.shield), 0, 3);
    s.scoreMult = util.clamp(s.scoreMult, 0.25, 8);
    s.grace = util.clamp(s.grace, 0.5, 3);
    s.tempo = util.clamp(s.tempo, 0.6, 1.4);
    s.choices = util.clamp(Math.round(s.choices), 2, 5);
    return Object.freeze(s);
  }

  // Upgrade hooks: onStageStart, onStageClear, onHurt, onScrap, onNewProject. Each gets this api.
  function perkApi(p) {
    run.memo[p.id] = run.memo[p.id] || {};
    return {
      run, stats: run.stats, stage: run.stage, stageName: stageName(),
      stacks: countPerk(p.id), memo: run.memo[p.id],
      get lives() { return run.lives; },
      addLives(n) { run.lives = Math.max(1, run.lives + n); updateHud(); },
      addScore(n) { run.score += Math.round(n); el.score.textContent = run.score; },
      addShield(n) { shieldLeft = util.clamp(shieldLeft + n, 0, 5); updateHud(); },
      toast(text) { say(text); },
    };
  }
  function firePerks(hook) {
    let result = false;
    for (const id of new Set(run.perks)) {
      const p = perkById(id);
      if (!p || !p[hook] || isLegacy(p)) continue;
      try { if (p[hook](perkApi(p)) === true) result = true; }
      catch (err) { console.error('[Final Version] upgrade "' + id + '" failed in ' + hook + ':', err); }
    }
    return result;
  }

  // ---------------------------------------------------------------- audio
  // Alpha is silent, Beta has crude beeps, Test has proper effects, Pre-release adds music.
  let ac = null, muted = false, musicTimer = null, musicStep = 0;
  function audio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted || !audio()) return;
    try {
      const t = ac.currentTime + (delay || 0), o = ac.createOscillator(), v = ac.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      v.gain.setValueAtTime(vol || 0.05, t);
      v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(v); v.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* audio is decoration: never break the game over it */ }
  }
  // name: [ [freq, seconds, slideTo?], ... ]
  const SFX = {
    pickup: [[660, 0.06], [990, 0.09]],
    bounce: [[420, 0.04]],
    shoot: [[900, 0.07, 380]],
    move: [[300, 0.03]],
    hit: [[240, 0.08, 120]],
    break: [[520, 0.05], [390, 0.06]],
    bonus: [[784, 0.06], [988, 0.06], [1319, 0.1]],
    win: [[523, 0.08], [659, 0.08], [784, 0.16]],
    select: [[520, 0.05], [780, 0.08]],
    hurt: [[200, 0.28, 60]],
    deny: [[196, 0.12], [147, 0.2]],
  };
  function sfx(name) {
    const seq = SFX[name];
    if (!seq || polish === 0) return;
    if (polish === 1) { tone(seq[0][0], 0.05, 'square', 0.04); return; }      // one flat beep for everything
    let delay = 0;
    for (const [f, d, slide] of seq) { tone(f, d, name === 'hurt' ? 'sawtooth' : 'triangle', 0.09, slide, delay); delay += d; }
  }
  // A pitched note for games that make their own music (see GAME_API.md, ctx.note).
  function note(freq, dur, vol) {
    if (polish === 0) return;
    tone(freq, dur || 0.15, polish === 1 ? 'square' : 'triangle', (vol || 1) * (polish === 1 ? 0.04 : 0.1));
  }
  const BASS = [110, 110, 165, 110, 131, 131, 196, 165, 98, 98, 147, 98, 123, 123, 185, 147];
  function startMusic() {
    if (musicTimer) return;
    musicStep = 0;
    musicTimer = setInterval(() => {
      if (state !== 'play' && state !== 'intro' && state !== 'cleared' && state !== 'perk') return;
      const n = BASS[musicStep % BASS.length];
      tone(n, 0.16, 'triangle', 0.07);
      if (musicStep % 2 === 0) tone(n * 4, 0.05, 'square', 0.012);
      if (musicStep % 8 === 4) tone(n * 3, 0.12, 'sine', 0.03);
      musicStep++;
    }, 170);
  }
  function stopMusic() { if (musicTimer) { clearInterval(musicTimer); musicTimer = null; } }
  function setMusic() {
    if (run && run.stage === LAST_STAGE && current && current.def.music !== false) startMusic(); else stopMusic();
  }

  // ---------------------------------------------------------------- effects
  // Games call these freely; the engine decides how much of it the current stage deserves.
  const particles = [], floats = [];
  let shake = 0;
  const fx = {
    burst(x, y, color, n) {
      if (polish < 2) return;
      n = (n || 8) * (polish === 3 ? 2 : 1);
      for (let i = 0; i < n && particles.length < 500; i++) {
        const a = Math.random() * Math.PI * 2, sp = util.rand(40, 190), life = util.rand(0.25, 0.7);
        particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, color: color || pal.text, size: util.rand(2, 4.5) });
      }
    },
    text(x, y, str, color) {
      if (polish < 1) return;
      floats.push({ x, y, str: String(str), color: color || pal.text, life: 0.9 });
    },
    shake(amount) {
      if (polish < 2) return;
      shake = Math.max(shake, (amount || 6) * (polish === 3 ? 1 : 0.5));
    },
  };
  function updateFx(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = floats.length - 1; i >= 0; i--) {
      floats[i].life -= dt; floats[i].y -= 34 * dt;
      if (floats[i].life <= 0) floats.splice(i, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - 40 * dt);
  }
  function drawFx() {
    for (const p of particles) {
      g.globalAlpha = Math.max(0, p.life / p.max); g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.textAlign = 'center'; g.font = 'bold 14px ' + FONT;
    for (const f of floats) { g.globalAlpha = Math.min(1, f.life * 2); g.fillStyle = f.color; g.fillText(f.str, f.x, f.y); }
    g.globalAlpha = 1; g.textAlign = 'left';
  }

  // ---------------------------------------------------------------- run flow
  // The next game: random, never the one just played, and every game comes up before any repeats.
  function drawGame(lastId) {
    if (DEBUG.game && gameById(DEBUG.game)) return gameById(DEBUG.game);
    if (!run.bag.length) run.bag = util.shuffle(FV.games.filter(d => d.id !== lastId));
    return run.bag.pop() || FV.games[0];
  }
  function extendOrder(upTo) {
    while (run.order.length <= upTo) run.order.push(drawGame(run.order[run.order.length - 1].id));
  }
  function buildOrder() {
    run.order = [(DEBUG.game && gameById(DEBUG.game)) || gameById(CONFIG.firstGame) || FV.games[0]];
    run.bag = [];
    if (CONFIG.projects > 0) extendOrder(CONFIG.projects - 1);   // finite run: the last project ships
  }

  // Which stage of the coming project gets binned. The first project always reaches Pre-release.
  function pickScrapStage() {
    if (firstProject()) return LAST_STAGE;
    let r = Math.random();
    for (let i = 0; i < CONFIG.earlyScrap.length; i++) { r -= CONFIG.earlyScrap[i]; if (r < 0) return i; }
    return LAST_STAGE;
  }

  function startRun() {
    audio();
    run = {
      order: [], bag: [], project: 0, stage: 0, stagesPlayed: 0, scrapped: 0, loop: 0,
      score: 0, lives: CONFIG.startLives, perks: [], memo: {}, stats: null,
      scrapStage: LAST_STAGE, reprieve: false, noAppeal: false, rerolls: 0, livesBought: 0, lastMut: null,
      // switched on by bad upgrades (debuffs.js)
      forceMutator: false, priceMult: 1, shortIntro: false, blindCards: false,
    };
    buildOrder();
    const skip = DEBUG.level - 1;
    run.stagesPlayed = skip;                 // jumping ahead (debug) counts as having played up to there
    run.project = Math.floor(skip / STAGES.length);
    if (CONFIG.projects > 0) run.project = Math.min(run.order.length - 1, run.project); else extendOrder(run.project);
    run.stage = skip % STAGES.length;
    run.scrapStage = pickScrapStage();
    for (const id of DEBUG.perks) addPerk(id);
    startStage();
  }

  // The day-one patch: the Final Version shipped, and now it all starts again, harder.
  function startLoop() {
    run.loop++;
    buildOrder();
    run.project = 0; run.stage = 0;
    run.reprieve = false; run.noAppeal = false;
    run.scrapStage = pickScrapStage();
    run.lives = Math.max(run.lives, CONFIG.startLives);
    startStage();
  }

  function addPerk(id) {
    const p = perkById(id);
    if (!p) return;
    run.perks.push(id);
    if (p.onPick) { try { p.onPick(run); } catch (err) { console.error('[Final Version] upgrade "' + id + '" failed in onPick:', err); } }
  }

  function setLook(stage) {
    polish = stage;
    pal = PALETTES[stage];
    document.body.dataset.stage = STAGE_KEYS[stage];
    for (const k of ['bg', 'panel', 'line', 'text', 'dim', 'green', 'red', 'amber']) document.body.style.setProperty('--' + k, pal[k]);
  }

  function pickMutator() {
    if (DEBUG.mut) return FV.mutators.find(m => m.id === DEBUG.mut) || null;
    if (!FV.mutators.length) return null;
    if (firstProject() && run.stage < 2) return null;      // keep the opening clean
    if (!run.forceMutator && Math.random() > CONFIG.mutatorChance[firstProject() ? 0 : 1]) return null;
    const banned = run.order[run.project].noMutators || [];
    const pool = FV.mutators.filter(m => (!m.stages || m.stages.includes(run.stage)) && !banned.includes(m.id) && m.id !== run.lastMut);
    return pool.length ? util.pick(pool) : null;
  }

  function startStage() {
    run.stagesPlayed++;
    mut = pickMutator();
    run.stats = computeStats();
    setLook(run.stage);
    shieldLeft = run.stats.shield;
    graceTime = 0; hitPause = 0; acc = 0; playTime = 0; progress = 0;
    particles.length = 0; floats.length = 0; shake = 0;
    for (const k in held) held[k] = false;
    // The doomed stage never finishes, unless this is the project that ships.
    scrapArmed = run.stage === run.scrapStage && !isLastProject() && !run.reprieve;
    scrapAt = util.rand(CONFIG.scrapFrom, CONFIG.scrapTo);
    chatterIn = util.rand(1.5, 3);
    el.feed.innerHTML = '';
    el.fblabel.textContent = CHATTER_LABEL[run.stage];

    const def = run.order[run.project];
    const ctx = makeCtx(def);
    current = { def, ctx, instance: null };
    try { current.instance = def.create(ctx); }
    catch (err) { return gameCrashed(err); }
    // A mutator that needs to know where the player is only works in games that can say.
    if (mut && mut.needsFocus && typeof current.instance.focus !== 'function') { mut = null; }
    run.lastMut = mut ? mut.id : null;
    setMusic();
    introLength = run.stagesPlayed === 1 ? CONFIG.introFirst : run.stage === 0 ? CONFIG.introScrap : CONFIG.introStage;
    if (run.shortIntro && run.stagesPlayed > 1) introLength *= 0.5;
    setState('intro');
    firePerks('onStageStart');
    updateHud();
    setBar(0);
    showIntro();
  }

  function makeCtx(def) {
    const mine = () => current && current.def === def && current.ctx === ctx;
    const ctx = {
      W, H, util, input, fx, sfx, note,
      colors: pal,
      stats: run.stats,
      polish: run.stage,
      stage: run.stage,
      stageName: stageName(),
      level: run.project * STAGES.length + run.stage + 1,
      difficulty: Math.min(CONFIG.difficultyCap,
        1 + run.stage * CONFIG.stageDifficulty + run.project * CONFIG.projectDifficulty + run.loop * CONFIG.loopDifficulty),
      // How many copies of an upgrade the player holds (0 if none, or if it is legacy code).
      has(id) { const p = perkById(id); return p && !isLegacy(p) ? countPerk(id) : 0; },
      setProgress(p) { if (mine()) { progress = util.clamp(p, 0, 1); setBar(progress); } },
      addScore(n) { if (mine()) { run.score += Math.round(n * run.stats.scoreMult); el.score.textContent = run.score; } },
      toast(text) { say(text, 1.4); },
      win() { if (state === 'play' && mine()) stageCleared(); },
      hurt() { return mine() ? hurt() : false; },
    };
    return ctx;
  }

  // Returns true if the player survives (the game should put them somewhere safe), false if the run is over.
  function hurt() {
    if (state !== 'play') return false;
    if (graceTime > 0) return true;             // just got hit: free pass
    graceTime = run.stats.grace;
    if (firePerks('onHurt')) {                  // an upgrade swallowed the hit
      hitPause = 0.25; flash = { color: pal.blue, time: 0.3 }; sfx('hit');
      updateHud(); return true;
    }
    if (shieldLeft > 0) {
      shieldLeft--; hitPause = 0.3; flash = { color: pal.amber, time: 0.3 }; sfx('hit');
      updateHud(); return true;
    }
    run.lives--;
    flash = { color: pal.red, time: 0.4 };
    sfx('hurt'); fx.shake(10);
    updateHud();
    if (run.lives <= 0) { stopMusic(); setState('over'); showOver(); return false; }
    hitPause = 0.45;
    return true;
  }

  function stageCleared() {
    if (scrapArmed) return scrapProject();      // nobody gets to finish the doomed stage
    run.score += Math.round(100 * run.stats.scoreMult);
    setBar(1);
    sfx('win');
    firePerks('onStageClear');
    updateHud();
    if (run.stage === LAST_STAGE && !run.reprieve) { stopMusic(); patchShown = false; setState('win'); showWin(); return; }
    setState('cleared');
    showOverlay('<h2>' + current.def.title + ' ' + stageName() + '</h2><h1 class="good">Signed off</h1>');
  }

  function gameCrashed(err) {
    console.error('[Final Version] game "' + (current && current.def.id) + '" crashed:', err);
    if (run.stage === LAST_STAGE || run.reprieve) {
      if (isLastProject()) { stopMusic(); patchShown = false; setState('win'); showWin(); } else scrapProject(run.reprieve ? 'again' : null);
      return;
    }
    setState('cleared');
    showOverlay('<h2>Unhandled exception</h2><h1 class="bad">This build crashed</h1><p>Moving on.</p>');
  }

  // ---------------------------------------------------------------- upgrade screen
  const rerollCost = () => Math.round((CONFIG.rerollCost + CONFIG.rerollStep * run.rerolls) * run.priceMult);
  const lifeCost = () => Math.round((CONFIG.lifeCost + CONFIG.lifeStep * run.livesBought) * run.priceMult);

  // How likely each offered card is to be a bad one. Zero through the first project, then it climbs
  // with every stage until bad cards are all there is.
  function badChance() { return util.clamp((run.stagesPlayed - CONFIG.badFrom) * CONFIG.badStep, 0, 1); }

  function buildOffer() {
    const ok = p => countPerk(p.id) < (p.max || 3) && (!p.available || p.available(run));
    const good = util.shuffle(FV.perks.filter(p => !p.game && p.tag !== 'bad' && ok(p)));
    const bad = util.shuffle(FV.perks.filter(p => !p.game && p.tag === 'bad' && ok(p)));
    const own = util.shuffle(FV.perks.filter(p => p.game === currentGameId() && ok(p)));
    const chance = badChance(), offer = [];
    for (let i = 0; i < run.stats.choices; i++) {
      const card = Math.random() < chance ? (bad.pop() || good.pop()) : (good.pop() || bad.pop());
      if (card) offer.push(card);
    }
    // One of the good cards on offer may be swapped for a card of the game being played.
    const gi = offer.findIndex(p => p.tag !== 'bad');
    if (own.length && gi >= 0 && Math.random() < CONFIG.gameCardChance) offer[gi] = own[0];
    return util.shuffle(offer);
  }

  function offerPerks() {
    perkOffer = buildOffer();
    if (!perkOffer.length) return afterPick();
    menuSel = -1;                               // nothing preselected: a stray Space must not pick a card
    setState('perk');
    showPerkScreen();
  }

  function showPerkScreen() {
    const allBad = perkOffer.every(p => p.tag === 'bad');
    const next = run.reprieve ? 'One for the road.'
      : allBad ? 'Budget cuts. Choose what breaks in ' + STAGES[run.stage + 1] + '. It stays broken.'
      : 'Choose one upgrade for ' + STAGES[run.stage + 1] + '. It stays installed.';
    const rc = rerollCost(), lc = lifeCost();
    showOverlay(
      '<h2>' + current.def.title + ' ' + stageName() + ' signed off</h2><p>' + next + '</p>' +
      '<div id="cards">' + perkOffer.map((p, i) => {
        // In the very first project a game card carries no label: it is just a Snake upgrade.
        const tag = p.game && !firstProject() ? current.def.title + ' only' : (p.tag || 'good');
        return '<button class="card' + (p.game ? ' gamecard' : '') + '" data-i="' + i + '"><div class="top"><span><span class="key">[' + (i + 1) + ']</span>' +
          p.name + '</span><span class="tag ' + (p.tag || 'good') + '">' + tag + '</span></div>' +
          '<div class="desc">' + (run.blindCards ? 'Description unavailable.' : p.desc) + '</div></button>';
      }).join('') + '</div>' +
      '<div id="shop"><span class="budget">Budget: ' + run.score + '</span>' +
      '<button class="shopbtn" data-act="reroll"' + (run.score < rc ? ' disabled' : '') + '>[R] Reroll: ' + rc + '</button>' +
      '<button class="shopbtn" data-act="life"' + (run.score < lc ? ' disabled' : '') + '>[B] +1 life: ' + lc + '</button></div>' +
      '<p class="keys">Move to select, Space or Enter to confirm. Or press the key in brackets.</p>');
    menuSel = Math.min(menuSel, menuItems().length - 1);
    paintMenu();
  }

  function shop(act) {
    if (state !== 'perk') return;
    if (act === 'reroll' && run.score >= rerollCost()) {
      run.score -= rerollCost(); run.rerolls++;
      perkOffer = buildOffer(); sfx('select');
    } else if (act === 'life' && run.score >= lifeCost()) {
      run.score -= lifeCost(); run.livesBought++; run.lives++; sfx('bonus');
    } else { sfx('deny'); return; }
    updateHud();
    showPerkScreen();
  }

  function pickPerk(i) {
    if (state !== 'perk' || !perkOffer[i]) return;
    addPerk(perkOffer[i].id);
    sfx('select');
    afterPick();
  }

  function afterPick() {
    if (run.reprieve) { run.reprieve = false; run.noAppeal = true; scrapProject('again'); }   // the stay of execution is over
    else { run.stage++; startStage(); }
  }

  // ---------------------------------------------------------------- the scrap
  // The twist: freeze the game mid-play, bin it, and start a different one at Alpha.
  function scrapProject(why) {
    if (state !== 'play' && state !== 'intro' && state !== 'perk') return;
    scrapArmed = false;
    snap.getContext('2d').drawImage(canvas, 0, 0);
    extendOrder(run.project + 1);
    const next = run.order[run.project + 1];
    scrapReason = why === 'again' ? SCRAP_AGAIN : util.pick(SCRAP_REASONS).replace('{NEXT}', next.title);
    appeal = { presses: 0, result: null, at: 0, lost: '' };
    hideOverlay();
    stopMusic();
    tone(330, 1.1, 'sawtooth', 0.12, 28);       // the music dies like a tape being stopped
    tone(90, 0.25, 'square', 0.1, 40, 0.75);    // the bin lid
    setState('scrap');
    firePerks('onScrap');
  }

  // Mashing Space while the project is in the air lodges an appeal with the steering group.
  function appealPress() {
    if (state !== 'scrap' || appeal.result || run.noAppeal || stateTime > CONFIG.scrapSeconds - 0.25) return;
    appeal.presses++;
    tone(300 + appeal.presses * 60, 0.05, 'square', 0.05);
    if (appeal.presses < CONFIG.appealPresses) return;
    const granted = DEBUG.appeal === null ? Math.random() < CONFIG.appealChance : DEBUG.appeal;
    appeal.at = stateTime;
    if (!granted) { appeal.result = 'denied'; tone(196, 0.14, 'square', 0.08); tone(147, 0.25, 'square', 0.08, null, 0.14); return; }
    appeal.result = 'granted';
    // Legal fees: the appeal costs one installed upgrade.
    if (run.perks.length) {
      const i = Math.floor(Math.random() * run.perks.length);
      appeal.lost = perkById(run.perks[i]).name;
      run.perks.splice(i, 1);
    }
    run.reprieve = true;
    tone(523, 0.1, 'triangle', 0.1); tone(659, 0.1, 'triangle', 0.1, null, 0.1); tone(784, 0.2, 'triangle', 0.1, null, 0.2);
  }

  // Appeal granted: the same stage carries on where it froze. It will be scrapped after it anyway.
  function resumeProject() {
    for (const k in held) held[k] = false;
    clearPressed();
    acc = 0; hitPause = 0.5; graceTime = 1.5;
    setState('play');
    setMusic();
    updateHud();
    say('Stay of execution: finish the stage', 2.2);
  }

  function startNextProject() {
    run.project++;
    run.stage = 0;
    run.scrapped++;
    run.reprieve = false; run.noAppeal = false;
    run.scrapStage = pickScrapStage();
    // A fresh budget for the new project, and a smaller one every second scrap.
    run.lives = Math.max(run.lives, Math.max(1, CONFIG.topUpLives - Math.floor((run.scrapped - 1) / 2)));
    const legacy = new Set(run.perks.filter(id => { const p = perkById(id); return p && isLegacy(p); })).size;
    firePerks('onNewProject');
    startStage();
    if (legacy) pendingToast = legacy + (legacy === 1 ? ' upgrade is' : ' upgrades are') + ' now legacy code';
  }

  // ---------------------------------------------------------------- menus
  // Every menu can be driven with the movement keys (arrows, WASD, HJKL) plus Space or Enter.
  function menuItems() { return Array.from(el.overlay.querySelectorAll('.card, .shopbtn:not(:disabled), .opt')); }
  function paintMenu() { menuItems().forEach((it, i) => it.classList.toggle('sel', i === menuSel)); }
  function menuKey(k, name, confirm) {
    if (state === 'perk') {
      if (k >= '1' && k <= '5') return pickPerk(parseInt(k, 10) - 1);
      if (k === 'r' || k === 'R') return shop('reroll');
      if (k === 'b' || k === 'B') return shop('life');
    } else if (k === 'r' || k === 'R') return startRun();
    const items = menuItems();
    if (!items.length) return;
    if (name === 'up' || name === 'left') menuSel = menuSel <= 0 ? items.length - 1 : menuSel - 1;
    else if (name === 'down' || name === 'right') menuSel = menuSel < 0 ? 0 : (menuSel + 1) % items.length;
    else {
      // A short guard so a Space still being mashed from the game does not confirm anything.
      if (confirm && menuSel >= 0 && stateTime > 0.5) items[Math.min(menuSel, items.length - 1)].click();
      return;
    }
    tone(300, 0.03, 'square', 0.03);
    paintMenu();
  }

  // ---------------------------------------------------------------- screens
  function setState(s) { state = s; stateTime = 0; }
  function showOverlay(html) { el.overlay.innerHTML = html; el.overlay.style.display = 'flex'; }
  function hideOverlay() { el.overlay.style.display = 'none'; }

  function showTitle() {
    setState('title');
    setLook(0);
    stopMusic();
    const first = gameById(CONFIG.firstGame) || FV.games[0];
    showOverlay(
      '<h1>' + first.title + '</h1><h2>Road to the Final Version</h2>' +
      '<p>Hi! Thanks for testing my game. It is not finished yet, so please be nice. ' +
      'Help me take it from Alpha all the way to release.</p>' +
      '<div class="hint">Press Space to start the Alpha</div>');
    el.gname.textContent = first.title;
    el.controls.textContent = first.controls || '';
    el.pipe.innerHTML = pipeHtml(-1);
    el.mut.textContent = '';
    el.fblabel.textContent = CHATTER_LABEL[0];
    el.lives.textContent = 'lives: ' + CONFIG.startLives;
    el.perks.innerHTML = '<li class="none">none yet</li>';
  }

  function showIntro() {
    const d = current.def;
    const buildNote = mut ? '<p class="mutnote">Build note: ' + mut.name + '. ' + mut.desc + '</p>' : '';
    if (run.stage === 0) {
      // A new game: name, controls and goal, and not much time to read them.
      const fresh = run.stagesPlayed > 1;
      showOverlay(
        (fresh ? '<h2 class="bad">New project</h2>' : '<h2>Build 0.1</h2>') +
        '<h1 class="' + (fresh ? 'glitch' : '') + '">' + d.title + '</h1><h2>Alpha</h2>' +
        '<p class="ctl">' + (d.controls || '') + '</p>' + (d.goal ? '<p>' + d.goal + '</p>' : '') +
        (buildNote || '<p>' + STAGE_BLURB[0] + '</p>'));
    } else {
      const added = d.changelog && d.changelog[run.stage];
      showOverlay(
        '<h2>' + d.title + ' promoted to</h2><h1 class="good">' + stageName() + '</h1>' +
        '<p>' + STAGE_BLURB[run.stage] + '</p>' +
        (added ? '<p class="ctl">New in this build: ' + added + '</p>' : '') + buildNote);
    }
  }

  function beginPlay() {
    hideOverlay();
    clearPressed();
    acc = 0;
    setState('play');
    if (pendingToast) { toast = { text: pendingToast, time: 2.4 }; pendingToast = ''; }
  }

  // Game over, written up the way a studio would write it up.
  function showOver() {
    const d = current.def, legacy = run.perks.filter(id => { const p = perkById(id); return p && isLegacy(p); }).length;
    const notes = util.shuffle([
      'Fixed: an issue where the player was alive.',
      'Known issue: ' + d.title + ' ' + stageName() + ' is too hard. Will not fix.',
      'Improved: nothing.',
      'Changed: the player now has 0 lives (was ' + CONFIG.startLives + ').',
      'Reverted: every decision since Alpha.',
    ]).slice(0, 2);
    let best = null, record = true;
    try {
      best = JSON.parse(localStorage.getItem('fv_best') || 'null');
      record = !best || run.stagesPlayed > best.stages || (run.stagesPlayed === best.stages && run.score > best.score);
      if (record) localStorage.setItem('fv_best', JSON.stringify({ stages: run.stagesPlayed, scrapped: run.scrapped, score: run.score }));
    } catch (e) { best = null; record = true; }
    const lines = ['Removed: player.'].concat(notes, [
      'Upgrades installed: ' + run.perks.length + (legacy ? ' (' + legacy + ' legacy code)' : '') + '.',
      run.scrapped ? 'Deprecated: ' + run.scrapped + (run.scrapped === 1 ? ' project.' : ' projects.') : 'Deprecated: none. Yet.',
      'Final score: ' + run.score + '.',
      'Stages survived: ' + run.stagesPlayed + (record ? (best ? ' (new record, was ' + best.stages + ').' : '.') : ' (record: ' + best.stages + ').'),
    ]);
    showOverlay(
      '<h2>' + d.title + ' v0.' + (run.project + 1) + '.' + run.stage + '-' + STAGE_KEYS[run.stage] + '</h2>' +
      '<h1 class="bad">Patch notes</h1>' +
      '<ul class="notes">' + lines.map(l => '<li>' + l + '</li>').join('') + '</ul>' +
      '<button class="opt" data-act="newrun">Start over</button>' +
      '<p class="keys">Space, Enter or R</p>');
    menuSel = 0; paintMenu();
  }

  function showWin() {
    el.pipe.innerHTML = pipeHtml(STAGES.length);
    showOverlay(
      '<h2>' + current.def.title + ' shipped</h2><h1 class="good">FINAL VERSION</h1>' +
      '<p>It only took ' + (run.scrapped + 1) + (run.scrapped ? ' projects' : ' project') +
      (run.loop ? ' and ' + run.loop + (run.loop === 1 ? ' day-one patch' : ' day-one patches') : '') +
      '. Nobody touch anything. Score: ' + run.score + '.</p>');
  }
  // ...and three seconds after the champagne, reality.
  function showDayOnePatch() {
    patchShown = true;
    tone(196, 0.14, 'square', 0.08); tone(147, 0.3, 'square', 0.08, null, 0.14);
    showOverlay(
      '<h2 class="bad">Critical issue found in production</h2><h1 class="bad glitch">v1.0.' + (run.loop + 1) + ' REQUIRED</h1>' +
      '<p>The Final Version needs a day-one patch. Same upgrades, new projects, everything harder. Score so far: ' + run.score + '.</p>' +
      '<div class="opts"><button class="opt" data-act="hotfix">Start the hotfix</button>' +
      '<button class="opt" data-act="newrun">Walk away (new run)</button></div>' +
      '<p class="keys">Move to select, Space or Enter to confirm</p>');
    menuSel = 0; paintMenu();
  }

  function setBar(p) { el.bar.style.width = Math.round(util.clamp(p, 0, 1) * 100) + '%'; }

  // Release pipeline for the current project only: the player always believes "Final" is next.
  function pipeHtml(stage) {
    return STAGES.concat(['Final']).map((name, i) =>
      '<span class="' + (i < stage ? 'done' : i === stage ? 'now' : '') + '">' + name + '</span>').join('');
  }

  function updateHud() {
    if (!run) return;
    el.gname.textContent = current ? current.def.title : '';
    el.pipe.innerHTML = pipeHtml(run.stage);
    el.mut.textContent = mut ? 'Build note: ' + mut.name : '';
    el.mut.title = mut ? mut.desc : '';
    el.controls.textContent = current ? (current.def.controls || '') : '';
    el.score.textContent = run.score;
    if (polish === 0) {
      el.lives.textContent = 'lives: ' + Math.max(0, run.lives) + (shieldLeft > 0 ? '  shield: ' + shieldLeft : '');
    } else {
      el.lives.innerHTML = '♥'.repeat(Math.max(0, run.lives)) +
        (shieldLeft > 0 ? ' <span class="sh">' + '◆'.repeat(shieldLeft) + '</span>' : '');
    }
    const counts = {};
    for (const id of run.perks) counts[id] = (counts[id] || 0) + 1;
    const ids = Object.keys(counts);
    el.perks.innerHTML = ids.length
      ? ids.map(id => {
          const p = perkById(id), legacy = isLegacy(p);
          return '<li class="' + (legacy ? 'legacy' : (p.tag || 'good')) + '" title="' +
            (legacy ? 'Legacy code. Does nothing in this project. ' : '') + p.desc.replace(/"/g, '&quot;') + '">' +
            p.name + (counts[id] > 1 ? ' x' + counts[id] : '') + '</li>';
        }).join('')
      : '<li class="none">none yet</li>';
  }

  // Tester comments in the side panel: who is playing the build changes with the stage.
  function chatter() {
    const own = current.def.chatter && current.def.chatter[run.stage];
    const lines = (own && own.length ? own : []).concat(DEFAULT_CHATTER[run.stage]);
    let line = util.pick(lines);
    if (line === lastChatter) line = util.pick(lines);
    lastChatter = line;
    const li = document.createElement('li');
    li.textContent = line;
    el.feed.insertBefore(li, el.feed.firstChild);
    while (el.feed.children.length > 3) el.feed.removeChild(el.feed.lastChild);
  }

  // ---------------------------------------------------------------- scrap animation
  const FONT = 'ui-monospace, Menlo, Consolas, monospace';
  function drawStamp(scale, word, color) {
    g.save();
    g.translate(W / 2, H / 2); g.rotate(-0.14); g.scale(scale, scale);
    g.font = 'bold ' + (word.length > 9 ? 52 : 72) + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(word).width + 44;
    g.fillStyle = 'rgba(11,13,18,.78)'; g.fillRect(-w / 2, -54, w, 108);
    g.strokeStyle = color; g.lineWidth = 6; g.strokeRect(-w / 2, -54, w, 108);
    g.fillStyle = color; g.fillText(word, 0, 4);
    g.restore();
  }

  function drawBin(open) {
    const x = W / 2, y = H - 24;
    g.save();
    g.fillStyle = '#12151d'; g.strokeStyle = '#7b8496'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x - 44, y - 84); g.lineTo(x + 44, y - 84); g.lineTo(x + 34, y); g.lineTo(x - 34, y); g.closePath();
    g.fill(); g.stroke();
    g.beginPath();
    for (const dx of [-16, 0, 16]) { g.moveTo(x + dx, y - 70); g.lineTo(x + dx * 0.8, y - 12); }
    g.stroke();
    g.translate(x - 50, y - 90); g.rotate(-open * 1.1);     // lid hinged on the left
    g.fillStyle = '#7b8496'; g.fillRect(0, -8, 100, 8); g.fillRect(40, -15, 20, 7);
    g.restore();
  }

  function drawScrap(t) {
    const A = 0.8, B = 2.2;                      // freeze + stamp, then the throw, then the lid closes
    const RED = '#f87171', GREEN = '#4ade80';
    g.fillStyle = '#0b0d12'; g.fillRect(0, 0, W, H);
    g.textBaseline = 'alphabetic';
    if (appeal.result === 'granted') {
      // The project is fished back out.
      g.drawImage(snap, 0, 0);
      g.globalAlpha = 0.16; g.fillStyle = GREEN; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      drawStamp(Math.max(1, 2.4 - (t - appeal.at) * 12), 'APPEAL GRANTED', GREEN);
    } else if (t < A) {
      // Frozen frame, torn into jittering strips.
      const strength = 26 * (1 - t / A) + 4;
      for (let y = 0; y < H; y += 24) {
        const dx = Math.round((Math.random() - 0.5) * strength);
        g.drawImage(snap, 0, y, W, 24, dx, y, W, 24);
      }
      g.globalAlpha = 0.22; g.fillStyle = RED; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      drawStamp(Math.max(1, 3 - t * 16), 'SCRAPPED', RED);
    } else {
      const p = util.clamp((t - A) / (B - A), 0, 1), e = p * p;
      drawBin(t < B ? Math.min(1, (t - A) * 6) : Math.max(0, 1 - (t - B) * 5));
      if (p < 1) {
        const s = 1 - 0.9 * e;
        g.save();
        // Arc up a little, then drop into the bin.
        g.translate(W / 2, H / 2 + (H / 2 - 110) * e - 70 * Math.sin(p * Math.PI) * (1 - p));
        g.rotate(e * 2.6); g.scale(s, s);
        g.drawImage(snap, -W / 2, -H / 2);
        g.strokeStyle = '#1d222e'; g.lineWidth = 2 / s; g.strokeRect(-W / 2, -H / 2, W, H);
        g.translate(-W / 2, -H / 2); drawStamp(1, 'SCRAPPED', RED);
        g.restore();
      }
    }
    // Why it happened, in two lines at the top.
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(11,13,18,.85)'; g.fillRect(0, 0, W, 74);
    if (appeal.result === 'granted') {
      g.fillStyle = GREEN; g.font = 'bold 15px ' + FONT;
      g.fillText('STEERING GROUP: FINE. FINISH THE STAGE.', W / 2, 30);
      g.fillStyle = '#d7dce6'; g.font = '14px ' + FONT;
      g.fillText(appeal.lost ? 'Legal fees: you lost "' + appeal.lost + '".' : 'Legal fees: waived. You had nothing to take.', W / 2, 55);
    } else {
      g.fillStyle = RED; g.font = 'bold 15px ' + FONT;
      g.fillText(STAGES[run.stage].toUpperCase() + ' REVIEW: PROJECT CANCELLED', W / 2, 30);
      g.fillStyle = '#d7dce6'; g.font = '14px ' + FONT;
      g.fillText(scrapReason, W / 2, 55);
    }
    // The appeal: always possible, but only advertised once the player has seen a scrap before.
    if (!run.noAppeal && appeal.result !== 'granted') {
      g.textAlign = 'right'; g.font = 'bold 14px ' + FONT;
      if (appeal.result === 'denied') { g.fillStyle = RED; g.fillText('APPEAL DENIED', W - 14, H - 16); }
      else if ((run.scrapped > 0 || run.loop > 0 || appeal.presses > 0) && t < CONFIG.scrapSeconds - 0.25) {
        g.fillStyle = Math.floor(t * 6) % 2 ? '#fbbf24' : '#d7dce6';
        g.fillText('MASH SPACE TO APPEAL  ' + '■'.repeat(appeal.presses) + '□'.repeat(Math.max(0, CONFIG.appealPresses - appeal.presses)), W - 14, H - 16);
      }
    }
    g.textAlign = 'left';
  }

  // Engine-drawn dressing on top of the game, so every game shows its stage even with no effort.
  function drawDressing() {
    g.textBaseline = 'alphabetic';
    if (polish === 0) {
      // Debug read-out the developer forgot to turn off.
      g.fillStyle = pal.debug; g.font = '11px ' + FONT; g.textAlign = 'left';
      g.fillText('fps ' + Math.round(fps) + '  t ' + playTime.toFixed(1) + '  dbg=1  TODO: art, sound, menu', 6, 13);
      g.textAlign = 'right'; g.fillText(WATERMARK[0], W - 6, 13); g.textAlign = 'left';
    } else {
      g.fillStyle = pal.dim; g.font = '11px ' + FONT; g.textAlign = 'right';
      g.fillText(WATERMARK[polish], W - 8, 15); g.textAlign = 'left';
    }
    if (polish === 3) {
      // Glow and a soft vignette: this one looks ready to ship.
      if ('filter' in g) {
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.34; g.filter = 'blur(7px)';
        g.drawImage(canvas, 0, 0); g.restore();
      }
      const v = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.85);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
  }

  // "Dark mode" mutator: only a circle around the player is lit.
  function drawDarkness() {
    let f = null;
    try { f = current.instance.focus(); } catch (e) { f = null; }
    if (!f || !isFinite(f.x) || !isFinite(f.y)) return;
    const r = mut.dark, v = g.createRadialGradient(f.x, f.y, r * 0.55, f.x, f.y, r);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.94)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
  }

  // ---------------------------------------------------------------- loop
  function frame(t) {
    const dt = Math.min(0.1, (t - last) / 1000 || 0);
    last = t;
    if (dt > 0) fps += (1 / dt - fps) * 0.05;
    stateTime += dt;
    if (flash.time > 0) flash.time -= dt;
    if (toast.time > 0) toast.time -= dt;

    if (state === 'intro' && stateTime >= introLength) beginPlay();
    else if (state === 'cleared' && stateTime >= 0.9) offerPerks();
    else if (state === 'scrap') {
      if (appeal.result === 'granted') { if (stateTime - appeal.at >= 1.5) resumeProject(); }
      else if (stateTime >= CONFIG.scrapSeconds) startNextProject();
    }
    else if (state === 'win' && !patchShown && stateTime >= 3.2) showDayOnePatch();
    else if (state === 'play') {
      updateFx(dt);
      chatterIn -= dt;
      if (chatterIn <= 0) { chatter(); chatterIn = util.rand(CONFIG.chatterEvery[0], CONFIG.chatterEvery[1]); }
      if (hitPause > 0) hitPause -= dt;
      else {
        // "Memory leak" mutator: the whole game speeds up the longer the stage runs.
        const leak = mut && mut.leak ? Math.min(1.6, 1 + mut.leak * playTime) : 1;
        acc += dt * run.stats.tempo * leak;
        while (acc >= STEP && state === 'play') {
          acc -= STEP;
          playTime += STEP;
          if (graceTime > 0) graceTime -= STEP;
          try { current.instance.update(STEP); }
          catch (err) { gameCrashed(err); break; }
          clearPressed();
          if (scrapArmed && state === 'play' &&
              ((progress >= scrapAt && playTime >= CONFIG.scrapMinSeconds) || playTime >= CONFIG.scrapMaxSeconds)) scrapProject();
        }
      }
    }

    if (state === 'scrap') {
      drawScrap(stateTime);
    } else {
      g.fillStyle = pal.bg;
      g.fillRect(0, 0, W, H);
      if (current && current.instance && state !== 'title') {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        if (mut && mut.mirror) { g.translate(W, 0); g.scale(-1, 1); }   // "Mirrored build" mutator
        g.save();
        let drawError = null;
        try { current.instance.draw(g); } catch (err) { drawError = err; }
        g.restore();
        g.globalAlpha = 1; g.shadowBlur = 0; g.setLineDash([]);
        if (!drawError) drawFx();
        g.restore();
        if (drawError && (state === 'play' || state === 'intro')) gameCrashed(drawError);
        if (mut && mut.dark && state === 'play') drawDarkness();
        drawDressing();
      }
      if (flash.time > 0) {
        g.globalAlpha = Math.min(0.35, flash.time);
        g.fillStyle = flash.color; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      }
      if (toast.time > 0 && state === 'play') {
        g.globalAlpha = Math.min(1, toast.time * 2);
        g.fillStyle = pal.text; g.font = 'bold 18px ' + FONT;
        g.textAlign = 'center'; g.fillText(toast.text, W / 2, 44); g.textAlign = 'left'; g.globalAlpha = 1;
      }
    }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    canvas = document.getElementById('c');
    g = canvas.getContext('2d');
    snap = document.createElement('canvas'); snap.width = W; snap.height = H;
    for (const id of ['overlay', 'gname', 'pipe', 'mut', 'bar', 'lives', 'score', 'perks', 'controls', 'feed', 'fblabel']) el[id] = document.getElementById(id);

    window.addEventListener('keydown', e => {
      const name = KEYS[e.key];
      if (name) {
        e.preventDefault();
        if (!e.repeat) {
          const down = () => { held[name] = true; pressedNow[name] = true; };
          // "Remote desktop" mutator: inputs arrive late.
          if (mut && mut.lag && state === 'play') setTimeout(down, mut.lag); else down();
        }
      }
      if (e.repeat) return;
      const k = e.key;
      if (k === 'm' || k === 'M') { muted = !muted; return; }
      const confirm = k === ' ' || k === 'Enter';
      if (state === 'title' && confirm) startRun();
      else if (state === 'scrap' && k === ' ') appealPress();
      else if (state === 'perk' || state === 'over' || (state === 'win' && patchShown)) {
        if (k === 'Enter') e.preventDefault();
        menuKey(k, name, confirm);
      }
    });
    window.addEventListener('keyup', e => {
      const name = KEYS[e.key];
      if (!name) return;
      const up = () => { held[name] = false; };
      if (mut && mut.lag && state === 'play') setTimeout(up, mut.lag); else up();
    });
    window.addEventListener('blur', () => { for (const k in held) held[k] = false; });
    el.overlay.addEventListener('click', e => {
      const card = e.target.closest('.card');
      if (card) return pickPerk(parseInt(card.dataset.i, 10));
      const btn = e.target.closest('.shopbtn');
      if (btn) return shop(btn.dataset.act);
      const opt = e.target.closest('.opt');
      if (opt && (state === 'over' || state === 'win')) { if (opt.dataset.act === 'hotfix') startLoop(); else startRun(); }
    });

    // For automated checks and for poking around in the console.
    FV.debug = {
      get state() { return state; },
      get run() { return run; },
      get game() { return current && current.def.id; },
      get stage() { return run ? stageName() : null; },
      get shield() { return shieldLeft; },
      get offer() { return perkOffer.map(p => p.id); },
      get mutator() { return mut ? mut.id : null; },
      get appealState() { return appeal; },
      win() { if (state === 'play') stageCleared(); },
      scrap() { if (run && !isLastProject()) scrapProject(); },
      appeal(force) { DEBUG.appeal = force === undefined ? null : !!force; },
      hurt() { return hurt(); },
      start: startRun,
    };

    if (!FV.games.length) { showOverlay('<h1 class="bad">No games registered</h1>'); return; }
    showTitle();
    if (DEBUG.game || DEBUG.perks.length || DEBUG.level > 1) startRun();
    requestAnimationFrame(frame);
  }
})();
