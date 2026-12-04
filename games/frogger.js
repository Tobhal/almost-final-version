/* CROSSING: a Frogger-style road crossing (roads only).
 *
 * How it reads the shared stats:
 *   playerSpeed  shorter hop cooldown (0.19 s per hop at 1.0, down to about 0.08 s)
 *   worldSpeed   traffic speed multiplier
 *   goal         crossings needed (round(4 * goal): 3 at the default 0.8, at least 2)
 *   size         the frog's hitbox AND drawn size; bigger is harder, smaller is easier (intended asymmetry)
 *   multi        each crossing counts for that many, capped so at least one crossing is always needed
 *   magnet       coins (Beta on) and the bonus fly (Pre-release) drift towards the frog; strength grows with the number
 *   power        every success counts for more: +50% score per point on crossings, coins, near-misses and the fly,
 *                and each crossing also fills 0.3 extra crossings of the goal per point (the last crossing is
 *                always still needed, so it can shorten a stage by one crossing at most)
 *   luck         more bonus pickups: 2 + luck coins on the road after each crossing (Beta on), and the
 *                Pre-release fly shows up sooner and more often. Alpha has no pickups at all, so it ignores
 *                luck, magnet and power-on-pickups (a missing feature, listed in the changelog).
 * Difficulty scales traffic speed and the number of vehicles per lane; from Beta each crossing also speeds the
 * traffic up a bit and adds a vehicle somewhere.
 *
 * What each stage is (ctx.polish):
 *   0 Alpha  debug boxes with labels and speeds, numbered lanes, 5 slow lanes, instant hops, nothing to collect.
 *   1 Beta   flat loud shapes, 7 lanes, hop animation, spinning coins, traffic gets busier per crossing.
 *   2 Test   designed look: cars, trucks, buses, sports cars and bikes with wheels, a planter median, near-miss bonus.
 *   3 Pre    night mode: headlight beams, blinking frog with a tongue, trail, swaying grass, fireflies, a bonus
 *            fly and a crossing streak multiplier.
 *
 * Game-specific cards (inert legacy code once Crossing is scrapped; read through ctx.has):
 *   frogger_jaywalk  the first vehicle that hits the frog each stage throws it one lane forward (no life lost, no
 *                    engine hit). It lands on the nearest column free of traffic. 0.7 s of grace, then it is spent.
 *   frogger_rush     gamble: about twice the vehicles per lane (spacing floor keeps every gap crossable), but each
 *                    crossing fills double progress (still capped so the last crossing is always needed) and pays
 *                    double score. Stacks multiplicatively with multi/power/streak, never replaces them.
 *   frogger_zebra    hold Space: your lane and the one ahead brake to a crawl for up to 1.2 s; then a 3 s recharge.
 *                    Emptying the meter locks it until it is half full again.
 * Test hook: window.__frogger is only set when the URL contains "frogtest".
 */
