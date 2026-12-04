/* ARTILLERY: the slow, deliberate game of the set. Aim, charge, lob a shell over the hills.
 *
 * Controls: Up / Down raise and lower the barrel, hold Space to charge (the power bar runs up and back
 * down, so holding too long costs power), release to fire. Left / Right roll the cannon to dodge.
 *
 * The joke: in Alpha the full debug trajectory of the next shot is drawn, so aiming is trivial. Beta
 * removes it, so the game gets harder as it gets more finished; later builds give a little back.
 *
 * The four builds (ctx.polish):
 *   0 Alpha        Line-art terrain of straight segments with every vertex coordinate printed, a rectangle
 *                  labelled "player", boxes labelled "target", "target (2)", "target_copy"..., the whole
 *                  trajectory as a debug line, "g = 9.81 (TODO: units)". The targets do not shoot back yet.
 *   1 Beta         Flat filled hills in loud colours, a blue box cannon, red boxes. New: return fire (a
 *                  shooter flashes "!", a big X marks where its shell lands), supply balloons with a NEW!
 *                  sticker. Removed: the debug line.
 *   2 Test         The designed look: smooth hills, wheeled cannon with an angle gauge, little bunkers with
 *                  QA tags, a shrinking reticle under incoming shells. New: craters (shells dig the ground,
 *                  including under you), a wind sock, and a faint ghost of your last shot.
 *   3 Pre-release  Parallax dusk sky with drifting clouds, smoke trails, tanks with eyes that watch you,
 *                  recoil and muzzle flash, a short dotted aim preview, trick-shot callouts, and a slow-motion
 *                  kill cam (zoom and letterbox) on the last kill of the stage.
 *
 * How it reads the shared stats:
 *   playerSpeed  how fast the barrel turns, the cannon rolls and the power bar charges. A fast power bar
 *                is easy to overshoot (it runs back down): that backfire is intended.
 *   worldSpeed   wind strength, enemy shell speed (shorter warning) and how fast targets creep closer.
 *   goal         targets to destroy: round(8 x goal), so 6 at the default 0.8 (a supply balloon counts as one).
 *   size         the cannon's hitbox and drawn size (bigger is easier to hit).
 *   multi        shells per shot, fanned out 3.5 degrees apart.
 *   magnet       shells bend towards the nearest target within 170 px; stronger with every point.
 *   power        blast radius, +30% per point, and +5 points per kill.
 *   luck         supply balloons (from Beta on) drift over more often. In Alpha they do not exist yet.
 *
 * Never stalls: every shot that hits nothing widens the blast radius (+12%, up to x1.8, reset on a kill),
 * and targets creep slowly towards the cannon. Own shells never hurt the player.
 *
 * Game cards (registered below, read with ctx.has in create):
 *   artillery_debug     "Debug flag left on": the full trajectory line is drawn in every stage, ending in a
 *                       HIT / MISS verdict, and incoming enemy arcs are drawn too.
 *   artillery_cluster   "Cluster refactor": at the top of its arc each shell splits into 3 (5 with two
 *                       copies) smaller bomblets.
 *   artillery_ricochet  "Ricochet (experimental)": shells bounce once off the ground before exploding. Banks
 *                       over hills, also skips past targets you would have hit.
 */
FV.registerPerk({
  id: 'artillery_debug', game: 'artillery', tag: 'good', max: 1,
  name: 'Debug flag left on',
  desc: 'The full trajectory line is drawn again, with a HIT or MISS verdict.',
});
FV.registerPerk({
  id: 'artillery_cluster', game: 'artillery', tag: 'good', max: 2,
  name: 'Cluster refactor',
  desc: 'At the top of its arc every shell splits into smaller bomblets.',
});
FV.registerPerk({
  id: 'artillery_ricochet', game: 'artillery', tag: 'mixed', max: 1,
  name: 'Ricochet (experimental)',
  desc: 'Shells bounce once off the ground before they explode.',
});

