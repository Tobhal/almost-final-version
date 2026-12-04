/* TRIAGE: bug tickets ride a conveyor towards PROD. Throw each one left into FIX (real bugs) or right into
 * WONTFIX (feature requests, duplicates, "works on my machine"). Left / Right act on the ticket nearest PROD.
 * The side is readable without reading: bug tickets are RED with a bug icon and a pointed end that points LEFT;
 * everything else is BLUE with a pointed end that points RIGHT.
 *
 * The four builds (ctx.polish):
 *   0 Alpha        Raw JSON stubs ({"id":17,"sev":"???"}) as outlined boxes on an outlined belt, bins called
 *                  "bin_a" and "bin_b (rename)", hitbox and coordinates, a debug log. Severity is not implemented,
 *                  so any bug reaching PROD is a P0. Bugs and feature requests only. Nothing moves except tickets.
 *   1 Beta         Flat filled cards, crude two-frame belt. New: CRITICAL tickets (P0, flashing amber border) that
 *                  hurt if they reach PROD, and golden tickets (still wearing their "NEW!" sticker).
 *   2 Test         Designed tickets with icons, rounded corners, a ticket-age bar, rolling belt and real bins.
 *                  New: a second WONTFIX kind (duplicates, "works on my machine") and the age bar.
 *   3 Pre-release  A Kanban board: lanes, dark cards with avatars and ids, a streak meter, confetti on streaks,
 *                  a live burndown chart. Showy extra: streak multiplier (x2 at 5 in a row ... x5) and SHIP IT banners.
 *
 * Rules: a sort is right when the ticket goes to its own side. A WRONG sort reopens the ticket (it flies back to the
 * top of the belt, stamped REOPENED) and breaks the streak. A ticket reaching PROD unsorted reopens too, unless it is
 * a hurting kind (Alpha: any bug; Beta on: a critical bug): that calls ctx.hurt() and, if survived, clears the belt.
 *
 * How it reads the shared stats:
 *   playerSpeed  how quickly a throw completes (ticket flight time and the lock before the next ticket is active)
 *   worldSpeed   conveyor speed (tickets arrive at the same spacing, just faster)
 *   goal         tickets to sort: 26 x goal (21 at the default 0.8); a golden ticket counts for 2
 *   size         ticket size (0.6 + 0.4 x size). Bigger reads easier but the leading edge starts closer to PROD and
 *                tickets queue tighter; smaller ones are harder to read but give a longer runway.
 *   multi        one correct throw also sorts the next (multi - 1) tickets in a row that go to the same side
 *   magnet       tickets lean towards their own bin as they approach PROD (a hint, up to 21px)
 *   power        every (9 - 2 x power)th correct sort triggers a "merge": the next (1 + power) tickets are sorted
 *                for free. Also +5 points per sort.
 *   luck         golden tickets (from Beta on) arrive more often; worth 2 sorts and 30 points. None in Alpha.
 */
