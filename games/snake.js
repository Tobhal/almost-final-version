/* SNAKE: the game the run pretends to be, and the reference implementation of the game contract.
 *
 * The four builds (ctx.polish):
 *   0 Alpha        Programmer art. Outlined boxes with segment indices, a labelled grid, apples that are
 *                  missing-texture squares called "apple.png", "apple_v2.png", "apple_FINAL.png"...,
 *                  a debug log, and die() is "not implemented". Core mechanic only. No bonus apples.
 *   1 Beta         Flat loud squares, a crude two-pixel-eyed head, two-frame bobbing apples, visible walls.
 *                  New: golden bonus apples (worth two apples), still wearing their "NEW!" sticker.
 *   2 Test         The designed look: rounded segments, a real head with eyes that blink, apples with
 *                  leaves, a countdown ring on golden apples. New: roaming bugs, tagged with QA ticket ids.
 *   3 Pre-release  Smooth (interpolated) movement, a tapered body, a flicking tongue, eyes that follow the
 *                  nearest apple, a swallowed-apple bulge, sparkle trail, pulsing apples, animated floor.
 *                  Showy extra: combo scoring (eat again quickly for x2, x3...) with a timer ring and gilding.
 *
 * How it reads the shared stats:
 *   playerSpeed  the snake moves faster (quicker to finish, easier to crash)
 *   worldSpeed   bugs crawl faster or slower, and golden apples rot faster or slower
 *   goal         apples needed to clear the stage (9 x goal, so 7 at the default 0.8)
 *   size         >= 1.25: the head also eats apples in the 8 cells around it; <= 0.8: grows 1 per apple
 *                instead of 2. The body is drawn thicker or thinner to match.
 *   multi        apples on the board at once
 *   magnet       apples (golden ones too) step towards the head every few ticks
 *   power        "bites" per stage: running into your own body chops the tail off there, and running into a
 *                bug squashes it, instead of costing a life (walls still hurt). Also +5 points per apple.
 *   luck         golden apples (from Beta on) appear sooner and more often, and can pop up right after
 *                an ordinary apple is eaten. In Alpha bonus apples do not exist yet, so luck does nothing.
 *
 * Its own cards (ctx.has):
 *   snake_tailrec  "Tail recursion": biting your own tail cuts it off at that point and scores the cut segments
 *                  (5 each) instead of costing a life. It is free: it never uses up a power "bite", so bites
 *                  stay for bugs (and for the tail, once there is no tail card). Bites still work as before.
 *   snake_wrap     "Wrap-around bug": the walls wrap round to the far side, but apples only appear in the two
 *                  cells nearest the edge. (Bugs still bounce at the edges.) Power bites have no wall to eat.
 *   snake_leak     "Unbounded buffer": the snake grows by one segment every 3 s whether it eats or not, and
 *                  every apple counts double (progress and points). Clears fast, but a long snake is a danger.
 */
FV.registerPerk({
  id: 'snake_tailrec', game: 'snake', tag: 'good', max: 1,
  name: 'Tail recursion',
  desc: 'Biting your own tail cuts it off there and scores it instead of costing a life.',
});
FV.registerPerk({
  id: 'snake_wrap', game: 'snake', tag: 'mixed', max: 1,
  name: 'Wrap-around bug',
  desc: 'Walls wrap to the other side, but apples only appear near the edges.',
});
FV.registerPerk({
  id: 'snake_leak', game: 'snake', tag: 'mixed', max: 1,
  name: 'Unbounded buffer',
  desc: 'You grow every few seconds on your own, and every apple counts double.',
});

