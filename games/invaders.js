/* INVADERS: a Space Invaders-style shooter that grows up across the four release stages.
 *
 * How it reads the shared stats:
 *   playerSpeed  ship moves faster
 *   worldSpeed   the formation marches faster, enemy shots, supply drops and the saucer move faster
 *   goal         kills needed to clear the stage (full size 26; at the default 0.8 that is 21)
 *   size         bigger ship (bigger target) and wider player shots (easier to hit); smaller does the reverse
 *   multi        shots per press, fired side by side
 *   magnet       player shots curve towards the nearest invader; supply drops drift towards the ship
 *   power        each shot pierces `power` extra invaders; at 2+ shots also cancel enemy shots they touch
 *   (own cards: invaders_friendlyfire, invaders_deadcode, invaders_breaking, see the bottom of the file)
 *   luck         supply drops (+2 kills) fall more often (Beta on); the Pre-release saucer flies by more often
 *
 * Stages (ctx.polish):
 *   0 Alpha        Programmer art: outlined boxes labelled "enemy", a rectangle labelled "player", grid with
 *                  coordinates, hitboxes, a log console. The formation only marches (in jerky steps); enemy
 *                  shooting is still a TODO, so nothing can hurt the player.
 *   1 Beta         Flat loud blocks with two-frame legs. Enemies shoot back and step down. Supply drops.
 *   2 Test         Real pixel sprites, a designed cannon, zig-zag bombs, a ground line and shield bunkers (bombs chew them; your own shots pass through).
 *   3 Pre-release  Scrolling parallax starfield and a planet, googly eyes that follow the ship, shot trails,
 *                  engine flame, wave banners, combo scoring and a mothership towing a "WISHLIST NOW" banner.
 */