FV.registerGame({
  id: 'artillery',
  title: 'ARTILLERY',
  controls: 'Up/Down aim, hold Space for power, Left/Right dodge',
  goal: 'Lob shells at the targets. Mind the wind.',
  changelog: [null, 'return fire, supply balloons (debug line removed)', 'craters, wind sock, last-shot ghost',
    'aim preview, smoke trails, trick shots, kill cam'],
  noMutators: ['dark'],    // the targets are 300+ px from the cannon: a lit circle around it hides all of them
  chatter: [
    ['Mum: I hit the box called target!', 'Jonas: the line gives the answer', 'Ida: 9.81 what though',
     'Dad: Is the rectangle me?', 'Gran: The boxes are very patient.', 'Jonas: aimbot built in. 10/10',
     'Mum: Lovely numbers on the hills.', 'Ida: I named the cannon Gerald', 'Jonas: target_copy lol',
     'Dad: It says trajectroy.', 'Gran: Nobody shoots back. Good.', 'Jonas: just follow the pink line'],
    ['user311: where did the line go??', 'user311: BRING BACK THE LINE', 'xX_gunr_Xx: no line = skill issue',
     'forum: how do I aim. genuinely', 'user88: boxes shoot back now. why', 'anon: balloon is OP',
     'user5: wind? what wind', 'user12: 1/10 removed best part', 'user12: update: 7/10 i learned',
     'reddit: hold space LESS', 'user402: the X means move', 'forum: worms did this in 1995'],
    ['QA-3011: no debug line. intended', 'QA-3020: crater under own cannon', 'QA-3034: wind sock lies? (P2)',
     'QA-3052: shell left the screen', 'QA-3067: g still in TODO units', 'QA-3075: wheels do not turn. P4',
     'QA-3080: ghost shot helps. keep', 'QA-3093: dug a hole to bedrock', 'QA-3101: bunker tag readable',
     'QA-3115: reticle shrinks. nice'],
    ['"Physics you can feel." - Boom!', '"The slow-mo! The SLOW-MO!"', '"Every lob a little poem."',
     '"Smoke trails to die for."', '"Wind has never been windier."', '"The tanks look at you. Wow."',
     '"Aiming is back. Sort of."', '"Final Version any day now."', '"Artillery of the year."',
     '"The parallax made me cry."', '"Ship it. Ballistically."'],
  ],

  create(ctx) {
    const { util, stats } = ctx;
    const C = ctx.colors, P = ctx.polish, W = ctx.W, H = ctx.H, D = ctx.difficulty;
    const FONT = 'ui-monospace, Menlo, Consolas, monospace';
    const DEG = Math.PI / 180;
    const power = stats.power || 0, luck = stats.luck || 0, magnet = stats.magnet || 0;
    const ps = stats.playerSpeed, ws = stats.worldSpeed, size = stats.size;

    // ---- cards
    const cardDebug = ctx.has('artillery_debug') > 0;
    const clusterN = ctx.has('artillery_cluster') ? 1 + 2 * Math.min(2, ctx.has('artillery_cluster')) : 0;
    const ricochet = ctx.has('artillery_ricochet') > 0;

    // ---- tuning
    const G = 600;                                   // px/s^2 (the Alpha says 9.81)
    const VMAX = 640;                                // shell speed at full charge
    const CMIN = 0.2;                                // charge floor
    const CHARGE_RATE = 0.8 / (1.05 / ps);           // charge per second (bar runs up, then down)
    const AIM_RATE = 55 * ps;                        // degrees per second
    const MOVE = 130 * ps;                           // px per second
    const COOLDOWN = 0.45;
    const R0 = 34 * (1 + 0.3 * power);               // player blast radius
    const ER = 26;                                   // enemy blast radius
    const MAG_A = 320 * magnet;
    const KILLS = Math.max(3, Math.round(8 * stats.goal));
    const WMAX = (16 + 30 * (D - 1)) * ws;
    const NT = D >= 1.4 ? 4 : 3;
    const PX0 = 24, PX1 = 210;                       // cannon's patch of ground
    const TX0 = 300, TX1 = 614;                      // targets live here
    const CREEP = 3 * ws;
    const hasFire = P >= 1, hasBalloon = P >= 1, hasCraters = P >= 2, hasSock = P >= 2, hasGhost = P >= 2;
    const hasPreview = P >= 3, hasSmoke = P >= 3, hasTricks = P >= 3, hasKillcam = P >= 3;
    const showLine = P === 0 || cardDebug;
    const FIRE_GAP = util.clamp(4.2 / D, 1.8, 4.5);
    const ENEMY_T = util.clamp(1.8 / ws, 1.0, 3.2);
    const WINDUP = 0.8;
    const MAX_IN = D >= 1.5 ? 2 : 1;
    const balloonGap = () => util.rand(9, 14) / (1 + 0.5 * luck);
    const TNAMES = ['target', 'target (2)', 'target_copy', 'target_final', 'target (2) (1)', 'tgt', 'target_old'];

    // ---- terrain: control points every 64 px, sampled every 4 px (craters edit the samples)
    const SX = 4, NS = W / SX + 1;
    const ctrl = [];
    for (let i = 0; i <= 10; i++) {
      const x = i * 64;
      let y;
      if (x <= 192) y = util.rand(372, 396);
      else if (x <= 320) y = util.rand(268, 336);
      else y = util.rand(330, 410);
      ctrl.push({ x, y: Math.round(y) });
    }
    const hgt = new Float32Array(NS);
    for (let i = 0; i < NS; i++) {
      const x = i * SX, k = Math.min(9, Math.floor(x / 64)), t = (x - k * 64) / 64;
      const a = ctrl[k].y, b = ctrl[k + 1].y;
      const s = P >= 2 ? (1 - Math.cos(t * Math.PI)) / 2 : t;   // Test on: smooth hills
      hgt[i] = a + (b - a) * s;
    }
    function groundY(x) {
      const f = util.clamp(x, 0, W) / SX, i = Math.min(NS - 2, Math.floor(f)), t = f - i;
      return hgt[i] + (hgt[i + 1] - hgt[i]) * t;
    }
    function slope(x) { return (groundY(x + 3) - groundY(x - 3)) / 6; }
    function crater(x, y, r) {
      if (!hasCraters) return;
      const rr = r * 0.75;
      for (let i = Math.max(0, Math.floor((x - rr) / SX)); i <= Math.min(NS - 1, Math.ceil((x + rr) / SX)); i++) {
        const dx = i * SX - x;
        if (Math.abs(dx) > rr) continue;
        const depth = y + Math.sqrt(rr * rr - dx * dx) * 0.55;
        if (depth > hgt[i]) hgt[i] = Math.min(H - 22, depth);
      }
      scorches.push({ x, y: groundY(x), r: rr });
      if (scorches.length > 24) scorches.shift();
    }

    // ---- state
    let time = 0, done = false, kills = 0, misses = 0, shotSerial = 0, nameSerial = 0, tagSerial = util.randInt(10, 60);
    let angle = 45, charge = CMIN, chargeDir = 1, charging = false, cooldown = 0.3, recoil = 0, flash = 0;
    let wind = util.rand(-WMAX, WMAX), windShown = wind;
    let fireIn = 3.2, balloonIn = balloonGap() * 0.7, balloon = null;
    let slowmo = 0, cam = null, lastLine = null, lineDrawn = false, maxShells = 0, bounces = 0, splits = 0;
    let lineNote = 6, lastPower = 0.6;
    const cannon = { x: 90, y: 0 };
    const shells = [], enemy = [], targets = [], blasts = [], smoke = [], scorches = [], tricks = [];
    let ghost = [], ghostLive = null;
    const assist = () => Math.min(1.8, 1 + 0.12 * misses);
    const blastR = () => R0 * assist();

    function rectOf(t) { const gy = groundY(t.x); return { x: t.x - 13, y: gy - 18, w: 26, h: 18 }; }
    function cannonRect() {
      const w = 30 * size, h = 16 * size, gy = groundY(cannon.x);
      return { x: cannon.x - w / 2, y: gy - h, w, h };
    }
    function pivot() { return { x: cannon.x, y: groundY(cannon.x) - 11 * size }; }
    const barrelLen = () => 20 + 4 * size;

    function freeX() {
      for (let n = 0; n < 60; n++) {
        const x = util.rand(Math.max(TX0 + 40, 340), TX1);
        if (targets.every(t => !t.alive || Math.abs(t.x - x) > 46)) return x;
      }
      return util.rand(340, TX1);
    }
    function spawnTarget(t) {
      t.x = freeX(); t.alive = true; t.respawn = 0; t.windup = 0; t.born = time;
      t.name = TNAMES[nameSerial++ % TNAMES.length]; t.tag = 'TGT-' + (tagSerial++);
      t.seed = Math.random() * 6;
      return t;
    }
    for (let i = 0; i < NT; i++) targets.push(spawnTarget({}));

    // ---- shell physics (shared by real shells and the trajectory preview)
    function nearestGood(x, y) {
      let best = null, bd = 170;
      for (const t of targets) {
        if (!t.alive) continue;
        const dx = t.x - x, dy = groundY(t.x) - 9 - y, d = Math.hypot(dx, dy);
        if (d < bd) { bd = d; best = { dx, dy, d }; }
      }
      if (balloon) { const dx = balloon.x - x, dy = balloon.y - y, d = Math.hypot(dx, dy); if (d < bd) best = { dx, dy, d }; }
      return best;
    }
    function advance(s, dt) {
      s.vx += wind * dt; s.vy += G * dt;
      if (MAG_A && !s.enemy) {
        const m = nearestGood(s.x, s.y);
        if (m && m.d > 1) { s.vx += m.dx / m.d * MAG_A * dt; s.vy += m.dy / m.d * MAG_A * dt; }
      }
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.x < -30 || s.x > W + 30 || s.y > H + 20) return 'out';
      for (const t of targets) if (t.alive && util.circleRect(s.x, s.y, 3, rectOf(t))) return 'target';
      if (balloon && Math.hypot(balloon.x - s.x, balloon.y + 4 - s.y) < 18) return 'balloon';
      const gy = groundY(s.x);
      if (s.y >= gy) {
        if (ricochet && !s.bounced) {
          const sl = slope(s.x), nl = Math.hypot(sl, 1), nx = sl / nl, ny = -1 / nl;   // ground normal (up)
          const dot = s.vx * nx + s.vy * ny;
          s.vx = (s.vx - 2 * dot * nx) * 0.6; s.vy = (s.vy - 2 * dot * ny) * 0.6;
          s.y = gy - 1; s.bounced = true;
          return 'bounce';
        }
        s.y = gy; return 'ground';
      }
      return null;
    }
    function launchState(a, p) {
      const pv = pivot(), L = barrelLen(), c = Math.cos(a * DEG), sn = Math.sin(a * DEG);
      return { x: pv.x + c * L, y: pv.y - sn * L, vx: c * p * VMAX, vy: -sn * p * VMAX, bounced: false };
    }
    // Predict a shot: the debug line, the aim preview and the scripted test player all use this.
    function simulate(a, p, maxT) {
      const s = launchState(a, p), pts = [{ x: s.x, y: s.y }];
      let end = null, t = 0;
      const lim = maxT || 5;
      while (t < lim) {
        const r = advance(s, 1 / 60); t += 1 / 60;
        if ((Math.round(t * 60) % 2) === 0) pts.push({ x: s.x, y: s.y });
        if (r && r !== 'bounce') { end = { x: s.x, y: s.y, kind: r }; pts.push({ x: s.x, y: s.y }); break; }
      }
      let hit = false;
      if (end && end.kind !== 'out') {
        const R = blastR();
        hit = end.kind === 'target' || end.kind === 'balloon' || targets.some(tg => tg.alive && util.circleRect(end.x, end.y, R, rectOf(tg)));
      }
      return { pts, end, hit };
    }

    // ---- actions
    function fire() {
      charging = false;
      const n = stats.multi, shot = { left: n, hit: false, id: ++shotSerial };
      for (let i = 0; i < n; i++) {
        const s = launchState(angle + (i - (n - 1) / 2) * 3.5, charge);
        s.shot = shot; s.r = 1; s.main = i === Math.floor((n - 1) / 2); s.vyPrev = s.vy; s.split = false;
        s.fromX = cannon.x;
        shells.push(s);
      }
      maxShells = Math.max(maxShells, shells.length);
      if (hasGhost) { ghostLive = []; }
      cooldown = COOLDOWN; recoil = 1; flash = 0.12;
      const pv = pivot(), L = barrelLen();
      const mx = pv.x + Math.cos(angle * DEG) * (L + 4), my = pv.y - Math.sin(angle * DEG) * (L + 4);
      ctx.sfx('shoot'); ctx.fx.burst(mx, my, C.amber, 6); ctx.fx.shake(2);
      lastPower = charge; charge = CMIN; chargeDir = 1;
    }

    function resolveShot(shot, hit) {
      if (hit) shot.hit = true;
      shot.left--;
      if (shot.left <= 0) { if (shot.hit) misses = 0; else misses++; }
    }

    function trick(x, y, label, pts) {
      if (!hasTricks) return;
      tricks.push({ x, y, label, t: 0 });
      ctx.addScore(pts);
      ctx.sfx('bonus');
    }

    function explode(s, x, y) {
      const R = blastR() * s.r;
      blasts.push({ x, y, r: R, t: 0, own: true });
      crater(x, y, R);
      let hits = 0;
      for (const t of targets) {
        if (!t.alive || !util.circleRect(x, y, R, rectOf(t))) continue;
        hits++; killTarget(t, x, y);
        if (done || slowmo > 0) break;
      }
      if (!done && slowmo <= 0 && balloon && Math.hypot(balloon.x - x, balloon.y - y) < R + 14) {
        hits++; popBalloon();
      }
      if (hits) {
        ctx.fx.shake(5);
        if (hits >= 2) trick(x, y - 30, 'DOUBLE HIT  +30', 30);
        else if (Math.abs(x - s.fromX) > 380) trick(x, y - 30, 'LONG SHOT  +20', 20);
        else if (s.bounced) trick(x, y - 30, 'BANK SHOT  +20', 20);
        else if (Math.abs(wind) > 24) trick(x, y - 30, 'WIND READER  +15', 15);
      } else {
        ctx.sfx('bounce'); ctx.fx.burst(x, y, C.dim, 6);
      }
      resolveShot(s.shot, hits > 0);
    }

    function progress(x, y) {
      kills = Math.min(KILLS, kills + 1);
      ctx.setProgress(kills / KILLS);
      if (kills >= KILLS) finish(x, y);
    }
    function killTarget(t, x, y) {
      t.alive = false; t.respawn = 0.7; t.windup = 0;
      const r = rectOf(t);
      ctx.addScore(10 + 5 * power);
      ctx.sfx('break');
      ctx.fx.burst(t.x, r.y + 9, C.red, 16);
      ctx.fx.text(t.x, r.y - 6, '+' + (10 + 5 * power), C.amber);
      if (P >= 1) wind = util.rand(-WMAX, WMAX);
      progress(x, y);
    }
    function popBalloon() {
      const b = balloon; balloon = null;
      ctx.addScore(30); ctx.sfx('bonus');
      ctx.fx.burst(b.x, b.y, C.amber, 18);
      ctx.fx.text(b.x, b.y - 16, P === 1 ? 'NEW! +1' : 'supplies +1', C.amber);
      progress(b.x, b.y);
    }
    function finish(x, y) {
      enemy.length = 0;
      for (const t of targets) t.windup = 0;
      if (hasKillcam) { slowmo = 1.5; cam = { x, y }; ctx.toast('FINAL TARGET'); }
      else { done = true; ctx.win(); }
    }

    function enemyLaunch(t) {
      const r = rectOf(t), sx = t.x - 6, sy = r.y - 4;
      const tx = cannon.x, ty = groundY(tx), T = ENEMY_T * util.rand(0.9, 1.1), w = wind;
      const vx = (tx - sx - 0.5 * w * T * T) / T, vy = (ty - sy - 0.5 * G * T * T) / T;
      enemy.push({ sx, sy, vx, vy, w, T, t: 0, x: sx, y: sy, tx, ty, trail: [] });
      ctx.sfx('shoot');
      ctx.fx.burst(sx, sy, C.red, 5);
    }

    function hitPlayer(x, y) {
      ctx.fx.burst(cannon.x, groundY(cannon.x) - 8, C.red, 22);
      ctx.fx.shake(10);
      if (ctx.hurt()) {
        enemy.length = 0;
        for (const t of targets) t.windup = 0;
        fireIn = 2.6;
        charging = false; charge = CMIN; chargeDir = 1;
      } else done = true;
    }

    // ---- update
    function step(dt) {
      // player shells
      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i];
        s.vyPrev = s.vy;
        const r = advance(s, dt);
        if (clusterN && !s.split && s.vyPrev < 0 && s.vy >= 0 && !r) {
          s.split = true; splits++;
          const extra = clusterN - 1;
          s.r = 0.65;
          for (let k = 1; k <= extra; k++) {
            const side = k % 2 ? -1 : 1, mag = Math.ceil(k / 2) * 55;
            shells.push({ x: s.x, y: s.y, vx: s.vx + side * mag, vy: s.vy, r: 0.65, split: true, bounced: s.bounced,
              shot: s.shot, main: false, vyPrev: s.vy, fromX: s.fromX });
            s.shot.left++;
          }
          ctx.fx.burst(s.x, s.y, C.amber, 6); ctx.sfx('pickup');
          maxShells = Math.max(maxShells, shells.length);
        }
        if (s.main && ghostLive && time % 0.05 < dt) ghostLive.push({ x: s.x, y: s.y });
        if (hasSmoke && Math.random() < 0.7) smoke.push({ x: s.x, y: s.y, t: 0, r: util.rand(2, 4) * s.r, own: true });
        if (r === 'bounce') { bounces++; ctx.sfx('bounce'); ctx.fx.burst(s.x, s.y, C.dim, 5); continue; }
        if (!r) continue;
        shells.splice(i, 1);
        if (s.main && ghostLive) { ghostLive.push({ x: s.x, y: s.y }); ghost = ghostLive; ghostLive = null; }
        if (r === 'out') { resolveShot(s.shot, false); continue; }
        explode(s, s.x, s.y);
        if (done) return;
      }
      if (slowmo > 0) return;

      // enemy shells
      for (let i = enemy.length - 1; i >= 0; i--) {
        const e = enemy[i];
        e.t += dt;
        const t = Math.min(e.t, e.T);
        e.x = e.sx + e.vx * t + 0.5 * e.w * t * t;
        e.y = e.sy + e.vy * t + 0.5 * G * t * t;
        if (hasSmoke && Math.random() < 0.6) smoke.push({ x: e.x, y: e.y, t: 0, r: util.rand(2, 3.5), own: false });
        const landed = e.t >= e.T || (e.t > 0.25 && e.y >= groundY(e.x));
        if (!landed) continue;
        enemy.splice(i, 1);
        blasts.push({ x: e.x, y: e.y, r: ER, t: 0, own: false });
        crater(e.x, e.y, ER * 0.8);
        ctx.fx.burst(e.x, e.y, C.red, 10); ctx.sfx('hit');
        if (util.circleRect(e.x, e.y, ER, cannonRect())) { hitPlayer(e.x, e.y); if (done) return; break; }
      }

      // targets: creep, respawn, wind up a shot
      for (const t of targets) {
        if (!t.alive) {
          t.respawn -= dt;
          if (t.respawn <= 0) { spawnTarget(t); if (P === 1) ctx.fx.text(t.x, groundY(t.x) - 26, 'spawn()', C.dim); }
          continue;
        }
        if (t.x > TX0) t.x -= CREEP * dt;
        if (t.windup > 0) { t.windup -= dt; if (t.windup <= 0) enemyLaunch(t); }
      }
      if (hasFire) {
        fireIn -= dt;
        const busy = enemy.length + targets.filter(t => t.windup > 0).length;
        if (fireIn <= 0 && busy < MAX_IN) {
          const alive = targets.filter(t => t.alive && t.windup <= 0);
          if (alive.length) { util.pick(alive).windup = WINDUP; ctx.sfx('move'); }
          fireIn = FIRE_GAP * util.rand(0.8, 1.2);
        }
      }

      // supply balloon
      if (hasBalloon) {
        if (!balloon) {
          balloonIn -= dt;
          if (balloonIn <= 0) {
            const fromLeft = wind >= 0;
            balloon = { x: fromLeft ? 250 : W + 10, y: util.rand(70, 130), dir: fromLeft ? 1 : -1, t: 0 };
            balloonIn = balloonGap();
            ctx.sfx('bonus'); ctx.fx.text(balloon.x + balloon.dir * 40, balloon.y + 20, P === 1 ? 'NEW!' : 'supply drop!', C.amber);
          }
        } else {
          balloon.t += dt;
          balloon.x += balloon.dir * (26 + Math.abs(wind) * 0.3) * ws * dt;
          balloon.y += Math.sin(balloon.t * 2) * 6 * dt;
          if (balloon.x < 200 || balloon.x > W + 20) balloon = null;
        }
      }
    }

    function update(dt) {
      if (done) return;
      time += dt;
      let wdt = dt;
      if (slowmo > 0) {
        slowmo -= dt; wdt = dt * 0.25;
        if (slowmo <= 0) { done = true; ctx.win(); return; }
      } else {
        const inp = ctx.input;
        const mv = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        if (mv) cannon.x = util.clamp(cannon.x + mv * MOVE * dt, PX0, PX1);
        if (inp.up) angle = Math.min(88, angle + AIM_RATE * dt);
        if (inp.down) angle = Math.max(8, angle - AIM_RATE * dt);
        if (cooldown > 0) cooldown -= dt;
        if (inp.action && !charging && cooldown <= 0) { charging = true; charge = CMIN; chargeDir = 1; }
        if (charging) {
          if (inp.action) {
            charge += chargeDir * CHARGE_RATE * dt;
            if (charge >= 1) { charge = 1; chargeDir = -1; }
            if (charge <= CMIN) { charge = CMIN; chargeDir = 1; }
          } else fire();
        }
      }
      cannon.y = groundY(cannon.x);
      if (recoil > 0) recoil = Math.max(0, recoil - dt * 4);
      if (flash > 0) flash -= dt;
      if (lineNote > 0) lineNote -= dt;
      windShown += (wind - windShown) * Math.min(1, dt * 3);
      step(wdt);
      for (let i = blasts.length - 1; i >= 0; i--) { blasts[i].t += wdt; if (blasts[i].t > 0.5) blasts.splice(i, 1); }
      for (let i = smoke.length - 1; i >= 0; i--) {
        const p = smoke[i]; p.t += wdt; p.x += wind * 0.25 * wdt; p.y -= 8 * wdt;
        if (p.t > 0.9) smoke.splice(i, 1);
      }
      if (smoke.length > 220) smoke.splice(0, smoke.length - 220);
      for (let i = tricks.length - 1; i >= 0; i--) { tricks[i].t += dt; if (tricks[i].t > 1.4) tricks.splice(i, 1); }
    }

    // ------------------------------------------------------------ drawing helpers
    function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2); }
    function roundRect(g, x, y, w, h, r) {
      g.beginPath();
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    }
    function terrainPath(g) {
      g.beginPath(); g.moveTo(0, H);
      for (let i = 0; i < NS; i++) g.lineTo(i * SX, hgt[i]);
      g.lineTo(W, H); g.closePath();
    }
    const fmt = v => (v >= 0 ? '+' : '') + v.toFixed(1);
    function windArrows() {
      const n = Math.min(3, Math.round(Math.abs(wind) / 10));
      if (!n) return 'calm';
      return (wind > 0 ? '>'.repeat(n) : '<'.repeat(n)) + ' ' + Math.round(Math.abs(wind));
    }

    function drawFullLine(g, label) {
      const sim = simulate(angle, charging ? charge : lastPower);
      lineDrawn = true;
      g.strokeStyle = C.debug; g.lineWidth = 1; g.setLineDash([5, 4]);
      g.beginPath(); sim.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
      g.setLineDash([]);
      if (sim.end) {
        const e = sim.end;
        g.strokeStyle = C.debug; g.beginPath(); g.moveTo(e.x - 5, e.y - 5); g.lineTo(e.x + 5, e.y + 5); g.moveTo(e.x + 5, e.y - 5); g.lineTo(e.x - 5, e.y + 5); g.stroke();
        g.fillStyle = C.debug; g.font = '9px ' + FONT;
        let txt = P === 0 ? '(' + Math.round(e.x) + ',' + Math.round(e.y) + ')' : '';
        if (cardDebug) txt = (sim.hit ? 'HIT ' : 'MISS ') + txt;
        g.textAlign = 'center'; g.fillText(txt, util.clamp(e.x, 30, W - 30), e.y - 9); g.textAlign = 'left';
        if (cardDebug && P === 0) { g.globalAlpha = 0.4; circle(g, e.x, e.y, blastR()); g.stroke(); g.globalAlpha = 1; }
      }
      if (label && sim.pts.length > 12) { g.font = '9px ' + FONT; g.fillStyle = C.debug; g.fillText(label, sim.pts[10].x + 6, sim.pts[10].y - 4); }
      // incoming arcs too, with the card
      if (cardDebug && P >= 1) {
        g.strokeStyle = C.red; g.setLineDash([3, 4]); g.globalAlpha = 0.7;
        for (const e of enemy) {
          g.beginPath();
          for (let k = 0; k <= 16; k++) {
            const t = e.T * k / 16, x = e.sx + e.vx * t + 0.5 * e.w * t * t, y = e.sy + e.vy * t + 0.5 * G * t * t;
            k ? g.lineTo(x, y) : g.moveTo(x, y);
          }
          g.stroke();
        }
        g.setLineDash([]); g.globalAlpha = 1;
      }
    }

    function drawPreview(g) {
      // Pre-release: a short dotted preview of the first stretch of the arc. A designed feature, honest.
      const sim = simulate(angle, charging ? charge : lastPower, 0.32);
      g.fillStyle = C.text;
      sim.pts.forEach((p, i) => { if (i % 2 === 0) { g.globalAlpha = 0.65 * (1 - i / sim.pts.length); circle(g, p.x, p.y, 2); g.fill(); } });
      g.globalAlpha = 1;
    }

    function drawGhost(g) {
      if (ghost.length < 2) return;
      g.strokeStyle = C.text; g.globalAlpha = 0.16; g.lineWidth = 2; g.setLineDash([2, 6]);
      g.beginPath(); ghost.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
      g.setLineDash([]); g.globalAlpha = 1; g.lineWidth = 1;
    }

    // ---- Alpha
    function drawAlpha(g) {
      g.strokeStyle = C.text; g.lineWidth = 1;
      g.beginPath(); ctrl.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
      g.font = '9px ' + FONT;
      for (const p of ctrl) {
        g.fillStyle = C.text; g.fillRect(p.x - 2, p.y - 2, 4, 4);
        g.fillStyle = C.dim; g.textAlign = p.x === 0 ? 'left' : p.x === W ? 'right' : 'center';
        g.fillText('(' + p.x + ',' + p.y + ')', p.x, p.y + 14);
      }
      g.textAlign = 'left';
      g.fillStyle = C.amber; g.font = '11px ' + FONT;
      g.fillText('g = 9.81 (TODO: units)', 8, 34);
      g.fillText('wind = ' + fmt(wind) + '  // applied? yes??', 8, 48);
      g.fillStyle = C.dim; g.fillText('const G = 600; // looks right', 8, 62);

      // targets
      g.font = '9px ' + FONT;
      targets.forEach((t, i) => {
        if (!t.alive) return;
        const r = rectOf(t);
        g.strokeStyle = C.red; g.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
        g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(r.x + r.w, r.y + r.h); g.moveTo(r.x + r.w, r.y); g.lineTo(r.x, r.y + r.h); g.stroke();
        g.fillStyle = C.text; g.textAlign = 'center'; g.fillText(t.name, t.x, r.y - 4);
        if (i === 0) { g.fillStyle = C.dim; g.fillText('shoot_back(): TODO', t.x, r.y - 14); }
        g.textAlign = 'left';
      });

      // the line
      if (showLine) drawFullLine(g, 'trajectroy (debug)');

      // cannon
      const cr = cannonRect(), pv = pivot(), L = barrelLen();
      g.strokeStyle = C.green; g.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w, cr.h);
      g.beginPath(); g.moveTo(pv.x, pv.y); g.lineTo(pv.x + Math.cos(angle * DEG) * L, pv.y - Math.sin(angle * DEG) * L); g.stroke();
      g.fillStyle = C.text; g.textAlign = 'center'; g.fillText('player', cannon.x, cr.y + cr.h - 4);
      g.fillStyle = C.amber; g.font = '10px ' + FONT;
      g.fillText('angle=' + angle.toFixed(1) + ' power=' + (charging ? charge : 0).toFixed(2), cannon.x + 30, cr.y - 30);
      g.fillStyle = C.dim; g.fillText(charging ? (chargeDir > 0 ? 'power++' : 'power-- (overflow?)') : 'hold SPACE', cannon.x + 30, cr.y - 18);
      g.textAlign = 'left';

      // shells
      g.font = '9px ' + FONT;
      for (const s of shells) {
        g.strokeStyle = C.amber; g.strokeRect(s.x - 3, s.y - 3, 6, 6);
        g.fillStyle = C.dim; g.fillText('v=(' + Math.round(s.vx) + ',' + Math.round(s.vy) + ')', s.x + 6, s.y - 4);
      }
      for (const b of blasts) {
        g.strokeStyle = C.debug; circle(g, b.x, b.y, b.r); g.stroke();
        g.fillStyle = C.debug; g.fillText('BOOM r=' + Math.round(b.r), b.x - 20, b.y - b.r - 3);
      }
      g.fillStyle = C.text; g.font = '12px ' + FONT;
      g.fillText('kills: ' + kills + '/' + KILLS + '  misses: ' + misses + '  aim_assist=' + assist().toFixed(2) + '  // TODO score', 8, H - 8);
    }

    // ---- Beta
    function drawBeta(g) {
      g.fillStyle = C.green;
      g.beginPath(); g.moveTo(0, H); ctrl.forEach(p => g.lineTo(p.x, p.y)); g.lineTo(W, H); g.closePath(); g.fill();
      g.fillStyle = C.amber; g.font = 'bold 14px ' + FONT;
      g.fillText('WIND ' + windArrows(), 8, 36);
      if (showLine) drawFullLine(g, '');

      drawBalloonBeta(g);
      const bob = Math.floor(time * 3) % 2;
      for (const t of targets) {
        if (!t.alive) continue;
        const r = rectOf(t);
        g.fillStyle = C.red; g.fillRect(r.x, r.y - (t.windup > 0 ? bob * 3 : 0), r.w, r.h);
        g.fillStyle = C.text; g.fillRect(t.x - 4, r.y + 5, 8, 8);
        if (t.windup > 0) { g.fillStyle = C.amber; g.font = 'bold 20px ' + FONT; g.textAlign = 'center'; g.fillText('!', t.x, r.y - 6); g.textAlign = 'left'; }
      }
      for (const e of enemy) {
        g.strokeStyle = C.red; g.lineWidth = 4;
        g.beginPath(); g.moveTo(e.tx - 10, e.ty - 10); g.lineTo(e.tx + 10, e.ty + 10); g.moveTo(e.tx + 10, e.ty - 10); g.lineTo(e.tx - 10, e.ty + 10); g.stroke();
        g.lineWidth = 1;
        if (Math.floor(time * 6) % 2) { g.fillStyle = C.red; g.font = 'bold 11px ' + FONT; g.textAlign = 'center'; g.fillText('INCOMING', e.tx, e.ty + 22); g.textAlign = 'left'; }
        g.fillStyle = C.red; circle(g, e.x, e.y, 5); g.fill();
      }
      for (const s of shells) { g.fillStyle = C.amber; g.fillRect(s.x - 3, s.y - 3, 6, 6); }
      for (const b of blasts) { g.fillStyle = b.own ? C.amber : C.red; circle(g, b.x, b.y, b.r * (1 - b.t * 1.6)); g.fill(); }

      // cannon: a box and a stick
      const cr = cannonRect(), pv = pivot(), L = barrelLen();
      g.strokeStyle = C.text; g.lineWidth = 5;
      g.beginPath(); g.moveTo(pv.x, pv.y); g.lineTo(pv.x + Math.cos(angle * DEG) * L, pv.y - Math.sin(angle * DEG) * L); g.stroke();
      g.lineWidth = 1;
      g.fillStyle = C.blue; g.fillRect(cr.x, cr.y, cr.w, cr.h);
      g.fillStyle = C.text; g.font = 'bold 12px ' + FONT; g.textAlign = 'center';
      g.fillText(Math.round(angle) + '°', cannon.x, cr.y - 34);
      g.textAlign = 'left';
      // a loud power bar
      g.fillStyle = C.panel; g.fillRect(cannon.x - 25, cr.y - 28, 50, 8);
      g.fillStyle = charging && chargeDir < 0 ? C.red : C.amber;
      g.fillRect(cannon.x - 25, cr.y - 28, 50 * (charging ? charge : 0), 8);
      if (lineNote > 0 && !cardDebug) {
        g.globalAlpha = Math.min(1, lineNote);
        g.fillStyle = C.debug; g.font = '10px ' + FONT;
        g.fillText('// debug line removed (beta)', cannon.x + 22, cr.y - 60);
        g.globalAlpha = 1;
      }
      g.fillStyle = C.amber; g.font = 'bold 14px ' + FONT;
      g.fillText('TARGETS ' + kills + '/' + KILLS, 8, H - 9);
    }
    function drawBalloonBeta(g) {
      if (!balloon) return;
      const b = balloon;
      g.strokeStyle = C.text; g.beginPath(); g.moveTo(b.x, b.y + 12); g.lineTo(b.x, b.y + 26); g.stroke();
      g.fillStyle = C.amber; circle(g, b.x, b.y, 12); g.fill();
      g.fillStyle = C.blue; g.fillRect(b.x - 6, b.y + 26, 12, 9);
      g.save(); g.translate(b.x + 14, b.y - 12); g.rotate(-0.3);
      g.fillStyle = C.red; g.fillRect(-14, -7, 28, 13);
      g.fillStyle = C.text; g.font = 'bold 9px ' + FONT; g.textAlign = 'center'; g.fillText('NEW!', 0, 3);
      g.restore(); g.textAlign = 'left';
    }

    // ---- Test and Pre-release: the designed look
    function drawSky(g) {
      if (P === 2) {
        // one static distant ridge
        g.fillStyle = C.line; g.beginPath(); g.moveTo(0, 300);
        for (let x = 0; x <= W; x += 32) g.lineTo(x, 270 + Math.sin(x * 0.012) * 26 + Math.sin(x * 0.031) * 10);
        g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.globalAlpha = 0.7; g.fill(); g.globalAlpha = 1;
        return;
      }
      // Pre-release: dusk gradient, a sun, two parallax ridges and clouds drifting with the wind
      const sky = g.createLinearGradient(0, 0, 0, 360);
      sky.addColorStop(0, C.bg); sky.addColorStop(0.65, C.panel); sky.addColorStop(1, C.purple);
      g.fillStyle = sky; g.globalAlpha = 1; g.fillRect(0, 0, W, 360);
      g.globalAlpha = 0.25; g.fillStyle = C.bg; g.fillRect(0, 0, W, 360); g.globalAlpha = 1;
      g.fillStyle = C.amber; g.globalAlpha = 0.18; circle(g, 470, 170, 46); g.fill();
      g.globalAlpha = 0.5; circle(g, 470, 170, 26); g.fill(); g.globalAlpha = 1;
      const par = (cannon.x - 120) * 0.08;
      for (const [k, base, amp, alpha, col] of [[0.4, 250, 30, 0.8, C.line], [1, 290, 22, 0.9, C.panel]]) {
        g.fillStyle = col; g.globalAlpha = alpha; g.beginPath(); g.moveTo(0, H);
        for (let x = 0; x <= W; x += 16) {
          const wx = x + par * k + time * 3 * k;
          g.lineTo(x, base + Math.sin(wx * 0.011 * (2 - k)) * amp + Math.sin(wx * 0.037) * amp * 0.3);
        }
        g.lineTo(W, H); g.closePath(); g.fill();
      }
      g.globalAlpha = 1;
      g.fillStyle = C.text;
      for (let i = 0; i < 6; i++) {
        const sp = i < 3 ? 0.5 : 1;
        const x = ((i * 137 + time * (6 + windShown * 0.4) * sp - par * sp) % (W + 160) + W + 160) % (W + 160) - 80;
        const y = 60 + (i * 47) % 140;
        g.globalAlpha = i < 3 ? 0.05 : 0.08;
        g.beginPath(); g.ellipse(x, y, 46 * sp + 20, 10 * sp + 4, 0, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.ellipse(x + 20, y - 6, 26 * sp + 10, 9 * sp + 3, 0, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    }

    function drawTerrain(g) {
      terrainPath(g);
      if (P === 3) {
        const gr = g.createLinearGradient(0, 260, 0, H);
        gr.addColorStop(0, C.green); gr.addColorStop(1, C.bg);
        g.fillStyle = gr; g.globalAlpha = 0.55; g.fill(); g.globalAlpha = 1;
      } else { g.fillStyle = C.green; g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1; }
      // a dirt band under the grass line
      g.save(); terrainPath(g); g.clip();
      g.strokeStyle = C.amber; g.globalAlpha = 0.14; g.lineWidth = 14;
      g.beginPath(); for (let i = 0; i < NS; i++) i ? g.lineTo(i * SX, hgt[i] + 12) : g.moveTo(0, hgt[0] + 12); g.stroke();
      g.globalAlpha = 1; g.lineWidth = 1;
      // scorch marks in craters
      g.fillStyle = C.bg;
      for (const s of scorches) { g.globalAlpha = 0.45; g.beginPath(); g.ellipse(s.x, s.y + 2, s.r * 0.8, s.r * 0.35, 0, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1; g.restore();
      g.strokeStyle = C.green; g.lineWidth = 2;
      g.beginPath(); for (let i = 0; i < NS; i++) i ? g.lineTo(i * SX, hgt[i]) : g.moveTo(0, hgt[0]); g.stroke();
      g.lineWidth = 1;
      if (P === 3) {
        // grass tufts that sway in the wind
        g.strokeStyle = C.green; g.globalAlpha = 0.7;
        g.beginPath();
        for (let x = 6; x < W; x += 22) {
          const y = groundY(x), sway = Math.sin(time * 2 + x) * 1.5 + windShown * 0.05;
          g.moveTo(x, y); g.lineTo(x - 2 + sway, y - 6); g.moveTo(x + 2, y); g.lineTo(x + 3 + sway, y - 5);
        }
        g.stroke(); g.globalAlpha = 1;
      }
    }

    function drawSock(g) {
      const px = 262, base = groundY(px), top = base - 54;
      g.strokeStyle = C.dim; g.lineWidth = 2; g.beginPath(); g.moveTo(px, base); g.lineTo(px, top); g.stroke(); g.lineWidth = 1;
      const strength = util.clamp(Math.abs(windShown) / Math.max(20, WMAX), 0, 1), dir = windShown >= 0 ? 1 : -1;
      const len = 30, ang = (1 - strength) * 1.3;    // limp sock hangs down
      const flutter = Math.sin(time * (6 + strength * 8)) * 0.08 * (0.3 + strength);
      for (let k = 0; k < 4; k++) {
        const a0 = ang + flutter * k, x0 = px + dir * Math.cos(a0) * len * k / 4, y0 = top + 3 + Math.sin(a0) * len * k / 4;
        const x1 = px + dir * Math.cos(a0) * len * (k + 1) / 4, y1 = top + 3 + Math.sin(a0) * len * (k + 1) / 4;
        g.strokeStyle = k % 2 ? C.text : C.red; g.lineWidth = 9 - k * 1.5;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
      g.lineWidth = 1;
      g.fillStyle = C.dim; g.font = '10px ' + FONT; g.textAlign = 'center';
      g.fillText('wind ' + Math.round(Math.abs(wind)), px, base + 14); g.textAlign = 'left';
    }

    function drawTargetDesigned(g, t) {
      const r = rectOf(t), cx = t.x, by = r.y + r.h;
      const lean = util.clamp(Math.atan(slope(cx)) * 0.6, -0.22, 0.22);
      g.save(); g.translate(cx, by); g.rotate(lean);
      const shake = t.windup > 0 ? Math.sin(time * 50) * 1.2 : 0;
      g.translate(shake, 0);
      if (P === 2) {
        // a squat bunker
        g.fillStyle = C.red; roundRect(g, -14, -16, 28, 16, 5); g.fill();
        g.fillStyle = C.bg; g.globalAlpha = 0.6; g.fillRect(-9, -11, 18, 3); g.globalAlpha = 1;
        g.strokeStyle = C.text; g.lineWidth = 3; g.beginPath(); g.moveTo(-6, -14); g.lineTo(-18, -22); g.stroke(); g.lineWidth = 1;
      } else {
        // a little tank with eyes that watch the cannon
        g.fillStyle = C.dim; roundRect(g, -15, -7, 30, 7, 3.5); g.fill();
        g.fillStyle = C.bg; for (let k = -10; k <= 10; k += 5) { circle(g, k + ((time * 6) % 5) * 0, -3.5, 1.6); g.fill(); }
        g.fillStyle = C.red; roundRect(g, -12, -15, 24, 9, 4); g.fill();
        g.beginPath(); g.arc(0, -15, 7, Math.PI, 0); g.fill();
        const aim = Math.atan2(groundY(cannon.x) - (by - 18), cannon.x - cx) - lean;
        g.strokeStyle = C.red; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -17);
        const ta = util.clamp(aim, -Math.PI + 0.3, -Math.PI / 2 - 0.1);
        g.lineTo(Math.cos(ta) * 14, -17 + Math.sin(ta) * 14); g.stroke(); g.lineWidth = 1;
        const blink = (time + t.seed) % 3.1 < 0.12;
        for (const ex of [-3, 3]) {
          if (blink) { g.strokeStyle = C.bg; g.beginPath(); g.moveTo(ex - 2, -17); g.lineTo(ex + 2, -17); g.stroke(); continue; }
          g.fillStyle = C.text; circle(g, ex, -17, 2.4); g.fill();
          g.fillStyle = C.bg; circle(g, ex - 0.9, -17, 1.2); g.fill();
        }
        // a flag that waves
        const fw = Math.sin(time * 6 + t.seed) * 2 + windShown * 0.08;
        g.strokeStyle = C.dim; g.beginPath(); g.moveTo(10, -14); g.lineTo(10, -30); g.stroke();
        g.fillStyle = C.amber; g.beginPath(); g.moveTo(10, -30); g.lineTo(18 + fw, -27); g.lineTo(10, -24); g.closePath(); g.fill();
      }
      g.restore();
      if (t.windup > 0) {
        const k = 1 - t.windup / WINDUP;
        g.strokeStyle = C.amber; g.lineWidth = 2;
        g.beginPath(); g.arc(cx, r.y - 14, 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke(); g.lineWidth = 1;
        g.fillStyle = C.amber; g.font = 'bold 11px ' + FONT; g.textAlign = 'center'; g.fillText('!', cx, r.y - 10); g.textAlign = 'left';
      }
      if (P === 2) { g.fillStyle = C.dim; g.font = '9px ' + FONT; g.textAlign = 'center'; g.fillText(t.tag, cx, by + 12); g.textAlign = 'left'; }
    }

    function drawBalloonDesigned(g) {
      if (!balloon) return;
      const b = balloon, pulse = P === 3 ? 1 + Math.sin(time * 5) * 0.06 : 1;
      g.strokeStyle = C.dim; g.beginPath(); g.moveTo(b.x - 4, b.y + 11); g.lineTo(b.x - 6, b.y + 24); g.moveTo(b.x + 4, b.y + 11); g.lineTo(b.x + 6, b.y + 24); g.stroke();
      g.fillStyle = C.amber; g.beginPath(); g.ellipse(b.x, b.y, 12 * pulse, 14 * pulse, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = C.text; g.globalAlpha = 0.4; circle(g, b.x - 4, b.y - 5, 3.5); g.fill(); g.globalAlpha = 1;
      g.fillStyle = C.dim; roundRect(g, b.x - 7, b.y + 23, 14, 10, 2); g.fill();
      g.fillStyle = C.green; g.fillRect(b.x - 1, b.y + 23, 2, 10);
    }

    function drawCannonDesigned(g) {
      const gy = groundY(cannon.x), s = size, pv = pivot(), L = barrelLen();
      const lean = util.clamp(Math.atan(slope(cannon.x)) * 0.7, -0.25, 0.25);
      const back = recoil * 5;
      // gauge: a faint quarter arc with the angle tick
      g.strokeStyle = C.dim; g.globalAlpha = 0.35; g.setLineDash([2, 4]);
      g.beginPath(); g.arc(pv.x, pv.y, L + 14, -88 * DEG, -8 * DEG); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      g.strokeStyle = C.amber; g.lineWidth = 2;
      const ca = Math.cos(angle * DEG), sa = Math.sin(angle * DEG);
      g.beginPath(); g.moveTo(pv.x + ca * (L + 10), pv.y - sa * (L + 10)); g.lineTo(pv.x + ca * (L + 18), pv.y - sa * (L + 18)); g.stroke();
      // barrel
      g.strokeStyle = C.text; g.lineCap = 'round'; g.lineWidth = 6 * s;
      g.beginPath(); g.moveTo(pv.x - ca * back, pv.y + sa * back); g.lineTo(pv.x + ca * (L - back), pv.y - sa * (L - back)); g.stroke();
      g.lineCap = 'butt'; g.lineWidth = 1;
      if (flash > 0 && P >= 2) {
        g.fillStyle = C.amber; circle(g, pv.x + ca * (L + 5), pv.y - sa * (L + 5), 6 + flash * 30); g.fill();
      }
      // carriage and wheels
      g.save(); g.translate(cannon.x, gy); g.rotate(lean);
      g.fillStyle = C.blue; roundRect(g, -13 * s, -14 * s, 26 * s, 9 * s, 4 * s); g.fill();
      g.fillStyle = C.text; circle(g, 0, -11 * s, 5 * s); g.fill();
      const spin = -cannon.x / (6 * s);
      for (const wx of [-9 * s, 9 * s]) {
        g.fillStyle = C.panel; circle(g, wx, -5 * s, 6 * s); g.fill();
        g.strokeStyle = C.dim; g.lineWidth = 2; g.stroke(); g.lineWidth = 1;
        if (P === 3) { g.beginPath(); g.moveTo(wx, -5 * s); g.lineTo(wx + Math.cos(spin) * 5 * s, -5 * s + Math.sin(spin) * 5 * s); g.stroke(); }
      }
      g.restore();
      // power bar
      const bx = cannon.x - 24, by = gy + 8;
      if (by < H - 26 || true) {
        g.fillStyle = C.panel; roundRect(g, bx, Math.min(by, H - 30), 48, 6, 3); g.fill();
        if (charging) {
          g.fillStyle = chargeDir < 0 ? C.red : C.amber;
          roundRect(g, bx, Math.min(by, H - 30), Math.max(6, 48 * charge), 6, 3); g.fill();
        }
      }
      g.fillStyle = C.dim; g.font = '10px ' + FONT; g.textAlign = 'center';
      g.fillText(Math.round(angle) + '°', pv.x + ca * (L + 28), pv.y - sa * (L + 28) + 3); g.textAlign = 'left';
    }

    function drawIncomingDesigned(g) {
      for (const e of enemy) {
        const k = util.clamp(e.t / e.T, 0, 1);
        g.strokeStyle = C.red; g.lineWidth = 2;
        g.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(time * 8));
        circle(g, e.tx, e.ty, ER); g.stroke();
        g.globalAlpha = 1;
        circle(g, e.tx, e.ty, ER * (1 - k) + 3); g.stroke();
        g.beginPath(); g.moveTo(e.tx - ER - 4, e.ty); g.lineTo(e.tx - ER + 6, e.ty); g.moveTo(e.tx + ER - 6, e.ty); g.lineTo(e.tx + ER + 4, e.ty); g.stroke();
        g.lineWidth = 1;
        g.fillStyle = C.red; circle(g, e.x, e.y, 5); g.fill();
        g.fillStyle = C.amber; circle(g, e.x + Math.sin(time * 40) * 1.5, e.y - 5, 1.8); g.fill();
      }
    }

    function drawSmoke(g) {
      for (const p of smoke) {
        g.fillStyle = p.own ? C.text : C.red;
        g.globalAlpha = 0.22 * (1 - p.t / 0.9);
        circle(g, p.x, p.y, p.r + p.t * 7); g.fill();
      }
      g.globalAlpha = 1;
    }

    function drawDesigned(g) {
      drawSky(g);
      drawTerrain(g);
      if (hasSock) drawSock(g);
      if (hasGhost) drawGhost(g);
      if (showLine) drawFullLine(g, '');
      else if (hasPreview) drawPreview(g);
      drawBalloonDesigned(g);
      for (const t of targets) if (t.alive) drawTargetDesigned(g, t);
      if (hasSmoke) drawSmoke(g);
      drawIncomingDesigned(g);
      for (const s of shells) {
        g.fillStyle = C.text; circle(g, s.x, s.y, 4 * s.r + 0.5); g.fill();
        g.fillStyle = C.amber; circle(g, s.x - 1, s.y - 1, 1.5); g.fill();
      }
      for (const b of blasts) {
        const k = b.t / 0.5;
        g.fillStyle = b.own ? C.amber : C.red; g.globalAlpha = 0.55 * (1 - k);
        circle(g, b.x, b.y, b.r * (0.6 + 0.4 * k)); g.fill();
        g.strokeStyle = C.text; g.globalAlpha = 0.6 * (1 - k); g.lineWidth = 2;
        circle(g, b.x, b.y, b.r * (0.4 + 0.8 * k)); g.stroke();
        g.globalAlpha = 1; g.lineWidth = 1;
      }
      drawCannonDesigned(g);
      for (const tr of tricks) {
        g.globalAlpha = Math.min(1, (1.4 - tr.t) * 2);
        g.fillStyle = C.amber; g.font = 'bold ' + Math.round(14 + Math.min(1, tr.t * 6) * 4) + 'px ' + FONT; g.textAlign = 'center';
        g.fillText(tr.label, util.clamp(tr.x, 90, W - 90), Math.max(40, tr.y - tr.t * 20)); g.textAlign = 'left';
      }
      g.globalAlpha = 1;
    }

    function drawStatusDesigned(g) {
      const y = H - 13;
      for (let i = 0; i < KILLS; i++) {
        const x = 14 + i * 14;
        g.fillStyle = C.red; g.strokeStyle = C.red; g.lineWidth = 1.5;
        g.beginPath(); g.rect(x - 5, y - 4, 10, 8); i < kills ? g.fill() : g.stroke();
      }
      g.lineWidth = 1;
      if (!hasSock) return;
    }

    // ------------------------------------------------------------ instance
    const instance = {
      update,
      draw(g) {
        g.textBaseline = 'alphabetic';
        lineDrawn = false;
        const zoom = cam && slowmo > 0 ? 1 + 0.35 * Math.min(1, (1.5 - slowmo) * 3) : 1;
        if (zoom > 1) {
          g.save();
          const cx = util.clamp(cam.x, W / (2 * zoom), W - W / (2 * zoom)), cy = util.clamp(cam.y, H / (2 * zoom), H - H / (2 * zoom));
          g.translate(W / 2, H / 2); g.scale(zoom, zoom); g.translate(-cx, -cy);
        }
        if (P === 0) drawAlpha(g);
        else if (P === 1) drawBeta(g);
        else drawDesigned(g);
        if (zoom > 1) {
          g.restore();
          const bar = 44 * Math.min(1, (1.5 - slowmo) * 4);
          g.fillStyle = C.bg; g.fillRect(0, 0, W, bar); g.fillRect(0, H - bar, W, bar);
          g.fillStyle = C.amber; g.font = 'bold 16px ' + FONT; g.textAlign = 'center';
          g.fillText('K I L L   C A M', W / 2, H - bar / 2 + 6); g.textAlign = 'left';
          return;
        }
        if (P >= 2) drawStatusDesigned(g);
      },
      focus() { return { x: cannon.x, y: groundY(cannon.x) - 12 }; },
    };

    // Read-only peek for tools/check-artillery.js (a scripted player). Harmless in play.
    if (FV.debug) FV.debug.artillery = () => ({
      P, cannon: { x: cannon.x, y: cannon.y }, angle, charge, chargeDir, charging, cooldown, wind, kills, KILLS,
      targets: targets.map(t => ({ x: t.x, alive: t.alive, windup: t.windup })),
      enemy: enemy.map(e => ({ tx: e.tx, t: e.t, T: e.T })), shells: shells.length, maxShells, bounces, splits,
      lineDrawn, showLine, misses, slowmo, balloon: balloon ? { x: balloon.x, y: balloon.y } : null,
      sim: (a, p) => { const r = simulate(a, p); return { end: r.end, hit: r.hit }; },
    });
    return instance;
  },
});
