/* STACK: the one-button game. A block slides back and forth above a tower, Space drops it, and whatever
 * overhangs the block below is sliced off, so the next block is narrower. Miss the tower completely and
 * you take a hit. The view climbs with the tower.
 *
 * The four builds (ctx.polish):
 *   0 Alpha        Programmer art. Every block is an outlined box labelled BOX_01, BOX_02... with its x and w
 *                  printed on it, floor numbers down the side, a visible hitbox and a log. slice() is not
 *                  implemented yet (TODO), so blocks just sit crooked at full width. A drop only fails if it
 *                  misses the tower entirely, which is why the first floors are very forgiving.
 *   1 Beta         Slicing arrives. Flat loud colours, off-cuts simply vanish, a bobbing block, a "NEW!" sticker.
 *                  New: golden bonus blocks (worth two floors, and they widen the tower).
 *   2 Test         The designed look: bevelled blocks with rivets and floor tags, a crane cable, a ground with
 *                  hatching. New: perfect-drop detection (streaks), falling off-cuts, a light sway in the wind.
 *   3 Pre-release  A city tower: lit windows, a rising skyline with parallax, a moon and stars, a blinking
 *                  antenna and searchlights. Showy extra: perfect streaks play a chime that climbs the scale
 *                  (ctx.note), gild the tower, and every fifth floor fires fireworks over the city.
 *
 * How it reads the shared stats:
 *   playerSpeed  how fast the block slides. Faster is HARDER here (the backfire is intended).
 *   worldSpeed   wind: the tower sways, more the higher it goes (none in Alpha, a breeze in Beta, real from Test).
 *   goal         floors to build: 24 x goal (19 at the default 0.8).
 *   size         the width of the first block (and so of everything above it).
 *   multi        a perfect drop counts as that many floors (Test and Pre-release, where perfects exist).
 *   magnet       near misses snap into alignment (7 px per point). From Test it counts as a perfect drop.
 *   power        a perfect drop grows the block back by 8 px per point (Test and up); +5 points per floor.
 *   luck         golden bonus blocks appear more often (Beta and up; Alpha has none yet).
 *
 * Cards: Scaffolding, Plumb line, Leveraged build (see the end of the file).
 */
