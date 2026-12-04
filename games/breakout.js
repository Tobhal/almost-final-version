/* BREAKOUT: paddle, ball, bricks. The level goal is a number of bricks, not a cleared wall.
 *
 * How it reads the shared stats:
 *   playerSpeed  paddle speed
 *   worldSpeed   ball speed (and how fast bonus capsules fall)
 *   goal         bricks that must be broken to clear the level (base 14, so 11 at goal 0.8; Alpha asks for 15% fewer)
 *   size         paddle width
 *   multi        number of balls served at once (losing the LAST ball is the hit)
 *   magnet       a falling ball curves sideways towards the paddle; capsules drift to it too
 *   power        charges of "smash through": after every paddle bounce the ball punches through
 *                `power` bricks (tough ones included) without bouncing; every brick is also worth
 *                30% more points per power point
 *   luck         chance that a broken brick drops a bonus capsule (Beta and later):
 *                about 9% + 8% per luck point
 * Game-specific cards (see the registerPerk calls at the bottom; ctx.has reads them in create):
 *   breakout_merge     two mirrored paddles (each 60% as wide), both move together
 *   breakout_reload    per stage, losing the last ball respawns it on the paddle for free (per copy)
 *   breakout_offbyone  every broken brick counts twice towards the goal, paddle one brick-width narrower
 *   Interplay: multi/power/capsules work per ball and per paddle as usual; "wide" scales both paddles;
 *   off-by-one counts each punched-through brick twice; coins still count as one.
 * Difficulty: faster ball, an extra brick row, and from ~1.6 the top rows need two hits.
 * Anti-stall: the ball always keeps a minimum vertical speed; the wall rebuilds when emptied;
 * a ball that has not hit a brick for a while is gently steered towards the nearest brick;
 * capsules never matter for finishing, they are pure bonus.
 *
 * What each stage is (ctx.polish):
 *   0 Alpha        outlined bricks numbered by array index, square ball with its velocity printed,
 *                  hitbox on a paddle labelled "player"; slower ball, wider paddle, one row fewer,
 *                  no sound, no capsules, no tough bricks, flat paddle bounces.
 *   1 Beta         flat loud fills, round ball, bricks blink when hit, spinning bonus coins
 *                  (a coin counts as one extra brick).
 *   2 Test         designed look (bevelled bricks, grid, squash and stretch), tough bricks that
 *                  show cracks, and capsules: wide paddle, slow ball, split ball, coin.
 *   3 Pre-release  starfield, comet trail, bricks that crack and shatter into shards, a shimmering
 *                  wall, a combo counter, a ball with a face that is scared of the floor and a
 *                  paddle that watches it.
 */