FV.registerGame({
  id: 'frogger',
  title: 'CROSSING',
  controls: 'Arrows / WASD to hop one cell',
  goal: 'Cross the road to the top. Avoid every vehicle.',

  changelog: [
    null,
    'coins to collect, a wider road with 7 lanes, hop animation',
    'trucks, buses and bikes, near-miss bonus, a frog with a face',
    'night mode with headlights, a bonus fly and a streak multiplier',
  ],

  chatter: [
    [
      'Mum: Is the box the frog, dear?',
      'Jonas: why are the cars boxes',
      'Dad: Shouldn\'t it be a chicken?',
      'Priya: lane 3 is just a number',
      'Gran: Where is the frog, love?',
      'Tom: it says "player". that me?',
      'Uncle Rob: is the finish Finnish?',
      'Lena: what does v=63 mean',
      'Sam: why are the cars pink',
      'Mum: I got to the top. Hooray!',
      'Jonas: no sound. is it broken',
      'Dad: Very nice. What is TODO?',
    ],
    [
      'xX_froggo_Xx: coins??? finally',
      'forum: road got wider, why',
      'u/hopper: frog has EYES now',
      'anon: cars too fast. no, slow.',
      'anon: coins are just yellow dots',
      'reddit: where is the mute button',
      'anon: why do cars not stop????',
      'u/lilypad: 0/10 would not cross',
      'anon: frog is a square. buy art',
      'forum: 7 lanes is a lot of road',
      'anon: coins spin. 10/10 would spin',
      'beta_bob: crossed 3x, no reward?',
    ],
    [
      'QA-3110: truck wider than lane?',
      'QA-3114: frog hops on own shadow',
      'QA-3121: bus has no passengers',
      'QA-3127: near-miss pays. exploit?',
      'QA-3133: bike ignores speed limit',
      'QA-3140: chicken crossing: WONTFIX',
      'QA-3152: median flowers z-fight',
      'QA-3158: frog eyes look sideways',
      'QA-3166: no honk sound on bike',
      'QA-3171: sports car is "fast"',
      'QA-3180: wheels spin backwards?',
      'QA-3188: frog is not amphibious?',
    ],
    [
      'Press: "The frog finally blinks!"',
      'Hype: bug-free by Friday, surely',
      'Preview: "That fly is iconic."',
      'Press: "Crossing for the ages."',
      'Insider: "Headlights sell it"',
      'Hype: streak x3. we are so back',
      'Marketing: ship it. do not touch',
      'Critic: "I felt for the frog."',
      'Press: "Final Version in days."',
      'Influencer: omg the little tongue',
      'Hype: the road has NIGHT MODE',
      'Preview: "Chicken who?"',
    ],
  ],

  create(ctx) {
    const { util, colors, stats } = ctx;
    const P = ctx.polish;
    const CELL = 40, COLS = ctx.W / CELL, ROWS = ctx.H / CELL;      // 16 x 12
    const START = ROWS - 1, REST = 6;
    // Alpha has 5 lanes, Beta 7, Test and Pre-release the full 9. The rows in between are plain ground.
    const LANES = [[3, 4, 5, 7, 8], [2, 3, 4, 5, 7, 8, 9], [1, 2, 3, 4, 5, 7, 8, 9, 10], [1, 2, 3, 4, 5, 7, 8, 9, 10]][P];
    const LOOP = ctx.W + 200, X0 = -120;                              // vehicles wrap within [X0, X0 + LOOP)
    const MONO = '10px ui-monospace, Menlo, Consolas, monospace';

    const jay = ctx.has('frogger_jaywalk') > 0, rush = ctx.has('frogger_rush') > 0, zebra = ctx.has('frogger_zebra') > 0;
    const rushMul = rush ? 2 : 1;
    const target = Math.max(2, Math.round(4 * stats.goal));
    const credit = Math.max(1, Math.min(Math.floor(stats.multi), target - 1));
    const power = stats.power || 0, luck = stats.luck || 0;
    const gain = Math.min((credit + 0.3 * power) * rushMul, target - 0.5);       // progress per crossing
    const pMult = 1 + 0.5 * power;                                    // score multiplier from power
    const cooldown = util.clamp(0.19 / stats.playerSpeed, 0.07, 0.4);
    const hit = util.clamp(26 * stats.size, 12, 52);                  // hitbox and drawn side
    const magnet = stats.magnet;
    const diffSpeed = 1 + (ctx.difficulty - 1) * 0.12;
    const alphaSlow = P === 0 ? 0.7 : 1;                              // Alpha is gentle
    let jayUsed = false, jayT = 0, zMeter = 1, zLock = false, zOn = false, firstToast = true;

    // vehicle types (Test on); speed multiplies the lane speed
    const TYPES = {
      car: { w: 52, spd: 1 }, truck: { w: 92, spd: 0.8 }, sport: { w: 48, spd: 1.3 },
      bus: { w: 104, spd: 0.7 }, bike: { w: 30, spd: 1.15 },
    };
    const TYPE_ORDER = ['car', 'truck', 'sport', 'bus', 'bike', 'car', 'sport', 'truck', 'bike'];

    let gx, gy, px, py, fromX, fromY, hopT, cd, buffered, bufT, face = 0;
    let crossings = 0, bonus = 0, done = false, speedUp = 1, streak = 0, T = 0, tongueT = 0, tongueX = 0, tongueY = 0;
    let hurtT = 0, winT = 0;
    const lanes = [], coins = [], trail = [], tufts = [], flies = [], bugs = [];
    let fly = null, flyTimer = 4;

    function resetFrog() {
      gx = Math.floor(COLS / 2); gy = START; face = 0;
      px = gx * CELL + CELL / 2; py = gy * CELL + CELL / 2;
      fromX = px; fromY = py; hopT = 1; cd = 0; buffered = null; bufT = 0;
    }

    function makeLane(row, i) {
      const dir = (i % 2 === 0) ? 1 : -1;
      const type = P >= 2 ? TYPE_ORDER[i % TYPE_ORDER.length] : 'car';
      const tp = TYPES[type];
      let count = Math.min(5, 2 + Math.floor((ctx.difficulty - 1) * 1.5) + (P > 0 && i % 3 === 0 ? 1 : 0));
      if (P === 0) count = 2;
      count = Math.max(2, Math.min(count, Math.floor(LOOP / (tp.w + 100))));
      if (rush) count = Math.max(count, Math.min(count * 2, Math.floor(LOOP / (tp.w + 85))));   // rush hour: about twice the traffic, gaps stay crossable
      const lane = {
        row, dir, type, base: (50 + util.rand(0, 35)) * diffSpeed * tp.spd * alphaSlow,
        color: util.pick([colors.red, colors.amber, colors.blue, colors.purple]), cars: [], br: 1,
      };
      const slot = LOOP / count, off = util.rand(0, LOOP);
      for (let k = 0; k < count; k++) {
        const w = P === 1 && Math.random() < 0.3 ? 88 : tp.w;
        lane.cars.push({ x: X0 + ((off + k * slot + util.rand(-slot * (rush ? 0.07 : 0.15), slot * (rush ? 0.07 : 0.15))) % LOOP + LOOP) % LOOP, w, nm: 0 });
      }
      return lane;
    }

    function addVehicle() {
      const cand = lanes.filter(l => l.cars.length < 5 && l.cars.length * (TYPES[l.type].w + 100) < LOOP - 100);
      if (!cand.length) return;
      const lane = util.pick(cand);
      const xs = lane.cars.map(c => c.x).sort((a, b) => a - b);
      let best = -1, at = 0;
      for (let k = 0; k < xs.length; k++) {
        const nxt = k + 1 < xs.length ? xs[k + 1] : xs[0] + LOOP;
        if (nxt - xs[k] > best) { best = nxt - xs[k]; at = xs[k] + best / 2; }
      }
      if (best < 250) return;
      lane.cars.push({ x: X0 + (((at - X0) % LOOP) + LOOP) % LOOP, w: TYPES[lane.type].w, nm: 0 });
    }

    function spawnCoins() {
      coins.length = 0;
      if (P < 1) return;                                              // Alpha: nothing to collect
      const n = 2 + Math.round(luck);
      const used = {};
      for (let i = 0; i < n; i++) {
        const row = util.pick(LANES), col = util.randInt(1, COLS - 2);
        if (used[row + ',' + col]) continue; used[row + ',' + col] = 1;
        coins.push({ x: col * CELL + CELL / 2, y: row * CELL + CELL / 2, ph: Math.random() * 6 });
      }
    }

    function addBonus(b) { bonus = Math.min(0.8, bonus + b); ctx.setProgress(Math.min(0.97, (crossings + bonus) / target)); }

    function die() {
      streak = 0;
      ctx.fx.burst(px, py, colors.red, 14); ctx.fx.shake(8);
      hurtT = 0.5;
      if (ctx.hurt()) resetFrog();   // survived: back to the start row, crossings kept
      else done = true;
    }

    // is this cell clear of traffic now and for the next half second? (used to land the jaywalk throw)
    function cellFree(row, col) {
      const l = lanes.find(q => q.row === row); if (!l) return true;
      const x = col * CELL + CELL / 2, sp = l.base * ctx.stats.worldSpeed * speedUp * l.dir;
      for (const c of l.cars) for (let t = 0; t <= 0.5; t += 0.25) {
        for (const o of [0, -LOOP, LOOP]) { const cx = c.x + sp * t + o; if (cx < x + hit / 2 + 18 && cx + c.w > x - hit / 2 - 18) return false; }
      }
      return true;
    }

    function jaywalk() {
      jayUsed = true; jayT = 0.7;
      ctx.fx.burst(px, py, colors.amber, 16); ctx.fx.shake(5); ctx.fx.text(px, py - 26, 'JAYWALK!', colors.amber);
      ctx.toast(P === 0 ? 'jaywalk (placeholder text)' : 'Jaywalking exception!'); ctx.sfx('bonus');
      const ny = Math.max(0, gy - 1);
      let col = gx;
      for (let k = 0; k < COLS; k++) {
        const c1 = gx + (k % 2 ? 1 : -1) * Math.ceil(k / 2);
        if (c1 >= 0 && c1 < COLS && cellFree(ny, c1)) { col = c1; break; }
      }
      fromX = px; fromY = py; gx = col; gy = ny; hopT = P === 0 ? 1 : 0; cd = cooldown; buffered = null;
      face = 0;
    }

    function tryHop(name) {
      const d = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[name];
      const nx = gx + d[0], ny = gy + d[1];
      if (nx < 0 || nx >= COLS || ny < 0 || ny > START) return;
      fromX = px; fromY = py; gx = nx; gy = ny; hopT = P === 0 ? 1 : 0; cd = cooldown; buffered = null;
      face = { up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 }[name];
      if (P >= 3) trail.push({ x: fromX, y: fromY, t: 0.6 });
      ctx.sfx('move');
    }

    function crossed() {
      crossings += gain; streak++;
      const mult = P >= 3 ? Math.min(3, 1 + 0.5 * (streak - 1)) : 1;
      const pts = Math.round(10 * credit * pMult * mult * rushMul);
      ctx.addScore(pts);
      const total = crossings + bonus;
      ctx.setProgress(Math.min(1, total / target));
      ctx.fx.burst(px, py, colors.green, 16);
      ctx.fx.text(px, py + 30, '+' + pts, colors.amber);
      if (total >= target - 1e-6) { done = true; ctx.sfx('bonus'); ctx.win(); return; }
      ctx.sfx('pickup');
      if (P >= 1) { speedUp *= 1.08; addVehicle(); }
      spawnCoins();
      if (P >= 3 && streak >= 2) { ctx.toast('Streak x' + mult.toFixed(1).replace('.0', '') + '!'); ctx.sfx('bonus'); }
      else ctx.toast(P === 0 ? 'crossed (placeholder text)' : 'Crossed!');
      winT = 0.6;
      resetFrog();
    }

    for (let i = 0; i < LANES.length; i++) lanes.push(makeLane(LANES[i], i));
    spawnCoins();
    resetFrog();
    // static scenery
    for (let i = 0; i < 70; i++) tufts.push({ x: Math.random() * ctx.W, row: util.randInt(0, ROWS - 1), ph: Math.random() * 6, k: Math.random() });
    for (let i = 0; i < 14; i++) bugs.push({ x: Math.random() * ctx.W, y: Math.random() * ctx.H, ph: Math.random() * 6 });

    const isLane = {}; for (const r of LANES) isLane[r] = true;

    function updateFly(dt) {
      if (P < 3) return;
      if (!fly) {
        flyTimer -= dt;
        if (flyTimer <= 0) {
          const row = util.randInt(1, 10), dir = Math.random() < 0.5 ? 1 : -1;
          fly = { x: dir > 0 ? -10 : ctx.W + 10, y: row * CELL + CELL / 2, dir, t: 0, base: row * CELL + CELL / 2 };
          flyTimer = util.rand(5, 8) / (1 + 0.35 * luck);
        }
        return;
      }
      fly.t += dt;
      if (magnet > 0) {
        const dx = px - fly.x, dy = py - fly.y, d = Math.hypot(dx, dy);
        if (d < 90 + 60 * magnet && d > 1) { fly.x += dx / d * 40 * magnet * dt; fly.base += dy / d * 40 * magnet * dt; }
      }
      fly.x += fly.dir * 55 * dt;
      fly.y = fly.base + Math.sin(fly.t * 4) * 9;
      if (Math.hypot(px - fly.x, py - fly.y) < hit / 2 + 14) {
        const pts = Math.round(60 * pMult);
        ctx.addScore(pts); addBonus(0.4);
        ctx.fx.text(fly.x, fly.y - 12, 'FLY +' + pts, colors.amber); ctx.fx.burst(fly.x, fly.y, colors.amber, 12);
        ctx.sfx('bonus'); tongueT = 0.25; tongueX = fly.x; tongueY = fly.y;
        fly = null;
      } else if (fly.x < -20 || fly.x > ctx.W + 20) fly = null;
    }

    const api = {
      update(dt) {
        T += dt;
        if (hurtT > 0) hurtT -= dt;
        if (winT > 0) winT -= dt;
        if (jayT > 0) jayT -= dt;
        if (firstToast && T > 0.05) {
          firstToast = false;
          if (rush) ctx.toast(P === 0 ? 'rush hour (tmp): traffic x2, crossings x2' : 'RUSH HOUR: traffic x2, crossings x2');
          else if (zebra) ctx.toast('Hold SPACE: zebra crossing');
          else if (jay) ctx.toast('Jaywalking exception armed');
        }
        if (tongueT > 0) tongueT -= dt;
        for (let i = trail.length - 1; i >= 0; i--) { trail[i].t -= dt; if (trail[i].t <= 0) trail.splice(i, 1); }
        if (done) return;
        // zebra crossing: hold Space to brake your lane and the one ahead; the meter drains, then recharges
        zOn = false;
        if (zebra) {
          if (ctx.input.action && zMeter > 0 && !zLock) { zOn = true; zMeter = Math.max(0, zMeter - dt / 1.2); if (zMeter <= 0) zLock = true; }
          else { zMeter = Math.min(1, zMeter + dt / 3); if (zLock && zMeter >= 0.5) zLock = false; }
        }
        // traffic
        for (const l of lanes) {
          const braked = zOn && (l.row === gy || l.row === gy - 1);
          l.br += ((braked ? 0.08 : 1) - l.br) * Math.min(1, dt * 8);
          const v = l.base * ctx.stats.worldSpeed * speedUp * l.br * l.dir * dt;
          for (const c of l.cars) {
            c.x += v; if (c.nm > 0) c.nm -= dt;
            if (c.x >= X0 + LOOP) c.x -= LOOP; else if (c.x < X0) c.x += LOOP;
          }
        }
        // input: buffer a press so a hop is not lost during cooldown
        for (const n of ['left', 'right', 'up', 'down']) if (ctx.input.pressed(n)) { buffered = n; bufT = 0.15; }
        if (bufT > 0) bufT -= dt; else buffered = null;
        if (cd > 0) cd -= dt;
        if (cd <= 0) {
          let n = buffered;
          if (!n) for (const k of ['up', 'left', 'right', 'down']) if (ctx.input[k]) { n = k; break; }
          if (n) tryHop(n);
        }
        // hop animation
        if (hopT < 1) hopT = Math.min(1, hopT + dt / Math.max(0.05, cooldown * 0.85));
        const tx = gx * CELL + CELL / 2, ty = gy * CELL + CELL / 2, e = hopT * hopT * (3 - 2 * hopT);
        px = fromX + (tx - fromX) * e; py = fromY + (ty - fromY) * e;

        // coins (magnet)
        for (let i = coins.length - 1; i >= 0; i--) {
          const c = coins[i];
          if (magnet > 0) {
            const dx = px - c.x, dy = py - c.y, dist = Math.hypot(dx, dy), range = 120 + 80 * magnet;
            if (dist < range && dist > 1) {
              const s = (50 + 70 * magnet) * dt;
              c.x += dx / dist * Math.min(s, dist); c.y += dy / dist * Math.min(s, dist);
            }
          }
          if (Math.hypot(px - c.x, py - c.y) < hit / 2 + 8) {
            coins.splice(i, 1);
            const pts = Math.round(25 * pMult);
            ctx.addScore(pts); ctx.fx.text(c.x, c.y - 10, '+' + pts, colors.amber); ctx.fx.burst(c.x, c.y, colors.amber, 6); ctx.sfx('pickup');
          }
        }
        updateFly(dt);

        // goal
        if (gy === 0 && hopT >= 1) { crossed(); return; }

        // collisions
        if (jayT > 0) return;
        const r = { x: px - hit / 2, y: py - hit / 2, w: hit, h: hit };
        for (const l of lanes) {
          const top = l.row * CELL + 6, h = CELL - 12;
          if (r.y + r.h <= top || r.y >= top + h) continue;
          for (const c of l.cars) {
            if (util.overlap(r, { x: c.x, y: top, w: c.w, h })) { if (jay && !jayUsed) jaywalk(); else die(); return; }
            if (P === 2 || P === 3) {              // near miss bonus: shave past a vehicle without touching it
              const gap = Math.max(c.x - (r.x + r.w), r.x - (c.x + c.w));
              if (gap < 7 && c.nm <= 0 && hopT >= 1) {
                c.nm = 2;
                const pts = Math.round(5 * pMult);
                ctx.addScore(pts); ctx.fx.text(px, py - 22, P === 3 ? 'WHOOSH +' + pts : 'close! +' + pts, colors.text); ctx.sfx('pickup');
              }
            }
          }
        }
      },

      focus() { return { x: px, y: py }; },     // the frog, so Dark mode lights a circle around it

      draw(g) {
        const rr = (x, y, w, h, rad) => {
          rad = Math.min(rad, w / 2, h / 2);
          g.beginPath(); g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad);
          g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath();
        };
        drawBackground(g);
        // coins
        for (const c of coins) drawCoin(g, c);
        if (P >= 3) drawFly(g);
        if (zOn) drawZebra(g);
        // vehicles
        for (const l of lanes) {
          const top = l.row * CELL + 6;
          for (const c of l.cars) {
            if (c.x > ctx.W + 4 || c.x + c.w < -4) continue;
            drawVehicle(g, l, c, top, rr);
            if (zebra && l.br < 0.6) drawBrake(g, l, c, top);
          }
        }
        if (P >= 3) drawBeams(g);
        drawFrog(g, rr);
        drawStatus(g);
      },
    };

    // ------------------------------------------------------------ drawing
    function drawBackground(g) {
      if (P === 0) {
        // programmer art: a grid, numbered lanes, labelled start and finish
        g.fillStyle = colors.panel;
        for (const r of LANES) g.fillRect(0, r * CELL, ctx.W, CELL);
        g.strokeStyle = colors.line; g.lineWidth = 1; g.beginPath();
        for (let x = 0; x <= ctx.W; x += CELL) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, ctx.H); }
        for (let y = 0; y <= ctx.H; y += CELL) { g.moveTo(0, y + 0.5); g.lineTo(ctx.W, y + 0.5); }
        g.stroke();
        g.font = MONO; g.fillStyle = colors.dim;
        LANES.forEach((r, i) => g.fillText('lane ' + (i + 1) + '  y=' + r, 4, r * CELL + 24));
        g.fillText('TODO: planter', 4, REST * CELL + 24);
        g.fillText('TODO: more lanes', 4, 2 * CELL + 24);
        g.strokeStyle = colors.text; g.lineWidth = 2; g.setLineDash([6, 5]);
        g.beginPath(); g.moveTo(0, CELL - 1); g.lineTo(ctx.W, CELL - 1); g.stroke();
        g.beginPath(); g.moveTo(0, START * CELL + 1); g.lineTo(ctx.W, START * CELL + 1); g.stroke(); g.setLineDash([]);
        g.fillStyle = colors.text; g.font = '13px ui-monospace, Menlo, Consolas, monospace';
        g.fillText('<- finnish ->', ctx.W / 2 - 42, 25);
        g.fillText('start', ctx.W / 2 - 16, START * CELL + 25);
        return;
      }
      if (P === 1) {
        // flat colour: loud green ground, grey road, hard lane lines
        for (let r = 0; r < ROWS; r++) {
          if (isLane[r]) { g.fillStyle = colors.panel; g.fillRect(0, r * CELL, ctx.W, CELL); }
          else { g.globalAlpha = 0.4; g.fillStyle = colors.green; g.fillRect(0, r * CELL, ctx.W, CELL); g.globalAlpha = 1; }
        }
        g.strokeStyle = colors.amber; g.lineWidth = 2; g.globalAlpha = 0.6; g.setLineDash([14, 14]); g.beginPath();
        for (const r of LANES) if (isLane[r + 1]) { g.moveTo(0, (r + 1) * CELL); g.lineTo(ctx.W, (r + 1) * CELL); }
        g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
        g.fillStyle = colors.text; g.globalAlpha = 0.9;           // finish: a plain white bar
        g.fillRect(0, 0, ctx.W, 5); g.globalAlpha = 1;
        return;
      }
      // Test and Pre-release: designed road
      for (let r = 0; r < ROWS; r++) {
        if (isLane[r]) { g.fillStyle = colors.panel; g.fillRect(0, r * CELL, ctx.W, CELL); }
        else { g.globalAlpha = P === 3 ? 0.2 : 0.16; g.fillStyle = colors.green; g.fillRect(0, r * CELL, ctx.W, CELL); g.globalAlpha = 1; }
      }
      // kerbs and lane markings
      g.fillStyle = colors.text; g.globalAlpha = 0.5;
      for (const r of LANES) {
        if (!isLane[r - 1]) g.fillRect(0, r * CELL, ctx.W, 2);
        if (!isLane[r + 1]) g.fillRect(0, r * CELL + CELL - 2, ctx.W, 2);
      }
      g.globalAlpha = 0.28; g.setLineDash([22, 18]); g.strokeStyle = colors.text; g.lineWidth = 2;
      const off = P === 3 ? (T * 12) % 40 : 0;                     // the markings crawl in Pre-release
      g.lineDashOffset = -off; g.beginPath();
      for (const r of LANES) if (isLane[r + 1]) { g.moveTo(0, (r + 1) * CELL); g.lineTo(ctx.W, (r + 1) * CELL); }
      g.stroke(); g.setLineDash([]); g.lineDashOffset = 0; g.globalAlpha = 1;
      // grass tufts
      g.strokeStyle = colors.green; g.lineWidth = 1.5; g.globalAlpha = 0.5; g.beginPath();
      for (const t of tufts) {
        if (isLane[t.row]) continue;
        const sway = P === 3 ? Math.sin(T * 2 + t.ph) * 2 : 0, bx = t.x, by = t.row * CELL + 10 + t.k * 24;
        g.moveTo(bx, by); g.lineTo(bx + sway - 2, by - 6); g.moveTo(bx, by); g.lineTo(bx + sway + 2, by - 5);
      }
      g.stroke(); g.globalAlpha = 1;
      // planter on the median: bushes and flowers
      const my = REST * CELL;
      g.fillStyle = colors.green; g.globalAlpha = 0.55;
      for (let x = 12; x < ctx.W; x += 40) { g.beginPath(); g.arc(x + 8, my + 28, 9 + (x % 3), 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1;
      const fl = [colors.amber, colors.red, colors.purple, colors.text];
      for (let x = 20, k = 0; x < ctx.W; x += 40, k++) {
        g.fillStyle = fl[k % 4]; const bob = P === 3 ? Math.sin(T * 2 + k) * 1.5 : 0;
        g.beginPath(); g.arc(x + (k % 2) * 9, my + 14 + (k % 3) * 4 + bob, 3, 0, Math.PI * 2); g.fill();
      }
      // finish: chequered strip (it waves in Pre-release)
      for (let i = 0; i < COLS * 2; i++) {
        const w = P === 3 ? Math.sin(T * 3 + i * 0.5) * 2 : 0;
        g.fillStyle = (i % 2 === 0) ? colors.text : colors.bg; g.globalAlpha = 0.85;
        g.fillRect(i * 20, 4 + w, 20, 10); g.fillStyle = (i % 2 === 0) ? colors.bg : colors.text; g.fillRect(i * 20, 14 + w, 20, 10);
      }
      g.globalAlpha = 1;
      if (P === 3) {
        // street lamp pools and fireflies
        for (const x of [90, 330, 560]) {
          const gr = g.createRadialGradient(x, 6 * CELL, 4, x, 6 * CELL, 120);
          gr.addColorStop(0, 'rgba(255,255,255,0.0)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.globalAlpha = 0.1 + Math.sin(T * 3 + x) * 0.015; g.fillStyle = colors.amber;
          g.beginPath(); g.ellipse(x, 6 * CELL + 20, 110, 70, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
        }
        g.fillStyle = colors.amber;
        for (const b of bugs) {
          const bx = (b.x + Math.sin(T * 0.6 + b.ph) * 30 + ctx.W) % ctx.W, by = b.y + Math.cos(T * 0.8 + b.ph) * 20;
          g.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(T * 2 + b.ph)); g.beginPath(); g.arc(bx, by, 1.6, 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = 1;
      }
    }

    function drawCoin(g, c) {
      if (P === 1) {
        const w = Math.abs(Math.cos(T * 4 + c.ph)) * 8 + 1;       // first simple animation: a spinning coin
        g.fillStyle = colors.amber; g.beginPath(); g.ellipse(c.x, c.y, w, 8, 0, 0, Math.PI * 2); g.fill();
        return;
      }
      const w = Math.abs(Math.cos(T * 3 + c.ph)) * 7 + 1.5, pulse = P === 3 ? 1 + Math.sin(T * 6 + c.ph) * 0.12 : 1;
      g.save(); g.translate(c.x, c.y); g.scale(pulse, pulse);
      g.fillStyle = colors.amber; g.beginPath(); g.ellipse(0, 0, w, 8, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = colors.text; g.globalAlpha = 0.7; g.lineWidth = 1.5; g.beginPath(); g.ellipse(0, 0, Math.max(0.5, w - 2.5), 5, 0, 0, Math.PI * 2); g.stroke();
      g.restore(); g.globalAlpha = 1;
    }

    function drawFly(g) {
      if (!fly) return;
      const flap = Math.sin(T * 60) * 0.5 + 0.5;
      g.save(); g.translate(fly.x, fly.y);
      g.globalAlpha = 0.25; g.fillStyle = colors.amber; g.beginPath(); g.arc(0, 0, 13 + Math.sin(T * 6) * 2, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 0.8; g.fillStyle = colors.text;
      g.beginPath(); g.ellipse(-3, -4, 4, 2 + flap * 3, -0.5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(3, -4, 4, 2 + flap * 3, 0.5, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.fillStyle = colors.purple; g.beginPath(); g.ellipse(0, 0, 3, 4.5, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }

    // zebra crossing: white bars across the braked lanes, red brake lights on the vehicles
    function drawZebra(g) {
      for (const row of [gy, gy - 1]) {
        if (!isLane[row]) continue;
        const x0 = Math.max(0, px - 60), x1 = Math.min(ctx.W, px + 60), y = row * CELL;
        if (P === 0) {
          g.strokeStyle = colors.debug; g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeRect(x0, y + 2, x1 - x0, CELL - 4); g.setLineDash([]);
          g.font = MONO; g.fillStyle = colors.debug; g.fillText('ZEBRA (brake=on)', x0 + 3, y + 14);
          continue;
        }
        g.fillStyle = colors.text; g.globalAlpha = P === 1 ? 0.9 : 0.6;
        for (let x = x0 - ((x0 % 16 + 16) % 16) + 4; x < x1; x += 16) g.fillRect(x, y + 3, 9, CELL - 6);
        g.globalAlpha = 1;
      }
    }

    function drawBrake(g, l, c, top) {
      const rx = l.dir > 0 ? c.x - 1 : c.x + c.w - 4;
      if (P === 0) { g.fillStyle = colors.debug; g.font = MONO; g.fillText('STOP', c.x + 4, top + 34 - 6); return; }
      g.fillStyle = colors.red; g.fillRect(rx, top + 8, 5, 8);
      if (P >= 2) { g.globalAlpha = 0.25; g.fillRect(rx - (l.dir > 0 ? 8 : -5), top + 5, 13, 14); g.globalAlpha = 1; }
    }

    function drawBeams(g) {
      g.fillStyle = colors.amber; g.globalAlpha = 0.07;
      for (const l of lanes) {
        const top = l.row * CELL + 6;
        for (const c of l.cars) {
          if (c.x > ctx.W || c.x + c.w < 0) continue;
          const fx = l.dir > 0 ? c.x + c.w : c.x, len = l.dir * 90, hy = top + 11;
          g.beginPath(); g.moveTo(fx, hy - 2); g.lineTo(fx + len, hy - 18); g.lineTo(fx + len, hy + 18); g.lineTo(fx, hy + 4); g.closePath(); g.fill();
        }
      }
      g.globalAlpha = 1;
    }

    function drawVehicle(g, l, c, top, rr) {
      const h = CELL - 12, w = c.w;
      if (P === 0) {
        g.strokeStyle = l.color; g.lineWidth = 2; g.strokeRect(c.x + 1, top + 1, w - 2, h - 2);
        g.fillStyle = colors.text; g.font = MONO;
        g.fillText('car', c.x + 4, top + 12);
        g.fillStyle = colors.dim; g.fillText('v=' + Math.round(l.base * ctx.stats.worldSpeed * speedUp), c.x + 4, top + 24);
        g.fillStyle = colors.debug; g.fillText(l.dir > 0 ? '>' : '<', l.dir > 0 ? c.x + w - 9 : c.x + 3, top + 12);
        return;
      }
      if (P === 1) {
        g.fillStyle = l.color; g.fillRect(c.x, top, w, h);
        g.fillStyle = colors.bg; const wx = l.dir > 0 ? c.x + w - 14 : c.x + 4; g.fillRect(wx, top + 4, 10, h - 8);
        return;
      }
      // designed vehicles, drawn facing right, mirrored for leftbound lanes
      g.save();
      if (l.dir > 0) g.translate(c.x, top); else { g.translate(c.x + w, top); g.scale(-1, 1); }
      const body = l.color, glass = (x, y, ww, hh) => {
        g.fillStyle = colors.bg; g.globalAlpha = 0.85; rr(x, y, ww, hh, 2); g.fill(); g.globalAlpha = 1;
        if (P === 3) { g.fillStyle = colors.text; g.globalAlpha = 0.25; g.fillRect(x + 2, y + 1.5, ww * 0.4, 2); g.globalAlpha = 1; }
      };
      const wheel = (x, y, r) => {
        g.fillStyle = colors.bg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        g.strokeStyle = colors.dim; g.lineWidth = 1.5; g.stroke();
        const a = (c.x * 0.12 * l.dir) % (Math.PI * 2);            // wheels turn with the road
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (r - 1.5), y + Math.sin(a) * (r - 1.5)); g.stroke();
      };
      const lights = (hy) => {
        g.fillStyle = colors.amber; g.fillRect(w - 4, top * 0 + hy, 4, 5);
        g.fillStyle = colors.red; g.fillRect(0, hy, 3, 5);
      };
      if (l.type === 'car') {
        g.fillStyle = body; rr(0, 8, w, 16, 5); g.fill(); rr(w * 0.2, 1, w * 0.52, 12, 4); g.fill();
        glass(w * 0.26, 3, w * 0.18, 8); glass(w * 0.5, 3, w * 0.18, 8);
        lights(12); wheel(w * 0.22, 24, 5); wheel(w * 0.78, 24, 5);
      } else if (l.type === 'sport') {
        g.fillStyle = body; rr(0, 11, w, 13, 5); g.fill(); rr(w * 0.3, 3, w * 0.4, 11, 4); g.fill();
        glass(w * 0.36, 5, w * 0.26, 7);
        g.fillStyle = colors.text; g.globalAlpha = 0.8; g.fillRect(4, 17, w - 8, 2); g.globalAlpha = 1;
        lights(13); wheel(w * 0.24, 24, 5); wheel(w * 0.78, 24, 5);
      } else if (l.type === 'truck') {
        g.fillStyle = colors.text; g.globalAlpha = 0.85; rr(0, 0, w - 34, 24, 2); g.fill(); g.globalAlpha = 1;
        g.fillStyle = body; g.fillRect(4, 10, w - 42, 3);
        g.fillStyle = body; rr(w - 32, 5, 32, 19, 4); g.fill(); glass(w - 14, 8, 11, 8);
        lights(15); wheel(14, 25, 5); wheel(34, 25, 5); wheel(w - 12, 25, 5);
      } else if (l.type === 'bus') {
        g.fillStyle = body; rr(0, 2, w, 22, 5); g.fill();
        for (let k = 0; k < 5; k++) glass(8 + k * 17, 6, 12, 8);
        glass(w - 14, 6, 9, 12);
        lights(17); wheel(20, 25, 5); wheel(w - 22, 25, 5);
      } else {                                                       // bike
        wheel(7, 22, 6); wheel(w - 7, 22, 6);
        g.fillStyle = body; rr(6, 12, w - 12, 7, 3); g.fill();
        g.fillStyle = colors.text; g.beginPath(); g.arc(w * 0.45, 5, 4, 0, Math.PI * 2); g.fill();  // rider
        g.fillStyle = body; rr(w * 0.4 - 2, 8, 7, 8, 3); g.fill();
        g.fillStyle = colors.amber; g.fillRect(w - 4, 12, 4, 4);
      }
      g.restore();
    }

    function drawFrog(g, rr) {
      const hurtFlash = hurtT > 0 && Math.floor(hurtT * 20) % 2 === 0;
      if (hurtFlash && P > 0) return;
      const s = hit;
      if (jay && !jayUsed && P > 0) {                                  // armed: a hi-vis halo around the frog
        g.strokeStyle = colors.amber; g.lineWidth = 2; g.globalAlpha = P >= 2 ? 0.55 + Math.sin(T * 6) * 0.2 : 0.8;
        g.beginPath(); g.arc(px, py, s * 0.8, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
      }
      if (jayT > 0 && P > 0) { g.strokeStyle = colors.text; g.lineWidth = 2; g.globalAlpha = 0.5; g.beginPath(); g.arc(px, py, s * 0.95, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; }
      if (zebra && zMeter < 1) {                                       // zebra meter above the frog
        const bw = 34, bx = px - bw / 2, by = py - s / 2 - 12;
        g.fillStyle = colors.bg; g.globalAlpha = 0.8; g.fillRect(bx - 1, by - 1, bw + 2, 6); g.globalAlpha = 1;
        g.fillStyle = zLock ? colors.red : colors.text; g.fillRect(bx, by, bw * zMeter, 4);
      }
      if (P === 0) {
        if (jay) { g.font = '9px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = colors.debug; g.fillText(jayUsed ? 'jay=0' : 'jay=1', px - 12, py - s / 2 - 4); }
        g.strokeStyle = colors.text; g.lineWidth = 2; g.strokeRect(px - s / 2, py - s / 2, s, s);
        g.strokeStyle = colors.debug; g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeRect(px - s / 2 - 2, py - s / 2 - 2, s + 4, s + 4); g.setLineDash([]);
        g.font = '9px ui-monospace, Menlo, Consolas, monospace'; g.fillStyle = colors.text; g.fillText('player', px - 14, py + 3);
        g.fillStyle = colors.debug; g.fillText('(' + gx + ',' + gy + ')', px - 14, py + s / 2 + 11);
        return;
      }
      const lift = Math.sin(hopT * Math.PI);
      if (P === 1) {
        const k = 1 + lift * 0.25;                                   // squash and stretch only
        g.fillStyle = colors.green; g.fillRect(px - s / 2 * k, py - s / 2 / k, s * k, s / k);
        g.fillStyle = colors.text; const e = Math.max(4, s * 0.2);
        g.fillRect(px - s * 0.32, py - s * 0.38, e, e); g.fillRect(px + s * 0.32 - e, py - s * 0.38, e, e);
        g.fillStyle = colors.bg; g.fillRect(px - s * 0.28, py - s * 0.34, e / 2, e / 2); g.fillRect(px + s * 0.36 - e, py - s * 0.34, e / 2, e / 2);
        return;
      }
      // trail (Pre-release): lily-pad ripples where the frog has been
      if (P === 3) {
        g.strokeStyle = colors.green; g.lineWidth = 2;
        for (const t of trail) { g.globalAlpha = Math.max(0, t.t) * 0.5; g.beginPath(); g.arc(t.x, t.y, 6 + (0.6 - t.t) * 22, 0, Math.PI * 2); g.stroke(); }
        g.globalAlpha = 1;
      }
      // shadow stays on the ground while the frog hops
      g.fillStyle = colors.bg; g.globalAlpha = 0.45; g.beginPath(); g.ellipse(px, py + s * 0.4, s * 0.45 * (1 - lift * 0.2), s * 0.2, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      const y = py - lift * (P === 3 ? 9 : 4);
      g.save(); g.translate(px, y); g.rotate(face);
      const stretch = 1 + lift * 0.2;
      g.scale(1 / Math.sqrt(stretch), stretch);
      // legs
      g.fillStyle = colors.green;
      const spread = 0.2 + lift * 0.25;
      for (const sx of [-1, 1]) {
        g.beginPath(); g.ellipse(sx * s * 0.42, s * 0.28, s * 0.14, s * (0.2 + spread * 0.4), sx * 0.5, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.ellipse(sx * s * 0.4, -s * 0.22, s * 0.1, s * 0.14, -sx * 0.4, 0, Math.PI * 2); g.fill();
      }
      g.beginPath(); g.ellipse(0, 0, s * 0.42, s * 0.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = colors.text; g.globalAlpha = 0.22; g.beginPath(); g.ellipse(0, s * 0.08, s * 0.24, s * 0.3, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      // eyes
      const blink = P === 3 && (T % 3.2) < 0.12, er = s * 0.16;
      for (const sx of [-1, 1]) {
        const ex = sx * s * 0.25, ey = -s * 0.3;
        g.fillStyle = colors.text; g.beginPath(); g.arc(ex, ey, er, 0, Math.PI * 2); g.fill();
        if (blink) { g.fillStyle = colors.green; g.fillRect(ex - er, ey - er, er * 2, er); }
        else { g.fillStyle = colors.bg; g.beginPath(); g.arc(ex + (P === 2 ? sx * 0.8 : 0), ey - er * 0.25, er * 0.5, 0, Math.PI * 2); g.fill(); }
      }
      if (P === 3) {                                                 // smile
        g.strokeStyle = colors.bg; g.lineWidth = 1.5; g.beginPath(); g.arc(0, -s * 0.12, s * 0.16, 0.2, Math.PI - 0.2); g.stroke();
        if (winT > 0 || hurtT > 0) { g.fillStyle = colors.bg; g.beginPath(); g.arc(0, -s * 0.02, s * 0.07, 0, Math.PI * 2); g.fill(); }
      }
      g.restore();
      if (P === 3 && tongueT > 0) {                                  // tongue snaps out to the fly
        g.strokeStyle = colors.red; g.lineWidth = 3; g.globalAlpha = Math.min(1, tongueT * 6);
        g.beginPath(); g.moveTo(px, y - s * 0.1); g.lineTo(px + (tongueX - px) * (1 - tongueT * 2.5 + 0.0), y + (tongueY - y) * (1 - tongueT * 2.5)); g.stroke(); g.globalAlpha = 1;
      }
    }

    function cardStatus(g) {
      const parts = [];
      if (rush) parts.push(P === 0 ? 'rush(tmp) x2' : 'RUSH x2');
      if (jay) parts.push(jayUsed ? 'jaywalk used' : 'JAYWALK ready');
      if (zebra) parts.push(zLock ? 'zebra: recharging' : zMeter < 1 ? 'zebra ' + Math.round(zMeter * 100) + '%' : 'SPACE = zebra');
      if (!parts.length) return;
      g.save(); g.font = '12px ui-monospace, Menlo, Consolas, monospace'; g.textAlign = 'right';
      g.fillStyle = P === 0 ? colors.debug : colors.amber; g.fillText(parts.join('  |  '), ctx.W - 8, ctx.H - 8); g.restore();
    }

    function drawStatus(g) {
      cardStatus(g);
      g.font = '12px ui-monospace, Menlo, Consolas, monospace';
      const shown = Math.min(target, crossings + bonus);
      if (P === 0) {
        g.fillStyle = colors.dim; g.fillText('crossings ' + Math.floor(crossings) + ' / ' + target + '  (tmp)', 8, ctx.H - 8);
      } else if (P === 1) {
        g.fillStyle = colors.text; g.fillText('crossings ' + shown.toFixed(1) + ' / ' + target, 8, ctx.H - 8);
      } else if (P === 2) {
        g.fillStyle = colors.dim; g.fillText('crossed ' + shown.toFixed(1) + ' / ' + target + '   QA build', 8, ctx.H - 8);
      } else {
        g.fillStyle = colors.text; g.fillText('crossed ' + shown.toFixed(1) + ' / ' + target, 8, ctx.H - 8);
        if (streak >= 2) { g.fillStyle = colors.amber; g.font = 'bold 14px ui-monospace, Menlo, Consolas, monospace'; g.fillText('STREAK x' + Math.min(3, 1 + 0.5 * (streak - 1)).toFixed(1).replace('.0', ''), 150, ctx.H - 8); }
      }
    }

    api.debug = { loop: LOOP, get spd() { return speedUp * ctx.stats.worldSpeed; }, lanes, CELL, LANES, START, get gx() { return gx; }, get gy() { return gy; }, get px() { return px; }, get py() { return py; }, get cd() { return cd; }, hit, target, credit, gain, cooldown, get coins() { return coins.length; }, get fly() { return fly; }, get streak() { return streak; }, get crossings() { return crossings; }, get jayUsed() { return jayUsed; }, get zMeter() { return zMeter; }, get zOn() { return zOn; }, get done() { return done; }, rush, jay, zebra,
      tp(row, col) { gx = col; gy = row; px = gx * CELL + CELL / 2; py = gy * CELL + CELL / 2; fromX = px; fromY = py; hopT = 1; cd = 0; } };
    try { if (/[?&]frogtest/.test(location.search)) window.__frogger = api.debug; } catch (e) { /* debug hook only */ }
    return api;
  },
});

// ---------------------------------------------------------------- game-specific cards
FV.registerPerk({
  id: 'frogger_jaywalk', game: 'frogger', tag: 'good', max: 1,
  name: 'Jaywalking exception',
  desc: 'The first vehicle to hit you each stage throws you one lane forward instead of costing a life.',
});
FV.registerPerk({
  id: 'frogger_rush', game: 'frogger', tag: 'mixed', max: 1,
  name: 'Rush hour',
  desc: 'Twice the traffic, but every crossing counts double.',
});
FV.registerPerk({
  id: 'frogger_zebra', game: 'frogger', tag: 'good', max: 1,
  name: 'Zebra crossing',
  desc: 'Hold Space to make your lane and the next brake for a second; it then recharges.',
});
