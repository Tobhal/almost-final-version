/* BEAT: a four-lane rhythm game whose Alpha has no music at all.
 *
 * Notes scroll down four lanes (Left, Down, Up, Right) and the player presses the matching arrow
 * as a note crosses the hit line. The notes ARE the melody of a short original tune (8 bars in
 * C major, MELODY below), so a clean run plays the song. All timing is judged against the game's
 * own beat clock (songTime, advanced only in update(dt)), never against real time.
 *
 * The four builds (ctx.polish):
 *   0 Alpha        Outlined columns labelled lane[0]..lane[3], notes are boxes with the key name in
 *                  them, a dashed hitbox labelled "hit_y = 400", a debug panel and log. No sound and
 *                  no judgement text: the "song" is a box labelled AUDIO_TODO that flashes on each beat.
 *   1 Beta         Flat loud arrow shapes, a placeholder metronome (one square beep per beat), crude
 *                  OK / MISS text, a flat stability bar. New: golden notes.
 *   2 Test         Proper arrow sprites, scrolling beat lines, combo counter, fading judgements,
 *                  denser charts (off-beat eighth notes), a bass line, and every hit plays its melody note.
 *   3 Pre-release  The full band (kick, hats, bass line, chord stabs) with the player's hits as the lead,
 *                  so a good run sounds like a song and a miss leaves a hole in it. Pulsing stage,
 *                  sweeping spotlights, lane flashes, an equaliser and a crowd that reacts to the combo.
 *                  Showy extra: FEVER mode at a 16 combo (double score, lights go wild).
 *
 * The engine's own Pre-release music is off (music: false); every note is ctx.note(), which the engine
 * keeps silent in Alpha, a square beep in Beta and a soft tone from Test on.
 *
 * What costs a life: a stability meter. Missed notes drain it, stray presses drain it a little, hits
 * refill it. One isolated miss never empties it. When it empties: ctx.hurt(), then it refills and the
 * next two beats are cleared as a rest. The chart loops until the goal is met, so the stage cannot stall.
 *
 * How it reads the shared stats:
 *   playerSpeed  "hi-speed": how fast notes scroll at the same tempo. Faster spreads notes further apart
 *                (easier to read) but they appear later (less warning). Lead time 1.75 s / playerSpeed.
 *   worldSpeed   tempo of the song (and a little scroll speed with it)
 *   goal         notes needed to clear the stage
 *   size         width of the hit window, in time and on screen (bigger is kinder here)
 *   multi        chords: a share of notes get a second note in another lane. More to hit, more progress
 *                per beat and 1.5x score per chord note, and twice the drain when you miss both.
 *   magnet       a slightly early or late press (35 ms per point beyond the window) is nudged into a hit
 *   power        each hit counts for more progress (+25% per point) and more score
 *   luck         golden notes (from Beta on) appear more often; worth 3 notes and a big stability refill
 */