FV.registerGame({
  id: 'breakout',
  title: 'BREAKOUT',
  controls: 'Left / Right to move the paddle, Space to launch',
  goal: 'Break enough bricks. Do not let the ball fall.',

  changelog: [null, 'bonus coins, round ball', 'tough bricks, bonus capsules', 'combos, trails, shattering bricks'],

  chatter: [
    ['Mum: Very nice, dear.', 'Jonas: why are the bricks numbers', 'Dad: is the square the ball?', 'Aunt Pat: what is TODO', 'Jonas: bricks broaken. typo?', 'Mum: why is it called player', 'Nan: ball says v= something', 'Tom: brick 17 is my favourite', 'Dad: where is the pause button', 'Mum: I dropped it. Sorry.', 'Uncle Ray: numbers keep changing'],
    ['r/gaming: gold coins?? nice', 'user8812: coins are pay to win', 'xX_brick_Xx: ball too round', 'forum: where are powerups', 'anon: 10/10 hitting things', 'beta#44: coin fell off screen', 'user_3: needs more bricks', 'user_9: needs fewer bricks', 'reddit: why is it so yellow', 'anon: just Arkanoid with coins', 'beta#12: ball is a circle now'],
    ['QA-2041: grey bricks take 2 hits', 'QA-2042: ball stuck in wall 3/5', 'QA-2043: W capsule is wide', 'QA-2050: S capsule too slow?', 'QA-2057: split ball is 2 balls', 'QA-2061: cracks look intended', 'QA-2066: paddle has no feelings', 'QA-2070: capsule hits edge, ok?', 'QA-2074: S means slow not shoot', 'QA-2081: no pause. WONTFIX'],
    ['IGN: the ball has FEELINGS', 'PC Gamer: a combo counter. wow', 'Kotaku: bricks shatter gorgeously', 'Edge: 11/10 would bounce again', 'Wired: "the wall shimmers"', 'GameSpot: ball fears the floor', 'Eurogamer: the trail is a trail', 'Press: ship it. ship it now', 'Marketing: add "revolutionary"', 'Polygon: this IS the Final Version', 'Ars: the paddle watches you'],
  ],

  create(ctx) {
    const { util, colors, stats, W, H } = ctx;
    const diff = ctx.difficulty;
    const P = ctx.polish;

    const COLS = 10, BW = 58, BH = 20, GAP = 4, TOP = 46;
    const X0 = (W - (COLS * BW + (COLS - 1) * GAP)) / 2;
    const ROWS = Math.min(7, 5 + Math.floor((diff - 1) / 0.8)) - (P === 0 ? 1 : 0);
    const rowColors = [colors.red, colors.amber, colors.green, colors.blue, colors.purple, colors.red, colors.amber];

    const target = Math.max(3, Math.round(14 * stats.goal * (P === 0 ? 0.85 : 1)));
    const baseSpeed = 330 * stats.worldSpeed * (1 + (diff - 1) * 0.1) * (P === 0 ? 0.9 : 1);
    const R = P === 3 ? 7 : 6;
    const PH = 12, PY = H - 34;
    const merge = ctx.has('breakout_merge') > 0, off2 = ctx.has('breakout_offbyone') > 0;
    let reloads = Math.min(2, ctx.has('breakout_reload')), reloadFlash = 0;
    let pw0 = Math.round(util.clamp(96 * stats.size * (P === 0 ? 1.2 : 1), 40, 240));
    if (off2) pw0 = Math.max(40, pw0 - BW);
    const pSpeed = 480 * stats.playerSpeed;
    const nBalls = Math.round(stats.multi);
    const charges = Math.round(stats.power);
    const dropP = P >= 1 ? 0.09 + 0.08 * stats.luck : 0;
    const hits2Rows = diff >= 2.2 ? 3 : diff >= 1.6 ? 2 : 0;   // rows (from the top) needing two hits
    const MONO = 'ui-monospace, Menlo, Consolas, monospace';

    let px = W / 2 - pw0 / 2, pw = pw0;
    let bricks = [], balls = [], caps = [], shards = [], stars = [];
    let broken = 0, done = false, serveTimer = 1.1, sinceBrick = 0;
    let T = 0, wideT = 0, slowT = 0, wobble = 0, combo = 0, comboT = 0, bestShown = 0;

    if (P === 3) for (let i = 0; i < 50; i++) stars.push({ x: Math.random() * W, y: Math.random() * H, s: 0.5 + Math.random() * 1.5, v: 6 + Math.random() * 22 });

    // Logical paddle (px, pw) -> real paddles. Merge conflict: two narrower ones, mirrored around the centre.
    const padW = () => merge ? Math.max(30, pw * 0.6) : pw;
    function pads() {
      const aw = padW(), c = px + pw / 2;
      if (!merge) return [{ x: px, w: pw, i: 0 }];
      return [{ x: c - aw / 2, w: aw, i: 0 }, { x: W - c - aw / 2, w: aw, i: 1 }];
    }
    const nearPad = (x) => { let best = null, bd = Infinity; for (const p of pads()) { const d = Math.abs(p.x + p.w / 2 - x); if (d < bd) { bd = d; best = p; } } return best; };
    const spd = () => baseSpeed * (slowT > 0 ? 0.72 : 1);

    function buildWall() {
      bricks = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const tough = r < hits2Rows || (P >= 2 && (r * 3 + c * 7) % 6 === 0);
          const hp = tough ? 2 : 1;
          bricks.push({ x: X0 + c * (BW + GAP), y: TOP + r * (BH + GAP), r, c, hp, max: hp, flash: 0, born: T + r * 0.06 + c * 0.012 });
        }
      }
    }

    function serve() {
      balls = [];
      for (let i = 0; i < nBalls; i++) {
        balls.push({ x: 0, y: 0, vx: 0, vy: 0, held: true, off: (i - (nBalls - 1) / 2) * 14, pierce: charges, trail: [], squash: 0 });
      }
      caps = [];
      combo = 0;
      serveTimer = 1.1;
    }

    function launch() {
      let i = 0;
      for (const b of balls) {
        if (!b.held) continue;
        const a = -Math.PI / 2 + (nBalls === 1 ? util.rand(-0.35, 0.35) : (i - (nBalls - 1) / 2) * 0.35 + util.rand(-0.08, 0.08));
        b.vx = Math.cos(a) * spd(); b.vy = Math.sin(a) * spd(); b.held = false; i++;
      }
    }

    // Keep speed constant and never allow a near-horizontal trajectory.
    function normalize(b) {
      const s = spd();
      const minVy = s * 0.38;
      if (Math.abs(b.vy) < minVy) b.vy = (b.vy < 0 || b.vy === 0 ? -1 : 1) * minVy;
      const sp = Math.hypot(b.vx, b.vy);
      const k = s / sp;
      b.vx *= k; b.vy *= k;
      if (Math.abs(b.vy) < minVy) {
        b.vy = Math.sign(b.vy || -1) * minVy;
        b.vx = Math.sign(b.vx || 1) * Math.sqrt(Math.max(0, s * s - b.vy * b.vy));
      }
    }

    function credit(n) {
      broken += n; sinceBrick = 0;
      ctx.setProgress(Math.min(1, broken / target));
      if (broken >= target) { done = true; ctx.win(); return true; }
      return false;
    }

    function shatter(br, col) {
      for (let i = 0; i < 7; i++) {
        shards.push({ x: br.x + util.rand(4, BW - 4), y: br.y + util.rand(3, BH - 3), vx: util.rand(-120, 120), vy: util.rand(-190, -20),
          a: util.rand(0, 6.28), va: util.rand(-9, 9), w: util.rand(5, 11), life: 0.9, col });
      }
    }

    function maybeDrop(br) {
      if (P < 1 || Math.random() >= dropP || caps.length > 5) return;
      let type = 'coin';
      if (P >= 2) {
        const r = Math.random();
        type = r < 0.4 ? 'coin' : r < 0.6 ? 'wide' : r < 0.78 ? 'slow' : 'split';
      }
      caps.push({ x: br.x + BW / 2, y: br.y + BH / 2, vx: 0, type });
    }

    function destroy(br, byPierce) {
      bricks.splice(bricks.indexOf(br), 1);
      const cx = br.x + BW / 2, cy = br.y + BH / 2, col = rowColors[br.r % rowColors.length];
      combo++; comboT = 2.2;
      const mult = P === 3 && combo >= 2 ? Math.min(3, 1 + (combo - 1) * 0.25) : 1;
      const pts = Math.round(10 * (1 + 0.3 * stats.power) * mult);
      ctx.addScore(pts);
      ctx.sfx('break');
      ctx.fx.burst(cx, cy, col, 8);
      ctx.fx.text(cx, cy, '+' + pts, col);
      if (P === 3) {
        shatter(br, col);
        if (combo === 5 || combo === 8 || combo === 12) { ctx.fx.shake(5); ctx.sfx('bonus'); ctx.fx.text(W / 2, H / 2, 'COMBO x' + combo + '!', colors.amber); }
      }
      maybeDrop(br);
      if (off2) ctx.fx.text(cx, cy - 12, 'x2', colors.amber);
      if (credit(off2 ? 2 : 1)) return;
      if (!bricks.length) buildWall();
    }

    function damage(br, force) {
      br.flash = 0.12;
      br.hp -= force ? 9 : 1;
      if (br.hp > 0) {
        ctx.addScore(3); ctx.sfx('bounce');
        ctx.fx.burst(br.x + BW / 2, br.y + BH / 2, colors.text, 3);
        if (P === 3) shatter(br, colors.text);
        return;
      }
      destroy(br);
    }

    function hitBrick(b) {
      for (const br of bricks) {
        if (b.x + R > br.x && b.x - R < br.x + BW && b.y + R > br.y && b.y - R < br.y + BH) return br;
      }
      return null;
    }

    function stepBall(b, h) {
      // x axis
      b.x += b.vx * h;
      if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx); }
      if (b.x > W - R) { b.x = W - R; b.vx = -Math.abs(b.vx); }
      let br = hitBrick(b);
      if (br) {
        if (b.pierce > 0) { b.pierce--; damage(br, true); }
        else { b.x -= b.vx * h; b.vx = -b.vx; b.squash = 1; damage(br); }
        if (done) return;
      }
      // y axis
      b.y += b.vy * h;
      if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy); }
      br = hitBrick(b);
      if (br) {
        if (b.pierce > 0) { b.pierce--; damage(br, true); }
        else { b.y -= b.vy * h; b.vy = -b.vy; b.squash = 1; damage(br); }
        if (done) return;
      }
      // paddle
      let pd = null;
      if (b.vy > 0 && b.y + R >= PY && b.y - R <= PY + PH) for (const p of pads()) if (b.x >= p.x - R && b.x <= p.x + p.w + R) { pd = p; break; }
      if (pd) {
        const t = util.clamp(((b.x - pd.x) / pd.w) * 2 - 1, -1, 1);   // -1 .. 1 across the paddle
        const a = -Math.PI / 2 + t * (P === 0 ? 0.5 : 1.0);        // Alpha: shallow angles only
        const s = spd();
        b.vx = Math.cos(a) * s; b.vy = Math.sin(a) * s;
        b.y = PY - R;
        b.pierce = charges; b.squash = 1; wobble = 1;
        if (P === 3 && combo >= 3) ctx.fx.text(b.x, PY - 14, 'x' + combo + ' banked', colors.amber);
        combo = 0;
        ctx.sfx('bounce');
        ctx.fx.burst(b.x, PY, colors.text, 3);
      }
    }

    const onPad = (x, m) => pads().some(p => x > p.x - m && x < p.x + p.w + m);
    function applyCap(c) {
      if (c.type === 'coin') {
        ctx.addScore(25); ctx.sfx('pickup'); ctx.fx.text(c.x, PY - 10, '+1 brick', colors.amber);
        ctx.fx.burst(c.x, PY, colors.amber, 8);
        credit(1);
      } else {
        ctx.sfx('bonus'); ctx.addScore(10);
        ctx.fx.burst(c.x, PY, colors.green, 10);
        if (c.type === 'wide') { wideT = 10; ctx.fx.text(c.x, PY - 10, 'WIDE', colors.green); }
        else if (c.type === 'slow') { slowT = 8; ctx.fx.text(c.x, PY - 10, 'SLOW', colors.blue); }
        else {
          const src = balls.find(b => !b.held);
          if (src && balls.length < 6) {
            const a = Math.atan2(src.vy, src.vx) + 0.5, s = spd();
            balls.push({ x: src.x, y: src.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, held: false, off: 0, pierce: charges, trail: [], squash: 0 });
          }
          ctx.fx.text(c.x, PY - 10, 'SPLIT', colors.purple);
        }
      }
    }

    buildWall();
    serve();

    // ------------------------------------------------------------ drawing helpers
    function rr(g, x, y, w, h, r) {
      w = Math.max(0, w); h = Math.max(0, h); r = Math.max(0, Math.min(r, w / 2, h / 2));
      g.beginPath(); g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    }

    function nearestBrick(b) {
      let best = null, bd = Infinity;
      for (const br of bricks) { const d = Math.abs(br.x + BW / 2 - b.x) + Math.abs(br.y + BH / 2 - b.y); if (d < bd) { bd = d; best = br; } }
      return best;
    }

    function drawBackground(g) {
      if (P === 0) {
        g.strokeStyle = colors.dim; g.globalAlpha = 0.35; g.lineWidth = 1; g.setLineDash([3, 5]);
        g.fillStyle = colors.dim; g.font = '9px ' + MONO;
        for (let y = 100; y < H; y += 100) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); g.fillText('y=' + y, W - 34, y - 3); }
        g.setLineDash([]); g.strokeRect(0.5, 0.5, W - 1, H - 1); g.globalAlpha = 1;
        g.fillStyle = colors.dim; g.globalAlpha = 0.6; g.font = '11px ' + MONO;
        g.fillText('TODO: powerups, sound, art', W / 2 - 80, 330); g.globalAlpha = 1;
      } else if (P === 2) {
        g.strokeStyle = colors.line; g.lineWidth = 1; g.beginPath();
        for (let x = 40; x < W; x += 40) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
        for (let y = 40; y < H; y += 40) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
        g.stroke();
      } else if (P === 3) {
        g.fillStyle = colors.text;
        for (const s of stars) { g.globalAlpha = 0.25 + 0.25 * Math.sin(T * 2 + s.x); g.fillRect(s.x, s.y, s.s, s.s); }
        g.globalAlpha = 1;
      }
    }

    function drawCrack(g, br) {
      g.strokeStyle = colors.bg; g.lineWidth = 1.5; g.beginPath();
      const x = br.x, y = br.y;
      g.moveTo(x + BW * 0.45, y); g.lineTo(x + BW * 0.5, y + BH * 0.35); g.lineTo(x + BW * 0.4, y + BH * 0.6);
      g.lineTo(x + BW * 0.55, y + BH);
      g.moveTo(x + BW * 0.5, y + BH * 0.35); g.lineTo(x + BW * 0.7, y + BH * 0.5);
      g.stroke();
    }

    function drawBricks(g) {
      for (let i = 0; i < bricks.length; i++) {
        const br = bricks[i], col = rowColors[br.r % rowColors.length];
        if (P === 0) {
          g.strokeStyle = col; g.lineWidth = 1; g.strokeRect(br.x + 0.5, br.y + 0.5, BW - 1, BH - 1);
          g.fillStyle = colors.dim; g.font = '10px ' + MONO; g.textAlign = 'center';
          g.fillText(br.max > 1 ? i + ' hp' + br.hp : String(i), br.x + BW / 2, br.y + BH / 2 + 3);
          g.textAlign = 'left';
        } else if (P === 1) {
          g.fillStyle = br.flash > 0 ? colors.text : col;
          g.fillRect(br.x, br.y, BW, BH);
          if (br.max > 1) { g.globalAlpha = br.hp > 1 ? 0.35 : 0.6; g.fillStyle = colors.bg; g.fillRect(br.x + 4, br.y + 4, BW - 8, BH - 8); g.globalAlpha = 1; }
        } else {
          const k = util.clamp((T - br.born) / 0.25, 0, 1);
          if (k <= 0) continue;
          const s = P === 3 ? 1 - Math.pow(1 - k, 3) : 1;
          const w = BW * s, h = BH * s, x = br.x + (BW - w) / 2, y = br.y + (BH - h) / 2;
          g.fillStyle = col; rr(g, x, y, w, h, 4); g.fill();
          g.globalAlpha = 0.28; g.fillStyle = colors.text; rr(g, x + 2, y + 2, w - 4, h * 0.38, 3); g.fill();
          g.globalAlpha = 0.3; g.fillStyle = colors.bg; g.fillRect(x + 3, y + h - 4, w - 6, 2); g.globalAlpha = 1;
          if (br.max > 1) {
            g.strokeStyle = colors.text; g.lineWidth = 2; rr(g, x + 1, y + 1, w - 2, h - 2, 4); g.stroke();
            if (br.hp < br.max) drawCrack(g, br);
          }
          if (br.flash > 0) { g.globalAlpha = br.flash / 0.12 * 0.8; g.fillStyle = colors.text; rr(g, x, y, w, h, 4); g.fill(); g.globalAlpha = 1; }
          if (P === 3) {
            const ph = ((br.x + br.y * 0.6 - T * 280) % 1000 + 1000) % 1000;
            if (ph < 70) { g.globalAlpha = 0.4 * Math.sin(ph / 70 * Math.PI); g.fillStyle = colors.text; rr(g, x, y, w, h, 4); g.fill(); g.globalAlpha = 1; }
          }
        }
      }
    }

    function drawPaddle(g) {
      for (const pd of pads()) drawPad(g, pd.x, pd.w, pd.i);
      if (merge && P >= 1) {   // the merge marker between the two halves
        const pl = pads(); g.fillStyle = colors.dim; g.font = '9px ' + MONO; g.textAlign = 'center';
        g.fillText('<<<  >>>', W / 2, PY + 30); g.textAlign = 'left';
      }
    }

    function drawPad(g, px, pw, idx) {
      const w = wobble > 0 ? 1 : 0, alt = idx === 1;
      if (P === 0) {
        g.strokeStyle = alt ? colors.red : colors.text; g.lineWidth = 1; g.strokeRect(px + 0.5, PY + 0.5, pw - 1, PH - 1);
        g.strokeStyle = colors.debug; g.setLineDash([2, 2]); g.strokeRect(px - 2.5, PY - 2.5, pw + 5, PH + 5); g.setLineDash([]);
        g.fillStyle = alt ? colors.red : colors.text; g.font = '9px ' + MONO; g.textAlign = 'center';
        g.fillText(merge ? (alt ? 'theirs' : 'HEAD') : pw > 90 ? 'player x=' + Math.round(px) : 'player', px + pw / 2, PY + 9);
        g.textAlign = 'left';
      } else if (P === 1) {
        g.fillStyle = colors.text; g.fillRect(px, PY, pw, PH);
        g.fillStyle = alt ? colors.red : colors.blue; g.fillRect(px, PY + PH - 3, pw, 3);
      } else {
        const dy = wobble * 3 * w;
        g.fillStyle = colors.text; rr(g, px, PY + dy, pw, PH - dy, 6); g.fill();
        g.fillStyle = alt ? colors.purple : colors.blue; rr(g, px + 4, PY + PH - 4, pw - 8, 3, 1.5); g.fill();
        if (wideT > 0) { g.strokeStyle = colors.green; g.lineWidth = 2; rr(g, px - 1, PY - 1 + dy, pw + 2, PH + 2 - dy, 7); g.stroke(); }
        if (P === 3) {
          // The paddle watches the nearest ball.
          let tb = null; for (const b of balls) if (!tb || b.y > tb.y) tb = b;
          const lx = tb ? util.clamp((tb.x - (px + pw / 2)) / 120, -1, 1) : 0, ly = tb ? util.clamp((tb.y - PY) / 200, -1, 0) : 0;
          for (const ex of pw < 60 ? [0] : [-9, 9]) {
            const cx = px + pw / 2 + ex, cy = PY + 5;
            g.fillStyle = colors.bg; g.beginPath(); g.arc(cx, cy, 3.2, 0, 6.3); g.fill();
            g.fillStyle = colors.text; g.beginPath(); g.arc(cx + lx * 1.4, cy + ly * 1.2, 1.2, 0, 6.3); g.fill();
          }
        }
      }
    }

    function drawBall(g, b) {
      if (P === 0) {
        g.strokeStyle = colors.text; g.lineWidth = 1; g.strokeRect(b.x - R + 0.5, b.y - R + 0.5, R * 2 - 1, R * 2 - 1);
        g.fillStyle = colors.debug; g.font = '10px ' + MONO;
        const t = b.held ? 'held' : 'v=(' + Math.round(b.vx) + ',' + Math.round(b.vy) + ')' + (charges ? ' p' + b.pierce : '');
        const tw = g.measureText(t).width;
        g.fillText(t, b.x + R + 4 + tw > W ? b.x - R - 4 - tw : b.x + R + 4, b.y - R - 2);
        return;
      }
      if (P === 1) {
        g.fillStyle = colors.text; g.beginPath(); g.arc(b.x, b.y, R, 0, 6.3); g.fill();
        return;
      }
      if (P === 3) {
        for (let i = 0; i < b.trail.length; i++) {
          const t = b.trail[i], f = (i + 1) / b.trail.length;
          g.globalAlpha = f * 0.45; g.fillStyle = b.pierce > 0 ? colors.amber : colors.blue;
          g.beginPath(); g.arc(t.x, t.y, R * (0.35 + 0.65 * f), 0, 6.3); g.fill();
        }
        g.globalAlpha = 1;
      }
      const sq = b.squash > 0 ? b.squash * 0.25 : 0;
      const sx = 1 + sq, sy = 1 - sq;
      const vertical = Math.abs(b.vy) > Math.abs(b.vx);
      g.save(); g.translate(b.x, b.y); g.scale(vertical ? sy : sx, vertical ? sx : sy);
      g.fillStyle = colors.text; g.beginPath(); g.arc(0, 0, R, 0, 6.3); g.fill();
      g.fillStyle = colors.green; g.globalAlpha = 0.5; g.beginPath(); g.arc(1.5, 1.5, R * 0.6, 0, 6.3); g.fill(); g.globalAlpha = 1;
      g.restore();
      if (b.pierce > 0) { g.strokeStyle = colors.amber; g.lineWidth = 1.5; g.beginPath(); g.arc(b.x, b.y, R + 3, 0, 6.3); g.stroke(); }
      if (P === 3) {
        // A face: eyes follow the nearest brick, mouth goes "o" when the floor is close.
        const nb = nearestBrick(b);
        let lx = 0, ly = -1;
        if (nb) { const dx = nb.x + BW / 2 - b.x, dy = nb.y + BH / 2 - b.y, d = Math.hypot(dx, dy) || 1; lx = dx / d; ly = dy / d; }
        for (const ex of [-2.6, 2.6]) {
          g.fillStyle = colors.bg; g.beginPath(); g.arc(b.x + ex, b.y - 1, 2.2, 0, 6.3); g.fill();
          g.fillStyle = colors.text; g.beginPath(); g.arc(b.x + ex + lx * 0.8, b.y - 1 + ly * 0.8, 0.8, 0, 6.3); g.fill();
        }
        g.strokeStyle = colors.bg; g.fillStyle = colors.bg; g.lineWidth = 1;
        if (b.vy > 0 && b.y > PY - 150) { g.beginPath(); g.arc(b.x, b.y + 3.2, 1.5, 0, 6.3); g.fill(); }
        else { g.beginPath(); g.arc(b.x, b.y + 1.4, 2.4, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
      }
    }

    function drawCap(g, c) {
      const bob = P === 3 ? Math.sin(T * 8 + c.x) * 2 : 0, x = c.x + bob, y = c.y;
      const col = c.type === 'coin' ? colors.amber : c.type === 'wide' ? colors.green : c.type === 'slow' ? colors.blue : colors.purple;
      if (P === 1) {
        const sx = Math.abs(Math.cos(T * 6 + c.x * 0.1));   // spinning coin
        g.fillStyle = colors.amber; g.beginPath(); g.ellipse(x, y, 8 * Math.max(0.15, sx), 8, 0, 0, 6.3); g.fill();
        return;
      }
      if (P === 3) { g.globalAlpha = 0.25 + 0.15 * Math.sin(T * 9); g.fillStyle = col; g.beginPath(); g.arc(x, y, 15, 0, 6.3); g.fill(); g.globalAlpha = 1; }
      if (c.type === 'coin') {
        const sx = P === 3 ? Math.max(0.25, Math.abs(Math.cos(T * 5 + c.x * 0.1))) : 1;
        g.fillStyle = col; g.beginPath(); g.ellipse(x, y, 8 * sx, 8, 0, 0, 6.3); g.fill();
        g.strokeStyle = colors.bg; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x, y, 5 * sx, 5, 0, 0, 6.3); g.stroke();
      } else {
        g.fillStyle = col; rr(g, x - 13, y - 8, 26, 16, 8); g.fill();
        g.fillStyle = colors.bg; g.font = 'bold 11px ' + MONO; g.textAlign = 'center';
        g.fillText(c.type === 'wide' ? 'W' : c.type === 'slow' ? 'S' : '2', x, y + 4); g.textAlign = 'left';
      }
    }

    const inst = {
      update(dt) {
        if (done) return;
        T += dt;
        if (wobble > 0) wobble = Math.max(0, wobble - dt * 6);
        if (comboT > 0) { comboT -= dt; if (comboT <= 0) combo = 0; }
        for (const br of bricks) if (br.flash > 0) br.flash -= dt;
        if (P === 3) for (const s of stars) { s.y += s.v * dt; if (s.y > H) { s.y = 0; s.x = Math.random() * W; } }

        // timed capsule effects: the paddle width eases towards its target around its centre
        if (wideT > 0) wideT -= dt;
        if (slowT > 0) slowT -= dt;
        const pwT = wideT > 0 ? Math.min(240, pw0 * 1.5) : pw0;
        if (pw !== pwT) { const c = px + pw / 2; pw += util.clamp(pwT - pw, -300 * dt, 300 * dt); px = c - pw / 2; }
        if (reloadFlash > 0) reloadFlash = Math.max(0, reloadFlash - dt);

        const dir = (ctx.input.right ? 1 : 0) - (ctx.input.left ? 1 : 0);
        const ov = (pw - padW()) / 2;   // merged paddles are narrower, so let them reach the walls
        px = util.clamp(px + dir * pSpeed * dt, -ov, W - pw + ov);

        serveTimer -= dt;
        if ((serveTimer <= 0 || ctx.input.pressed('action')) && balls.some(b => b.held)) launch();
        for (const b of balls) if (b.held) { b.x = util.clamp(px + pw / 2 + b.off, R, W - R); b.y = PY - R; }

        sinceBrick += dt;
        const steps = Math.max(1, Math.ceil(baseSpeed * dt / 4));
        const h = dt / steps;
        for (let s = 0; s < steps && !done; s++) {
          for (const b of balls) if (!b.held) stepBall(b, h);
        }
        if (done) return;

        for (const b of balls) {
          if (b.squash > 0) b.squash = Math.max(0, b.squash - dt * 8);
          if (P === 3) { b.trail.push({ x: b.x, y: b.y }); if (b.trail.length > 14) b.trail.shift(); }
          if (b.held) continue;
          if (stats.magnet > 0 && b.vy > 0 && b.y < PY) {
            const np = nearPad(b.x), dx = np.x + np.w / 2 - b.x;
            b.vx += util.clamp(dx, -120, 120) / 120 * 110 * stats.magnet * dt;
          }
          if (sinceBrick > 7 && bricks.length) {   // anti-stall: lean towards the nearest brick
            let best = bricks[0], bd = Infinity;
            for (const br of bricks) { const d = Math.abs(br.x + BW / 2 - b.x) + Math.abs(br.y - b.y); if (d < bd) { bd = d; best = br; } }
            b.vx += util.clamp(best.x + BW / 2 - b.x, -100, 100) / 100 * 120 * dt;
          }
          normalize(b);
        }

        // Bonus capsules fall; the paddle catches them
        for (let i = caps.length - 1; i >= 0; i--) {
          const c = caps[i];
          c.y += 105 * stats.worldSpeed * dt;
          if (stats.magnet > 0 && c.y > 200) c.x += util.clamp(nearPad(c.x).x + nearPad(c.x).w / 2 - c.x, -90, 90) * 1.2 * stats.magnet * dt;
          if (c.y > PY - 4 && c.y < PY + PH + 8 && onPad(c.x, 8)) {
            caps.splice(i, 1); applyCap(c); if (done) return;
          } else if (c.y > H + 20) caps.splice(i, 1);
        }

        if (P === 3) {
          for (let i = shards.length - 1; i >= 0; i--) {
            const s = shards[i]; s.life -= dt; s.vy += 520 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.a += s.va * dt;
            if (s.life <= 0) shards.splice(i, 1);
          }
        }

        // Lost balls
        for (let i = balls.length - 1; i >= 0; i--) if (!balls[i].held && balls[i].y > H + R) balls.splice(i, 1);
        if (!balls.length && reloads > 0) {
          reloads--; reloadFlash = 1.6; serve(); sinceBrick = 0;
          ctx.sfx('pickup'); ctx.fx.burst(px + pw / 2, PY, colors.green, 14);
          ctx.toast(P === 0 ? 'git stash pop' : 'HOT RELOAD: ball restored');
        } else if (!balls.length) {
          ctx.fx.burst(px + pw / 2, H - 20, colors.red, 14); ctx.fx.shake(8); ctx.sfx('hit');
          if (ctx.hurt()) { serve(); sinceBrick = 0; }
          else done = true;
        }
      },

      draw(g) {
        drawBackground(g);
        drawBricks(g);
        for (const s of shards) {
          g.save(); g.globalAlpha = Math.max(0, s.life / 0.9); g.translate(s.x, s.y); g.rotate(s.a);
          g.fillStyle = s.col; g.fillRect(-s.w / 2, -s.w / 4, s.w, s.w / 2); g.restore();
        }
        for (const c of caps) drawCap(g, c);
        drawPaddle(g);
        for (const b of balls) drawBall(g, b);

        if (P === 3 && combo >= 2 && comboT > 0) {
          const pulse = 1 + 0.12 * Math.sin(T * 14);
          g.save(); g.globalAlpha = Math.min(0.85, comboT); g.translate(W / 2, H / 2 + 50); g.scale(pulse, pulse);
          g.fillStyle = colors.amber; g.font = 'bold ' + Math.min(34, 18 + combo * 2) + 'px ' + MONO; g.textAlign = 'center';
          g.fillText('COMBO x' + combo, 0, 0); g.restore(); g.textAlign = 'left';
        }
        if (P === 0 && balls.some(b => b.held)) {
          g.fillStyle = colors.text; g.font = '12px ' + MONO; g.textAlign = 'center';
          g.fillText('SPACE to launch (or wait)', W / 2, PY - 30); g.textAlign = 'left';
        }

        if (reloads > 0 || reloadFlash > 0) {   // spare balls: one icon per hot reload left
          const rx = W - 16, ry = H - 14;
          g.font = '10px ' + MONO; g.textAlign = 'right'; g.fillStyle = colors.green;
          g.globalAlpha = reloadFlash > 0 ? 0.5 + 0.5 * Math.sin(T * 30) : (P === 3 ? 0.75 + 0.25 * Math.sin(T * 4) : 1);
          g.fillText(P === 0 ? 'hotreload=' + reloads : 'RELOAD', rx - 20 * Math.max(1, reloads) - 6, ry + 3);
          for (let i = 0; i < reloads; i++) {
            const cx = rx - i * 20;
            if (P === 0) { g.strokeStyle = colors.green; g.strokeRect(cx - 5.5, ry - 5.5, 11, 11); }
            else { g.beginPath(); g.arc(cx, ry, 6, 0, 6.3); if (P === 1) g.fill(); else { g.stroke(); g.beginPath(); g.arc(cx, ry, 2.5, 0, 6.3); g.fill(); } g.strokeStyle = colors.green; }
          }
          g.globalAlpha = 1; g.textAlign = 'left';
        }
        if (P < 3) {
          g.fillStyle = colors.dim; g.font = '13px ' + MONO;
          g.fillText((P === 0 ? 'bricks broaken ' : P === 1 ? 'bricks ' : 'BRICKS ') + broken + ' / ' + target + (off2 ? (P === 0 ? '  (i+=2)' : '  x2') : ''), 8, H - 8);
        } else {
          g.fillStyle = colors.dim; g.font = '12px ' + MONO;
          g.fillText('wall ' + Math.round(100 * Math.min(1, broken / target)) + '%' + (off2 ? '  x2' : '') + (wideT > 0 ? '  WIDE' : '') + (slowT > 0 ? '  SLOW' : ''), 8, H - 8);
        }
      },

      // Where the player must look: the lowest live ball. While it falls towards the paddles the lit
      // circle leans up to 60px towards the nearest paddle, so the ball stays inside the bright core.
      focus() {
        let lo = null;
        for (const b of balls) if (!lo || b.y > lo.y) lo = b;
        if (!lo) return { x: px + pw / 2, y: PY };
        if (lo.held || lo.vy <= 0) return { x: lo.x, y: lo.y };
        const np = nearPad(lo.x), k = util.clamp((lo.y - 250) / 150, 0, 1);
        const dx = np.x + np.w / 2 - lo.x, dy = PY - lo.y, d = Math.hypot(dx, dy) || 1, m = Math.min(60 * k, d);
        return { x: lo.x + dx / d * m, y: lo.y + dy / d * m };
      },

      // test hook (read by tools/check-breakout.js)
      _t: { get balls() { return balls; }, get caps() { return caps; }, get pads() { return pads(); }, get reloads() { return reloads; }, get px() { return px; }, set px(v) { px = v; }, get pw() { return pw; }, get bricks() { return bricks.length; }, get broken() { return broken; }, get done() { return done; } },
    };
    if (/bo_test/.test(location.search)) window.__bo = inst._t;   // test hook only
    return inst;
  },
});

FV.registerPerk({
  id: 'breakout_merge', game: 'breakout', tag: 'mixed', max: 1,
  name: 'Merge conflict',
  desc: 'You get two paddles that move in opposite directions, each a bit narrower.',
});
FV.registerPerk({
  id: 'breakout_reload', game: 'breakout', tag: 'good', max: 1,
  name: 'Hot reload',
  desc: 'Once per stage, losing your last ball puts it back on the paddle for free.',
});
FV.registerPerk({
  id: 'breakout_offbyone', game: 'breakout', tag: 'mixed', max: 1,
  name: 'Off-by-one',
  desc: 'Every brick counts twice towards the goal, but the paddle is one brick-width narrower.',
});
