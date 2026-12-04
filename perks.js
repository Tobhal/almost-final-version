/* Final Version: upgrades.
 * An upgrade changes the shared stats, which every game reads in its own way,
 * so the same upgrade is good in one game and awkward in another.
 *
 *   id, name, desc   shown on the card (the joke goes in the name, the desc says what it does)
 *   tag              'good' | 'mixed' | 'bad' (card colour)
 *   max              how many times it can be picked (default 3)
 *   available(run)   optional: hide the card until this is true
 *   apply(stats,run) called before every stage, in pick order, on a fresh copy of the base stats.
 *                    run.stage is the stage about to be played (0 Alpha .. 3 Pre-release).
 *   onPick(run)      optional one-off effect when picked
 *   onStageStart / onStageClear / onHurt / onScrap / onNewProject (api)   see GAME_API.md
 *
 * Spoiler rule: a player who has not yet seen a project scrapped must not learn from a card that
 * projects get scrapped, or that an Alpha comes round again. Cards about either are gated with
 * `available: seenScrap`.
 */
(function () {
  'use strict';
  const P = FV.registerPerk;

  // ---------------------------------------------------------------- helpers
  const seenScrap = run => run.scrapped > 0;
  const count = (run, id) => run.perks.filter(p => p === id).length;
  const memo = (run, id) => (run.memo[id] = run.memo[id] || {});
  const perkById = id => FV.perks.find(p => p.id === id);

  // Hit bookkeeping shared by the upgrades that swallow hits (Rubber duck, Rollback).
  // The engine fires every onHurt for one hit in a single synchronous pass, so a flag that is
  // cleared on the next microtask tells whether another upgrade already swallowed this hit.
  // It also keeps a best guess of the shields left this stage, because the engine spends a
  // shield only after onHurt, and only if nothing swallowed the hit.
  let hit = null;                 // the hit being handled right now
  let stageKey = -1, shieldsLeft = 0;
  function hitEvent(api) {
    if (stageKey !== api.run.stagesPlayed) { stageKey = api.run.stagesPlayed; shieldsLeft = api.stats.shield; }
    if (!hit) {
      hit = { swallowed: false, shieldsBefore: shieldsLeft };
      const h = hit;
      Promise.resolve().then(() => { if (!h.swallowed && shieldsLeft > 0) shieldsLeft--; hit = null; });
    }
    return hit;
  }
  function swallow(h) { h.swallowed = true; return true; }

  // A toast sent from onStageStart lands during the intro splash, where the engine does not draw
  // toasts, so hold it until the splash is over (same lengths as the engine's CONFIG).
  // From onScrap the bin animation comes first (afterScrap = true).
  function toastAtPlay(api, text, afterScrap) {
    const C = FV.CONFIG, run = api.run;
    const intro = afterScrap ? (C.scrapSeconds || 2) + (C.introScrap || 1.6)
      : run.stagesPlayed <= 1 ? C.introFirst : run.stage === 0 ? C.introScrap : C.introStage;
    setTimeout(() => api.toast(text), (intro || 1.6) * 1000 + 150);
  }

  // ---------------------------------------------------------------- the original twelve
  P({ id: 'life', name: 'Backup restored', tag: 'good', max: 4,
      desc: '+1 life, right now.',
      onPick(run) { run.lives += 1; } });

  P({ id: 'shield', name: 'Error handling', tag: 'good',
      desc: 'The first hit in every stage is absorbed.',
      apply(s) { s.shield += 1; } });

  P({ id: 'fast', name: 'Performance improvements', tag: 'mixed',
      desc: 'You move 25% faster. Even where that is a problem.',
      apply(s) { s.playerSpeed *= 1.25; } });

  P({ id: 'slowworld', name: 'Rate limiting', tag: 'good',
      desc: 'Everything that is not you moves 15% slower.',
      apply(s) { s.worldSpeed *= 0.85; } });

  P({ id: 'scope', name: 'Scope reduction', tag: 'good',
      desc: 'Every stage needs 20% less to finish.',
      apply(s) { s.goal *= 0.8; } });

  P({ id: 'big', name: 'Feature bloat', tag: 'mixed',
      desc: 'You are 30% bigger. More reach, more to hit.',
      apply(s) { s.size *= 1.3; } });

  P({ id: 'small', name: 'Minified build', tag: 'mixed',
      desc: 'You are 25% smaller. Harder to hit, less reach.',
      apply(s) { s.size *= 0.75; } });

  P({ id: 'multi', name: 'Duplicate key', tag: 'good',
      desc: '+1 of the main thing: apples, balls, shots... whatever the game has.',
      apply(s) { s.multi += 1; } });

  P({ id: 'magnet', name: 'Dependency injection', tag: 'good',
      desc: 'Things you want drift towards you.',
      apply(s) { s.magnet += 1; } });

  P({ id: 'crunch', name: 'Crunch time', tag: 'mixed',
      desc: 'The world moves 20% faster. Score is doubled.',
      apply(s) { s.worldSpeed *= 1.2; s.scoreMult *= 2; } });

  P({ id: 'debt', name: 'Technical debt', tag: 'mixed', max: 2,
      desc: '+2 lives now. Every stage needs 25% more to finish.',
      apply(s) { s.goal *= 1.25; },
      onPick(run) { run.lives += 2; } });

  P({ id: 'overclock', name: 'Overclocked', tag: 'mixed', max: 2,
      desc: 'You move 40% faster. So does everything else, by 15%.',
      apply(s) { s.playerSpeed *= 1.4; s.worldSpeed *= 1.15; } });

  // ---------------------------------------------------------------- the release cycle
  // Pays off late in a game, does nothing early.
  P({ id: 'polish', name: 'Polish pass', tag: 'good', max: 2,
      desc: 'In Test and Pre-release, everything that is not you moves 20% slower.',
      apply(s, run) { if (run.stage >= 2) s.worldSpeed *= 0.8; } });

  // A trap with a wink: Pre-release is where the score is, if it ever gets to finish.
  P({ id: 'marketing', name: 'Marketing budget', tag: 'mixed', max: 2,
      desc: 'Score x2 in Pre-release. Score x0.75 in every other stage.',
      apply(s, run) { s.scoreMult *= run.stage === 3 ? 2 : 0.75; } });

  // ---------------------------------------------------------------- pay now, pay later
  P({ id: 'bitrot', name: 'Bit rot', tag: 'mixed', max: 1,
      desc: '+2 power. The world moves 4% faster for every stage after this one.',
      onPick(run) { memo(run, 'bitrot').at = run.stagesPlayed; },
      apply(s, run) {
        s.power += 2;
        const age = Math.max(0, run.stagesPlayed - (memo(run, 'bitrot').at || 0) - 1);
        s.worldSpeed *= 1 + 0.04 * age;
      } });

  P({ id: 'roadmap', name: 'Planned for next sprint', tag: 'good', max: 2,
      desc: 'Does nothing for 3 stages. After that: +1 shield and +1 power, for good.',
      onPick(run) { (memo(run, 'roadmap').at = memo(run, 'roadmap').at || []).push(run.stagesPlayed); },
      apply(s, run) {
        for (const at of memo(run, 'roadmap').at || []) {
          if (run.stagesPlayed - at > 3) { s.shield += 1; s.power += 1; }
        }
      },
      onStageStart(api) {
        if ((api.memo.at || []).some(at => api.run.stagesPlayed - at === 4)) toastAtPlay(api, 'Planned for next sprint: shipped');
      } });

  // A streak: every clean stage makes the next one shorter; one hit and it is gone.
  P({ id: 'pipeline', name: 'Green pipeline', tag: 'good', max: 1,
      desc: 'Each stage cleared without a hit makes later stages need 10% less, up to 40%. A hit resets it.',
      apply(s, run) { s.goal *= 1 - 0.1 * (memo(run, 'pipeline').streak || 0); },
      onStageStart(api) { api.memo.clean = true; },
      onHurt(api) {
        if (api.memo.streak) api.toast('Green pipeline: build broken');
        api.memo.clean = false; api.memo.streak = 0;
      },
      onStageClear(api) {
        if (!api.memo.clean) return;
        api.memo.streak = Math.min(4, (api.memo.streak || 0) + 1);
        api.toast('Green pipeline: -' + api.memo.streak * 10 + '% per stage');
      } });

  // ---------------------------------------------------------------- gambles
  P({ id: 'friday', name: 'Deploy on a Friday', tag: 'mixed', max: 2,
      desc: 'Coin flip: +2 lives, or -1 life (never below 1).',
      onPick(run) {
        const won = Math.random() < 0.5;
        run.lives = won ? run.lives + 2 : Math.max(1, run.lives - 1);
        memo(run, 'friday').news = won ? 'Friday deploy: it worked. +2 lives' : 'Friday deploy: prod is down. -1 life';
      },
      onStageStart(api) { if (api.memo.news) { toastAtPlay(api, api.memo.news); api.memo.news = ''; } } });

  P({ id: 'abtest', name: 'A/B test', tag: 'mixed', max: 1,
      desc: 'Every stage flips a coin: the world moves 25% slower, or 25% faster.',
      apply(s, run) {
        const m = memo(run, 'abtest');
        if (m.key !== run.stagesPlayed) { m.key = run.stagesPlayed; m.slow = Math.random() < 0.5; }
        s.worldSpeed *= m.slow ? 0.75 : 1.25;
      },
      onStageStart(api) { toastAtPlay(api, api.memo.slow ? 'A/B test: group A (world 25% slower)' : 'A/B test: group B (world 25% faster)'); } });


  // ---------------------------------------------------------------- cards that read other cards
  P({ id: 'copypaste', name: 'Copied from Stack Overflow', tag: 'good', max: 2,
      desc: 'Installs another copy of your previous pick, if it allows one. Bugs included.',
      available(run) {
        const prev = run.perks.filter(id => id !== 'copypaste').pop();
        const p = prev && perkById(prev);
        return !!p && count(run, prev) < (p.max || 3) && (!p.available || p.available(run));
      },
      onPick(run) {
        const prev = run.perks.slice(0, -1).filter(id => id !== 'copypaste').pop();
        const p = prev && perkById(prev);
        if (!p || count(run, prev) >= (p.max || 3)) { run.score += 250; return; }   // nothing to copy: a consolation
        run.perks.push(prev);
        if (p.onPick) p.onPick(run);
      } });

  P({ id: 'loadbalancer', name: 'Load balancer', tag: 'good', max: 1,
      desc: '+1 power for every Duplicate key you have.',
      available(run) { return count(run, 'multi') > 0; },
      apply(s, run) { s.power += count(run, 'multi'); } });


  P({ id: 'stakeholder', name: 'Stakeholder input', tag: 'mixed', max: 2,
      desc: '+1 upgrade card to choose from. Every stage needs 10% more.',
      apply(s) { s.choices += 1; s.goal *= 1.1; } });

  P({ id: 'opinionated', name: 'Opinionated framework', tag: 'mixed', max: 1,
      desc: 'One fewer upgrade card to choose from. +1 power and +1 luck.',
      apply(s) { s.choices -= 1; s.power += 1; s.luck += 1; } });

  // ---------------------------------------------------------------- the clock
  P({ id: 'debugger', name: 'Debugger attached', tag: 'mixed', max: 2,
      desc: 'The whole game runs 15% slower, you included. Every stage needs 15% more.',
      apply(s) { s.tempo *= 0.85; s.goal *= 1.15; } });

  // ---------------------------------------------------------------- when things go wrong
  P({ id: 'backoff', name: 'Exponential backoff', tag: 'good', max: 1,
      desc: 'After a hit you stay safe 0.75 s longer for each life you are below 3.',
      apply(s, run) { s.grace += 0.75 * Math.max(0, 3 - run.lives); } });

  P({ id: 'skeleton', name: 'Skeleton crew', tag: 'good', max: 1,
      desc: 'Any stage you start on your last life: +2 power and +2 luck.',
      apply(s, run) { if (run.lives <= 1) { s.power += 2; s.luck += 2; } },
      onStageStart(api) { if (api.lives <= 1) toastAtPlay(api, 'Skeleton crew: +2 power, +2 luck'); } });

  P({ id: 'duck', name: 'Rubber duck', tag: 'good', max: 1,
      desc: 'Every third hit you take is ignored.',
      onHurt(api) {
        const h = hitEvent(api);
        api.memo.hits = (api.memo.hits || 0) + 1;      // every hit counts, even one something else stops
        if (h.swallowed || api.memo.hits % 3) return false;
        api.toast('Rubber duck: explained it away');
        return swallow(h);
      } });

  P({ id: 'rollback', name: 'Rollback', tag: 'good', max: 2,
      desc: 'The next hit that would cost your last life is ignored. Works once.',
      onHurt(api) {
        const h = hitEvent(api);
        const used = api.memo.used || 0;
        if (h.swallowed || used >= api.stacks || api.lives > 1 || h.shieldsBefore > 0) return false;
        api.memo.used = used + 1;
        api.toast('Rollback: restored last known good');
        return swallow(h);
      } });

  // ---------------------------------------------------------------- after the first scrap
  // These talk about scrapped projects and new Alphas, so they stay hidden until it has happened.
  P({ id: 'severance', name: 'Severance package', tag: 'good', max: 2, available: seenScrap,
      desc: 'Every time a project is scrapped: +1 life on top of the usual refill.',
      onNewProject(api) { api.addLives(api.stacks); toastAtPlay(api, 'Severance package: +' + api.stacks + (api.stacks > 1 ? ' lives' : ' life')); } });

  P({ id: 'pivot', name: 'Pivot', tag: 'mixed', max: 1, available: seenScrap,
      desc: 'When the next project is scrapped, this turns into 2 random upgrades.',
      onScrap(api) {
        const run = api.run;
        run.perks.splice(run.perks.indexOf('pivot'), 1);
        const got = [];
        for (let i = 0; i < 2; i++) {
          const pool = FV.perks.filter(p => p.id !== 'pivot' && p.id !== 'copypaste' &&
            count(run, p.id) < (p.max || 3) && (!p.available || p.available(run)));
          if (!pool.length) break;
          const p = FV.util.pick(pool);
          run.perks.push(p.id); got.push(p.name);
          if (p.onPick) p.onPick(run);
        }
        toastAtPlay(api, 'Pivot: ' + (got.join(' + ') || 'nothing'), true);
      } });

  P({ id: 'womm', name: 'Works on my machine', tag: 'mixed', max: 1, available: seenScrap,
      desc: 'Every Alpha: +2 shield. Every Pre-release: everything else moves 15% faster.',
      apply(s, run) { if (run.stage === 0) s.shield += 2; if (run.stage === 3) s.worldSpeed *= 1.15; } });

  P({ id: 'postmortem', name: 'Lessons learned', tag: 'good', max: 1, available: seenScrap,
      desc: '+1 luck and score x1.25 for every project scrapped so far.',
      apply(s, run) { s.luck += run.scrapped; s.scoreMult *= 1 + 0.25 * run.scrapped; } });
  // ---------------------------------------------------------------- legacy code
  // Upgrades that belong to one game stop working when that game is scrapped. This recycles them.
  const isLegacyId = (run, id) => { const p = perkById(id); return !!(p && p.game && p.game !== run.order[run.project].id); };
  P({ id: 'portit', name: 'Port it', tag: 'good', max: 2,
      desc: 'Rewrite up to 2 of your legacy-code upgrades as random working ones.',
      available(run) { return run.perks.some(id => isLegacyId(run, id)); },
      onPick(run) {
        const pool = FV.perks.filter(p => !p.game && !p.onPick && !p.available && p.id !== 'portit' &&
          count(run, p.id) < (p.max || 3));
        for (let n = 0; n < 2 && pool.length; n++) {
          const i = run.perks.findIndex(id => isLegacyId(run, id));
          if (i < 0) break;
          run.perks.splice(i, 1, pool.splice(Math.floor(Math.random() * pool.length), 1)[0].id);
        }
      } });

})();