FV.registerGame({
  id: 'snake',
  title: 'SNAKE',
  controls: 'Arrows / WASD to steer',
  goal: 'Eat the apples. Do not hit the walls, yourself or anything purple.',
  changelog: [null, 'golden bonus apples', 'a real head, roaming bugs', 'smooth moves, combo scoring'],
  chatter: [
    ['Mum: Lovely snake, dear.', 'Jonas: the apple says apple.png', 'Ida: is the snake the boxes?',
     'Dad: Which one am I?', 'Gran: Too fast. Can it be a cat?', 'Jonas: it said ERR when I died lol',
     'Ida: I named the snake Kevin', 'Mum: I sent it to Aunt Rita x', 'Dad: The numbers are very helpful.',
     'Jonas: snek has no face', 'Gran: Where is the pause button?', 'Jonas: apple_FINAL is not final'],
    ['user4471: only 2 colours??', 'xX_n00b_Xx: gold apple is OP', 'user9: gold apple is useless',
     'forum: Nokia did this in 1998', 'user221: apple looks like a tomato', 'user58: the NEW! sticker is stuck',
     'anon: needs battle royale mode', 'user3: 2/10 snake too long', 'user3: update: 9/10 got good',
     'forum: is the snake ok? its eyes', 'user776: when multiplayer', 'reddit: snake has no tongue. why'],
    ['QA-2041: snake bit itself. ok?', 'QA-2088: bugs are labelled as bugs', 'QA-2090: label on bug. wontfix',
     'QA-2102: eyes faced backwards. fix', 'QA-2117: gold apple rots. intended', 'QA-2130: wall is hard. by design',
     'QA-2151: apple spawned in snake', 'QA-2163: bug walks through body', 'QA-2170: request: tongue (P3)',
     'QA-2188: blinking too cute. P4'],
    ['"It glides." - Snek Monthly', '"The tongue alone is a 10."', '"Combos! In Snake!" - GamePlz',
     '"Smoothest snake since 1976."', '"Its eyes follow the apples."', '"Apples have never pulsed so."',
     '"Day-one purchase. Day-zero."', '"Final Version any day now."', '"Game of the year. Every year."',
     '"Ship it." - every preview'],
  ],

  create(ctx) {
    const { util, stats } = ctx;
    const C = ctx.colors, P = ctx.polish, W = ctx.W, H = ctx.H;
    const CELL = 20, COLS = W / CELL, ROWS = H / CELL;
    const DIRS = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } };
    const FONT = 'ui-monospace, Menlo, Consolas, monospace';
    const power = stats.power || 0, luck = stats.luck || 0;
    const tailrec = ctx.has('snake_tailrec') > 0, wrap = ctx.has('snake_wrap') > 0, leak = ctx.has('snake_leak') > 0;
    const LEAK_EVERY = 3;
    const cardTag = [tailrec ? 'tail_recursion' : '', wrap ? 'wrap_bug' : '', leak ? 'heap_leak x2' : ''].filter(Boolean).join(' ');
    const counters = { chops: 0, wraps: 0, leaks: 0 };

    const tick = 0.12 / stats.playerSpeed / (1 + (ctx.difficulty - 1) * 0.15);
    const target = Math.max(2, Math.round(9 * stats.goal));
    const eatRadius = stats.size >= 1.25 ? 1 : 0;
    const growBy = stats.size <= 0.8 ? 1 : 2;
    const magnetEvery = stats.magnet > 0 ? Math.max(2, 8 - 2 * stats.magnet) : 0;
    const thick = util.clamp(CELL * 0.72 * (0.8 + 0.2 * stats.size), 9, 19);   // body thickness in px
    // Features by build.
    const hasBonus = P >= 1, hasBugs = P >= 2, hasCombo = P >= 3, smooth = P >= 3;
    const bugCount = hasBugs ? Math.max(1, Math.round((ctx.difficulty - 1) * 3)) : 0;
    const bugTick = 0.34 / stats.worldSpeed;
    const goldLife = util.clamp(6.5 / stats.worldSpeed, 3.5, 12);
    const bonusGap = () => util.rand(6, 10) / (1 + 0.45 * luck);
    const COMBO_WINDOW = 3.2;
    const APPLE_NAMES = ['apple.png', 'apple_v2.png', 'apple_FINAL.png', 'apple_FINAL_final.png', 'apple_FINAL3_USE_THIS.png'];

    let snake, prev, dir, queue, grow;
    let eaten = 0, acc = 0, bugAcc = 0, ticks = 0, time = 0, done = false;
    let leakAcc = 0, bites = power, bonusIn = bonusGap() * 0.6, combo = 0, comboLeft = 0, best = 0;
    let deathMsg = 0, appleSerial = 0;
    const apples = [], bugs = [], bulges = [], trail = [], log = [];

    const say = msg => { if (P === 0) { log.push(msg); if (log.length > 4) log.shift(); } };
    const px = c => c * CELL + CELL / 2;

    function resetSnake() {
      const cx = Math.floor(COLS / 2), cy = Math.floor(ROWS / 2);
      snake = [{ x: cx, y: cy }, { x: cx - 1, y: cy }, { x: cx - 2, y: cy }];
      prev = snake.map(s => ({ x: s.x, y: s.y }));
      dir = DIRS.right; queue = []; grow = 0; bulges.length = 0;
    }
    const onSnake = (x, y) => snake.some(s => s.x === x && s.y === y);
    const onApple = (x, y) => apples.some(a => a.x === x && a.y === y);
    const onBug = (x, y) => bugs.some(b => b.x === x && b.y === y);
    const inside = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;

    function freeCell() {
      for (let i = 0; i < 300; i++) {
        let x = util.randInt(1, COLS - 2), y = util.randInt(1, ROWS - 2);
        if (wrap) {   // apples hug the edge: the outer two cells, never the watermark row
          x = util.randInt(0, COLS - 1); y = util.randInt(1, ROWS - 1);
          if (x > 1 && x < COLS - 2 && y > 1 && y < ROWS - 2) continue;
        }
        if (!onSnake(x, y) && !onApple(x, y) && !onBug(x, y)) return { x, y };
      }
      return null;
    }
    function spawnApple(gold) {
      const c = freeCell();
      if (!c) return;
      const a = { x: c.x, y: c.y, gold: !!gold, born: time, life: gold ? goldLife : 0,
        name: APPLE_NAMES[appleSerial++ % APPLE_NAMES.length] };
      apples.push(a);
      if (gold) { ctx.sfx('bonus'); ctx.fx.text(px(c.x), px(c.y) - 12, P === 1 ? 'NEW!' : 'golden!', C.amber); }
      say('spawn ' + a.name + ' @ ' + c.x + ',' + c.y);
    }
    const goldCount = () => apples.filter(a => a.gold).length;

    // Keep bugs off the snake's row and column so a stage (or a respawn) never opens with a collision.
    function placeBug(b) {
      const cx = COLS / 2, cy = ROWS / 2;
      let x, y, n = 0;
      do { x = util.randInt(0, COLS - 1); y = util.randInt(1, ROWS - 1); n++; }
      while (n < 200 && (Math.abs(y - cy) < 3 || Math.abs(x - cx) < 3 || onApple(x, y)));
      b.x = x; b.y = y; b.px = x; b.py = y;
    }

    function die(why) {
      ctx.fx.burst(px(snake[0].x), px(snake[0].y), C.red, 18);
      ctx.fx.shake(8);
      say('die(' + why + ')');
      if (ctx.hurt()) {
        resetSnake();
        combo = 0; comboLeft = 0;
        for (const b of bugs) if (Math.abs(b.y - ROWS / 2) < 3 || Math.abs(b.x - COLS / 2) < 3) placeBug(b);
        if (P === 0) { deathMsg = 2.2; say('ERR: game over screen TODO'); }
      } else done = true;
    }

    function bite(what, x, y) {
      bites--;
      ctx.sfx('break'); ctx.fx.shake(4);
      ctx.fx.burst(px(x), px(y), what === 'bug' ? C.purple : C.green, 12);
      ctx.fx.text(px(x), px(y) - 10, what === 'bug' ? 'SQUASH' : 'CHOMP', C.amber);
      ctx.addScore(what === 'bug' ? 20 : 5);
      say('bite(' + what + ') bites=' + bites);
    }

    function eat(a, i) {
      apples.splice(i, 1);
      const worth = a.gold ? 2 : 1, dbl = leak ? 2 : 1;
      eaten = Math.min(target, eaten + worth * dbl); grow += growBy * worth;
      bulges.push({ at: ticks });
      let pts = (a.gold ? 30 : 10 + 5 * power) * dbl;
      let label = '+' + pts;
      if (hasCombo) {
        combo = comboLeft > 0 ? combo + 1 : 1;
        comboLeft = COMBO_WINDOW;
        best = Math.max(best, combo);
        if (combo > 1) { pts *= combo; label = 'COMBO x' + combo + '  +' + pts; }
      }
      ctx.addScore(pts);
      ctx.sfx(a.gold || combo >= 3 ? 'bonus' : 'pickup');
      ctx.fx.burst(px(a.x), px(a.y), a.gold ? C.amber : C.red, a.gold ? 16 : 9);
      ctx.fx.text(px(a.x), px(a.y) - 12, label, a.gold || combo > 1 ? C.amber : C.text);
      if (a.gold) ctx.fx.shake(3);
      say('eat ' + a.name + ' ok. grow+=' + growBy * worth);
      ctx.setProgress(eaten / target);
      if (eaten >= target) { done = true; ctx.win(); return true; }
      if (!a.gold) {
        spawnApple(false);
        if (hasBonus && luck > 0 && !goldCount() && Math.random() < 0.12 * luck) spawnApple(true);
      }
      return false;
    }

    function step() {
      ticks++;
      while (queue.length) {
        const d = queue.shift();
        if (d.x !== -dir.x || d.y !== -dir.y) { dir = d; break; }
      }
      const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
      const body = grow > 0 ? snake : snake.slice(0, -1);   // the tail tip moves away this tick
      if (!inside(head.x, head.y)) {
        if (!wrap) return die('wall');
        head.x = (head.x + COLS) % COLS; head.y = (head.y + ROWS) % ROWS; counters.wraps++;
        say('wall.wrap() // is this a bug?');
      }
      const hitSelf = body.findIndex(s => s.x === head.x && s.y === head.y);
      if (hitSelf >= 0) {
        if (tailrec && hitSelf >= 2) {
          const cut = snake.length - hitSelf;
          for (const s of snake.slice(hitSelf)) ctx.fx.burst(px(s.x), px(s.y), C.green, 3);
          snake.length = hitSelf; counters.chops++;
          ctx.sfx('break'); ctx.fx.shake(3);
          ctx.addScore(cut * 5);
          ctx.fx.text(px(head.x), px(head.y) - 10, 'RECURSE +' + cut * 5, C.amber);
          say('return tail.cut(' + cut + ')');
        }
        else if (bites > 0 && hitSelf >= 2) { bite('tail', head.x, head.y); snake.length = hitSelf; grow = 0; }
        else return die('self');
      }
      const bugAt = bugs.findIndex(b => b.x === head.x && b.y === head.y);
      if (bugAt >= 0) {
        if (bites > 0) { bite('bug', head.x, head.y); placeBug(bugs[bugAt]); }
        else return die('bug');
      }

      prev = snake.map(s => ({ x: s.x, y: s.y }));
      if (smooth) trail.push({ x: snake[snake.length - 1].x, y: snake[snake.length - 1].y, t: time });
      snake.unshift(head);
      if (grow > 0) grow--; else snake.pop();
      // Where each segment was a tick ago, for smooth drawing (a new tail segment has not moved).
      prev = snake.map((s, i) => i === 0 ? prev[0] : prev[Math.min(i, prev.length - 1)]);

      for (let i = apples.length - 1; i >= 0; i--) {
        const a = apples[i];
        if (Math.max(Math.abs(a.x - head.x), Math.abs(a.y - head.y)) <= eatRadius) { if (eat(a, i)) return; }
      }

      if (magnetEvery && ticks % magnetEvery === 0) {
        for (const a of apples) {
          const nx = a.x + Math.sign(head.x - a.x), ny = a.y + Math.sign(head.y - a.y);
          if (!onSnake(nx, ny) && !onBug(nx, ny) && !apples.some(o => o !== a && o.x === nx && o.y === ny)) { a.x = nx; a.y = ny; }
        }
      }
    }

    function moveBugs() {
      for (const b of bugs) {
        b.px = b.x; b.py = b.y;
        let nx = b.x + b.dx, ny = b.y + b.dy;
        if (!inside(nx, ny) || ny < 1) { b.dx = -b.dx; b.dy = -b.dy; nx = b.x + b.dx; ny = b.y + b.dy; }
        b.x = nx; b.y = ny;
        if (snake[0].x === b.x && snake[0].y === b.y) {
          if (bites > 0) { bite('bug', b.x, b.y); placeBug(b); }
          else { die('bug'); if (done) return; }
        }
      }
    }

    resetSnake();
    for (let i = 0; i < bugCount; i++) {
      const horizontal = i % 2 === 0;
      const b = { dx: horizontal ? util.pick([-1, 1]) : 0, dy: horizontal ? 0 : util.pick([-1, 1]), id: util.randInt(1000, 9999), seed: Math.random() * 6 };
      placeBug(b); bugs.push(b);
    }
    for (let i = 0; i < stats.multi; i++) spawnApple(false);
    say('init ok. snek.len=3 target=' + target);

    // ------------------------------------------------------------ drawing helpers
    function roundRect(g, x, y, w, h, r) {
      g.beginPath();
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    }
    function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2); }
    const lerp = (a, b, t) => a + (b - a) * t;

    function nearestApple(hx, hy) {
      let best = null, bd = 1e9;
      for (const a of apples) { const d = (px(a.x) - hx) ** 2 + (px(a.y) - hy) ** 2; if (d < bd) { bd = d; best = a; } }
      return best;
    }

    // ---- Alpha
    function drawAlpha(g) {
      g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath();
      for (let x = CELL; x < W; x += CELL) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
      for (let y = CELL; y < H; y += CELL) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
      g.stroke();
      g.fillStyle = C.dim; g.font = '9px ' + FONT; g.globalAlpha = 0.7;
      for (let c = 4; c < COLS; c += 4) g.fillText(String(c), c * CELL + 2, CELL + 10);
      for (let r = 2; r < ROWS - 2; r += 2) g.fillText(String(r), 2, r * CELL + 10);
      g.globalAlpha = 1;
      // the wall collider the artist has not drawn yet
      g.strokeStyle = C.debug; g.setLineDash([6, 4]); g.globalAlpha = wrap ? 0.35 : 1;
      g.strokeRect(1.5, 1.5, W - 3, H - 3); g.setLineDash([]); g.globalAlpha = 1;
      g.fillStyle = C.debug; g.font = '10px ' + FONT; g.textAlign = 'right';
      g.fillText(wrap ? 'wall_collider  // TODO: disabled?' : 'wall_collider  // TODO: art', W - 6, H - 6); g.textAlign = 'left';

      for (const a of apples) {
        const x = a.x * CELL, y = a.y * CELL, h = CELL / 2;
        g.fillStyle = C.debug; g.fillRect(x, y, h, h); g.fillRect(x + h, y + h, h, h);   // missing texture
        g.strokeStyle = C.text; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);
        g.fillStyle = C.text; g.font = '9px ' + FONT;
        g.fillText(a.name, util.clamp(x - 4, 4, W - 4 - g.measureText(a.name).width), y + CELL + 9);
      }

      g.lineWidth = 1; g.font = '9px ' + FONT; g.textAlign = 'center';
      snake.forEach((s, i) => {
        const x = s.x * CELL, y = s.y * CELL;
        g.strokeStyle = C.green; g.strokeRect(x + 2.5, y + 2.5, CELL - 5, CELL - 5);
        g.fillStyle = C.dim; g.fillText(i === 0 ? 'H' : String(i), x + CELL / 2, y + 13);
      });
      const hd = snake[0];
      g.fillStyle = C.amber; g.textAlign = 'left';
      g.fillText('(' + hd.x + ',' + hd.y + ') dir=' + dir.x + ',' + dir.y, hd.x * CELL + CELL + 3, hd.y * CELL - 2);

      g.font = '10px ' + FONT; g.fillStyle = C.dim;
      log.forEach((l, i) => g.fillText('> ' + l, 8, H - 22 - (log.length - 1 - i) * 12));
      g.fillStyle = C.text; g.font = '12px ' + FONT;
      g.fillText('apples: ' + eaten + '/' + target + (power ? '   bites: ' + bites : '') + (cardTag ? '   [' + cardTag + ']' : '') + '   // TODO score', 8, H - 8);
      if (deathMsg > 0) {
        g.fillStyle = C.debug; g.font = 'bold 14px ' + FONT; g.textAlign = 'center';
        g.fillText('ERR snake.die(): not implemented. respawning...', W / 2, H / 2 - 40);
        g.textAlign = 'left';
      }
    }

    // ---- Beta
    function drawBeta(g) {
      g.fillStyle = C.blue;
      if (wrap) { g.strokeStyle = C.blue; g.lineWidth = 3; g.setLineDash([10, 10]); g.strokeRect(1.5, 1.5, W - 3, H - 3); g.setLineDash([]); }
      else { g.fillRect(0, 0, W, 3); g.fillRect(0, H - 3, W, 3); g.fillRect(0, 0, 3, H); g.fillRect(W - 3, 0, 3, H); }
      const frame = Math.floor(time * 3) % 2;
      for (const a of apples) {
        const cx = px(a.x), cy = px(a.y) - (frame ? 2 : 0);
        if (a.gold && a.life - (time - a.born) < 2 && Math.floor(time * 8) % 2) continue;   // blink before rotting
        g.fillStyle = a.gold ? C.amber : C.red; circle(g, cx, cy, CELL * 0.42); g.fill();
        g.fillStyle = C.green; g.fillRect(cx - 1, cy - CELL * 0.6, 3, 5);
        if (a.gold) {
          g.save(); g.translate(cx + 10, cy - 10); g.rotate(-0.3);
          g.fillStyle = C.red; g.fillRect(-14, -7, 28, 13);
          g.fillStyle = C.text; g.font = 'bold 9px ' + FONT; g.textAlign = 'center'; g.fillText('NEW!', 0, 3);
          g.restore(); g.textAlign = 'left';
        }
      }
      const inset = util.clamp(Math.round((CELL - thick) / 2), 1, 6);
      for (let i = snake.length - 1; i >= 0; i--) {
        const s = snake[i];
        g.fillStyle = i === 0 ? C.text : C.green;
        g.fillRect(s.x * CELL + inset, s.y * CELL + inset, CELL - inset * 2, CELL - inset * 2);
      }
      // two-pixel eyes, always facing the camera
      const h = snake[0];
      g.fillStyle = C.bg; g.fillRect(h.x * CELL + 6, h.y * CELL + 6, 3, 3); g.fillRect(h.x * CELL + 11, h.y * CELL + 6, 3, 3);
      g.fillStyle = C.amber; g.font = 'bold 14px ' + FONT;
      g.fillText('APPLES ' + eaten + '/' + target + (power ? '  BITES ' + bites : '') + (leak ? '  x2' : '') + (wrap ? '  WRAP' : '') + (tailrec ? '  RECURSE' : ''), 8, H - 9);
    }

    // ---- Test and Pre-release share the designed look
    function drawFloor(g) {
      g.fillStyle = C.line;
      g.globalAlpha = P === 3 ? 0.45 : 0.35;
      for (let y = 0; y < ROWS; y++) for (let x = (y % 2); x < COLS; x += 2) g.fillRect(x * CELL, y * CELL, CELL, CELL);
      g.globalAlpha = 1;
      if (P === 3) {
        // a slow light drifting over the lawn
        const lx = W / 2 + Math.cos(time * 0.35) * W * 0.32, ly = H / 2 + Math.sin(time * 0.5) * H * 0.28;
        const grad = g.createRadialGradient(lx, ly, 10, lx, ly, 260);
        grad.addColorStop(0, C.blue); grad.addColorStop(1, C.bg);
        g.globalAlpha = 0.09; g.fillStyle = grad; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      }
      g.strokeStyle = C.dim; g.lineWidth = 2; g.globalAlpha = 0.5;
      if (wrap) g.setLineDash([12, 10]);
      roundRect(g, 2, 2, W - 4, H - 4, 8); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    }

    function drawApple(g, a) {
      const cx = px(a.x), cy = px(a.y);
      const left = a.gold ? a.life - (time - a.born) : 99;
      if (left < 1.5 && Math.floor(time * 10) % 2) return;
      const pulse = P === 3 ? 1 + Math.sin(time * 6 + a.x) * 0.08 : 1;
      const r = CELL * 0.4 * pulse;
      if (P === 3) { g.fillStyle = C.bg; g.globalAlpha = 0.6; g.beginPath(); g.ellipse(cx, cy + r * 0.95, r * 0.8, r * 0.3, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
      g.fillStyle = a.gold ? C.amber : C.red; circle(g, cx, cy, r); g.fill();
      g.fillStyle = C.text; g.globalAlpha = 0.55; circle(g, cx - r * 0.35, cy - r * 0.35, r * 0.25); g.fill(); g.globalAlpha = 1;
      g.strokeStyle = C.dim; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy - r * 0.8); g.lineTo(cx + 2, cy - r * 1.3); g.stroke();
      g.fillStyle = C.green; g.beginPath(); g.ellipse(cx + 5, cy - r * 1.15, 4, 2, -0.5, 0, Math.PI * 2); g.fill();
      if (a.gold) {
        g.strokeStyle = C.amber; g.lineWidth = 2; g.globalAlpha = 0.8;
        g.beginPath(); g.arc(cx, cy, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, left / a.life)); g.stroke();
        g.globalAlpha = 1;
        if (P === 3) {   // a twinkle
          g.save(); g.translate(cx + r * 0.7, cy - r * 0.7); g.rotate(time * 3);
          const s = 3 + Math.sin(time * 9) * 1.5;
          g.fillStyle = C.text; g.fillRect(-s, -0.75, s * 2, 1.5); g.fillRect(-0.75, -s, 1.5, s * 2);
          g.restore();
        }
      }
    }

    function drawBug(g, b, t) {
      const x = lerp(px(b.px), px(b.x), t), y = lerp(px(b.py), px(b.y), t);
      const ang = Math.atan2(b.dy, b.dx), wig = Math.sin(time * 22 + b.seed) * 2.5;
      g.save(); g.translate(x, y); g.rotate(ang);
      g.strokeStyle = C.purple; g.lineWidth = 1.5; g.beginPath();
      for (const lx of [-4, 0, 4]) {
        const w = (lx === 0 ? -wig : wig);
        g.moveTo(lx, 0); g.lineTo(lx + w, -9); g.moveTo(lx, 0); g.lineTo(lx - w, 9);
      }
      g.moveTo(6, -2); g.lineTo(11, -5); g.moveTo(6, 2); g.lineTo(11, 5);
      g.stroke();
      g.fillStyle = C.purple; g.beginPath(); g.ellipse(0, 0, 8, 6, 0, 0, Math.PI * 2); g.fill();
      if (P === 3) {
        g.strokeStyle = C.bg; g.lineWidth = 1; g.beginPath(); g.moveTo(-8, 0); g.lineTo(3, 0); g.stroke();
        g.fillStyle = C.text; circle(g, 5, -2.5, 1.6); g.fill(); circle(g, 5, 2.5, 1.6); g.fill();
      }
      g.restore();
      if (P === 2) {
        g.fillStyle = C.dim; g.font = '9px ' + FONT; g.textAlign = 'center';
        g.fillText('BUG-' + b.id, x, y - 12); g.textAlign = 'left';
      }
    }

    function drawEyes(g, hx, hy, ang, look) {
      const blink = (time + 0.7) % 3.3 < 0.12;
      const fwd = 3, side = thick * 0.28, er = Math.max(2.5, thick * 0.2);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (const sd of [-1, 1]) {
        const ex = hx + ca * fwd - sa * side * sd, ey = hy + sa * fwd + ca * side * sd;
        if (blink) { g.strokeStyle = C.bg; g.lineWidth = 1.5; g.beginPath(); g.moveTo(ex - er, ey); g.lineTo(ex + er, ey); g.stroke(); continue; }
        g.fillStyle = C.text; circle(g, ex, ey, er); g.fill();
        let lx = ca, ly = sa;
        if (look) { const dx = look.x - ex, dy = look.y - ey, d = Math.hypot(dx, dy) || 1; lx = dx / d; ly = dy / d; }
        g.fillStyle = C.bg; circle(g, ex + lx * er * 0.45, ey + ly * er * 0.45, er * 0.55); g.fill();
      }
    }

    const near = (a, b) => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;   // false across a wrap

    function drawSnakeTest(g) {
      const n = snake.length;
      // connectors first so the joints read as one body
      g.strokeStyle = C.green; g.lineWidth = thick * 0.8; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); snake.forEach((s, i) => i && near(snake[i - 1], s) ? g.lineTo(px(s.x), px(s.y)) : g.moveTo(px(s.x), px(s.y))); g.stroke();
      for (let i = n - 1; i >= 1; i--) {
        const s = snake[i], w = thick * (1 - 0.35 * (i / n));
        g.fillStyle = C.green; g.globalAlpha = i % 2 ? 0.8 : 1;
        roundRect(g, px(s.x) - w / 2, px(s.y) - w / 2, w, w, w * 0.3); g.fill();
        g.globalAlpha = 0.45; g.strokeStyle = C.bg; g.lineWidth = 1.5; g.stroke();
      }
      g.globalAlpha = 1;
      const h = snake[0], hx = px(h.x), hy = px(h.y), hw = thick + 2;
      g.fillStyle = C.green; roundRect(g, hx - hw / 2, hy - hw / 2, hw, hw, hw * 0.42); g.fill();
      drawEyes(g, hx, hy, Math.atan2(dir.y, dir.x), null);
      g.lineCap = 'butt'; g.lineJoin = 'miter';
    }

    function drawSnakePre(g, t) {
      const n = snake.length;
      const pts = snake.map((s, i) => near(prev[i], s) ? { x: lerp(px(prev[i].x), px(s.x), t), y: lerp(px(prev[i].y), px(s.y), t) } : { x: px(s.x), y: px(s.y) });
      const gilded = combo >= 2 && comboLeft > 0;
      // sparkle trail behind the tail
      for (const p of trail) {
        const age = time - p.t;
        g.globalAlpha = Math.max(0, 0.35 * (1 - age / 0.6)); g.fillStyle = gilded ? C.amber : C.green;
        circle(g, px(p.x), px(p.y), 3 * (1 - age / 0.6) + 1); g.fill();
      }
      g.globalAlpha = 1;
      g.lineCap = 'round';
      // body: a tapered tube, drawn tail first, with bulges where apples are being swallowed
      const bulgeAt = bulges.map(b => ticks - b.at + t);
      for (let i = n - 1; i >= 1; i--) {
        const a = pts[i], b = pts[i - 1];
        if (Math.abs(a.x - b.x) > CELL * 2 || Math.abs(a.y - b.y) > CELL * 2) continue;   // across a wrap
        let w = thick * (1 - 0.55 * (i / n));
        for (const bp of bulgeAt) w += Math.max(0, 1 - Math.abs(bp - i)) * 5;
        g.strokeStyle = gilded && (i + Math.floor(time * 12)) % 3 === 0 ? C.amber : C.green; g.lineWidth = w;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
      // belly highlight
      g.strokeStyle = C.text; g.globalAlpha = 0.18; g.lineWidth = thick * 0.25; g.lineJoin = 'round';
      g.beginPath(); pts.forEach((p, i) => i && Math.abs(p.x - pts[i - 1].x) <= CELL * 2 && Math.abs(p.y - pts[i - 1].y) <= CELL * 2 ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
      g.globalAlpha = 1; g.lineCap = 'butt'; g.lineJoin = 'miter';

      const h = pts[0], ang = Math.atan2(dir.y, dir.x), ca = Math.cos(ang), sa = Math.sin(ang);
      // the tongue flicks out every so often
      const flick = (time % 1.7) / 0.3;
      if (flick < 1) {
        const len = 6 + 8 * Math.sin(flick * Math.PI), bx = h.x + ca * (thick * 0.55), by = h.y + sa * (thick * 0.55);
        const tx = bx + ca * len, ty = by + sa * len;
        g.strokeStyle = C.red; g.lineWidth = 1.6; g.beginPath(); g.moveTo(bx, by); g.lineTo(tx, ty);
        g.lineTo(tx + ca * 3 - sa * 3, ty + sa * 3 + ca * 3); g.moveTo(tx, ty); g.lineTo(tx + ca * 3 + sa * 3, ty + sa * 3 - ca * 3); g.stroke();
      }
      g.fillStyle = gilded ? C.amber : C.green;
      g.save(); g.translate(h.x, h.y); g.rotate(ang);
      g.beginPath(); g.ellipse(1, 0, thick * 0.68, thick * 0.58, 0, 0, Math.PI * 2); g.fill();
      g.restore();
      const look = nearestApple(h.x, h.y);
      drawEyes(g, h.x, h.y, ang, look ? { x: px(look.x), y: px(look.y) } : null);
      // combo timer ring
      if (combo >= 1 && comboLeft > 0) {
        g.strokeStyle = C.amber; g.lineWidth = 2; g.globalAlpha = 0.85;
        g.beginPath(); g.arc(h.x, h.y, thick + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (comboLeft / COMBO_WINDOW)); g.stroke();
        g.globalAlpha = 1;
      }
    }

    function drawStatusDesigned(g) {
      // apple pips: eaten ones filled
      const r = 5, y = H - 13;
      for (let i = 0; i < target; i++) {
        const x = 14 + i * 14;
        g.lineWidth = 1.5; g.strokeStyle = C.red; g.fillStyle = C.red;
        circle(g, x, y, r); i < eaten ? g.fill() : g.stroke();
      }
      let s = (power ? 'bites ' + bites + '  ' : '') + (leak ? 'x2  ' : '') + (tailrec ? 'recurse  ' : '') + (wrap ? 'wrap' : '');
      g.font = '12px ' + FONT; g.fillStyle = C.dim;
      if (s) g.fillText(s, 14 + target * 14 + 4, H - 9);
      if (hasCombo && combo > 1 && comboLeft > 0) {
        g.font = 'bold ' + (16 + Math.min(combo, 5) * 2) + 'px ' + FONT; g.fillStyle = C.amber;
        g.fillText('COMBO x' + combo, 14, H - 26);
      }
    }

    // ------------------------------------------------------------ instance
    const instance = {
      update(dt) {
        if (done) return;
        time += dt;
        if (deathMsg > 0) deathMsg -= dt;
        for (const name in DIRS) if (ctx.input.pressed(name) && queue.length < 2) queue.push(DIRS[name]);
        if (comboLeft > 0) { comboLeft -= dt; if (comboLeft <= 0) combo = 0; }
        while (trail.length && time - trail[0].t > 0.6) trail.shift();
        for (let i = bulges.length - 1; i >= 0; i--) if (ticks - bulges[i].at > snake.length + 1) bulges.splice(i, 1);
        if (hasBonus) {
          for (let i = apples.length - 1; i >= 0; i--) {
            const a = apples[i];
            if (a.gold && time - a.born > a.life) { apples.splice(i, 1); ctx.fx.text(px(a.x), px(a.y), 'rotted', C.dim); }
          }
          bonusIn -= dt;
          if (bonusIn <= 0) { if (!goldCount()) spawnApple(true); bonusIn = bonusGap(); }
        }
        if (leak) {
          leakAcc += dt;
          if (leakAcc >= LEAK_EVERY) {
            leakAcc = 0; grow++; counters.leaks++;
            const t = snake[snake.length - 1];
            ctx.fx.text(px(t.x), px(t.y) - 10, 'alloc +1', C.dim); ctx.sfx('move');
            say('malloc(1) never freed');
          }
        }
        acc += dt;
        while (acc >= tick && !done) { acc -= tick; step(); }
        bugAcc += dt;
        while (bugAcc >= bugTick && !done) { bugAcc -= bugTick; moveBugs(); }
      },

      focus() {   // the head, nudged a cell and a half ahead so the lit circle shows where you are heading
        const h = snake[0];
        let x = px(h.x), y = px(h.y);
        if (smooth && near(prev[0], h)) { const t = util.clamp(acc / tick, 0, 1); x = lerp(px(prev[0].x), x, t); y = lerp(px(prev[0].y), y, t); }
        return { x: util.clamp(x + dir.x * CELL * 1.5, 0, W), y: util.clamp(y + dir.y * CELL * 1.5, 0, H) };
      },

      draw(g) {
        g.textBaseline = 'alphabetic';
        if (P === 0) return drawAlpha(g);
        if (P === 1) return drawBeta(g);
        drawFloor(g);
        for (const a of apples) drawApple(g, a);
        const tb = smooth ? util.clamp(bugAcc / bugTick, 0, 1) : 1;
        for (const b of bugs) drawBug(g, b, tb);
        if (P === 2) drawSnakeTest(g); else drawSnakePre(g, util.clamp(acc / tick, 0, 1));
        drawStatusDesigned(g);
      },
    };

    // Read-only peek for tools/check-snake.js (a scripted player). Harmless in play.
    if (FV.debug) FV.debug.snake = () => ({ snake, dir, apples, bugs, eaten, target, bites, COLS, ROWS, tick, combo, counters,
      focus: instance.focus,
      place(cells, d) { snake.splice(0, snake.length, ...cells.map(c => ({ x: c[0], y: c[1] }))); prev = snake.map(s => ({ x: s.x, y: s.y })); dir = DIRS[d]; queue = []; grow = 0; } });
    return instance;
  },
});