(function () {
  'use strict';

  const LANES = ['left', 'down', 'up', 'right'];
  const KEYNAME = ['LEFT', 'DOWN', 'UP', 'RIGHT'];
  const ANG = [Math.PI, Math.PI / 2, -Math.PI / 2, 0];
  const FONT = 'ui-monospace, Menlo, Consolas, monospace';

  // The tune (original): 8 bars x 8 eighth-note slots, scale degree in C major (0 = C5) or -1 for a rest.
  const _ = -1;
  const MELODY = [
    [2, _, 4, _, 5, _, 4, 2],
    [1, _, 2, _, 0, _, _, _],
    [5, _, 7, 6, 5, _, 4, _],
    [4, _, 2, 3, 1, _, 0, _],
    [0, _, 2, 4, 7, _, 4, _],
    [5, _, 4, _, 2, 3, 2, 1],
    [2, _, 4, _, 5, 4, 5, 7],
    [6, _, 4, _, 0, _, _, _],
  ];
  const SCALE = [523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5];
  const LANE_OF = [0, 0, 1, 1, 2, 2, 3, 3];        // low notes left, high notes right
  // Backing harmony per bar: C G Am G C Am F G. [root, third, fifth] in Hz (bass octave).
  const CHORDS = [
    [130.81, 164.81, 196.0], [98.0, 123.47, 146.83], [110.0, 130.81, 164.81], [98.0, 123.47, 146.83],
    [130.81, 164.81, 196.0], [110.0, 130.81, 164.81], [87.31, 110.0, 130.81], [98.0, 123.47, 146.83],
  ];

  FV.registerGame({
    id: 'beat',
    title: 'BEAT',
    controls: 'Arrow keys as the notes hit the line',
    goal: 'Press the arrow as each note crosses the line.',
    music: false,
    // Input lag and darkness over the incoming notes would make timing unfair; a mirrored screen
    // would make every arrow glyph point at the wrong key (a lie, not a twist).
    noMutators: ['lag', 'dark', 'mirror'],
    changelog: [null, 'a metronome, golden notes', 'the melody plays on hits, combos, eighth notes',
      'the full band, a crowd, FEVER mode'],
    chatter: [
      ['Mum: Lovely music, dear.', 'Jonas: is my sound broken?', 'Ida: the box says AUDIO_TODO',
       'Dad: Volume is at max. Nothing.', 'Gran: I like the quiet ones.', 'Jonas: rhythm game, no rhythm',
       'Ida: I tapped to the pink box', 'Mum: Is it a typing game?', 'Jonas: hit_y = 400. thanks I guess',
       'Dad: Which song is it meant to be?', 'Ida: I hummed my own song', 'Gran: Very peaceful. No music.',
       'Jonas: "stablity" is spelt wrong'],
      ['user882: metronome simulator 2/10', 'xX_d4nce_Xx: beep beep beep beep', 'forum: is the song just a beep?',
       'user17: OK. OK. OK. MISS. OK.', 'anon: needs licensed music', 'user403: arrows are too arrowy',
       'user403: update: arrows fine', 'reddit: gold notes are OP', 'user9: gold notes are useless',
       'user221: my cat hates the beep', 'forum: when K-pop DLC', 'user5: muted it. same game'],
      ['QA-3101: song exists now. verify', 'QA-3115: melody only plays on hit', 'QA-3116: re 3115: by design',
       'QA-3122: combo resets on miss. ok', 'QA-3140: bass 1 bar late? no.', 'QA-3151: arrow sprites too nice',
       'QA-3160: AUDIO_TODO box removed', 'QA-3177: request: lyrics (P4)', 'QA-3189: hit window generous. ok',
       'QA-3194: tester started dancing'],
      ['"Now with music!" - BeatWeekly', '"The crowd is real. Probably."', '"FEVER mode cured my fever."',
       '"I heard it. I heard the song."', '"Toe-tapping." - Rhythm Digest', '"A bop for the ages."',
       '"Final Version? Final Remix."', '"Turn it up." - every preview', '"Ten out of ten beats per beat."',
       '"It finally makes sense."'],
    ],

    create(ctx) {
      const { util, stats } = ctx;
      const C = ctx.colors, P = ctx.polish, W = ctx.W, H = ctx.H, D = ctx.difficulty;
      const power = stats.power || 0, luck = stats.luck || 0, magnet = stats.magnet || 0;
      const hasDemo = ctx.has('beat_demo') > 0, hasDouble = ctx.has('beat_doubletime') > 0, hasAny = ctx.has('beat_anykey') > 0;

      // ---- timing
      const bpm = util.clamp(92 * (1 + (D - 1) * 0.3) * stats.worldSpeed * (hasDouble ? 1.4 : 1), 66, 180);
      const beatDur = 60 / bpm, slotDur = beatDur / 2, barDur = beatDur * 4;
      const lead = util.clamp(1.75 / (stats.playerSpeed * Math.sqrt(stats.worldSpeed)), 0.85, 3.2);
      const HIT_Y = 400, TOP = 20;
      const pps = (HIT_Y - TOP) / lead;                         // scroll speed, px per second of song time
      const win = util.clamp(0.13 * stats.size, 0.07, 0.26);    // hit window, +- seconds
      const magWin = 0.035 * magnet;                            // nudged-into-a-hit margin beyond the window
      const perfectWin = Math.min(0.045, win * 0.45);
      const band = win * pps;                                   // hit window drawn on screen, +- px

      // ---- chart
      const offChance = P >= 3 ? util.clamp(0.65 + 0.5 * (D - 1), 0, 1)
        : P === 2 ? util.clamp(0.35 + 0.5 * (D - 1), 0, 0.9)
        : util.clamp((D - 1.3) * 0.6, 0, 0.4);
      const chordChance = util.clamp(0.22 * (stats.multi - 1), 0, 0.66);
      const goldChance = P >= 1 ? util.clamp(0.05 + 0.06 * luck, 0, 0.3) : 0;
      const startBar = P % 2 === 0 ? 0 : 4;                     // Beta and Pre-release open on the second phrase
      const target = Math.max(6, Math.round([32, 34, 38, 44][P] * stats.goal));
      const perHit = (1 + 0.25 * power) * (hasDouble ? 2 : 1);

      // ---- stability
      const missCost = 0.2 + 0.05 * (D - 1), strayCost = 0.07, hitGain = 0.05;

      const LX = [0, 1, 2, 3].map(i => W / 2 + (i - 1.5) * 72), LW = 64;
      const FIELD_L = LX[0] - LW / 2 - 4, FIELD_R = LX[3] + LW / 2 + 4;
      const laneColor = i => [C.purple, C.blue, C.green, C.red][i];

      let songTime = -barDur - 0.3, time = 0, done = false;
      let notes = [], nid = 0, genBars = 0, nextSlot = -8;
      let progress = 0, hits = 0, misses = 0, strays = 0, combo = 0, best = 0, stability = 1;
      let fever = false, lastBeat = -99, beatNo = 0, restUntil = -99, anyReadyAt = -99;
      let judge = null;                                          // { text, color, at }
      const laneFlash = [0, 0, 0, 0], laneHeld = [0, 0, 0, 0], eq = new Array(24).fill(0);
      const log = [], audioLog = [];
      const say = m => { if (P === 0) { log.push(m); if (log.length > 5) log.shift(); } };

      // ---------------------------------------------------------------- music
      function play(f, dur, vol, kind, slot) {
        ctx.note(f, dur, vol);
        const b = util.clamp(Math.floor(Math.log2(f / 55) * 4), 0, eq.length - 1);
        eq[b] = Math.min(1, eq[b] + 0.35 + 0.4 * (vol || 1));
        if (audioLog.length > 600) audioLog.shift();
        audioLog.push({ kind, f, slot, at: songTime, due: slot === undefined ? songTime : slot * slotDur });
      }
      const barIndex = s => Math.floor(s / 8);
      const melodyBar = k => ((k + startBar) % 8 + 8) % 8;

      // Called when the beat clock reaches eighth-note slot s (negative slots are the count-in bar).
      function playSlot(s) {
        const pos = ((s % 8) + 8) % 8, onBeat = pos % 2 === 0;
        if (onBeat) { lastBeat = s * slotDur; beatNo = pos / 2; }
        if (P === 0) return;                                     // AUDIO_TODO
        const ch = CHORDS[melodyBar(barIndex(s))];
        if (P === 1) { if (onBeat) play(pos === 0 ? 1320 : 880, 0.03, 1, 'click', s); return; }
        if (P === 2) {
          if (onBeat) play(1760, 0.025, 0.3, 'click', s);
          if (s >= 0 && (pos === 0 || pos === 4)) play(ch[0], beatDur * 1.6, 0.8, 'bass', s);
          return;
        }
        // Pre-release: the full band.
        if (onBeat) play(62, 0.12, 1.3, 'kick', s);
        else play(3520, 0.02, 0.18, 'hat', s);
        if (s < 0) return;
        const BASSLINE = [0, 0, 2, 0, 0, 0, 2, 1];               // root/fifth walk on eighths
        const bf = BASSLINE[pos] === 2 ? ch[2] : BASSLINE[pos] === 1 ? ch[1] : ch[0];
        play(bf, slotDur * 0.9, 0.55, 'bass', s);
        if (pos === 2 || pos === 6) { play(ch[1] * 2, slotDur * 0.8, 0.22, 'stab', s); play(ch[2] * 2, slotDur * 0.8, 0.22, 'stab', s); }
      }

      // ---------------------------------------------------------------- chart
      function genBar(k) {
        const row = MELODY[melodyBar(k)];
        for (let pos = 0; pos < 8; pos++) {
          const deg = row[pos];
          if (deg < 0) continue;
          const off = pos % 2 === 1;
          if (k === 0 && pos !== 0 && pos !== 4) continue;       // the first bar is two notes, always
          if (off && Math.random() >= offChance) continue;
          const t = (k * 8 + pos) * slotDur, lane = LANE_OF[deg];
          const n = { id: nid++, t, lane, deg, gold: Math.random() < goldChance, chord: false, state: 0, dt: 0 };
          notes.push(n);
          if (chordChance > 0 && k > 0 && !off && Math.random() < chordChance) {
            const d2 = deg >= 2 ? deg - 2 : deg + 2;
            let l2 = LANE_OF[d2]; if (l2 === lane) l2 = (lane + 2) % 4;
            n.chord = true;
            notes.push({ id: nid++, t, lane: l2, deg: d2, gold: false, chord: true, state: 0, dt: 0 });
          }
        }
      }
      const demoLane = t => Math.floor(Math.max(0, t) / barDur) % 4;

      // ---------------------------------------------------------------- judging
      function setJudge(text, color) { judge = { text, color, at: time }; }

      function hit(n, how) {
        const dt = songTime - n.t;
        n.state = 1; n.dt = dt;
        const auto = how === 'demo';
        const perfect = Math.abs(dt) <= perfectWin, nudged = Math.abs(dt) > win;
        hits++;
        progress += perHit + (n.gold ? 2 * (hasDouble ? 2 : 1) : 0);
        stability = Math.min(1, stability + (n.gold ? 0.25 : perfect ? 0.07 : hitGain));
        combo++; best = Math.max(best, combo);
        if (P >= 3 && !fever && combo >= 16) {
          fever = true; ctx.toast('FEVER!'); ctx.sfx('bonus'); ctx.fx.shake(5);
        }
        if (!auto) {
          let pts = (perfect ? 15 : 10) + 5 * power;
          if (n.chord) pts *= 1.5;
          if (n.gold) pts += 30;
          if (P >= 2) pts += Math.floor(Math.min(combo, 60) / 10) * 5;
          if (fever) pts *= 2;
          ctx.addScore(Math.round(pts));
        }
        // sound: from Test on, every hit plays its own melody note (the lead)
        if (P >= 2) play(SCALE[n.deg], P === 3 ? slotDur * 1.8 : slotDur * 1.5, n.chord ? 0.6 : 0.9, 'lead');
        else if (P === 1) ctx.sfx('pickup');
        if (n.gold) ctx.sfx('bonus');
        const y = HIT_Y;
        laneFlash[n.lane] = 1;
        ctx.fx.burst(LX[n.lane], y, n.gold ? C.amber : laneColor(n.lane), n.gold ? 14 : perfect ? 8 : 5);
        if (n.gold) { ctx.fx.text(LX[n.lane], y - 30, P === 1 ? 'GOLD x3' : '+3 golden', C.amber); ctx.fx.shake(3); }
        if (P === 1) setJudge(nudged ? 'OK?' : 'OK', C.green);
        else if (P === 2) setJudge(auto ? 'DEMO' : nudged ? 'NUDGED' : perfect ? 'GREAT' : 'GOOD', perfect ? C.green : C.blue);
        else if (P === 3) setJudge(auto ? 'DEMO' : nudged ? 'NUDGED' : perfect ? 'PERFECT' : Math.abs(dt) < win * 0.7 ? 'GREAT' : 'GOOD',
          perfect ? C.amber : C.green);
        say((auto ? 'auto' : 'hit') + ' lane[' + n.lane + '] dt=' + (dt >= 0 ? '+' : '') + dt.toFixed(3));
        if (n.chord) say('  ^ chord');
        ctx.setProgress(progress / target);
        if (progress >= target) { done = true; ctx.win(); }
      }

      function drain(amount, why) {
        stability -= amount;
        if (stability > 0) return;
        stability = 0;
        ctx.fx.shake(8);
        say('stablity<=0 -> hurt()');
        if (!ctx.hurt()) { done = true; return; }
        stability = 1; combo = 0; fever = false;
        restUntil = songTime + beatDur * 2;
        for (const n of notes) if (n.state === 0 && n.t < restUntil + win) n.state = 3;   // a beat of rest
        if (P === 1) setJudge('REST', C.text);
        else if (P >= 2) setJudge('REST', C.dim);
        say('refill. rest until ' + restUntil.toFixed(2));
      }

      function miss(n) {
        n.state = 2; misses++;
        if (combo >= 10 && P >= 2) ctx.fx.text(LX[n.lane], HIT_Y - 40, 'combo lost', C.dim);
        combo = 0;
        if (fever) { fever = false; }
        if (P === 1) { setJudge('MISS', C.red); ctx.sfx('bounce'); }
        else if (P >= 2) { setJudge('MISS', C.red); play(82.4, 0.09, 0.5, 'thud'); }
        say('miss lane[' + n.lane + ']');
        drain(missCost * (n.gold ? 0.5 : 1), 'miss');
      }

      function press(lane) {
        laneHeld[lane] = time;
        if (hasDemo && lane === demoLane(songTime)) return;      // the demo lane plays itself
        let best = null, bd = 1e9;
        for (const n of notes) {
          if (n.state !== 0 || n.lane !== lane) continue;
          const d = Math.abs(n.t - songTime);
          if (d < bd) { bd = d; best = n; }
        }
        if (best && bd <= win + magWin) return hit(best, 'press');
        if (songTime < restUntil) return;
        strays++;
        say('stray press lane[' + lane + ']');
        if (P >= 1) ctx.fx.text(LX[lane], HIT_Y + 26, 'x', C.dim);
        drain(strayCost, 'stray');
      }

      function anyKey() {
        if (songTime < anyReadyAt) return;
        let best = null, bd = 1e9;
        for (const n of notes) {
          if (n.state !== 0 || (hasDemo && n.lane === demoLane(n.t))) continue;
          const d = Math.abs(n.t - songTime);
          if (d < bd) { bd = d; best = n; }
        }
        if (!best || bd > win + magWin) return;
        anyReadyAt = songTime + barDur;
        ctx.fx.text(LX[best.lane], HIT_Y - 56, P === 0 ? 'anykey()' : 'ANY KEY', C.amber);
        hit(best, 'any');
      }

      // ---------------------------------------------------------------- drawing helpers
      const noteY = n => HIT_Y - (n.t - songTime) * pps;
      const sinceBeat = () => songTime - lastBeat;
      const ARROW = [[1, 0], [0.05, -0.95], [0.05, -0.42], [-0.9, -0.42], [-0.9, 0.42], [0.05, 0.42], [0.05, 0.95]];
      function arrowPath(g, x, y, s, lane) {
        const a = ANG[lane], ca = Math.cos(a), sa = Math.sin(a);
        g.beginPath();
        ARROW.forEach(([px, py], i) => {
          const X = x + (px * ca - py * sa) * s, Y = y + (px * sa + py * ca) * s;
          i ? g.lineTo(X, Y) : g.moveTo(X, Y);
        });
        g.closePath();
      }
      function roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
      }
      function center(g, text, x, y) { g.textAlign = 'center'; g.fillText(text, x, y); g.textAlign = 'left'; }
      const visible = n => { const y = noteY(n); return y > -40 && y < H + 40; };
      const isDemo = n => hasDemo && n.lane === demoLane(n.t);

      // ---- Alpha: programmer art and AUDIO_TODO
      function drawAlpha(g) {
        g.lineWidth = 1; g.font = '10px ' + FONT;
        for (let i = 0; i < 4; i++) {
          g.strokeStyle = C.dim; g.strokeRect(LX[i] - LW / 2 + 0.5, TOP + 0.5, LW, H - TOP - 4);
          g.fillStyle = C.dim; center(g, 'lane[' + i + ']', LX[i], TOP + 14);
          g.fillStyle = C.text; center(g, KEYNAME[i], LX[i], HIT_Y + 34);
          if (time - laneHeld[i] < 0.15) { g.fillStyle = C.amber; center(g, '[pressed]', LX[i], HIT_Y + 48); }
          if (hasDemo && i === demoLane(songTime)) { g.fillStyle = C.debug; center(g, 'autoplay=1', LX[i], TOP + 28); }
        }
        // the hitbox nobody has drawn yet
        g.strokeStyle = C.amber; g.setLineDash([4, 3]);
        g.strokeRect(FIELD_L + 0.5, HIT_Y - band + 0.5, FIELD_R - FIELD_L, band * 2); g.setLineDash([]);
        g.strokeStyle = C.debug; g.beginPath(); g.moveTo(FIELD_L - 6, HIT_Y + 0.5); g.lineTo(FIELD_R + 6, HIT_Y + 0.5); g.stroke();
        g.fillStyle = C.debug; g.fillText('hit_y = 400', FIELD_R + 10, HIT_Y + 4);
        g.fillStyle = C.amber; g.fillText('window +-' + Math.round((win + magWin) * 1000) + 'ms', FIELD_R + 10, HIT_Y - band - 2);

        for (const n of notes) {
          if (n.state === 1 || n.state === 3 || !visible(n)) continue;
          const y = noteY(n), x = LX[n.lane];
          g.strokeStyle = n.state === 2 ? C.dim : C.text; g.strokeRect(x - 26.5, y - 13.5, 53, 27);
          g.fillStyle = n.state === 2 ? C.dim : C.text; g.font = 'bold 11px ' + FONT; center(g, KEYNAME[n.lane], x, y + 4);
          g.font = '8px ' + FONT; g.fillStyle = C.dim; g.fillText('#' + n.id + (isDemo(n) ? ' auto' : ''), x + 28, y - 6);
        }

        // AUDIO_TODO: the song, as far as Alpha is concerned
        const on = sinceBeat() >= 0 && sinceBeat() < 0.11;
        const bx = 18, by = 150, bw = 146, bh = 104;
        if (on) { g.fillStyle = C.debug; g.fillRect(bx, by, bw, bh); }
        g.strokeStyle = C.debug; g.lineWidth = 2; g.strokeRect(bx, by, bw, bh); g.lineWidth = 1;
        g.fillStyle = on ? C.bg : C.debug; g.font = 'bold 18px ' + FONT; center(g, 'AUDIO_TODO', bx + bw / 2, by + 42);
        g.font = '10px ' + FONT; center(g, '// music goes here', bx + bw / 2, by + 62);
        center(g, 'beat ' + (beatNo + 1) + '/4', bx + bw / 2, by + 84);
        g.fillStyle = C.dim; g.fillText('play along to the box', bx, by + bh + 16);

        // debug panel
        g.fillStyle = C.text; g.font = '10px ' + FONT;
        const bars = Math.round(stability * 10);
        const lines = ['bpm = ' + bpm.toFixed(1), 'songTime = ' + songTime.toFixed(2), 'lead = ' + lead.toFixed(2) + 's',
          'stablity = ' + stability.toFixed(2), '[' + '#'.repeat(bars) + '-'.repeat(10 - bars) + ']',
          'notes: ' + Math.floor(progress) + '/' + target, 'miss: ' + misses + ' stray: ' + strays, 'combo: // TODO',
          'judge: // TODO'];
        if (hasAny) lines.push('anykey: ' + (songTime >= anyReadyAt ? 'ready' : 'cooldown'));
        lines.forEach((l, i) => g.fillText(l, FIELD_R + 10, 60 + i * 14));
        g.fillStyle = C.dim;
        log.forEach((l, i) => g.fillText('> ' + l, 8, H - 22 - (log.length - 1 - i) * 12));
        g.fillStyle = C.text; g.font = '12px ' + FONT;
        g.fillText('notes: ' + Math.floor(progress) + '/' + target, 8, H - 8);
      }

      // ---- Beta: flat loud shapes and a metronome
      function drawBeta(g) {
        for (let i = 0; i < 4; i++) {
          g.fillStyle = C.panel; g.fillRect(LX[i] - LW / 2, TOP, LW, H - TOP);
          if (hasDemo && i === demoLane(songTime)) { g.fillStyle = C.amber; g.font = 'bold 12px ' + FONT; center(g, 'DEMO', LX[i], TOP + 16); }
        }
        g.fillStyle = C.line; g.fillRect(FIELD_L, HIT_Y - band, FIELD_R - FIELD_L, band * 2);
        g.fillStyle = C.text; g.fillRect(FIELD_L, HIT_Y - 2, FIELD_R - FIELD_L, 4);
        for (let i = 0; i < 4; i++) {
          const held = time - laneHeld[i] < 0.12;
          g.fillStyle = held ? laneColor(i) : C.dim; arrowPath(g, LX[i], HIT_Y, 22, i); g.fill();
        }
        for (const n of notes) {
          if (n.state === 1 || n.state === 3 || !visible(n)) continue;
          const y = noteY(n);
          g.fillStyle = n.state === 2 ? C.line : n.gold ? C.amber : laneColor(n.lane);
          g.globalAlpha = isDemo(n) ? 0.35 : 1;
          arrowPath(g, LX[n.lane], y, 22, n.lane); g.fill(); g.globalAlpha = 1;
          if (n.gold && n.state === 0) { g.fillStyle = C.bg; g.font = 'bold 10px ' + FONT; center(g, 'x3', LX[n.lane], y + 4); }
        }
        // the metronome
        const on = sinceBeat() >= 0 && sinceBeat() < 0.1;
        g.fillStyle = C.text; g.font = 'bold 11px ' + FONT; g.fillText('metronome.wav', 22, 140);
        g.fillStyle = on ? C.amber : C.panel; g.fillRect(22, 148, 136, 80);
        g.fillStyle = on ? C.bg : C.dim; g.font = 'bold 28px ' + FONT; center(g, 'BEEP', 90, 199);
        g.fillStyle = C.red; g.font = 'bold 11px ' + FONT; g.fillText('music: coming soon!', 22, 248);
        // stability
        g.fillStyle = C.text; g.font = 'bold 12px ' + FONT; g.fillText('STABILITY', 486, 140);
        g.fillStyle = C.panel; g.fillRect(486, 148, 132, 20);
        g.fillStyle = stability > 0.4 ? C.green : C.red; g.fillRect(486, 148, 132 * stability, 20);
        if (hasAny) { g.fillStyle = songTime >= anyReadyAt ? C.amber : C.dim; g.fillText('SPACE: ' + (songTime >= anyReadyAt ? 'READY' : 'WAIT'), 486, 196); }
        if (judge && time - judge.at < 0.35) {
          g.fillStyle = judge.color; g.font = 'bold 36px ' + FONT; center(g, judge.text, W / 2, 250);
        }
        g.fillStyle = C.amber; g.font = 'bold 14px ' + FONT;
        g.fillText('NOTES ' + Math.floor(progress) + '/' + target, 8, H - 9);
      }

      // ---- Test and Pre-release: the designed look
      function drawStage(g) {
        // Pre-release only: pulsing stage, spotlights, equaliser, crowd
        const pulse = Math.max(0, 1 - sinceBeat() / (beatDur * 0.8));
        if (P === 3) {
          const grad = g.createRadialGradient(W / 2, HIT_Y, 20, W / 2, HIT_Y, 420);
          grad.addColorStop(0, fever ? C.purple : C.blue); grad.addColorStop(1, C.bg);
          g.globalAlpha = 0.08 + 0.14 * pulse * (fever ? 1.6 : 1); g.fillStyle = grad; g.fillRect(0, 0, W, H);
          const sweep = time * (fever ? 1.6 : 0.6);
          for (const [ox, col, ph] of [[60, C.purple, 0], [W - 60, C.blue, 2], [W / 2, C.amber, 4]]) {
            if (ph === 4 && !fever) continue;
            const ang = Math.PI / 2 + Math.sin(sweep + ph) * 0.55;
            g.globalAlpha = 0.07; g.fillStyle = col; g.beginPath(); g.moveTo(ox, -10);
            g.lineTo(ox + Math.cos(ang - 0.13) * 700, -10 + Math.sin(ang - 0.13) * 700);
            g.lineTo(ox + Math.cos(ang + 0.13) * 700, -10 + Math.sin(ang + 0.13) * 700); g.closePath(); g.fill();
          }
          g.globalAlpha = 1;
          // equaliser on both sides
          for (let i = 0; i < 12; i++) {
            const v = (eq[i * 2] + eq[i * 2 + 1]) / 2, h = 6 + v * 150;
            g.fillStyle = i < 4 ? C.purple : i < 8 ? C.blue : C.green; g.globalAlpha = 0.55;
            g.fillRect(14 + i * 13, 420 - h, 10, h);
            g.fillRect(W - 24 - i * 13, 420 - h, 10, h);
          }
          g.globalAlpha = 1;
          // the crowd: arms go up with the combo, everyone jumps on the beat
          const hype = Math.min(1, combo / 16);
          for (let i = 0; i < 22; i++) {
            const side = i < 11 ? 0 : 1, k = i % 11;
            const x = side ? W - 14 - k * 15 : 14 + k * 15, seed = (i * 37) % 7;
            const jump = pulse * hype * (6 + seed) * ((i + beatNo) % 2 ? 1 : 0.5);
            const y = 466 - jump - (seed % 3) * 3;
            g.fillStyle = C.dim; g.globalAlpha = 0.3 + 0.25 * hype;
            g.beginPath(); g.arc(x, y - 18, 6, 0, Math.PI * 2); g.fill();
            roundRect(g, x - 7, y - 12, 14, 30, 5); g.fill();
            if (hype > 0.25) {
              g.strokeStyle = C.dim; g.lineWidth = 3; g.beginPath();
              const up = 8 + hype * 12;
              g.moveTo(x - 6, y - 8); g.lineTo(x - 10, y - 8 - up); g.moveTo(x + 6, y - 8); g.lineTo(x + 10, y - 8 - up); g.stroke();
            }
            g.globalAlpha = 1;
          }
        }

        // lanes
        for (let i = 0; i < 4; i++) {
          g.fillStyle = C.panel; g.globalAlpha = 0.9;
          roundRect(g, LX[i] - LW / 2, TOP, LW, H - TOP - 6, 8); g.fill();
          g.globalAlpha = 1;
          if (P === 3 && laneFlash[i] > 0) {
            const lg = g.createLinearGradient(0, HIT_Y, 0, TOP);
            lg.addColorStop(0, laneColor(i)); lg.addColorStop(1, C.bg);
            g.globalAlpha = 0.45 * laneFlash[i]; g.fillStyle = lg; g.fillRect(LX[i] - LW / 2, TOP, LW, HIT_Y - TOP); g.globalAlpha = 1;
          }
          if (fever) { g.strokeStyle = laneColor((i + Math.floor(time * 6)) % 4); g.lineWidth = 2; roundRect(g, LX[i] - LW / 2, TOP, LW, H - TOP - 6, 8); g.stroke(); }
          if (hasDemo && i === demoLane(songTime)) {
            g.fillStyle = C.amber; g.font = 'bold 11px ' + FONT; center(g, 'DEMO', LX[i], TOP + 16);
          }
        }
        // scrolling beat lines (bar lines stronger)
        const firstBeat = Math.ceil((songTime - 0.3) / beatDur), lastBeatVis = Math.floor((songTime + lead + 0.2) / beatDur);
        for (let b = firstBeat; b <= lastBeatVis; b++) {
          const y = HIT_Y - (b * beatDur - songTime) * pps;
          if (y < TOP || y > H - 8) continue;
          g.fillStyle = C.line; g.globalAlpha = b % 4 === 0 ? 0.9 : 0.4;
          g.fillRect(FIELD_L + 4, y - (b % 4 === 0 ? 1 : 0.5), FIELD_R - FIELD_L - 8, b % 4 === 0 ? 2 : 1);
        }
        g.globalAlpha = 1;
        // hit window and line
        g.fillStyle = C.text; g.globalAlpha = 0.06; roundRect(g, FIELD_L, HIT_Y - band, FIELD_R - FIELD_L, band * 2, 6); g.fill();
        g.globalAlpha = P === 3 ? 0.6 + 0.4 * pulse : 0.6; g.fillStyle = C.text; g.fillRect(FIELD_L, HIT_Y - 1, FIELD_R - FIELD_L, 2);
        g.globalAlpha = 1;
        // receptors
        for (let i = 0; i < 4; i++) {
          const held = time - laneHeld[i], s = 21 * (held < 0.1 ? 1.12 - held : 1);
          g.lineWidth = 3; g.lineJoin = 'round';
          g.strokeStyle = laneColor(i); g.globalAlpha = held < 0.12 ? 1 : 0.55;
          arrowPath(g, LX[i], HIT_Y, s, i); g.stroke();
          if (held < 0.12) { g.fillStyle = laneColor(i); g.globalAlpha = 0.25; g.fill(); }
          g.globalAlpha = 1; g.lineJoin = 'miter';
        }
        // chord connectors
        g.lineWidth = 3;
        for (const n of notes) {
          if (!n.chord || n.state !== 0 || !visible(n)) continue;
          const m = notes.find(o => o !== n && o.t === n.t && o.chord && o.state === 0);
          if (m && m.lane > n.lane) {
            g.strokeStyle = C.dim; g.globalAlpha = 0.6; g.beginPath();
            g.moveTo(LX[n.lane], noteY(n)); g.lineTo(LX[m.lane], noteY(n)); g.stroke(); g.globalAlpha = 1;
          }
        }
        // notes: arrow sprites with an outline and a highlight
        for (const n of notes) {
          if (n.state === 1 || n.state === 3 || !visible(n)) continue;
          const y = noteY(n), x = LX[n.lane], col = n.gold ? C.amber : laneColor(n.lane);
          g.globalAlpha = n.state === 2 ? 0.25 : isDemo(n) ? 0.35 : 1;
          g.lineJoin = 'round';
          arrowPath(g, x, y, 22, n.lane);
          g.fillStyle = col; g.fill(); g.strokeStyle = C.bg; g.lineWidth = 2.5; g.stroke();
          arrowPath(g, x - Math.cos(ANG[n.lane]) * 3, y - Math.sin(ANG[n.lane]) * 3, 11, n.lane);
          g.fillStyle = C.text; g.globalAlpha *= 0.35; g.fill();
          g.globalAlpha = 1; g.lineJoin = 'miter';
          if (n.gold && n.state === 0) {
            g.strokeStyle = C.amber; g.lineWidth = 2; g.beginPath();
            const r0 = time * 4;
            g.arc(x, y, 27 + (P === 3 ? Math.sin(time * 10) * 2 : 0), r0, r0 + Math.PI * 1.4); g.stroke();
          }
        }
        // left panel
        if (P === 2) {
          g.fillStyle = C.dim; g.font = '10px ' + FONT; g.fillText('NOW PLAYING', 22, 150);
          g.fillStyle = C.text; g.font = 'bold 12px ' + FONT; g.fillText('untitled_track_03', 22, 166);
          for (let b = 0; b < 4; b++) {
            g.fillStyle = b === beatNo && songTime > -barDur ? C.amber : C.line;
            g.beginPath(); g.arc(30 + b * 22, 190, b === beatNo ? 7 : 6, 0, Math.PI * 2); g.fill();
          }
          // speaker
          g.fillStyle = C.dim; g.fillRect(24, 222, 10, 16);
          g.beginPath(); g.moveTo(34, 222); g.lineTo(46, 212); g.lineTo(46, 248); g.lineTo(34, 238); g.closePath(); g.fill();
          g.strokeStyle = C.dim; g.lineWidth = 2; g.globalAlpha = 0.3 + 0.7 * pulse;
          g.beginPath(); g.arc(46, 230, 10, -0.7, 0.7); g.stroke(); g.beginPath(); g.arc(46, 230, 17, -0.7, 0.7); g.stroke();
          g.globalAlpha = 1;
        } else {
          g.fillStyle = C.dim; g.font = '10px ' + FONT; g.fillText('NOW PLAYING', 22, 46);
          g.fillStyle = C.text; g.font = 'bold 12px ' + FONT; g.fillText('Final Version', 22, 62);
          g.fillStyle = C.dim; g.font = '11px ' + FONT; g.fillText('(Radio Edit)', 22, 77);
        }
        // right panel: stability meter
        const mx = 588, my = 120, mh = 220;
        g.fillStyle = C.dim; g.font = '10px ' + FONT; center(g, 'STABILITY', mx + 9, my - 10);
        g.fillStyle = C.line; roundRect(g, mx, my, 18, mh, 9); g.fill();
        g.fillStyle = stability > 0.55 ? C.green : stability > 0.3 ? C.amber : C.red;
        if (stability > 0.02) { roundRect(g, mx, my + mh * (1 - stability), 18, mh * stability, 9); g.fill(); }
        g.fillStyle = C.text; g.font = 'bold 13px ' + FONT;
        g.fillText(Math.floor(progress) + '/' + target, 486, 140);
        g.fillStyle = C.dim; g.font = '10px ' + FONT; g.fillText('notes', 486, 154);
        if (hasAny) {
          const ready = songTime >= anyReadyAt, f = ready ? 1 : 1 - (anyReadyAt - songTime) / barDur;
          g.fillStyle = C.line; roundRect(g, 486, 176, 80, 22, 5); g.fill();
          g.fillStyle = ready ? C.amber : C.dim; g.globalAlpha = ready ? 1 : 0.5; roundRect(g, 486, 176, 80 * f, 22, 5); g.fill();
          g.globalAlpha = 1; g.fillStyle = C.bg; g.font = 'bold 11px ' + FONT; center(g, 'SPACE', 526, 191);
        }
        // combo and judgement
        if (combo >= 4) {
          g.fillStyle = fever ? C.amber : C.text; g.globalAlpha = 0.85;
          g.font = 'bold ' + (P === 3 ? 34 + Math.min(combo, 40) * 0.3 + pulse * 4 : 32) + 'px ' + FONT;
          center(g, String(combo), W / 2, 200);
          g.font = '11px ' + FONT; g.fillStyle = C.dim; center(g, 'COMBO', W / 2, 216); g.globalAlpha = 1;
        }
        if (fever) {
          g.fillStyle = laneColor(Math.floor(time * 8) % 4); g.font = 'bold 22px ' + FONT;
          center(g, 'F E V E R', W / 2, 60);
        }
        if (judge) {
          const age = time - judge.at;
          if (age < 0.5) {
            g.globalAlpha = 1 - age / 0.5; g.fillStyle = judge.color;
            g.font = 'bold ' + Math.round(26 + 8 * Math.max(0, 0.12 - age) / 0.12) + 'px ' + FONT;
            center(g, judge.text, W / 2, 290 - age * 30); g.globalAlpha = 1;
          }
        }
        if (P === 3 && best >= 8) { g.fillStyle = C.dim; g.font = '11px ' + FONT; g.fillText('best combo ' + best, 486, 360); }
      }

      // ---------------------------------------------------------------- instance
      const instance = {
        update(dt) {
          if (done) return;
          time += dt; songTime += dt;
          // lay out the chart a little ahead of where it becomes visible; it loops forever
          while (genBars * barDur <= songTime + lead + barDur) genBar(genBars++);
          while (nextSlot * slotDur <= songTime) playSlot(nextSlot++);
          if (hasDemo) {
            for (const n of notes) if (n.state === 0 && n.lane === demoLane(n.t) && songTime >= n.t) { hit(n, 'demo'); if (done) return; }
          }
          for (let i = 0; i < 4 && !done; i++) if (ctx.input.pressed(LANES[i])) press(i);
          if (!done && hasAny && ctx.input.pressed('action')) anyKey();
          for (const n of notes) {
            if (done) return;
            if (n.state === 0 && songTime > n.t + win + magWin) miss(n);
          }
          if (notes.length > 80) notes = notes.filter(n => n.t > songTime - 1.5 || n.state === 0);
          for (let i = 0; i < 4; i++) laneFlash[i] = Math.max(0, laneFlash[i] - dt * 4);
          for (let i = 0; i < eq.length; i++) eq[i] *= 0.9;
        },
        draw(g) {
          g.textBaseline = 'alphabetic';
          if (P === 0) drawAlpha(g);
          else if (P === 1) drawBeta(g);
          else drawStage(g);
          g.globalAlpha = 1; g.lineWidth = 1; g.textAlign = 'left';
        },
        focus() { return { x: W / 2, y: HIT_Y }; },
      };

      // Read-only peek for tools/check-beat.js (a scripted player and the music log). Harmless in play.
      if (FV.debug) FV.debug.beat = () => ({
        songTime, slotDur, beatDur, bpm, win, magWin, lead, target, progress, hits, misses, strays, stability, combo,
        fever, demo: hasDemo ? demoLane(songTime) : -1,
        notes: notes.filter(n => n.state === 0).map(n => ({ id: n.id, t: n.t, lane: n.lane, gold: n.gold, chord: n.chord })),
        audio: audioLog.slice(),
      });
      return instance;
    },
  });

  FV.registerPerk({
    id: 'beat_demo', game: 'beat', tag: 'good', max: 1,
    name: 'Demo mode',
    desc: 'One lane plays itself. It moves to the next lane every bar.',
  });
  FV.registerPerk({
    id: 'beat_doubletime', game: 'beat', tag: 'mixed', max: 1,
    name: 'Double-time hotfix',
    desc: 'The song runs 40% faster. Every hit counts double.',
  });
  FV.registerPerk({
    id: 'beat_anykey', game: 'beat', tag: 'good', max: 1,
    name: 'Press any key',
    desc: 'Space hits the nearest note in any lane, once per bar.',
  });
})();