FV.registerGame({
  id: 'triage',
  title: 'TRIAGE',
  controls: 'Left = FIX (red, points left). Right = WONTFIX (blue, points right)',
  goal: 'Bugs go left. Everything else goes right. Keep bugs out of PROD.',
  changelog: [null, 'critical tickets, golden tickets', 'duplicates, "works on my machine", ticket age', 'kanban board, streaks, confetti, burndown'],
  chatter: [
    ['Mum: Which one is the bin, dear?', 'Jonas: bin_b needs a rename', 'Ida: what is sev???', 'Dad: Why is it all JSON?',
     'Gran: The boxes are very small', 'Jonas: sev ??? is not a severity', 'Mum: I fixed them all. Is PROD ok?',
     'Ida: can I put Kevin in the bin', 'Dad: Where is PROD? Is it bad?', 'Jonas: everything is a bug somehow', 'Gran: Who is Sev?'],
    ['user77: red = bug? obviously', 'xX_n00b_Xx: wontfix is my fav bin', 'user12: P0 flashes. seizure?', 'forum: devs wontfix everything',
     'user4: gold ticket is OP', 'user9: gold ticket is a bug', 'anon: needs more tickets', 'user58: NEW! sticker stuck again',
     'reddit: add multiplayer triage', 'user221: i wontfixed prod', 'forum: 1/10 no sorting hat'],
    ['QA-3011: ticket is a dupe of itself', 'QA-3040: dupe of QA-3040. dupe', 'QA-3052: WOMM ticket works on mine',
     'QA-3066: age bar is not an age (P3)', 'QA-3071: P0 flashes. intended', 'QA-3090: WONTFIX bin full. wontfix',
     'QA-3104: feature sat in bug bin', 'QA-3119: laptop icon is a toaster', 'QA-3133: bug fixed itself. regress.',
     'QA-3150: sorted wrong. reopened'],
    ['"Jira, but fun." - DevWeekly', '"The streak meter slaps."', '"Confetti for closing tickets?"', '"Burndown you can feel."',
     '"Closes tickets. Not feelings."', '"Zero bugs, say sources."', '"Day-one. Sprint-zero."', '"Final Version in two sprints."',
     '"I wontfixed it and wept." - IGN', '"Best sorting game on a conveyor."'],
  ],

  create(ctx) {
    const { util, stats } = ctx;
    const C = ctx.colors, P = ctx.polish, W = ctx.W, H = ctx.H;
    const MONO = 'ui-monospace, Menlo, Consolas, monospace';
    const SANS = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const power = stats.power || 0, luck = stats.luck || 0, magnet = stats.magnet || 0;
    const hasML = ctx.has('triage_ml') > 0, hotfix = ctx.has('triage_hotfix'), hasStamp = ctx.has('triage_stamp') > 0;

    // ---- geometry
    const S = 0.6 + 0.4 * stats.size;
    const TW = 190 * S, TH = 46 * S, TIP = TH * 0.32, GAP = 6;
    const CONV_TOP = 26, ZONE = 130, PRODY = 398, BX0 = 178, BX1 = 462, CX = 320;
    const BIN = { '-1': { x: 8, y: 296, w: 132, h: 124 }, '1': { x: 500, y: 296, w: 132, h: 124 } };
    const binC = d => ({ x: BIN[d].x + BIN[d].w / 2, y: BIN[d].y + BIN[d].h / 2 });
    const PITCH = 56;

    // ---- rules
    const target = Math.max(3, Math.round(26 * stats.goal));
    const v0 = 70 * stats.worldSpeed * (1 + 0.1 * (ctx.difficulty - 1));
    const throwTime = util.clamp(0.14 / stats.playerSpeed, 0.05, 0.3);
    const mergeEvery = power > 0 ? 9 - 2 * power : 0;
    const critChance = P >= 1 ? util.clamp(0.16 + 0.05 * (ctx.difficulty - 1), 0.12, 0.26) : 0;
    const goldChance = P >= 1 && luck > 0 ? 0.04 + 0.08 * luck : (P >= 1 ? 0.03 : 0);

    const KINDS = {
      bug:  { dest: -1, label: 'BUG',  json: 'bug' },
      crit: { dest: -1, label: 'P0',   json: 'bug' },
      feat: { dest: 1,  label: 'FEAT', json: 'feature' },
      dupe: { dest: 1,  label: 'DUPE', json: 'dupe' },
      womm: { dest: 1,  label: 'WOMM', json: 'womm' },
    };
    const TITLES = {
      bug: ['button is 1px off', 'typo in the typo fix', 'crashes on Tuesdays', 'login eats passwords', 'cart shows -3 items',
        'dark mode is light', 'spinner never stops', 'save deletes the file', 'NaN% complete', 'can see it, cannot click',
        '404 on the 404 page', 'logo upside down'],
      crit: ['PROD IS ON FIRE', 'database is gone', 'all users are Dave', 'pays the wrong guy', 'deletes prod. again', 'leaks every password'],
      feat: ['add blockchain', 'make it pop', 'add dark mode (again)', 'needs more AI', 'can it be a cat?', 'add a share button',
        'Uber for sandwiches', 'add NFTs', 'make logo bigger', 'add a back button'],
      dupe: ['same as #4 (maybe)', 'same as #4. same as #4', 'dupe of dupe of #9', 'see other ticket', 'reported 11 times'],
      womm: ['works on my machine', 'cannot reproduce (Friday)', "it's slow on Fridays", 'works for me', 'have you tried rebooting?', 'user error: the user'],
    };
    const NAMES = ['AK', 'MJ', 'SO', 'LT', 'DP', 'RV'];

    // ---- state
    let tickets = [], flying = [], pending = [];
    let time = 0, spawnT = 0.7, lock = 0, buffer = null, done = false;
    let sorted = 0, streak = 0, best = 0, charge = 0, nextId = util.randInt(11, 40), lastTitle = '';
    let mlT = 3.2, stampCd = 0, deathMsg = 0, banner = 0, bannerText = '';
    const binFlash = { '-1': 0, '1': 0 };
    const confetti = [], log = [], burn = [{ t: 0, rem: target }];
    let burnT = 0;
    const say = m => { if (P === 0) { log.push(m); if (log.length > 4) log.shift(); } };

    const act = () => (tickets.length && tickets[0].y >= ZONE ? tickets[0] : null);   // the ticket in the sort zone nearest PROD
    const hurts = t => (P === 0 ? t.kind === 'bug' : t.kind === 'crit');
    const kindCol = k => KINDS[k].dest < 0 ? C.red : C.blue;
    const speed = () => v0 * (P === 0 ? 0.6 + 0.4 * Math.min(1, time / 9) : 0.8 + 0.2 * Math.min(1, time / 6));
    const progress01 = t => util.clamp((t.y - CONV_TOP) / (PRODY - CONV_TOP), 0, 1);

    function pickKind() {
      const r = Math.random();
      if (P === 0) return r < 0.5 ? 'bug' : 'feat';
      if (P === 1) return r < critChance ? 'crit' : r < 0.55 ? 'bug' : 'feat';
      if (r < critChance) return 'crit';
      if (r < critChance + 0.28) return 'bug';
      if (r < critChance + 0.48) return 'feat';
      return r < critChance + 0.74 ? 'dupe' : 'womm';
    }
    function newTicket() {
      let kind = pickKind();
      if (sorted === 0 && tickets.length === 0 && kind === 'crit') kind = 'bug';   // never open on a critical
      let title, n = 0;
      do { title = util.pick(TITLES[kind]); n++; } while (title === lastTitle && n < 8);
      lastTitle = title;
      return { id: nextId++, kind, title, y: CONV_TOP + TH / 2, age: 0, gold: P >= 1 && Math.random() < goldChance, reopened: false,
        av: util.randInt(0, NAMES.length - 1), wob: Math.random() * 6 };
    }

    // ---- sorting
    function xOf(t) {
      const d = KINDS[t.kind].dest;
      return CX + (magnet > 0 ? d * Math.min(21, magnet * 7) * progress01(t) : 0);
    }
    function launch(t, dir, wrong) {
      flying.push({ t, dir, wrong, u: 0, dur: wrong ? throwTime + 0.36 : throwTime, x0: xOf(t), y0: t.y,
        spin: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.3) });
    }
    function credit(t) {
      const worth = t.gold ? 2 : 1, d = KINDS[t.kind].dest;
      sorted = Math.min(target, sorted + worth);
      streak++; best = Math.max(best, streak);
      let pts = t.gold ? 30 : 10 + 5 * power;
      if (P >= 3) pts *= Math.min(5, 1 + Math.floor(streak / 5));
      ctx.addScore(pts);
      ctx.sfx(t.gold ? 'bonus' : 'pickup');
      const bc = binC(d);
      ctx.fx.text(bc.x, bc.y - 66, (t.gold ? 'GOLD +' : '+') + pts, t.gold ? C.amber : C.text);
      say('sorted #' + t.id + ' -> ' + (d < 0 ? 'bin_a' : 'bin_b') + ' ok');
      if (P >= 3 && streak % 5 === 0) {
        for (let i = 0; i < 46; i++) confetti.push({ x: util.rand(120, 520), y: util.rand(18, 60), vx: util.rand(-60, 60), vy: util.rand(30, 140),
          r: util.rand(0, 6.28), vr: util.rand(-8, 8), c: util.pick([C.amber, C.green, C.blue, C.purple, C.red, C.text]), life: util.rand(1.6, 2.6) });
        banner = 1.4; bannerText = streak >= 15 ? 'RELEASE CANDIDATE x5' : streak >= 10 ? 'SHIP IT x' + Math.min(5, 1 + Math.floor(streak / 5)) : 'STREAK x2';
        ctx.sfx('bonus');
      } else if (P >= 2 && streak > 0 && streak % 5 === 0) ctx.fx.text(CX, 120, 'streak ' + streak, C.amber);
    }
    function removeTicket(t) { const i = tickets.indexOf(t); if (i >= 0) tickets.splice(i, 1); }
    function finishCheck() {
      ctx.setProgress(sorted / target);
      if (P >= 3 || burn.length === 0 || burn[burn.length - 1].rem !== target - sorted) burn.push({ t: time, rem: target - sorted });
      if (sorted >= target && !done) { done = true; ctx.win(); }
    }
    // sort the front ticket in direction dir. auto: the game did it (stamp / classifier), no lock.
    function doThrow(dir, auto) {
      const front = act();
      if (!front || done) return;
      const dest = KINDS[front.kind].dest;
      if (!auto) lock = throwTime;
      ctx.sfx('move');
      if (dir !== dest) {
        removeTicket(front); launch(front, dir, true);
        front.reopened = true; streak = 0;
        ctx.sfx('bounce'); ctx.fx.shake(3);
        ctx.fx.text(CX, front.y - 30, 'REOPENED', C.amber);
        say('ERR wrong bin. status=reopened');
        return;
      }
      const group = [front];
      for (let i = 1; i < tickets.length && group.length < stats.multi; i++) {
        if (tickets[i].y >= ZONE && KINDS[tickets[i].kind].dest === dest) group.push(tickets[i]); else break;
      }
      if (hotfix && dest < 0) {
        let extra = 2 * hotfix;
        for (const t of tickets) { if (extra <= 0) break; if (!group.includes(t) && KINDS[t.kind].dest < 0) { group.push(t); extra--; } }
        if (group.length > 1) ctx.fx.text(CX, front.y - 30, 'HOTFIX', C.green);
      }
      if (group.length > 1 && !hotfix) ctx.fx.text(CX, front.y - 30, 'x' + group.length, C.amber);
      for (const t of group) { removeTicket(t); launch(t, dest, false); credit(t); }
      charge += group.length;
      if (mergeEvery && charge >= mergeEvery && !done) {
        charge = 0;
        const batch = tickets.slice(0, 1 + power);
        if (batch.length) {
          ctx.sfx('break'); ctx.fx.shake(4); ctx.fx.text(CX, 150, 'MERGED x' + batch.length, C.green);
          for (const t of batch) { removeTicket(t); launch(t, KINDS[t.kind].dest, false); credit(t); }
        }
      }
      finishCheck();
    }

    function reachProd(t) {
      if (hurts(t)) {
        ctx.fx.burst(CX, PRODY, C.red, 22); ctx.fx.shake(10);
        say('ERR prod.ship(): bug in prod');
        if (ctx.hurt()) {
          tickets.length = 0; flying.length = 0; pending.length = 0; buffer = null;
          spawnT = 1.8; lock = 0; streak = 0; deathMsg = P === 0 ? 2.2 : 0;
          ctx.fx.text(CX, 300, 'ROLLBACK', C.amber);
        } else done = true;
      } else {
        removeTicket(t); t.reopened = true; t.y = CONV_TOP + TH / 2; pending.push(t); streak = 0;
        ctx.fx.text(CX, PRODY - 30, 'shipped. reopened', C.amber); ctx.sfx('bounce');
        say('#' + t.id + ' reached PROD. reopened');
      }
    }

    // ------------------------------------------------------------ update
    function update(dt) {
      if (done) return;
      time += dt;
      if (deathMsg > 0) deathMsg -= dt;
      if (banner > 0) banner -= dt;
      for (const k in binFlash) if (binFlash[k] > 0) binFlash[k] -= dt;
      for (let i = confetti.length - 1; i >= 0; i--) {
        const c = confetti[i]; c.life -= dt; c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 90 * dt; c.r += c.vr * dt;
        if (c.life <= 0 || c.y > H) confetti.splice(i, 1);
      }
      burnT += dt;

      // input: one buffered press so fast taps are not lost during the throw lock
      if (lock > 0) lock -= dt;
      const want = ctx.input.pressed('left') ? -1 : ctx.input.pressed('right') ? 1 : 0;
      if (want) buffer = { dir: want, t: 0.22 };
      if (buffer) {
        buffer.t -= dt;
        if (buffer.t <= 0) buffer = null;
        else if (lock <= 0 && act()) { const d = buffer.dir; buffer = null; doThrow(d, false); }
        if (done) return;
      }
      if (hasStamp) {
        if (stampCd > 0) stampCd -= dt;
        else if (ctx.input.pressed('action') && act()) {
          stampCd = 7; ctx.sfx('shoot'); ctx.fx.text(CX, act().y - 30, 'STAMPED', C.green);
          doThrow(KINDS[act().kind].dest, true);
          if (done) return;
        }
      }
      if (hasML) {
        mlT -= dt;
        if (mlT <= 0) {
          mlT = 3.2;
          if (act()) {
            const d = KINDS[act().kind].dest, right = Math.random() < 0.75;
            ctx.fx.text(CX, act().y - 30, right ? 'ML: confident' : 'ML: hallucinated', right ? C.green : C.amber);
            doThrow(right ? d : -d, true);
            if (done) return;
          }
        }
      }

      // belt
      const v = speed();
      for (let i = 0; i < tickets.length; i++) {
        const t = tickets[i];
        let ny = t.y + v * dt;
        if (i > 0) ny = Math.min(ny, tickets[i - 1].y - TH - GAP);
        t.y = ny; t.age += dt;
      }
      if (tickets.length && tickets[0].y + TH / 2 >= PRODY) { reachProd(tickets[0]); if (done) return; }

      // spawn
      spawnT -= dt;
      if (spawnT <= 0) {
        const last = tickets[tickets.length - 1];
        if (!last || last.y - TH / 2 > CONV_TOP + TH + 4) {
          const t = pending.length ? pending.shift() : newTicket();
          t.y = CONV_TOP + TH / 2; tickets.push(t);
          spawnT = PITCH / v;
        }
      }

      // flying tickets
      for (let i = flying.length - 1; i >= 0; i--) {
        const f = flying[i];
        f.u += dt / f.dur;
        if (f.u >= 1) {
          flying.splice(i, 1);
          if (f.wrong) { f.t.y = CONV_TOP + TH / 2; pending.push(f.t); }
          else {
            binFlash[f.dir] = 0.3;
            const bc = binC(f.dir);
            ctx.fx.burst(bc.x, bc.y, f.t.gold ? C.amber : kindCol(f.t.kind), f.t.gold ? 14 : 7);
          }
        }
      }
    }

    // ------------------------------------------------------------ drawing helpers
    const lerp = (a, b, t) => a + (b - a) * t;
    const ease = u => u * u * (3 - 2 * u);
    function rr(g, x, y, w, h, r) {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    }
    function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2); }
    function wrapLines(g, str, maxW) {
      const words = str.split(' '), lines = [];
      let cur = '';
      for (const w of words) {
        const tryS = cur ? cur + ' ' + w : w;
        if (g.measureText(tryS).width <= maxW || !cur) cur = tryS; else { lines.push(cur); cur = w; }
      }
      if (cur) lines.push(cur);
      return lines;
    }
    // draw wrapped text centred in an area; shrinks the font until it fits in two lines
    function textBlock(g, str, cx, cy, maxW, fs, face, col, bold, lh) {
      let size = fs, lines;
      for (let i = 0; i < 4; i++) {
        g.font = (bold ? 'bold ' : '') + size + 'px ' + face;
        lines = wrapLines(g, str, maxW);
        if (lines.length <= 2 && lines.every(l => g.measureText(l).width <= maxW + 1)) break;
        size *= 0.9;
      }
      g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
      const step = lh || size * 1.12;
      lines.forEach((l, i) => g.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * step));
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    }

    function drawIcon(g, kind, x, y, r, col) {
      g.save(); g.translate(x, y); g.fillStyle = col; g.strokeStyle = col; g.lineWidth = Math.max(1.2, r * 0.14); g.lineCap = 'round';
      if (kind === 'bug' || kind === 'crit') {
        g.beginPath();
        for (const ly of [-0.35, 0.05, 0.45]) { g.moveTo(-r * 0.5, r * ly); g.lineTo(-r * 0.95, r * (ly - 0.2)); g.moveTo(r * 0.5, r * ly); g.lineTo(r * 0.95, r * (ly - 0.2)); }
        g.moveTo(-r * 0.15, -r * 0.7); g.lineTo(-r * 0.4, -r * 1.0); g.moveTo(r * 0.15, -r * 0.7); g.lineTo(r * 0.4, -r * 1.0);
        g.stroke();
        g.beginPath(); g.ellipse(0, r * 0.12, r * 0.52, r * 0.68, 0, 0, 7); g.fill();
        circ(g, 0, -r * 0.55, r * 0.3); g.fill();
        g.strokeStyle = C.bg; g.globalAlpha *= 0.5; g.beginPath(); g.moveTo(0, -r * 0.3); g.lineTo(0, r * 0.75); g.stroke();
      } else if (kind === 'feat') {
        circ(g, 0, -r * 0.2, r * 0.58); g.fill();
        g.fillRect(-r * 0.28, r * 0.35, r * 0.56, r * 0.3);
        g.beginPath();
        for (const a of [-2.4, -1.57, -0.74]) { g.moveTo(Math.cos(a) * r * 0.8, -r * 0.2 + Math.sin(a) * r * 0.8); g.lineTo(Math.cos(a) * r * 1.05, -r * 0.2 + Math.sin(a) * r * 1.05); }
        g.stroke();
      } else if (kind === 'dupe') {
        g.globalAlpha *= 0.6; g.fillRect(-r * 0.75, -r * 0.75, r * 1.05, r * 1.05); g.globalAlpha /= 0.6;
        g.strokeStyle = C.bg; g.lineWidth = 1.5; g.strokeRect(-r * 0.3, -r * 0.3, r * 1.05, r * 1.05);
        g.fillStyle = col; g.fillRect(-r * 0.3, -r * 0.3, r * 1.05, r * 1.05);
      } else if (kind === 'womm') {
        g.strokeRect(-r * 0.7, -r * 0.6, r * 1.4, r * 0.95);
        g.beginPath(); g.moveTo(-r * 0.95, r * 0.55); g.lineTo(r * 0.95, r * 0.55); g.stroke();
        g.beginPath(); g.moveTo(-r * 0.3, -r * 0.1); g.lineTo(-r * 0.05, r * 0.15); g.lineTo(r * 0.35, -r * 0.4); g.stroke();
      }
      g.restore();
    }
    function drawAvatar(g, i, x, y, r) {
      const cols = [C.green, C.amber, C.purple, C.text, C.green, C.amber];
      g.fillStyle = cols[i % cols.length]; circ(g, x, y, r); g.fill();
      g.strokeStyle = C.bg; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = C.bg; g.font = 'bold ' + Math.round(r * 0.95) + 'px ' + SANS; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(NAMES[i % NAMES.length], x, y + 0.5); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    }

    // One ticket. Local origin = ticket centre. The pointed end points at the ticket's own bin.
    function drawTicket(g, t, x, y, o) {
      o = o || {};
      const K = KINDS[t.kind], dir = K.dest, col = kindCol(t.kind);
      const w = TW, h = TH, cx = -dir * TIP / 2, l = cx - w / 2, r = cx + w / 2, tipX = dir < 0 ? l - TIP : r + TIP;
      const poly = () => {
        g.beginPath(); g.moveTo(tipX, 0);
        if (dir < 0) { g.lineTo(l, -h / 2); g.lineTo(r, -h / 2); g.lineTo(r, h / 2); g.lineTo(l, h / 2); }
        else { g.lineTo(r, -h / 2); g.lineTo(l, -h / 2); g.lineTo(l, h / 2); g.lineTo(r, h / 2); }
        g.closePath();
      };
      const ix = cx - dir * (w / 2 - h * 0.5), areaA = ix + dir * h * 0.55, areaE = cx + dir * (w / 2 - 3) + dir * TIP * 0.3;
      const tcx = (areaA + areaE) / 2, aw = Math.abs(areaE - areaA) - 6;
      const crit = t.kind === 'crit', blink = Math.floor(time * 5) % 2 === 0;
      g.save(); g.translate(x + (P >= 1 && crit ? Math.sin(time * 40 + t.wob) * (P === 1 ? 0 : 0.9) : 0), y);
      if (o.rot) g.rotate(o.rot);
      if (o.sc) g.scale(o.sc, o.sc);
      g.globalAlpha = o.alpha == null ? 1 : o.alpha;

      if (P === 0) {
        g.strokeStyle = col; g.lineWidth = 1.5; poly(); g.stroke();
        g.fillStyle = C.text; g.font = Math.max(8, Math.round(10 * S)) + 'px ' + MONO; g.textAlign = 'left';
        const x0 = dir < 0 ? l + 7 : l + 7;
        g.fillText('{"id":' + t.id + ',"sev":"???",', x0, -2);
        g.fillStyle = col;
        g.fillText('"type":"' + K.json + '"' + (t.reopened ? ',"reopened":1' : '') + '}', x0, 10 * S + 1);
        if (o.front) {
          g.strokeStyle = C.debug; g.setLineDash([3, 3]); g.lineWidth = 1;
          g.strokeRect(Math.min(l, tipX) - 3, -h / 2 - 3, w + TIP + 6, h + 6); g.setLineDash([]);
          g.fillStyle = C.debug; g.font = '9px ' + MONO; g.fillText('hitbox y=' + Math.round(t.y), l, -h / 2 - 6);
        }
      } else if (P === 1) {
        g.fillStyle = col; poly(); g.fill();
        if (crit || t.gold) { g.strokeStyle = C.amber; g.lineWidth = 3.5; if (!crit || blink) { poly(); g.stroke(); } }
        g.fillStyle = C.bg; g.globalAlpha *= 0.4; g.fillRect(ix - h * 0.42, -h * 0.3, h * 0.84, h * 0.6); g.globalAlpha = o.alpha == null ? 1 : o.alpha;
        g.fillStyle = crit ? C.amber : C.text; g.font = 'bold ' + Math.round(11 * S) + 'px ' + MONO; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(K.label, ix, 0.5); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
        textBlock(g, t.title, tcx, 0, aw, 11.5 * S, MONO, C.text, true);
        if (t.reopened) { g.save(); g.translate(tcx, -h / 2 - 1); g.rotate(-0.1); g.fillStyle = C.amber; g.fillRect(-26, -8, 52, 11); g.fillStyle = C.bg; g.font = 'bold 8px ' + MONO; g.textAlign = 'center'; g.fillText('REOPENED', 0, 0); g.restore(); }
        if (t.gold) {
          g.save(); g.translate(areaE - 10 * S, -h / 2); g.rotate(0.3); g.fillStyle = C.amber; g.fillRect(-14, -8, 28, 12);
          g.fillStyle = C.bg; g.font = 'bold 9px ' + MONO; g.textAlign = 'center'; g.fillText('NEW!', 0, 1); g.restore();
        }
      } else {
        const designed = P === 2;
        g.lineJoin = 'round'; g.lineCap = 'round';
        if (designed) {
          g.fillStyle = C.bg; g.globalAlpha *= 0.55; g.save(); g.translate(0, 3); poly(); g.fill(); g.restore(); g.globalAlpha = o.alpha == null ? 1 : o.alpha;
          g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 4; poly(); g.fill(); g.stroke();
          g.fillStyle = C.text; g.globalAlpha *= 0.22; g.fillRect(Math.min(l, r) + 2, -h / 2 + 2, w - 4, h * 0.3); g.globalAlpha = o.alpha == null ? 1 : o.alpha;
          if (crit) {   // hazard stripe on the tail end
            g.save(); poly(); g.clip(); g.fillStyle = C.amber;
            const sx = dir < 0 ? r - 14 : l;
            for (let k = -2; k < 5; k++) { g.beginPath(); g.moveTo(sx + k * 10, h / 2); g.lineTo(sx + k * 10 + 5, h / 2); g.lineTo(sx + k * 10 + 14, -h / 2); g.lineTo(sx + k * 10 + 9, -h / 2); g.fill(); }
            g.restore();
            g.strokeStyle = C.amber; g.lineWidth = blink ? 3 : 1.5; poly(); g.stroke();
          }
          if (t.gold) { g.strokeStyle = C.amber; g.lineWidth = 3; poly(); g.stroke(); }
        } else {
          // Pre-release: Kanban card. dark body, kind-coloured wash and border, solid arrow end
          g.fillStyle = C.bg; g.globalAlpha *= 0.5; g.save(); g.translate(0, 4); poly(); g.fill(); g.restore(); g.globalAlpha = o.alpha == null ? 1 : o.alpha;
          g.fillStyle = C.panel; poly(); g.fill();
          g.fillStyle = col; g.globalAlpha *= 0.3; poly(); g.fill(); g.globalAlpha = o.alpha == null ? 1 : o.alpha;
          g.strokeStyle = col; g.lineWidth = 2.5; poly(); g.stroke();
          g.save(); poly(); g.clip(); g.fillStyle = col;
          g.fillRect(dir < 0 ? l - TIP - 2 : r - 6, -h / 2 - 2, dir < 0 ? TIP + 10 : TIP + 8, h + 4); g.restore();
          if (crit) { g.strokeStyle = C.amber; g.lineWidth = blink ? 3 : 1.5; poly(); g.stroke(); }
          if (t.gold) {
            g.strokeStyle = C.amber; g.lineWidth = 3; poly(); g.stroke();
            g.save(); poly(); g.clip(); g.fillStyle = C.text; g.globalAlpha = 0.28;
            const sw = ((time * 0.8) % 1.6 - 0.3) * (w + 40) + l; g.fillRect(sw, -h, 14, h * 2); g.restore();
          }
        }
        // icon badge (tail end)
        const badge = designed ? C.bg : col;
        g.fillStyle = badge; g.globalAlpha *= designed ? 0.28 : 0.9; circ(g, ix, 0, h * 0.4); g.fill(); g.globalAlpha = o.alpha == null ? 1 : o.alpha;
        drawIcon(g, t.kind, ix, 0, h * 0.27, designed ? C.bg : C.bg);
        if (crit) {
          g.fillStyle = C.amber; g.font = 'bold ' + Math.round(9 * S) + 'px ' + SANS; g.textAlign = 'center';
          g.fillText('P0', ix, h * 0.5 - 2);
        }
        const tcol = designed ? C.bg : C.text;
        if (P === 3) {
          g.fillStyle = C.dim; g.font = Math.round(8 * S) + 'px ' + MONO; g.textAlign = 'center';
          g.fillText('TRG-' + (1000 + t.id), tcx, -h / 2 + 9);
          textBlock(g, t.title, tcx, 5 * S, aw, 11.5 * S, SANS, tcol, true);
          drawAvatar(g, t.av, cx - dir * (w / 2 - 2), -h / 2 + 1, 8.5 * S);
        } else {
          textBlock(g, t.title, tcx, -1, aw, 11.5 * S, SANS, tcol, true);
          // ticket age: a bar along the bottom that fills as the ticket gets closer to PROD
          const p = progress01(t), bw = w - 14, bx = Math.min(l, r) + 7;
          g.fillStyle = C.bg; g.globalAlpha *= 0.35; g.fillRect(bx, h / 2 - 7, bw, 3); g.globalAlpha = o.alpha == null ? 1 : o.alpha;
          g.fillStyle = p > 0.75 && blink ? C.amber : C.bg; g.fillRect(bx, h / 2 - 7, bw * p, 3);
          g.fillStyle = C.bg; g.font = Math.round(7 * S) + 'px ' + MONO; g.textAlign = 'right';
          g.fillText(Math.max(1, Math.round(t.age * 3)) + 'd', Math.max(l, r) - 6, -h / 2 + 10 * S);
        }
        if (t.reopened) {
          g.save(); g.translate(tcx, -h / 2 - 2); g.rotate(-0.1); g.fillStyle = C.amber; rr(g, -28, -8, 56, 12, 3); g.fill();
          g.fillStyle = C.bg; g.font = 'bold 8px ' + SANS; g.textAlign = 'center'; g.fillText('REOPENED', 0, 1); g.restore();
        }
        g.textAlign = 'left';
      }
      g.restore();
    }

    // ---- scenery
    function drawProd(g) {
      const danger = tickets[0] && hurts(tickets[0]) && tickets[0].y + TH / 2 > PRODY - 110;
      const flashOn = danger && Math.floor(time * 8) % 2 === 0;
      if (P === 0) {
        g.strokeStyle = C.debug; g.setLineDash([6, 4]); g.lineWidth = 1.5;
        g.strokeRect(BX0, PRODY, BX1 - BX0, 36); g.setLineDash([]);
        g.fillStyle = flashOn ? C.debug : C.text; g.font = '11px ' + MONO; g.textAlign = 'center';
        g.fillText('PROD  // do not touch', CX, PRODY + 22); g.textAlign = 'left';
        return;
      }
      g.save(); g.beginPath(); g.rect(BX0, PRODY, BX1 - BX0, 36); g.clip();
      g.fillStyle = C.red; g.fillRect(BX0, PRODY, BX1 - BX0, 36);
      g.fillStyle = flashOn ? C.text : C.bg; g.globalAlpha = P === 1 ? 1 : 0.55;
      for (let x = BX0 - 40; x < BX1 + 40; x += 28) { g.beginPath(); g.moveTo(x, PRODY + 36); g.lineTo(x + 12, PRODY + 36); g.lineTo(x + 30, PRODY); g.lineTo(x + 18, PRODY); g.fill(); }
      g.restore(); g.globalAlpha = 1;
      g.fillStyle = C.bg; g.globalAlpha = 0.82; rr(g, CX - 40, PRODY + 6, 80, 24, 5); g.fill(); g.globalAlpha = 1;
      g.fillStyle = flashOn ? C.amber : C.text; g.font = 'bold 16px ' + (P === 1 ? MONO : SANS); g.textAlign = 'center';
      g.fillText('PROD', CX, PRODY + 24); g.textAlign = 'left';
      if (P === 3 && danger) { g.strokeStyle = C.red; g.lineWidth = 3; g.globalAlpha = 0.6 + 0.4 * Math.sin(time * 14); g.strokeRect(BX0 - 2, PRODY - 2, BX1 - BX0 + 4, 40); g.globalAlpha = 1; }
    }

    function drawBelt(g) {
      const top = CONV_TOP, bot = PRODY;
      if (P === 0) {
        g.strokeStyle = C.dim; g.lineWidth = 1; g.strokeRect(BX0 + 0.5, top, BX1 - BX0 - 1, bot - top);
        g.fillStyle = C.dim; g.font = '9px ' + MONO;
        for (let y = top + 40; y < bot; y += 40) { g.fillRect(BX0, y, 6, 1); g.fillRect(BX1 - 6, y, 6, 1); g.fillText(String(y), BX1 + 4, y + 3); }
        g.fillText('conveyor_v0   // TODO: animate', BX0 + 4, top + 12);
        return;
      }
      g.fillStyle = P === 1 ? C.panel : C.panel; g.fillRect(BX0, top, BX1 - BX0, bot - top);
      const off = P === 1 ? (Math.floor(time * 3) % 2) * 14 : (time * speed()) % 28;
      g.fillStyle = C.line;
      for (let y = top - 28 + off; y < bot; y += 28) { const yy = Math.max(y, top), hh = Math.min(y + 14, bot) - yy; if (hh > 0) { g.fillRect(BX0 + 8, yy, 6, hh); g.fillRect(BX1 - 14, yy, 6, hh); } }
      if (P === 1) { g.fillStyle = C.blue; g.fillRect(BX0 - 4, top, 4, bot - top); g.fillRect(BX1, top, 4, bot - top); }
      else {
        g.fillStyle = C.dim; g.fillRect(BX0 - 3, top, 3, bot - top); g.fillRect(BX1, top, 3, bot - top);
        if (P === 3) {   // rollers
          g.fillStyle = C.line; const ro = (time * speed() * 0.6) % 20;
          for (let y = top + ro; y < bot; y += 20) { g.globalAlpha = 0.6; g.fillRect(BX0 + 18, y, BX1 - BX0 - 36, 2); }
          g.globalAlpha = 1;
        }
        g.fillStyle = C.dim; g.font = 'bold 10px ' + SANS; g.textAlign = 'center'; g.fillText(P === 3 ? 'BACKLOG' : 'INCOMING', CX, top + 12); g.textAlign = 'left';
      }
    }

    function drawZone(g) {   // tickets above this line are still queueing: Left / Right only act below it
      if (P === 0) { g.fillStyle = C.dim; g.font = '9px ' + MONO; g.fillText('y=' + ZONE + ' sort_zone', BX0 + 4, ZONE - 3); g.strokeStyle = C.dim; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(BX0, ZONE); g.lineTo(BX1, ZONE); g.stroke(); g.setLineDash([]); return; }
      g.strokeStyle = P === 1 ? C.amber : C.dim; g.lineWidth = 2; g.globalAlpha = P === 3 ? 0.6 : 0.8; g.setLineDash([8, 6]);
      g.beginPath(); g.moveTo(BX0, ZONE); g.lineTo(BX1, ZONE); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      g.fillStyle = C.dim; g.font = (P === 1 ? '9px ' + MONO : '9px ' + SANS); g.fillText('SORT HERE', BX0 + 4, ZONE + 11);
    }

    function drawBin(g, d) {
      const b = BIN[d], fl = Math.max(0, binFlash[d]) / 0.3, col = d < 0 ? C.red : C.blue;
      if (P === 0) {
        g.strokeStyle = col; g.lineWidth = fl > 0 ? 3 : 1.5; g.strokeRect(b.x + 0.5, b.y, b.w, b.h);
        g.fillStyle = C.text; g.font = '12px ' + MONO; g.textAlign = 'center';
        g.fillText(d < 0 ? 'bin_a' : 'bin_b (rename)', b.x + b.w / 2, b.y + b.h / 2 + 4);
        g.fillStyle = C.dim; g.font = '9px ' + MONO; g.fillText('// TODO: art', b.x + b.w / 2, b.y + b.h - 6);
        g.textAlign = 'left';
        return;
      }
      const grow = fl * 5;
      if (P === 1) {
        g.fillStyle = col; g.fillRect(b.x - grow, b.y - grow, b.w + grow * 2, b.h + grow * 2);
        g.fillStyle = C.text; g.font = 'bold 20px ' + MONO; g.textAlign = 'center';
        g.fillText(d < 0 ? 'FIX' : 'WONTFIX', b.x + b.w / 2, b.y + b.h / 2 + 7); g.textAlign = 'left';
        return;
      }
      // Test / Pre-release: a real bin with an open top and the kind's icon
      g.fillStyle = C.panel; rr(g, b.x - grow, b.y - grow, b.w + grow * 2, b.h + grow * 2, 10); g.fill();
      g.fillStyle = col; g.globalAlpha = P === 3 ? 0.18 : 0.14; g.fill(); g.globalAlpha = 1;
      g.strokeStyle = col; g.lineWidth = 3; g.stroke();
      g.fillStyle = col; rr(g, b.x - grow, b.y - grow, b.w + grow * 2, 10, 5); g.fill();
      drawIcon(g, d < 0 ? 'bug' : 'feat', b.x + b.w / 2, b.y + 42, 17, col);
      g.fillStyle = C.text; g.font = 'bold 19px ' + SANS; g.textAlign = 'center';
      g.fillText(d < 0 ? 'FIX' : 'WONTFIX', b.x + b.w / 2, b.y + 84);
      g.fillStyle = C.dim; g.font = '10px ' + SANS;
      g.fillText(d < 0 ? 'real bugs' : 'the rest', b.x + b.w / 2, b.y + 100);
      g.textAlign = 'left';
    }

    function drawLanes(g) {   // Pre-release: kanban columns behind everything
      g.fillStyle = C.red; g.globalAlpha = 0.05; g.fillRect(0, 24, BX0 - 6, 416);
      g.fillStyle = C.blue; g.fillRect(BX1 + 6, 24, W - BX1 - 6, 416); g.globalAlpha = 1;
      g.strokeStyle = C.line; g.lineWidth = 2;
      g.beginPath(); g.moveTo(BX0 - 6, 24); g.lineTo(BX0 - 6, 440); g.moveTo(BX1 + 6, 24); g.lineTo(BX1 + 6, 440); g.stroke();
      g.font = 'bold 11px ' + SANS; g.textAlign = 'center';
      g.fillStyle = C.red; g.fillText('IN PROGRESS: FIX', (BX0 - 6) / 2, 38);
      g.fillStyle = C.blue; g.fillText("CLOSED: WON'T FIX", (BX1 + 6 + W) / 2, 38);
      g.textAlign = 'left';
      // burndown (left lane)
      const bx = 10, by = 50, bw = 148, bh = 70;
      g.fillStyle = C.panel; rr(g, bx, by, bw, bh, 6); g.fill();
      g.fillStyle = C.dim; g.font = '8px ' + SANS; g.fillText('SPRINT BURNDOWN', bx + 6, by + 11);
      g.strokeStyle = C.line; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(bx + 8, by + 18); g.lineTo(bx + bw - 8, by + bh - 8); g.stroke(); g.setLineDash([]);
      const span = Math.max(20, time + 2);
      g.strokeStyle = C.green; g.lineWidth = 2; g.beginPath();
      const pts = burn.concat([{ t: time, rem: target - sorted }]);
      pts.forEach((p, i) => { const px = bx + 8 + (p.t / span) * (bw - 16), py = by + 18 + (p.rem / target) * (bh - 26); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.stroke();
      // streak meter (right lane)
      const sx = BX1 + 16, sy = 50, sw = W - BX1 - 26, sh = 70;
      g.fillStyle = C.panel; rr(g, sx, sy, sw, sh, 6); g.fill();
      g.fillStyle = C.dim; g.font = '8px ' + SANS; g.fillText('STREAK', sx + 6, sy + 11);
      const mult = Math.min(5, 1 + Math.floor(streak / 5)), segs = streak % 5;
      g.fillStyle = streak >= 5 ? C.amber : C.text; g.font = 'bold 22px ' + SANS; g.fillText('x' + mult, sx + 6, sy + 36);
      g.font = 'bold 11px ' + SANS; g.fillText(String(streak), sx + sw - 6 - g.measureText(String(streak)).width, sy + 34);
      for (let i = 0; i < 5; i++) { g.fillStyle = i < segs || (streak > 0 && segs === 0 && streak >= 5) ? C.amber : C.line; rr(g, sx + 6 + i * ((sw - 12) / 5), sy + 48, (sw - 12) / 5 - 3, 10, 2); g.fill(); }
    }

    function drawHud(g) {
      const y = H - 12;
      if (P === 0) {
        g.font = '10px ' + MONO; g.fillStyle = C.dim;
        log.forEach((l, i) => g.fillText('> ' + l, 8, H - 26 - (log.length - 1 - i) * 11));
        g.fillStyle = C.text; g.font = '12px ' + MONO;
        g.fillText('sorted: ' + sorted + '/' + target + '   sev: not implemented   // TODO score', 8, y);
        if (deathMsg > 0) { g.fillStyle = C.debug; g.font = 'bold 13px ' + MONO; g.textAlign = 'center'; g.fillText('ERR prod.ship(): bug in prod. clearing belt...', CX, 250); g.textAlign = 'left'; }
      } else if (P === 1) {
        g.fillStyle = C.amber; g.font = 'bold 14px ' + MONO;
        g.fillText('SORTED ' + sorted + '/' + target, 8, y);
        if (streak > 1) g.fillText('STREAK ' + streak, 190, y);
      } else {
        g.fillStyle = C.line; rr(g, 12, y - 8, 150, 8, 4); g.fill();
        g.fillStyle = C.green; rr(g, 12, y - 8, Math.max(8, 150 * sorted / target), 8, 4); g.fill();
        g.fillStyle = C.text; g.font = 'bold 12px ' + SANS; g.fillText(sorted + '/' + target, 170, y);
        if (P === 2 && streak > 1) { g.fillStyle = C.amber; g.fillText('streak ' + streak, 220, y); }
      }
      // card status
      let sx = 300; g.textAlign = 'left'; g.font = (P <= 1 ? '11px ' + MONO : '11px ' + SANS);
      const tags = [];
      if (hasStamp) tags.push(stampCd > 0 ? 'STAMP ' + stampCd.toFixed(1) + 's' : '[SPACE] STAMP READY');
      if (hasML) tags.push('ML ' + Math.max(0, mlT).toFixed(1) + 's');
      if (mergeEvery) tags.push('MERGE ' + charge + '/' + mergeEvery);
      g.fillStyle = C.dim;
      if (P >= 2) sx = 330;
      tags.forEach((s, i) => g.fillText(s, sx + (P >= 3 ? 40 : 0) + i * 110 - (tags.length > 2 ? 100 : 0), y));
    }

    function flyPos(f) {
      const d = f.dir, bc = binC(d), start = { x: f.x0, y: f.y0 };
      let u = f.u;
      if (!f.wrong) { const e = ease(u); return { x: lerp(start.x, bc.x, e), y: lerp(start.y, bc.y, e), sc: lerp(1, 0.55, e), rot: f.spin * e * 2 }; }
      const mid = { x: lerp(start.x, bc.x, 0.7), y: lerp(start.y, bc.y, 0.7) }, home = { x: CX, y: CONV_TOP + TH / 2 };
      if (u < 0.4) { const e = ease(u / 0.4); return { x: lerp(start.x, mid.x, e), y: lerp(start.y, mid.y, e), sc: 1, rot: f.spin * e * 1.5 }; }
      const e = ease((u - 0.4) / 0.6);
      return { x: lerp(mid.x, home.x, e), y: lerp(mid.y, home.y, e) - Math.sin(e * Math.PI) * 40, sc: 1, rot: f.spin * 1.5 * (1 - e) };
    }

    // ------------------------------------------------------------ instance
    if (FV.debug) FV.debug.triage = () => ({ tickets: tickets.map(t => ({ kind: t.kind, dest: KINDS[t.kind].dest, y: t.y, gold: t.gold })), active: act() ? { kind: act().kind, dest: KINDS[act().kind].dest, y: act().y } : null, sorted, target, streak, stampCd, mlT, TH, flying: flying.length });
    return {
      update,
      focus() { return { x: CX, y: act() ? Math.min(act().y, PRODY - 40) : 220 }; },
      draw(g) {
        g.textBaseline = 'alphabetic';
        if (P === 3) {
          const lx = W / 2 + Math.cos(time * 0.4) * 160, ly = H / 2 + Math.sin(time * 0.5) * 80;
          const gr = g.createRadialGradient(lx, ly, 10, lx, ly, 280); gr.addColorStop(0, C.blue); gr.addColorStop(1, C.bg);
          g.globalAlpha = 0.1; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
          drawLanes(g);
        }
        drawBelt(g); drawZone(g); drawProd(g); drawBin(g, -1); drawBin(g, 1);
        for (let i = tickets.length - 1; i >= 0; i--) {
          const t = tickets[i];
          drawTicket(g, t, xOf(t), t.y, { front: i === 0 && t.y >= ZONE, alpha: t.y < ZONE ? 0.65 : 1 });
        }
        if (act() && P >= 2) {   // active marker
          const t = act(), d = KINDS[t.kind].dest;
          g.fillStyle = C.text; g.globalAlpha = 0.7 + 0.3 * Math.sin(time * 8);
          const ax = CX + d * (TW / 2 + TIP + 18);
          g.beginPath(); g.moveTo(ax + d * 8, t.y); g.lineTo(ax - d * 4, t.y - 7); g.lineTo(ax - d * 4, t.y + 7); g.fill(); g.globalAlpha = 1;
        }
        for (const f of flying) { const p = flyPos(f); drawTicket(g, f.t, p.x, p.y, { sc: p.sc, rot: p.rot, alpha: f.wrong ? 1 : 1 - 0.3 * f.u }); }
        if (P >= 3) {
          for (const c of confetti) { g.save(); g.translate(c.x, c.y); g.rotate(c.r); g.fillStyle = c.c; g.globalAlpha = Math.min(1, c.life); g.fillRect(-3, -2, 6, 4); g.restore(); }
          g.globalAlpha = 1;
          if (banner > 0) {
            g.save(); g.translate(CX, 215); const s = 1 + Math.max(0, banner - 1.1) * 2; g.scale(s, s);
            g.globalAlpha = Math.min(1, banner * 2); g.fillStyle = C.bg; rr(g, -130, -22, 260, 40, 8); g.fill();
            g.strokeStyle = C.amber; g.lineWidth = 3; g.stroke();
            g.fillStyle = C.amber; g.font = 'bold 22px ' + SANS; g.textAlign = 'center'; g.fillText(bannerText, 0, 8); g.restore();
          }
        }
        drawHud(g);
        g.textAlign = 'left'; g.globalAlpha = 1;
      },
    };
  },
});

FV.registerPerk({
  id: 'triage_ml', game: 'triage', tag: 'mixed', max: 1,
  name: 'Machine learning',
  desc: 'Every 3 seconds the front ticket sorts itself. It is right three times out of four.',
});
FV.registerPerk({
  id: 'triage_hotfix', game: 'triage', tag: 'good', max: 2,
  name: 'Hotfix branch',
  desc: 'Fixing a bug also fixes the next two bugs on the belt.',
});
FV.registerPerk({
  id: 'triage_stamp', game: 'triage', tag: 'good', max: 1,
  name: 'Rubber stamp',
  desc: 'Press Space to sort the front ticket correctly. Recharges in 7 seconds.',
});
