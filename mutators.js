/* Final Version: stage mutators.
 * A mutator is a random one-stage twist, announced on the splash as a "Build note". At most one
 * per stage. The first project's Alpha and Beta never get one, so the opening stays clean.
 *
 *   id, name, desc   shown on the splash and in the side panel
 *   stages           optional list of stages it may appear in (0 Alpha .. 3 Pre-release)
 *   apply(stats)     optional stat changes for that stage (same stats as upgrades)
 *   mirror: true     the playfield is drawn flipped left to right
 *   lag: ms          inputs arrive this many milliseconds late
 *   leak: rate       the whole game speeds up by this share per second of play (capped at +60%)
 *   dark: radius     only a circle of this radius around the player is lit (needs game.focus())
 *   needsFocus       skip this mutator for games that cannot report where the player is
 *
 * A game can opt out of specific mutators with `noMutators: ['mirror', ...]` on its definition.
 */
(function () {
  'use strict';
  const M = FV.registerMutator;

  M({ id: 'mirror', name: 'Mirrored build', stages: [1, 2, 3], mirror: true,
      desc: 'Someone flipped the viewport. Left is right.' });

  M({ id: 'minify', name: 'Minified assets',
      desc: 'You are 25% smaller. Score x1.5.',
      apply(s) { s.size *= 0.75; s.scoreMult *= 1.5; } });

  M({ id: 'scope', name: 'Double scope',
      desc: 'This stage needs 60% more. Score x2.',
      apply(s) { s.goal *= 1.6; s.scoreMult *= 2; } });

  M({ id: 'leak', name: 'Memory leak', stages: [1, 2, 3], leak: 0.014,
      desc: 'The game speeds up the longer the stage runs.' });

  M({ id: 'dark', name: 'Dark mode', stages: [2, 3], dark: 150, needsFocus: true,
      desc: 'Only the area around you is lit.' });

  M({ id: 'lag', name: 'Remote desktop', stages: [1, 2, 3], lag: 110,
      desc: 'Your inputs arrive a little late.' });

  M({ id: 'debug', name: 'Debug build', stages: [0],
      desc: 'Everything that is not you runs 20% slower.',
      apply(s) { s.worldSpeed *= 0.8; } });

  M({ id: 'weekend', name: 'Free weekend', stages: [1, 2, 3],
      desc: 'Bonus pickups everywhere.',
      apply(s) { s.luck += 2; } });

  M({ id: 'crunchweek', name: 'Crunch week',
      desc: 'The world moves 20% faster. Score x1.5.',
      apply(s) { s.worldSpeed *= 1.2; s.scoreMult *= 1.5; } });

  M({ id: 'freeze', name: 'Code freeze',
      desc: 'The whole game runs at 80% speed.',
      apply(s) { s.tempo *= 0.8; } });

  M({ id: 'logo', name: 'Make the logo bigger',
      desc: 'A stakeholder insisted. You are 35% bigger.',
      apply(s) { s.size *= 1.35; } });

  M({ id: 'intern', name: 'Intern on call',
      desc: 'No shields this stage. Score x2.',
      apply(s) { s.shield = 0; s.scoreMult *= 2; } });
})();