FV.registerGame({
  id: 'stack',
  title: 'STACK',
  controls: 'Space to drop the block',
  goal: 'Stack the floors. Drop on the tower; the overhang is sliced off. Miss it completely and you lose a life.',
  changelog: [null, 'slicing, golden bonus blocks', 'perfect drops, falling off-cuts, a sway', 'a city skyline, lit windows, combo chimes, fireworks'],
  noMutators: ['mirror'],   // one button: nothing to mirror, only labels that would read backwards
  chatter: [
    ['Mum: Very tall, dear.', 'Jonas: boxes dont get cut off', 'Ida: why is it called BOX_07',
     'Dad: Is the TODO part of it?', 'Gran: It leans. Is that ok?', 'Jonas: i built a tower to the sky',
     'Ida: can the boxes be a cake', 'Mum: Mind it does not fall', 'Dad: x=212. Very helpful numbers',
     'Jonas: space space space space', 'Gran: Where do the bits go?', 'Ida: BOX_03 is my favourite'],
    ['user4471: why do blocks shrink??', 'xX_n00b_Xx: gold block is OP', 'user9: gold block is a scam',
     'forum: Tetris did this better', 'user221: bright colours hurt', 'user58: too easy. too hard. fix',
     'anon: needs battle royale mode', 'user3: 1 button?? where is jump', 'reddit: tower leaned. refund',
     'user776: when multiplayer', 'forum: fun until floor 6', 'user12: the slicing feels illegal'],
    ['QA-3033: off-cut falls through UI', 'QA-3077: tower sways. intended?', 'QA-3090: PERFECT shown on a miss',
     'QA-3102: 0px block. soft lock?', 'QA-3117: F07 label overlaps F08', 'QA-3130: wind. by design',
     'QA-3151: crane hook has no collision', 'QA-3163: gold block gave 2 floors', 'QA-3170: request: crane op (P3)',
     'QA-3188: off-cuts are not recycled'],
    ['"A skyline that builds itself."', '"Every window is lit." - Brick Wk', '"The chime climbs. So do we."',
     '"Fireworks! In a block game!"', '"The tallest tower in alpha."', '"Perfect drops feel perfect."',
     '"Day-one purchase. Day-zero."', '"Final Version any day now."', '"Cranes have never looked so."',
     '"Ship it." - every preview'],
  ],

  create(ctx) {
    const { util, stats } = ctx;
    const C = ctx.colors, P = ctx.polish, W = ctx.W, H = ctx.H;
    const FONT = 'ui-monospace, Menlo, Consolas, monospace';
    const BH = 24, GAP = 76, BASEY = H - 30;
    const magnet = stats.magnet || 0, power = stats.power || 0, luck = stats.luck || 0;
    const scaffold = ctx.has('stack_scaffold') > 0, plumb = ctx.has('stack_plumb') > 0, lever = ctx.has('stack_leverage') > 0;

    const base = util.clamp(200 * stats.size * (lever ? 0.7 : 1), 56, 400);
    const MINW = Math.max(20, base * 0.12);                 // a block is never thinner than this: no soft locks
    const target = Math.max(4, Math.round(24 * stats.goal));
    const sliceKeep = scaffold ? 0.5 : 1;                   // share of an overhang that gets cut
    const tol = (P >= 2 ? 4 : 0) + 7 * magnet + (plumb ? 6 : 0);
    const windAmp = P === 0 ? 0 : util.clamp([0, 3, 6, 8][P] * stats.worldSpeed * (0.8 + 0.2 * ctx.difficulty), 0, 20);
    const goldChance = P >= 1 ? util.clamp(0.07 + 0.09 * luck, 0, 0.4) : 0;
    const speedBase = 300 * stats.playerSpeed * (1 + (ctx.difficulty - 1) * 0.3);
    const SCALE = [0, 2, 4, 5, 7, 9, 11, 12];

    const blocks = [], debris = [], log = [], fw = [], rings = [];
    let slider, count = 0, cam = 0, time = 0, done = false, lock = 0.25;
    let streak = 0, bestStreak = 0, lastSide = 1, lastGold = false, msg = '', msgT = 0, serial = 0;

    const pad2 = n => (n < 10 ? '0' : '') + n;
    const say = s => { if (P === 0) { log.push(s); if (log.length > 3) log.shift(); } };
    const sway = i => windAmp * Math.sin(time * 1.1) * Math.min(1, (i + 1) / 14);
    const disp = b => b.x + sway(b.i);
    const rnd = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
    const nB = () => blocks.length;
    const topScreenY = () => BASEY - nB() * BH + cam;
    const sliderY = () => topScreenY() - BH - GAP;
    const camTarget = () => Math.max(0, nB() * BH - 170);
    const floorY = i => BASEY - (i + 1) * BH + cam;

    blocks.push({ x: (W - base) / 2, w: base, i: 0, fall: 0, gold: false });

    function newSlider() {
      const top = blocks[nB() - 1];
      const gold = goldChance > 0 && !lastGold && nB() >= 2 && Math.random() < goldChance;
      lastGold = gold;
      lastSide = -lastSide;
      const w = top.w;
      slider = { w, gold, x: lastSide > 0 ? 8 : W - 8 - w, dir: lastSide > 0 ? 1 : -1 };
      if (gold) { ctx.sfx('bonus'); ctx.fx.text(W / 2, sliderY() - 14, P === 1 ? 'NEW! BONUS' : 'bonus block', C.amber); }
    }
    const speed = () => speedBase * Math.min(1, 0.6 + 0.1 * nB()) * (1 + 0.012 * Math.min(nB(), 25));

    function piece(x, wy, w, c) {
      if (P < 2 || w < 1) return;
      debris.push({ x, wy, w, c, vx: util.rand(-40, 40), vy: -60, rot: 0, vr: util.rand(-2, 2) });
    }

    function miss() {
      const w = slider.w, bx = slider.x;
      say('ERR: BOX_' + pad2(nB() + 1) + ' fell out of world (no collider)');
      piece(bx, BASEY - (nB() + 1) * BH, w, nB());
      streak = 0;
      ctx.fx.burst(bx + w / 2, sliderY() + BH, C.red, 12);
      ctx.fx.shake(6);
      ctx.sfx('break');
      if (ctx.hurt()) {
        // The tower is patched up: the top floor is rebuilt wider so the next block is never hopeless.
        const top = blocks[nB() - 1];
        const nw = Math.min(base, Math.max(top.w, base * 0.6));
        const cx = disp(top) + top.w / 2;
        top.w = nw; top.x = util.clamp(cx - nw / 2, 4, W - 4 - nw) - sway(top.i);
        lock = 0.7;
        say('patch: top floor rebuilt, w=' + Math.round(nw));
        if (P >= 1) msg = P === 1 ? 'MISS' : 'MISS: top floor rebuilt'; msgT = 1.2;
        newSlider();
      } else done = true;
    }

    function drop() {
      const top = blocks[nB() - 1];
      const tx = disp(top), tw = top.w;
      let bx = slider.x, w = slider.w;
      const ov = Math.min(bx + w, tx + tw) - Math.max(bx, tx);
      if (ov <= 0) return miss();
      const n = nB();                          // index of the block being placed
      const wy = BASEY - (n + 1) * BH;
      let perfect = false, sliced = 0;
      if (P === 0) {
        say('drop BOX_' + pad2(n + 1) + ' dx=' + Math.round(bx - tx) + ' slice(): TODO');
      } else {
        if (Math.abs(bx - tx) <= tol && tol > 0) { bx = tx; perfect = P >= 2; if (P === 1) say('snap'); }
        else {
          const r = bx + w, tr = tx + tw;
          let nl = bx < tx ? bx + (tx - bx) * sliceKeep : bx;
          let nr = r > tr ? r - (r - tr) * sliceKeep : r;
          if (bx < tx) piece(bx, wy, nl - bx, n);
          if (r > tr) piece(nr, wy, r - nr, n);
          if (nr - nl < MINW) { const c = (nl + nr) / 2; nl = c - MINW / 2; nr = c + MINW / 2; }
          sliced = w - (nr - nl);
          bx = nl; w = nr - nl;
        }
      }
      let gain = 1;
      if (perfect) {
        streak++; bestStreak = Math.max(bestStreak, streak);
        gain = Math.max(1, Math.round(stats.multi));
        const g = Math.min(8 * power, base - w);
        if (g > 0) { bx -= g / 2; w += g; }
      } else if (P >= 1) streak = 0;
      if (slider.gold) { gain += 1; const g = Math.min(base * 0.25, base - w); if (g > 0) { bx -= g / 2; w += g; } }
      bx = util.clamp(bx, 2, W - 2 - w);
      if (lever) gain *= 2;
      blocks.push({ x: bx - sway(n), w, i: n, fall: P >= 1 ? GAP : 0, gold: slider.gold });
      count = Math.min(target, count + gain);

      // feedback
      const cx = bx + w / 2, sy = floorY(n);
      let pts = 10 + 5 * power;
      if (slider.gold) pts += 30;
      if (perfect) pts += 15 * Math.min(streak, 5);
      ctx.addScore(pts);
      if (perfect) {
        ctx.sfx('bonus');
        ctx.fx.text(cx, sy - 8, streak > 1 ? 'PERFECT x' + streak : 'PERFECT', C.amber);
        ctx.fx.burst(cx, sy + BH / 2, C.amber, 10);
        if (P >= 2) rings.push({ x: cx, y: wy, w, t: 0 });
        if (P >= 3) ctx.note(392 * Math.pow(2, SCALE[Math.min(streak - 1, 7)] / 12), 0.16);
      } else if (sliced > 10 && P >= 1) {
        ctx.sfx('break'); ctx.fx.shake(2);
        ctx.fx.text(cx, sy - 8, P === 1 ? 'SLICED' : '-' + Math.round(sliced), C.dim);
      } else ctx.sfx('bounce');
      if (slider.gold) ctx.fx.burst(cx, sy + BH / 2, C.amber, 14);
      if (P >= 3 && (n % 5 === 0 || count >= target)) {
        for (let k = 0; k < 3; k++) fw.push({ t: 0.1 + k * 0.28, x: util.clamp(cx + util.rand(-170, 170), 40, W - 40), y: util.rand(70, 200), c: [C.amber, C.red, C.blue, C.green][k % 4] });
      }
      ctx.setProgress(count / target);
      if (count >= target) { done = true; ctx.win(); return; }
      newSlider();
      lock = 0.08;
    }

    newSlider();
    say('init ok. target=' + target + ' wind: TODO');

    // ------------------------------------------------------------ drawing
    const PAL = () => [C.red, C.amber, C.blue, C.green, C.purple];
    function dashed(g, a) { g.setLineDash(a); }

    function drawBlockAt(g, x, y, w, i, o) {   // o: { gold, live, wobble }
      if (P === 1) {
        g.fillStyle = o.gold ? C.amber : PAL()[i % 5];
        g.fillRect(x, y, w, BH);
        g.fillStyle = C.bg; g.fillRect(x, y + BH - 3, w, 3);
        if (o.gold) {
          g.save(); g.translate(x + w - 6, y - 2); g.rotate(-0.25);
          g.fillStyle = C.red; g.fillRect(-18, -8, 36, 13);
          g.fillStyle = C.text; g.font = 'bold 9px ' + FONT; g.textAlign = 'center'; g.fillText('NEW!', 0, 2);
          g.restore(); g.textAlign = 'left';
        }
        return;
      }
      if (P === 2) {
        const col = o.gold ? C.amber : [C.blue, C.green, C.purple, C.amber, C.red][i % 5];
        g.fillStyle = col; g.fillRect(x, y, w, BH);
        g.fillStyle = C.text; g.globalAlpha = 0.28; g.fillRect(x, y, w, 4);
        g.globalAlpha = 0.35; g.fillStyle = C.bg; g.fillRect(x, y + BH - 5, w, 5);
        g.globalAlpha = 0.6; g.strokeStyle = C.bg; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, BH - 1);
        g.globalAlpha = 0.85; g.fillStyle = C.dim;
        for (const rx of [x + 4, x + w - 5]) { g.beginPath(); g.arc(rx, y + BH / 2, 1.5, 0, 6.3); g.fill(); }
        g.globalAlpha = 0.6; g.fillStyle = C.text; g.font = '9px ' + FONT;
        if (w > 60) g.fillText('F' + pad2(i), x + 10, y + 15);
        g.globalAlpha = 1;
        return;
      }
      // Pre-release: a lit office floor
      const gilded = streak >= 2 && !o.live;
      g.fillStyle = [C.blue, C.purple][Math.floor(i / 4) % 2];
      g.fillRect(x, y, w, BH);
      g.fillStyle = C.bg; g.globalAlpha = o.gold ? 0.05 : 0.38; g.fillRect(x, y, w, BH);
      if (o.gold || gilded) { g.fillStyle = C.amber; g.globalAlpha = 0.3; g.fillRect(x, y, w, BH); }
      g.globalAlpha = 0.5; g.fillStyle = C.text; g.fillRect(x, y, w, 2);
      g.globalAlpha = 1;
      for (let wx = x + 5, col = 0; wx + 6 <= x + w - 3; wx += 11, col++) {
        const lit = o.live ? true : rnd(i, col) > 0.36;
        if (lit) {
          g.fillStyle = (col + i) % 4 === 0 ? C.text : C.amber;
          g.globalAlpha = o.live ? 0.9 : 0.7 + 0.3 * Math.sin(time * 2 + i * 1.7 + col);
        } else { g.fillStyle = C.bg; g.globalAlpha = 0.55; }
        g.fillRect(wx, y + 8, 6, 8);
      }
      g.globalAlpha = 1;
      g.strokeStyle = o.gold || gilded ? C.amber : C.bg; g.lineWidth = 1; g.globalAlpha = 0.7;
      g.strokeRect(x + 0.5, y + 0.5, w - 1, BH - 1); g.globalAlpha = 1;
    }

    function drawAlphaBlock(g, x, y, w, i, live) {
      g.lineWidth = 1; g.strokeStyle = live ? C.amber : C.green;
      g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, BH - 1);
      g.font = '9px ' + FONT; g.textAlign = 'left';
      g.fillStyle = C.text; g.fillText('BOX_' + pad2(i + 1) + (live ? '  <- you' : ''), x + 3, y + 10);
      g.fillStyle = C.dim; g.fillText('x=' + Math.round(x) + ' w=' + Math.round(w), x + 3, y + 20);
    }

    function skyline(g, par, seed, alpha, hmul) {
      const bw = 56, bl = H - 24 + cam * par;
      g.globalAlpha = alpha;
      for (let k = -1; k * bw < W + bw; k++) {
        const h = (50 + rnd(k, seed) * 130) * hmul, x = k * bw;
        if (bl - h > H) continue;
        g.fillStyle = C.panel; g.fillRect(x, bl - h, bw - 5, h + 200);
        g.fillStyle = C.line; g.fillRect(x, bl - h, bw - 5, 2);
        g.fillStyle = C.amber;
        for (let wy = bl - h + 10; wy < H && wy < bl - 6; wy += 16) for (let wx = x + 6; wx < x + bw - 12; wx += 12) {
          if (rnd(k * 31 + wx, wy + seed) > 0.8) { g.globalAlpha = alpha * 0.8; g.fillRect(wx, wy, 4, 5); }
        }
        g.globalAlpha = alpha;
      }
      g.globalAlpha = 1;
    }

    function drawBackground(g) {
      if (P === 0) {
        g.strokeStyle = C.line; g.lineWidth = 1; g.globalAlpha = 0.6; g.beginPath();
        for (let x = 40; x < W; x += 40) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
        const off = ((cam % BH) + BH) % BH;
        for (let y = BASEY + off - BH * Math.ceil(BASEY / BH); y < H; y += BH) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
        g.stroke(); g.globalAlpha = 1;
        g.font = '9px ' + FONT; g.fillStyle = C.dim; g.textAlign = 'right';
        for (let i = 0; i < nB() + 6; i += 2) { const y = floorY(i); if (y > 10 && y < H) g.fillText('floor ' + i, W - 4, y + 10); }
        g.textAlign = 'left';
        for (let x = 80; x < W; x += 80) g.fillText(String(x), x + 2, 30 + 0);
        return;
      }
      if (P === 1) return;
      if (P === 2) {
        g.strokeStyle = C.line; g.globalAlpha = 0.5; g.lineWidth = 1; g.beginPath();
        for (let k = 0; k < 8; k++) { const y = ((k * 70 + cam * 0.2) % (H + 40)); g.moveTo(0, y); g.lineTo(W, y); }
        g.stroke(); g.globalAlpha = 1;
        return;
      }
      // Pre-release: sky, stars, moon, two skyline layers that grow with the tower
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, C.bg); gr.addColorStop(1, C.purple);
      g.globalAlpha = 0.4; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      const starA = util.clamp(0.35 + cam / 400, 0, 1);
      g.fillStyle = C.text;
      for (let k = 0; k < 40; k++) {
        const sx = rnd(k, 1) * W, sy = (rnd(k, 2) * H * 1.2 + cam * 0.08) % H;
        g.globalAlpha = starA * (0.35 + 0.35 * Math.sin(time * 2 + k));
        g.fillRect(sx, sy, 2, 2);
      }
      g.globalAlpha = 0.9; g.beginPath(); g.arc(520, 90 + cam * 0.1, 26, 0, 6.3); g.fill();
      g.globalAlpha = 0.35; g.fillStyle = C.bg; g.beginPath(); g.arc(528, 84 + cam * 0.1, 22, 0, 6.3); g.fill(); g.globalAlpha = 1;
      const grow = 1 + 0.03 * Math.min(nB(), 25);
      skyline(g, 0.2, 7, 0.5, grow);
      skyline(g, 0.45, 3, 0.85, grow * 0.8);
    }

    function drawGround(g) {
      const y = BASEY + cam;
      if (y > H) return;
      if (P === 0) {
        g.strokeStyle = C.debug; dashed(g, [6, 4]); g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); dashed(g, []);
        g.fillStyle = C.debug; g.font = '9px ' + FONT; g.fillText('ground_collider  y=' + Math.round(BASEY), 6, y + 12);
        return;
      }
      if (P === 1) { g.fillStyle = C.blue; g.fillRect(0, y, W, H); return; }
      g.fillStyle = C.panel; g.fillRect(0, y, W, H);
      g.fillStyle = C.dim; g.fillRect(0, y, W, 3);
      g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath();
      for (let x = -30; x < W; x += 14) { g.moveTo(x, y + 30); g.lineTo(x + 30, y + 3); }
      g.stroke();
      if (P === 3) {
        g.fillStyle = C.amber;
        for (let x = 30; x < W; x += 90) { g.globalAlpha = 0.55; g.beginPath(); g.arc(x, y + 14, 14, 0, 6.3); g.fill(); g.globalAlpha = 1; g.fillRect(x - 1, y + 10, 2, 5); }
      }
    }

    function drawTower(g) {
      for (const b of blocks) {
        const y = floorY(b.i) - b.fall, x = disp(b);
        if (y > H + 4 || y < -BH * 2) continue;
        if (P === 0) drawAlphaBlock(g, x, y, b.w, b.i, false);
        else drawBlockAt(g, x, y, b.w, b.i, { gold: b.gold });
      }
      const top = blocks[nB() - 1], ty = floorY(top.i) - top.fall, tx = disp(top);
      if (P === 0) {
        g.strokeStyle = C.debug; dashed(g, [3, 3]); g.strokeRect(tx - 2.5, ty - 2.5, top.w + 5, BH + 5); dashed(g, []);
      }
      if (P === 3) {   // antenna with a blinking light, and two searchlights
        const ax = tx + top.w / 2;
        g.strokeStyle = C.dim; g.lineWidth = 2; g.beginPath(); g.moveTo(ax, ty); g.lineTo(ax, ty - 16); g.stroke();
        if (time % 1 < 0.5) { g.fillStyle = C.red; g.beginPath(); g.arc(ax, ty - 18, 3, 0, 6.3); g.fill(); }
        if (nB() >= 6) {
          g.fillStyle = C.text; g.globalAlpha = 0.07;
          for (const s of [-1, 1]) {
            const a = -Math.PI / 2 + s * (0.5 + 0.35 * Math.sin(time * 0.8 + s));
            g.beginPath(); g.moveTo(ax, ty - 4);
            g.lineTo(ax + Math.cos(a - 0.07) * 420, ty - 4 + Math.sin(a - 0.07) * 420);
            g.lineTo(ax + Math.cos(a + 0.07) * 420, ty - 4 + Math.sin(a + 0.07) * 420); g.fill();
          }
          g.globalAlpha = 1;
        }
      }
      for (const d of debris) {
        const y = d.wy + cam;
        if (y > H + 40) continue;
        g.save(); g.translate(d.x + d.w / 2, y + BH / 2); g.rotate(d.rot);
        drawBlockAt(g, -d.w / 2, -BH / 2, d.w, d.c, { gold: false, live: true });
        g.restore();
      }
      for (const r of rings) {
        g.strokeStyle = C.amber; g.globalAlpha = Math.max(0, 1 - r.t / 0.5); g.lineWidth = 2;
        const e = r.t * 60;
        g.strokeRect(r.x - r.w / 2 - e / 2, r.y + cam - e / 2, r.w + e, BH + e);
        g.globalAlpha = 1;
      }
    }

    function drawSlider(g) {
      let x = slider.x, y = sliderY();
      if (P === 1) y += Math.floor(time * 4) % 2 ? 2 : 0;       // the one animation Beta has: a bob
      if (P >= 3) y += Math.sin(time * 5) * 1.5;                 // swings on the crane
      const top = blocks[nB() - 1], tx = disp(top);
      if (plumb) {   // the tower's edges, carried up to the block
        g.strokeStyle = C.green; g.lineWidth = 1; g.globalAlpha = 0.7; dashed(g, [4, 4]);
        g.beginPath();
        for (const px of [tx, tx + top.w]) { g.moveTo(px + 0.5, 0); g.lineTo(px + 0.5, topScreenY()); }
        g.stroke(); dashed(g, []); g.globalAlpha = 1;
      }
      if (P >= 2) {   // crane cable and hook
        g.strokeStyle = C.dim; g.lineWidth = 1.5; g.beginPath();
        g.moveTo(x + 6, y); g.lineTo(x + slider.w / 2, y - 20); g.lineTo(x + slider.w - 6, y);
        g.moveTo(x + slider.w / 2, y - 20); g.lineTo(x + slider.w / 2, 0); g.stroke();
        g.fillStyle = C.dim; g.fillRect(x + slider.w / 2 - 3, y - 22, 6, 4);
      }
      if (lock > 0.1 && P >= 1) g.globalAlpha = 0.55;
      if (P === 0) drawAlphaBlock(g, x, y, slider.w, nB(), true);
      else drawBlockAt(g, x, y, slider.w, nB(), { gold: slider.gold, live: true });
      g.globalAlpha = 1;
      if (slider.gold && P >= 2) {
        g.fillStyle = C.text; g.font = 'bold 10px ' + FONT; g.textAlign = 'center';
        g.fillText('BONUS +1', x + slider.w / 2, y - 26 - (P >= 2 ? 4 : 0)); g.textAlign = 'left';
      }
    }

    function drawStatus(g) {
      g.textAlign = 'left';
      if (P === 0) {
        g.fillStyle = C.text; g.font = '12px ' + FONT;
        g.fillText('floors: ' + count + '/' + target + '   // TODO: slice()', 8, 34);
        g.font = '10px ' + FONT; g.fillStyle = C.dim;
        log.forEach((l, i) => g.fillText('> ' + l, 8, 48 + i * 12));
      } else if (P === 1) {
        g.fillStyle = C.amber; g.font = 'bold 14px ' + FONT;
        g.fillText('FLOORS ' + count + '/' + target, 8, 34);
        if (msgT > 0) { g.fillStyle = C.red; g.fillText(msg, 8, 52); }
      } else {
        g.font = 'bold 13px ' + FONT; g.fillStyle = C.text;
        g.fillText('FLOOR ' + count + '/' + target, 10, 34);
        g.font = '11px ' + FONT; g.fillStyle = C.dim;
        let s = streak > 1 ? 'streak x' + streak : '';
        if (s) { g.fillStyle = C.amber; g.fillText(s, 10, 49); }
        if (msgT > 0) { g.fillStyle = C.red; g.fillText(msg, 10, 49 + (s ? 14 : 0)); }
      }
    }

    // ------------------------------------------------------------ instance
    const instance = {
      update(dt) {
        if (done) return;
        time += dt;
        if (lock > 0) lock -= dt;
        if (msgT > 0) msgT -= dt;
        // follow the tower up
        const ct = camTarget();
        cam = P === 0 ? ct : cam + (ct - cam) * Math.min(1, dt * 7);
        for (const b of blocks) if (b.fall > 0) b.fall = Math.max(0, b.fall - (b.fall * 14 + 160) * dt);
        for (let i = debris.length - 1; i >= 0; i--) {
          const d = debris[i];
          d.vy += 900 * dt; d.wy += d.vy * dt; d.x += d.vx * dt; d.rot += d.vr * dt;
          if (d.wy + cam > H + 60) debris.splice(i, 1);
        }
        for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t > 0.5) rings.splice(i, 1); }
        for (let i = fw.length - 1; i >= 0; i--) {
          fw[i].t -= dt;
          if (fw[i].t <= 0) { const f = fw.splice(i, 1)[0]; ctx.fx.burst(f.x, f.y, f.c, 22); ctx.sfx('shoot'); }
        }
        // the sliding block
        slider.x += slider.dir * speed() * dt;
        const hi = W - 8 - slider.w;
        if (slider.x >= hi) { slider.x = hi; slider.dir = -1; }
        else if (slider.x <= 8) { slider.x = 8; slider.dir = 1; }
        if (ctx.input.pressed('action') && lock <= 0) drop();
      },

      draw(g) {
        g.textBaseline = 'alphabetic'; g.textAlign = 'left';
        drawBackground(g);
        drawGround(g);
        drawTower(g);
        if (!done) drawSlider(g);
        drawStatus(g);
      },

      focus() {
        const top = blocks[nB() - 1];
        return { x: (slider.x + slider.w / 2 + disp(top) + top.w / 2) / 2, y: (sliderY() + topScreenY()) / 2 };
      },
    };

    // Read-only peek for tools/check-stack.js (a scripted player). Harmless in play.
    if (FV.debug) FV.debug.stack = () => ({
      sx: slider.x, sw: slider.w, dir: slider.dir, tx: disp(blocks[nB() - 1]), tw: blocks[nB() - 1].w,
      n: nB(), count, target, lock, speed: speed(), base, streak, bestStreak, gold: slider.gold, windAmp, done, tol,
      topW: blocks[nB() - 1].w, minw: MINW,
    });
    return instance;
  },
});

FV.registerPerk({
  id: 'stack_scaffold', game: 'stack', tag: 'good', max: 1,
  name: 'Scaffolding',
  desc: 'Overhangs are only half sliced off, so the tower stays wider.',
});

FV.registerPerk({
  id: 'stack_plumb', game: 'stack', tag: 'good', max: 1,
  name: 'Plumb line',
  desc: 'Shows the tower\'s edges above it, and perfect drops are easier to hit.',
});

FV.registerPerk({
  id: 'stack_leverage', game: 'stack', tag: 'mixed', max: 1,
  name: 'Leveraged build',
  desc: 'Every floor counts double, but every block is 30% narrower.',
});
