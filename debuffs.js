/* Final Version: bad upgrades.
 * The run never ends, and the longer it lasts the more of the offered cards come from this file
 * (see badChance in core.js), until the player is only choosing what to break next.
 * Same format as perks.js; the engine treats every card tagged 'bad' as part of this pool.
 * A good bad card still leaves a decision: some cost nothing if you have nothing to lose.
 */
(function () {
  'use strict';
  const P = def => FV.registerPerk(Object.assign({ tag: 'bad' }, def));

  // ---------------------------------------------------------------- plain damage
  P({ id: 'regression', name: 'Regression',
      desc: 'Everything that is not you moves 15% faster.',
      apply(s) { s.worldSpeed *= 1.15; } });

  P({ id: 'creep', name: 'Scope creep',
      desc: 'Every stage needs 20% more to finish.',
      apply(s) { s.goal *= 1.2; } });

  P({ id: 'deprecated', name: 'Deprecated API',
      desc: 'You move 18% slower.',
      apply(s) { s.playerSpeed *= 0.82; } });

  P({ id: 'race', name: 'Race condition',
      desc: 'The whole game runs 10% faster.',
      apply(s) { s.tempo *= 1.1; } });

  P({ id: 'overtime', name: 'Unpaid overtime',
      desc: '-1 life, right now (never your last one).',
      onPick(run) { run.lives = Math.max(1, run.lives - 1); } });

  // ---------------------------------------------------------------- free, if you have nothing to lose
  P({ id: 'hardcoded', name: 'Hard-coded values', max: 2,
      desc: '-1 magnet and -1 luck.',
      apply(s) { s.magnet -= 1; s.luck -= 1; } });

  P({ id: 'flagoff', name: 'Feature flag: off', max: 2,
      desc: '-1 power, and one fewer of the main thing.',
      apply(s) { s.power -= 1; s.multi -= 1; } });

  P({ id: 'noqa', name: 'QA was let go', max: 2,
      desc: '-1 shield. 40% less safety time after a hit.',
      apply(s) { s.shield -= 1; s.grace *= 0.6; } });

  P({ id: 'keyperson', name: 'Key person risk', max: 1,
      desc: 'You can never hold more than 3 lives.',
      onPick(run) { run.lives = Math.min(run.lives, 3); },
      onStageStart(api) { if (api.run.lives > 3) api.addLives(3 - api.run.lives); } });

  // ---------------------------------------------------------------- the budget
  P({ id: 'lockin', name: 'Vendor lock-in', max: 2,
      desc: 'Score x0.6. Score is your budget.',
      apply(s) { s.scoreMult *= 0.6; } });

  P({ id: 'inflation', name: 'Inflation', max: 2,
      desc: 'Rerolls and lives cost 50% more.',
      onPick(run) { run.priceMult *= 1.5; } });

  P({ id: 'budgetcut', name: 'Budget cut', max: 1,
      desc: 'One card fewer to choose from.',
      apply(s) { s.choices -= 1; } });

  // ---------------------------------------------------------------- process
  P({ id: 'chaos', name: 'Chaos engineering', max: 1,
      desc: 'Every stage now comes with a random build note.',
      onPick(run) { run.forceMutator = true; } });

  P({ id: 'standup', name: 'Stand-up ran long', max: 1,
      desc: 'Half the time to get ready before each stage.',
      onPick(run) { run.shortIntro = true; } });

  P({ id: 'darkpattern', name: 'Dark pattern', max: 1,
      desc: 'Cards no longer say what they do.',
      onPick(run) { run.blindCards = true; } });

  P({ id: 'flaky', name: 'Flaky test', max: 2,
      desc: 'Each stage: 1 in 4 chance to start by losing a life (never your last).',
      onStageStart(api) {
        if (api.run.lives > 1 && Math.random() < 0.25 * api.stacks) { api.addLives(-1); api.toast('Flaky test failed: -1 life'); }
      } });

  P({ id: 'interest', name: 'Compound interest', max: 1,
      desc: 'Stages need 4% more for every stage played from now on.',
      onPick(run) { run.memo.interest = { at: run.stagesPlayed }; },
      apply(s, run) { const m = run.memo.interest; if (m) s.goal *= 1 + 0.04 * Math.max(0, run.stagesPlayed - m.at); } });
})();