FV.registerGame({
  id: 'invaders',
  title: 'INVADERS',
  // Dark mode would hide the whole formation at the top (only a 150px circle round the ship is lit),
  // so there would be nothing to aim at: not a fair twist here.
  noMutators: ['dark'],
  controls: 'Left / Right to move, hold Space to shoot',
  goal: 'Shoot the invaders. Dodge their shots, and do not let them reach you.',
  changelog: [null, 'invaders shoot back, supply drops', 'real sprites, shield bunkers',
    'mothership flyovers, combo scoring, googly eyes'],
  chatter: [
    [
      'Mum: Which one is you, dear?',
      'Jonas: the enemies say "enemy" on them',
      'Ida: why dont they shoot back',
      'Dad: Is the box the spaceship?',
      'Jonas: one of them says "enmey"',
      'Ida: i won by holding space lol',
      'Grandpa: Like the one at the pub.',
      'Jonas: the grid numbers help tbh',
      'Mum: Lovely squares. Very tidy.',
      'Ida: can the boxes have faces',
      'Jonas: console says sprite not found',
    ],
    [
      'user4471: they shoot back now. rude',
      'xX_Lars_Xx: way too easy',
      'user902: way too hard',
      'forum: is the ship a triangle on purpose',
      'user31: the ? boxes are OP',
      'bugreport: invaders look like Lego',
      'user77: legs only have 2 frames??',
      'forum: needs bunkers like the original',
      'user555: 10/10 would beep again',
      'user8841: runs on my calculator',
    ],
    [
      'QA-3102: my shots pass bunkers. WAI',
      'QA-3107: octopus hitbox 2px too wide',
      'QA-3110: bomb passed through bunker',
      'QA-3115: supply drop off-screen. WAI?',
      'QA-3121: invader reached ground. ok',
      'QA-3124: legs animate out of sync',
      'QA-3130: ship can hug the wall',
      'QA-3133: need a reason to aim. combo?',
      'QA-3140: verified fixed: "enmey"',
    ],
    [
      'PixelWire: "Gorgeous. Googly. 9/10"',
      'GameDaily: "The saucer alone sells it"',
      'Influencer: WISHLIST IT NOW!!!',
      'RetroMag: "Invaders, but with feelings"',
      'Press kit: "Every invader has a name"',
      'Insider: Final Version any day now',
      'Marketing: combo x5 = trailer shot',
      'Reddit: the eyes follow you. creepy',
      'Preview: "Feels finished. Is finished?"',
    ],
  ],

  create(ctx) {
    const { util, stats, W, H } = ctx;
    const C = ctx.colors;
    const P = ctx.polish;
    const MONO = 'ui-monospace, Menlo, Consolas, monospace';

    // ---------------------------------------------------------------- tuning
    const SHIP_Y = H - 40;
    const COLS = 8, ROWS = 3, GX = 44, GY = 32, EW = P === 0 ? 34 : 28, EH = P === 0 ? 20 : 18;   // Alpha boxes are roomier
    const TOP = 62, STEP_DOWN = P === 0 ? 0 : 14;
    const target = Math.max(3, Math.round(26 * stats.goal));
    const shipW = 36 * stats.size, shipH = 16 * stats.size;
    const shotW = 3 + 3 * stats.size, shotH = 12;
    const shipSpeed = 260 * stats.playerSpeed;
    const fireCooldown = 0.38;
    const shotSpeed = 480;
    const pierce = Math.round(stats.power);
    const baseMarch = (P === 0 ? 30 : 34) * stats.worldSpeed * (0.8 + 0.2 * ctx.difficulty);
    const enemyShotSpeed = 150 * stats.worldSpeed * (0.85 + 0.15 * ctx.difficulty);
    const fireEvery = 1.9 / (1 + 0.3 * (ctx.difficulty - 1));
    const enemiesShoot = P >= 1;
    const dropChance = 0.1 + 0.07 * stats.luck;
    const hasBunkers = P >= 2;
    const hasSaucer = P >= 3, hasCombo = P >= 3;
    const saucerEvery = 9 / (1 + 0.4 * stats.luck);
    const rowColors = [C.purple, C.blue, C.amber];
    // game-specific cards (inert unless held and this game is current)
    const hasFF = ctx.has('invaders_friendlyfire') > 0;
    const hasDead = ctx.has('invaders_deadcode') > 0;
    const hasBreak = ctx.has('invaders_breaking') > 0;
    const DEAD_EVERY = 5;

    // ---------------------------------------------------------------- sprites (Test and Pre-release)
    const PX = 2;
    const BITMAPS = [
      { eyes: [2, 5], frames: [   // squid
        ['...XX...', '..XXXX..', '.XXXXXX.', 'XX.XX.XX', 'XXXXXXXX', '..X..X..', '.X.XX.X.', 'X.X..X.X'],
        ['...XX...', '..XXXX..', '.XXXXXX.', 'XX.XX.XX', 'XXXXXXXX', '.X.XX.X.', 'X......X', '.X....X.']] },
      { eyes: [3, 7], frames: [   // crab
        ['..X.....X..', '...X...X...', '..XXXXXXX..', '.XX.XXX.XX.', 'XXXXXXXXXXX', 'X.XXXXXXX.X', 'X.X.....X.X', '...XX.XX...'],
        ['..X.....X..', 'X..X...X..X', 'X.XXXXXXX.X', 'XXX.XXX.XXX', 'XXXXXXXXXXX', '.XXXXXXXXX.', '..X.....X..', '.X.......X.']] },
      { eyes: [3.5, 7.5], frames: [   // octopus
        ['....XXXX....', '.XXXXXXXXXX.', 'XXXXXXXXXXXX', 'XXX..XX..XXX', 'XXXXXXXXXXXX', '...XX..XX...', '..XX.XX.XX..', 'XX........XX'],
        ['....XXXX....', '.XXXXXXXXXX.', 'XXXXXXXXXXXX', 'XXX..XX..XXX', 'XXXXXXXXXXXX', '..XXX..XXX..', '.XX..XX..XX.', '..XX....XX..']] },
    ];
    const sprites = [];   // sprites[row][frame] = canvas
    if (P >= 2) {
      for (let r = 0; r < ROWS; r++) {
        const bm = BITMAPS[r % BITMAPS.length];
        sprites.push(bm.frames.map(rows => {
          const cv = document.createElement('canvas');
          cv.width = rows[0].length * PX; cv.height = rows.length * PX;
          const sg = cv.getContext('2d');
          sg.fillStyle = rowColors[r % rowColors.length];
          rows.forEach((line, y) => { for (let x = 0; x < line.length; x++) if (line[x] === 'X') sg.fillRect(x * PX, y * PX, PX, PX); });
          return cv;
        }));
      }
    }

    // ---------------------------------------------------------------- state
    let shipX = W / 2, cool = 0, killed = 0, done = false, wave = 1;
    let dir = 1, offX = 0, offY = 0, fireT = 2.2, t = 0, stepT = 0, lean = 0, moving = false;
    let saucer = null, saucerT = 4.5, comboN = 0, comboT = 0, bannerT = 0, muzzle = 0;
    let deadCount = 0, breakT = 3.2, flipT = 0;   // Dead code kill counter; Breaking change timers
    const links = [];
    const enemies = [], shots = [], bombs = [], drops = [], ghosts = [], rings = [];
    const log = ['[warn] sprite not found: enemy.png', '[log] invaders.init() ok'];
    const say = s => { log.push(s); if (log.length > 4) log.shift(); };

    const stars = [];
    for (let i = 0; i < (P === 3 ? 70 : 40); i++) {
      stars.push({ x: (i * 97 + 13) % W, y: (i * 53 + 20) % (H - 60), z: 0.3 + ((i * 37) % 10) / 10 });
    }

    function newWave() {
      enemies.length = 0;
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) enemies.push({ c, r, alive: true, id: r * COLS + c });
      offX = 0; offY = 0; dir = 1;
      if (P === 0) say('[log] respawn_wave() // lol');
      if (P === 3 && wave > 1) bannerT = 1.6;
    }
    const ex = e => W / 2 - (COLS - 1) * GX / 2 + e.c * GX + offX + (P === 3 ? Math.sin(t * 3 + e.c * 0.7) * 1.5 : 0);
    const ey = e => TOP + e.r * GY + offY + (P === 3 ? Math.sin(t * 4 + e.c * 0.9) * 2 : 0);
    const alive = () => enemies.filter(e => e.alive);

    // ---------------------------------------------------------------- bunkers
    const BK_COLS = 11, BK_ROWS = 8, BK_CELL = 4, BK_Y = SHIP_Y - 66;
    const bunkers = [];
    if (hasBunkers) {
      for (const fx of [0.17, 0.39, 0.61, 0.83]) {
        const cells = new Uint8Array(BK_COLS * BK_ROWS);
        for (let y = 0; y < BK_ROWS; y++) for (let x = 0; x < BK_COLS; x++) {
          const corner = (y === 0 && (x < 2 || x > 8)) || (y === 1 && (x === 0 || x === 10));
          const arch = y >= 5 && x >= 3 && x <= 7 && !(y === 5 && (x === 3 || x === 7));
          cells[y * BK_COLS + x] = corner || arch ? 0 : 1;
        }
        bunkers.push({ x: Math.round(W * fx - BK_COLS * BK_CELL / 2), y: BK_Y, cells });
      }
    }
    // Returns true (and erodes) if point (px, py) is inside a live bunker cell.
    function bunkerHit(px, py, radius) {
      for (const b of bunkers) {
        const cx = Math.floor((px - b.x) / BK_CELL), cy = Math.floor((py - b.y) / BK_CELL);
        if (cx < 0 || cy < 0 || cx >= BK_COLS || cy >= BK_ROWS) continue;
        if (!b.cells[cy * BK_COLS + cx]) continue;
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= BK_COLS || y >= BK_ROWS) continue;
          if (Math.abs(dx) + Math.abs(dy) <= radius && (dx === 0 && dy === 0 || Math.random() < 0.6)) b.cells[y * BK_COLS + x] = 0;
        }
        return true;
      }
      return false;
    }
    function bunkerClearRect(r) {
      for (const b of bunkers) {
        for (let y = 0; y < BK_ROWS; y++) for (let x = 0; x < BK_COLS; x++) {
          const cx = b.x + x * BK_CELL, cy = b.y + y * BK_CELL;
          if (cx + BK_CELL > r.x && cx < r.x + r.w && cy + BK_CELL > r.y && cy < r.y + r.h) b.cells[y * BK_COLS + x] = 0;
        }
      }
    }

    // ---------------------------------------------------------------- events
    function hit() {
      if (ctx.hurt()) {
        bombs.length = 0;
        if (offY > 0) offY = 0;   // formation reached the bottom: push it back up to the top
      } else done = true;
    }

    function addKills(n, x, y) {
      killed += n;
      ctx.setProgress(killed / target);
      if (killed >= target) { done = true; ctx.win(); }
    }

    function killEnemy(e, bonus) {
      const x = ex(e), y = ey(e);
      e.alive = false;
      const mult = !bonus && flipT > 0 ? 2 : 1;   // Breaking change: kills right after a reversal count double
      let pts = 10;
      if (hasCombo) {
        comboN = comboT > 0 ? comboN + 1 : 1; comboT = 1.0;
        pts = 10 * Math.min(comboN, 5);
        if (comboN >= 2) ctx.fx.text(x, y - 14, 'COMBO x' + Math.min(comboN, 5), C.amber);
        else ctx.fx.text(x, y - 14, '+' + pts, C.text);
      } else ctx.fx.text(x, y - 14, bonus ? 'rm' : '+10', C.text);
      if (mult > 1) ctx.fx.text(x, y - 28, 'x2', C.amber);
      ctx.addScore(pts * mult);
      ctx.fx.burst(x, y, rowColors[e.r % rowColors.length], 10);
      ctx.fx.shake(2);
      ctx.sfx('break');
      if (P === 0) { ghosts.push({ x, y, t: 0.5 }); say('[log] enemy #' + e.id + '.destroy()'); }
      if (P === 3) rings.push({ x, y, t: 0, c: rowColors[e.r % rowColors.length] });
      if (P >= 1 && Math.random() < dropChance) drops.push({ x, y, vx: 0, t: 0 });
      addKills(mult);
      if (done || bonus || !hasDead) return;
      // Dead code: every fifth kill also deletes a random invader
      if (++deadCount % DEAD_EVERY === 0) {
        const rest = alive();
        if (rest.length) {
          const v = util.pick(rest);
          links.push({ x1: x, y1: y, x2: ex(v), y2: ey(v), t: 0.45 });
          ctx.fx.text(ex(v), ey(v) - 14, 'DEAD CODE', C.purple);
          killEnemy(v, true);
        }
      }
    }

    function fire() {
      const n = stats.multi, gap = shotW + 6;
      for (let i = 0; i < n; i++) {
        shots.push({ x: shipX + (i - (n - 1) / 2) * gap, y: SHIP_Y - shipH / 2, vx: 0, left: pierce, hitIds: [], trail: [], back: false });
      }
      muzzle = 0.06;
      ctx.sfx('shoot');
      if (P === 0 && shots.length > 6) say('[warn] bullets.length = ' + shots.length);
    }

    newWave();

    return {
      update(dt) {
        if (done) return;
        t += dt;
        const inp = ctx.input;
        moving = false;
        if (inp.left) { shipX -= shipSpeed * dt; moving = true; lean += (-1 - lean) * Math.min(1, dt * 10); }
        if (inp.right) { shipX += shipSpeed * dt; moving = true; lean += (1 - lean) * Math.min(1, dt * 10); }
        if (!inp.left && !inp.right) lean += (0 - lean) * Math.min(1, dt * 8);
        shipX = util.clamp(shipX, shipW / 2 + 4, W - shipW / 2 - 4);

        cool -= dt; muzzle -= dt; comboT -= dt; bannerT -= dt;
        if (comboT <= 0) comboN = 0;
        if (inp.action && cool <= 0) { fire(); cool = fireCooldown; }

        for (let i = ghosts.length - 1; i >= 0; i--) if ((ghosts[i].t -= dt) <= 0) ghosts.splice(i, 1);
        for (let i = links.length - 1; i >= 0; i--) if ((links[i].t -= dt) <= 0) links.splice(i, 1);
        if (hasBreak) {
          flipT -= dt; breakT -= dt;
          if (breakT <= 0) {
            breakT = util.rand(2.5, 4.5); flipT = 2; dir = -dir;
            ctx.fx.shake(3); ctx.sfx('move');
            if (P === 0) say('[log] BREAKING CHANGE: dir = ' + (dir > 0 ? '+1' : '-1'));
          }
        }
        for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].t += dt) >= 0.35) rings.splice(i, 1);
        if (P === 3) for (const s of stars) { s.y += s.z * 30 * dt; if (s.y > H) { s.y -= H; s.x = (s.x * 7 + 131) % W; } }

        // formation march; speeds up as it thins out. Alpha moves in jerky half-second steps.
        let live = alive();
        const speed = baseMarch * (1 + (1 - live.length / (COLS * ROWS)) * 0.8);
        if (P === 0) {
          stepT -= dt;
          if (stepT <= 0) { stepT = 0.45; offX += dir * speed * 0.45; }
        } else offX += dir * speed * dt;
        let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const e of live) { const x = ex(e); minX = Math.min(minX, x); maxX = Math.max(maxX, x); maxY = Math.max(maxY, ey(e)); }
        if (live.length && ((dir > 0 && maxX + EW / 2 > W - 8) || (dir < 0 && minX - EW / 2 < 8))) {
          dir = -dir; offY += STEP_DOWN;
          offX += dir * 2;
          if (P === 0) say('[log] dir = ' + dir + ' // TODO: step down');
        }
        if (hasBunkers && live.length && maxY + EH / 2 >= BK_Y) {
          for (const e of live) bunkerClearRect({ x: ex(e) - EW / 2, y: ey(e) - EH / 2, w: EW, h: EH });
        }
        if (STEP_DOWN && live.length && maxY + EH / 2 >= SHIP_Y - shipH / 2) { hit(); if (done) return; }

        // enemy fire: a random column's lowest enemy drops a bomb
        if (enemiesShoot) {
          fireT -= dt;
          if (fireT <= 0 && live.length) {
            fireT = fireEvery * util.rand(0.6, 1.4);
            const low = {};
            for (const e of live) if (!low[e.c] || e.r > low[e.c].r) low[e.c] = e;
            const cols = Object.values(low);
            const e = Math.random() < 0.25
              ? cols.reduce((a, b) => Math.abs(ex(a) - shipX) < Math.abs(ex(b) - shipX) ? a : b)
              : util.pick(cols);
            bombs.push({ x: ex(e), y: ey(e) + EH / 2, t: 0 });
          }
        }

        // mothership (Pre-release)
        if (hasSaucer) {
          if (!saucer) {
            saucerT -= dt;
            if (saucerT <= 0) {
              const d = Math.random() < 0.5 ? 1 : -1;
              saucer = { x: d > 0 ? -40 : W + 40, dir: d, y: 36 };
              ctx.sfx('move');
            }
          } else {
            saucer.x += saucer.dir * 105 * stats.worldSpeed * dt;
            if (saucer.x < -200 || saucer.x > W + 200) { saucer = null; saucerT = saucerEvery * util.rand(0.8, 1.2); }
          }
        }

        // player shots
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          if (hasFF && !s.back && s.y < 24) {   // Friendly fire: bounce off the top
            s.back = true; s.y = 24; s.vx = 0; s.hitIds = []; s.left = pierce; s.trail = [];
            ctx.fx.burst(s.x, 20, C.red, 5); ctx.sfx('bounce');
          }
          if (stats.magnet > 0 && !s.back) {
            let best = null, bd = Infinity;
            for (const e of enemies) {
              if (!e.alive) continue;
              const dy = s.y - ey(e);
              if (dy < 0) continue;
              const d = Math.hypot(ex(e) - s.x, dy);
              if (d < bd) { bd = d; best = e; }
            }
            if (best) s.vx += Math.sign(ex(best) - s.x) * 260 * stats.magnet * dt;
            s.vx = util.clamp(s.vx, -120 * stats.magnet, 120 * stats.magnet);
          }
          if (P === 3) { s.trail.push(s.x, s.y); if (s.trail.length > 10) s.trail.splice(0, 2); }
          s.x += s.vx * dt; s.y += (s.back ? 1 : -1) * shotSpeed * dt;
          let gone = s.y < -20 || s.y > H + 20;
          const r = { x: s.x - shotW / 2, y: s.y - shotH / 2, w: shotW, h: shotH };
          if (s.back && !gone && util.overlap(r, { x: shipX - shipW / 2, y: SHIP_Y - shipH / 2, w: shipW, h: shipH })) {
            shots.splice(i, 1);
            ctx.fx.burst(shipX, SHIP_Y, C.red, 16); ctx.fx.shake(10);
            hit(); if (done) return;
            continue;
          }
          if (!gone) {
            for (const e of enemies) {
              if (!e.alive || s.hitIds.indexOf(e) >= 0) continue;
              if (util.overlap(r, { x: ex(e) - EW / 2, y: ey(e) - EH / 2, w: EW, h: EH })) {
                killEnemy(e); if (done) return;
                s.hitIds.push(e);
                if (s.left > 0) s.left--; else { gone = true; break; }
              }
            }
          }
          if (!gone && saucer && util.overlap(r, { x: saucer.x - 22, y: saucer.y - 9, w: 44, h: 18 })) {
            ctx.fx.burst(saucer.x, saucer.y, C.amber, 24);
            ctx.fx.text(saucer.x, saucer.y + 14, 'MOTHERSHIP +3', C.amber);
            ctx.fx.shake(8);
            ctx.sfx('bonus');
            ctx.addScore(100);
            saucer = null; saucerT = saucerEvery * util.rand(0.8, 1.2);
            gone = true;
            addKills(3); if (done) return;
          }
          if (!gone && stats.power >= 2) {
            for (let j = bombs.length - 1; j >= 0; j--) {
              const b = bombs[j];
              if (util.overlap(r, { x: b.x - 4, y: b.y - 7, w: 8, h: 14 })) { bombs.splice(j, 1); ctx.fx.burst(b.x, b.y, C.red, 4); }
            }
          }
          if (gone) shots.splice(i, 1);
        }
        if (!alive().length) { wave++; newWave(); }

        // enemy shots
        const ship = { x: shipX - shipW / 2, y: SHIP_Y - shipH / 2, w: shipW, h: shipH };
        for (let i = bombs.length - 1; i >= 0; i--) {
          const b = bombs[i];
          b.y += enemyShotSpeed * dt; b.t += dt;
          if (b.y > H + 10) { bombs.splice(i, 1); continue; }
          if (hasBunkers && bunkerHit(b.x, b.y + 7, 1)) { bombs.splice(i, 1); ctx.fx.burst(b.x, b.y + 6, C.green, 4); continue; }
          if (util.overlap({ x: b.x - 3, y: b.y - 7, w: 6, h: 14 }, ship)) {
            bombs.splice(i, 1);
            ctx.fx.burst(shipX, SHIP_Y, C.green, 16);
            ctx.fx.shake(10);
            hit(); if (done) return;
            break;
          }
        }

        // supply drops: +2 kills
        for (let i = drops.length - 1; i >= 0; i--) {
          const d = drops[i];
          d.t += dt;
          d.y += 85 * stats.worldSpeed * dt;
          if (stats.magnet > 0) d.x += util.clamp(shipX - d.x, -1, 1) * 70 * stats.magnet * dt;
          if (d.y > H + 12) { drops.splice(i, 1); continue; }
          if (util.overlap({ x: d.x - 9, y: d.y - 9, w: 18, h: 18 }, { x: ship.x - 4, y: ship.y - 6, w: ship.w + 8, h: ship.h + 10 })) {
            drops.splice(i, 1);
            ctx.addScore(20);
            ctx.fx.text(d.x, d.y - 12, '+2 kills', C.amber);
            ctx.fx.burst(d.x, d.y, C.amber, 12);
            ctx.sfx('pickup');
            addKills(2); if (done) return;
          }
        }
      },

      focus() { return { x: shipX, y: SHIP_Y }; },

      draw(g) {
        g.textBaseline = 'alphabetic';
        // ------------------------------------------------ background
        if (P === 0) {
          g.strokeStyle = C.line; g.lineWidth = 1;
          g.beginPath();
          for (let x = 40; x < W; x += 40) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
          for (let y = 40; y < H; y += 40) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
          g.stroke();
          g.fillStyle = C.dim; g.font = '9px ' + MONO;
          for (let x = 80; x < W; x += 80) for (let y = 80; y < H - 40; y += 80) g.fillText(x + ',' + y, x + 2, y - 2);
          g.fillStyle = C.amber; g.font = '11px ' + MONO; g.textAlign = 'right';
          g.fillText('// TODO: make enemies shoot back', W - 8, H - 30);
          g.fillText('// TODO: art (ask Ida?)', W - 8, H - 16);
          g.textAlign = 'left';
        } else if (P === 2) {
          g.fillStyle = C.line;
          for (const s of stars) g.fillRect(s.x, s.y, 2, 2);
        } else if (P === 3) {
          for (const s of stars) {
            g.globalAlpha = 0.25 + 0.6 * s.z * (0.7 + 0.3 * Math.sin(t * 3 + s.x));
            g.fillStyle = s.z > 0.9 ? C.text : C.dim;
            const sz = s.z > 0.9 ? 2 : 1.5;
            g.fillRect(s.x, s.y, sz, sz);
          }
          // a distant ringed planet
          g.globalAlpha = 0.28; g.fillStyle = C.purple;
          g.beginPath(); g.arc(575, 300, 34, 0, Math.PI * 2); g.fill();
          g.globalAlpha = 0.35; g.strokeStyle = C.blue; g.lineWidth = 2;
          g.beginPath(); g.ellipse(575, 300, 56, 12, -0.3, 0, Math.PI * 2); g.stroke();
          g.globalAlpha = 1;
        }
        if (P >= 2) {
          g.fillStyle = C.green; g.globalAlpha = P === 3 ? 0.7 : 0.5;
          g.fillRect(0, SHIP_Y + shipH / 2 + 10, W, 2);
          g.globalAlpha = 1;
        }

        // ------------------------------------------------ bunkers
        if (hasBunkers) {
          g.fillStyle = C.green;
          for (const b of bunkers) {
            for (let y = 0; y < BK_ROWS; y++) for (let x = 0; x < BK_COLS; x++) {
              if (b.cells[y * BK_COLS + x]) g.fillRect(b.x + x * BK_CELL, b.y + y * BK_CELL, BK_CELL, BK_CELL);
            }
          }
          if (P === 3) {   // lit top edge
            g.fillStyle = C.text; g.globalAlpha = 0.35;
            for (const b of bunkers) for (let x = 0; x < BK_COLS; x++) {
              for (let y = 0; y < BK_ROWS; y++) if (b.cells[y * BK_COLS + x]) { g.fillRect(b.x + x * BK_CELL, b.y + y * BK_CELL, BK_CELL, 1); break; }
            }
            g.globalAlpha = 1;
          }
        }

        // ------------------------------------------------ enemies
        const frame = Math.floor(t * 2) % 2;
        for (const e of enemies) {
          if (!e.alive) continue;
          const x = ex(e), y = ey(e);
          if (P === 0) {
            g.strokeStyle = C.text; g.lineWidth = 1;
            g.strokeRect(Math.round(x - EW / 2) + 0.5, Math.round(y - EH / 2) + 0.5, EW, EH);
            g.strokeStyle = C.line;
            g.beginPath(); g.moveTo(x - EW / 2, y - EH / 2); g.lineTo(x + EW / 2, y + EH / 2);
            g.moveTo(x + EW / 2, y - EH / 2); g.lineTo(x - EW / 2, y + EH / 2); g.stroke();
            g.fillStyle = C.text; g.font = '9px ' + MONO; g.textAlign = 'center';
            g.fillText(e.id === 5 ? 'enmey' : 'enemy', x, y + 3);
            g.fillStyle = C.dim; g.font = '8px ' + MONO;
            g.fillText('#' + e.id, x, y - EH / 2 - 2);
            g.textAlign = 'left';
          } else if (P === 1) {
            g.fillStyle = rowColors[e.r % rowColors.length];
            g.fillRect(x - EW / 2 + 4, y - EH / 2, EW - 8, EH);
            g.fillRect(x - EW / 2, y - EH / 2 + 5, EW, EH - 8);
            const leg = frame ? 4 : 0;
            g.fillRect(x - EW / 2 + leg, y + EH / 2 - 3, 5, 5);
            g.fillRect(x + EW / 2 - 5 - leg, y + EH / 2 - 3, 5, 5);
            g.fillStyle = C.bg;
            g.fillRect(x - 7, y - 3, 4, 4); g.fillRect(x + 3, y - 3, 4, 4);
          } else {
            const f = (frame + (P === 3 ? e.c % 2 : 0)) % 2;
            const sp = sprites[e.r][f];
            const x0 = Math.round(x - sp.width / 2), y0 = Math.round(y - sp.height / 2);
            g.drawImage(sp, x0, y0);
            if (P === 3) {
              // googly eyes that follow the ship (and blink now and then)
              const bm = BITMAPS[e.r % BITMAPS.length];
              const blink = ((t * 0.6 + e.id * 0.37) % 4) < 0.12;
              const dx = util.clamp((shipX - x) / 200, -1, 1) * 1.3;
              for (const col of bm.eyes) {
                const cx = x0 + (col + 0.5) * PX, cy = y0 + 3.5 * PX;
                g.fillStyle = C.text;
                if (blink) { g.fillRect(cx - 3, cy, 6, 1.5); continue; }
                g.beginPath(); g.arc(cx, cy, 3.5, 0, Math.PI * 2); g.fill();
                g.fillStyle = C.bg;
                g.beginPath(); g.arc(cx + dx, cy + 1.2, 1.8, 0, Math.PI * 2); g.fill();
              }
            }
          }
        }
        // Alpha: "deleted" ghosts. Pre-release: pop rings.
        for (const gh of ghosts) {
          g.globalAlpha = gh.t / 0.5;
          g.strokeStyle = C.debug; g.setLineDash([3, 3]);
          g.strokeRect(gh.x - EW / 2 + 0.5, gh.y - EH / 2 + 0.5, EW, EH);
          g.setLineDash([]);
          g.fillStyle = C.debug; g.font = '8px ' + MONO; g.textAlign = 'center';
          g.fillText('null', gh.x, gh.y + 3); g.textAlign = 'left';
        }
        for (const r of rings) {
          g.globalAlpha = 1 - r.t / 0.35; g.strokeStyle = r.c; g.lineWidth = 2;
          g.beginPath(); g.arc(r.x, r.y, 6 + r.t * 70, 0, Math.PI * 2); g.stroke();
        }
        g.globalAlpha = 1; g.lineWidth = 1;

        // Dead code: the line to the deleted invader
        for (const l of links) {
          g.globalAlpha = Math.min(1, l.t / 0.3); g.strokeStyle = P === 0 ? C.debug : C.purple; g.lineWidth = P === 0 ? 1 : 2;
          if (P === 0) g.setLineDash([3, 3]);
          g.beginPath(); g.moveTo(l.x1, l.y1); g.lineTo(l.x2, l.y2); g.stroke();
          g.setLineDash([]); g.lineWidth = 1; g.globalAlpha = 1;
        }

        // ------------------------------------------------ saucer
        if (saucer) {
          const sx = saucer.x, sy = saucer.y, back = -saucer.dir;
          // the banner it tows
          const bx = sx + back * 40, bw = 104;
          g.strokeStyle = C.dim; g.lineWidth = 1;
          g.beginPath(); g.moveTo(sx + back * 20, sy); g.lineTo(bx, sy); g.stroke();
          const wav = Math.sin(t * 8) * 1.5;
          g.fillStyle = C.amber;
          const left = back > 0 ? bx : bx - bw;
          g.fillRect(left, sy - 8 + wav, bw, 15);
          g.fillStyle = C.bg; g.font = 'bold 10px ' + MONO; g.textAlign = 'center';
          g.fillText('WISHLIST NOW!', left + bw / 2, sy + 3 + wav); g.textAlign = 'left';
          // the ship itself
          g.fillStyle = C.red;
          g.beginPath(); g.ellipse(sx, sy + 2, 22, 7, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = C.blue;
          g.beginPath(); g.ellipse(sx, sy - 3, 10, 7, 0, Math.PI, 0); g.fill();
          g.fillStyle = C.amber;
          for (let k = -2; k <= 2; k++) if ((Math.floor(t * 8) + k) % 2 === 0) g.fillRect(sx + k * 8 - 1.5, sy + 1, 3, 3);
        }

        // ------------------------------------------------ bombs
        for (const b of bombs) {
          if (P === 1) { g.fillStyle = C.red; g.fillRect(b.x - 2, b.y - 7, 4, 14); continue; }
          if (P === 3) { g.globalAlpha = 0.3; g.fillStyle = C.red; g.fillRect(b.x - 1, b.y - 18, 2, 12); g.globalAlpha = 1; }
          g.strokeStyle = C.red; g.lineWidth = 2;
          const ph = Math.floor(b.t * 10) % 2 ? 1 : -1;
          g.beginPath();
          g.moveTo(b.x, b.y - 7);
          g.lineTo(b.x + 3 * ph, b.y - 3); g.lineTo(b.x - 3 * ph, b.y + 1); g.lineTo(b.x + 3 * ph, b.y + 5); g.lineTo(b.x, b.y + 7);
          g.stroke(); g.lineWidth = 1;
        }

        // ------------------------------------------------ supply drops
        for (const d of drops) {
          if (P === 1) {
            g.fillStyle = C.amber; g.fillRect(d.x - 8, d.y - 8, 16, 16);
            g.fillStyle = C.bg; g.font = 'bold 12px ' + MONO; g.textAlign = 'center';
            g.fillText('?', d.x, d.y + 4); g.textAlign = 'left';
          } else {
            const pulse = P === 3 ? 1 + Math.sin(d.t * 10) * 0.15 : 1;
            g.save(); g.translate(d.x, d.y); g.scale(pulse, pulse);
            if (P === 3) g.rotate(Math.sin(d.t * 4) * 0.3);
            g.fillStyle = C.amber;
            g.beginPath();
            if (g.roundRect) g.roundRect(-11, -7, 22, 14, 7); else g.rect(-11, -7, 22, 14);
            g.fill();
            g.fillStyle = C.bg; g.font = 'bold 10px ' + MONO; g.textAlign = 'center';
            g.fillText('+2', 0, 4); g.textAlign = 'left';
            g.restore();
            if (P === 3 && Math.floor(d.t * 6) % 3 === 0) { g.fillStyle = C.text; g.fillRect(d.x + 12, d.y - 10, 2, 2); g.fillRect(d.x - 14, d.y + 6, 2, 2); }
          }
        }

        // ------------------------------------------------ player shots
        for (const s of shots) {
          if (P === 0) {
            g.strokeStyle = s.back ? C.red : C.text; g.strokeRect(s.x - shotW / 2 + 0.5, s.y - shotH / 2 + 0.5, shotW, shotH);
            if (s.back) { g.fillStyle = C.red; g.font = '9px ' + MONO; g.fillText('bounced', s.x + 6, s.y); }
            continue;
          }
          if (P === 3 && s.trail.length) {
            g.fillStyle = C.green;
            for (let k = 0; k < s.trail.length; k += 2) {
              g.globalAlpha = 0.08 + 0.06 * k;
              g.fillRect(s.trail[k] - shotW / 4, s.trail[k + 1] - shotH / 2, shotW / 2, shotH);
            }
            g.globalAlpha = 1;
          }
          g.fillStyle = s.back ? C.red : P === 1 ? C.text : C.green;
          g.fillRect(s.x - shotW / 2, s.y - shotH / 2, shotW, shotH);
          if (P >= 2) { g.fillStyle = C.text; g.fillRect(s.x - shotW / 2, s.y + (s.back ? shotH / 2 - 3 : -shotH / 2), shotW, 3); }
        }

        // ------------------------------------------------ ship
        const top = SHIP_Y - shipH / 2;
        if (P === 0) {
          g.strokeStyle = C.text; g.lineWidth = 1;
          g.strokeRect(Math.round(shipX - shipW / 2) + 0.5, Math.round(top) + 0.5, shipW, shipH);
          g.fillStyle = C.text; g.font = '9px ' + MONO; g.textAlign = 'center';
          g.fillText('player', shipX, SHIP_Y + 3);
          g.fillStyle = C.dim;
          g.fillText('x=' + Math.round(shipX) + ' y=' + SHIP_Y, shipX, SHIP_Y + shipH / 2 + 12);
          g.textAlign = 'left';
        } else if (P === 1) {
          g.fillStyle = C.green;
          g.beginPath();
          g.moveTo(shipX - shipW / 2, top + shipH); g.lineTo(shipX, top - shipH * 0.2); g.lineTo(shipX + shipW / 2, top + shipH);
          g.closePath(); g.fill();
        } else {
          g.save();
          g.translate(shipX, SHIP_Y);
          if (P === 3) g.transform(1, 0, -lean * 0.15, 1, 0, 0);
          const w = shipW, h = shipH;
          if (P === 3) {   // engine flame
            const fl = (moving ? 1 : 0.6) * (0.7 + 0.3 * Math.sin(t * 40));
            g.fillStyle = C.amber;
            g.beginPath(); g.moveTo(-w * 0.18, h / 2); g.lineTo(0, h / 2 + 9 * fl); g.lineTo(w * 0.18, h / 2); g.fill();
            g.fillStyle = C.red; g.globalAlpha = 0.8;
            g.beginPath(); g.moveTo(-w * 0.1, h / 2); g.lineTo(0, h / 2 + 5 * fl); g.lineTo(w * 0.1, h / 2); g.fill();
            g.globalAlpha = 1;
          }
          g.fillStyle = C.green;
          g.fillRect(-w / 2, h * 0.05, w, h * 0.45);                    // base
          g.fillRect(-w * 0.38, -h * 0.15, w * 0.76, h * 0.25);           // shoulder
          g.fillRect(-w * 0.08, -h * 0.5, w * 0.16, h * 0.4);             // turret
          g.fillStyle = C.bg; g.globalAlpha = 0.5;
          g.fillRect(-w * 0.3, h * 0.2, w * 0.6, h * 0.08);               // panel line
          g.globalAlpha = 1;
          if (P === 3) {
            g.fillStyle = C.text; g.globalAlpha = 0.5;
            g.fillRect(-w / 2, h * 0.05, w, 1.5); g.fillRect(-w * 0.38, -h * 0.15, w * 0.76, 1.5);
            g.globalAlpha = 1;
            if (muzzle > 0) { g.fillStyle = C.text; g.beginPath(); g.arc(0, -h * 0.55, 4, 0, Math.PI * 2); g.fill(); }
          }
          g.restore();
        }

        // ------------------------------------------------ Alpha debug: hitboxes and console
        if (P === 0) {
          g.strokeStyle = C.debug; g.lineWidth = 1;
          g.strokeRect(shipX - shipW / 2 - 2.5, top - 2.5, shipW + 5, shipH + 5);
          for (const s of shots) g.strokeRect(s.x - shotW / 2 - 1.5, s.y - shotH / 2 - 1.5, shotW + 3, shotH + 3);
          g.fillStyle = C.dim; g.font = '10px ' + MONO;
          for (let i = 0; i < log.length; i++) g.fillText(log[i], 8, H - 84 - (log.length - 1 - i) * 12);
          g.fillStyle = C.debug;
          g.fillText('dir ' + (dir > 0 ? '+1' : '-1') + '  offX ' + Math.round(offX) + '  bullets ' + shots.length + '  enemy_fire=false', 8, TOP - 30);
        }

        // ------------------------------------------------ Pre-release: wave banner and combo meter
        if (P === 3) {
          if (bannerT > 0) {
            g.globalAlpha = Math.min(1, bannerT * 2);
            g.fillStyle = C.amber; g.font = 'bold 22px ' + MONO; g.textAlign = 'center';
            g.fillText('WAVE ' + wave, W / 2, H / 2 - 10);
            g.fillStyle = C.dim; g.font = '12px ' + MONO;
            g.fillText('they brought friends', W / 2, H / 2 + 10);
            g.textAlign = 'left'; g.globalAlpha = 1;
          }
          if (comboN >= 2) {
            const n = Math.min(comboN, 5);
            g.fillStyle = C.amber; g.font = 'bold 13px ' + MONO; g.textAlign = 'right';
            g.fillText('COMBO x' + n, W - 10, H - 10);
            g.globalAlpha = 0.6; g.fillRect(W - 90, H - 6, 80 * Math.max(0, comboT), 2);
            g.textAlign = 'left'; g.globalAlpha = 1;
          }
        }

        // Breaking change banner
        if (hasBreak && flipT > 0) {
          g.globalAlpha = Math.min(1, flipT * 2); g.fillStyle = P === 0 ? C.debug : C.amber;
          g.font = (P === 0 ? '' : 'bold ') + '16px ' + MONO; g.textAlign = 'center';
          g.fillText((dir > 0 ? '>>> ' : '<<< ') + (P === 0 ? 'BREAKING CHANGE (kills x2)' : 'BREAKING CHANGE  kills x2') + (dir > 0 ? ' >>>' : ' <<<'), W / 2, 215);
          g.fillRect(W / 2 - 60, 222, 120 * Math.max(0, flipT / 2), 2);
          g.textAlign = 'left'; g.globalAlpha = 1;
        }

        // status line
        g.fillStyle = P === 0 ? C.debug : C.dim; g.font = '12px ' + MONO;
        g.fillText(P === 0 ? 'kills=' + killed + '/' + target + '  // goal' : 'invaders ' + killed + ' / ' + target, 8, H - 8);
      },
    };
  },
});

FV.registerPerk({
  id: 'invaders_friendlyfire', game: 'invaders', tag: 'mixed', max: 1,
  name: 'Friendly fire',
  desc: 'Your shots bounce off the top of the screen. On the way back they hit invaders, and you.',
});
FV.registerPerk({
  id: 'invaders_deadcode', game: 'invaders', tag: 'good', max: 1,
  name: 'Dead code',
  desc: 'Every fifth kill also deletes a random invader.',
});
FV.registerPerk({
  id: 'invaders_breaking', game: 'invaders', tag: 'mixed', max: 1,
  name: 'Breaking change',
  desc: 'The formation randomly reverses direction. Kills right after a reversal count double.',
});
