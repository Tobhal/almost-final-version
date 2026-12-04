# Final Version: how to add a game or an upgrade

The run pretends to be "Snake: Road to the Final Version". A project (a game) goes through four
release stages, Alpha, Beta, Test and Pre-release, with an upgrade pick after each. Every stage
looks, sounds and plays more finished than the one before. Part-way through Pre-release the engine
scraps the project without warning and starts a different game back at a rough Alpha. Upgrades and
lives carry over, so every game reads the same shared stats. Only the last project is allowed to
finish Pre-release and ship as the Final Version.

A run is endless: Snake first, then games drawn at random from the pool, each scrapped in turn
until the player runs out of lives (set `CONFIG.projects` to a number to make that project ship
instead). The first project is always scrapped in Pre-release; later ones can be scrapped in Beta
or Test as well, so any stage of your game may be the last one played. From the second project on
the upgrade offers fill up with bad cards (`debuffs.js`, tag `'bad'`) until bad cards are all
there is. Stages can also carry a random mutator
(`mutators.js`: mirrored screen, input lag, darkness, speed-up...), and the player can appeal a
scrap, which resumes the frozen stage exactly where it stopped.

A game is one file in `games/` that calls `FV.registerGame(...)`, plus one `<script>` tag in
`index.html`. Plain JavaScript, classic scripts (no modules, no libraries, no network, no asset
files), because the game must run by double-clicking `index.html`. Tuning lives in `CONFIG` at
the top of `core.js`.

## The game contract

```js
FV.registerGame({
  id: 'breakout',                 // unique, lowercase
  title: 'BREAKOUT',              // shown big on the splash and in the HUD
  controls: 'Left / Right to move, Space to launch',   // one short line
  goal: 'Clear the bricks.',      // one short line shown on the Alpha splash
  changelog: [null, 'tough bricks', 'bonus capsules', 'combo scoring'],   // what each stage adds (index = stage)
  chatter: [ [...], [...], [...], [...] ],   // tester comments per stage (index = stage), see below
  music: false,                   // optional: the game makes its own music, so the engine's Pre-release music stays off
  noMutators: ['mirror'],         // optional: stage mutators that make no sense for this game
  create(ctx) {                   // called once per stage; build all state here (no globals)
    return {
      update(dt) {},              // fixed step: dt is always 1/60 s
      draw(g) {},                 // g is a CanvasRenderingContext2D, already cleared to the stage background
      focus() { return { x, y }; },   // where the player is right now, in playfield pixels (used by the "Dark mode" mutator)
    };
  },
});
```

`create(ctx)` is called once per stage, so four times per project. The engine may stop calling
`update` at any moment (that is the scrap). The playfield is `ctx.W` x `ctx.H` = 640 x 480. The
engine draws the HUD outside the canvas: do not draw lives, score or the title. A small status
line in the bottom-left corner is fine. Keep the top 18 pixels free of important things: the
engine prints a build watermark there.

### ctx

| Member | Meaning |
|---|---|
| `ctx.W`, `ctx.H` | Playfield size in pixels (640, 480). |
| `ctx.polish` | 0 Alpha, 1 Beta, 2 Test, 3 Pre-release. Same as `ctx.stage`. See "Stages" below. |
| `ctx.stageName` | 'Alpha', 'Beta', 'Test' or 'Pre-release'. |
| `ctx.stats` | Shared stats changed by upgrades (see below). Frozen; read once in `create`. |
| `ctx.difficulty` | 1.0 in the first Alpha, +0.15 per stage, +0.2 per scrapped project (about 2.0 at most). Scale hazards with it. |
| `ctx.level` | 1-based count of stages, 4 per project. |
| `ctx.colors` | The palette **for this stage**: bg, panel, line, text, dim, green, red, amber, blue, purple, debug. |
| `ctx.input.left/right/up/down/action` | True while held. Arrows and WASD both work; `action` is Space. |
| `ctx.input.pressed('left')` | True for one update step after the key goes down. |
| `ctx.setProgress(p)` | 0..1 progress towards the stage goal (the HUD bar). Call it as the player advances. |
| `ctx.addScore(n)` | Add points (the engine applies the score multiplier). About 10 per small success. |
| `ctx.win()` | The stage goal is met. The engine takes over; stop updating. |
| `ctx.hurt()` | The player took a hit that would kill them. See below. |
| `ctx.fx.burst(x, y, color, n)` | Particle burst. |
| `ctx.fx.text(x, y, 'text', color)` | Small floating text that rises and fades ("+10"). |
| `ctx.fx.shake(amount)` | Screen shake, amount in pixels (4 light, 10 heavy). |
| `ctx.sfx(name)` | Sound: 'pickup', 'bounce', 'shoot', 'move', 'hit', 'break', 'bonus'. |
| `ctx.note(freq, seconds)` | A pitched note, for games that play tunes. Silent in Alpha, a square beep in Beta, a soft tone after that. |
| `ctx.has('cardId')` | How many copies of an upgrade the player holds and can use right now (0 if none). Use it for your game's own cards. |
| `ctx.toast(text)` | Short message at the top of the field. |
| `ctx.util` | clamp, rand, randInt, pick, shuffle, overlap(rectA, rectB), circleRect(cx, cy, r, rect). |

Call `ctx.fx.*` and `ctx.sfx` wherever they fit and do not gate them yourself: the engine decides
how much the current stage deserves (Alpha: nothing; Beta: floating text and one flat beep for
every sound; Test: particles, light shake, real sounds; Pre-release: double particles, full shake,
music, glow over the whole field).

### Hits and lives

The engine owns lives and shields. When the player would die, call `ctx.hurt()`:

- returns `true`: the player survived (a shield or a life was spent, or they were hit less than a
  second ago). Put the player back somewhere safe and carry on. Keep stage progress.
- returns `false`: the run is over. Stop updating; the engine shows the game-over screen.

The engine adds a short freeze, a flash and a sound, and ignores repeat hits for a moment.
Never end the run yourself and never keep your own life counter.

### Shared stats

Every game must use `playerSpeed`, `worldSpeed` and `goal`, and should use the others wherever
they can mean something. An upgrade being great in one game and awkward in another is the point,
so interpret them honestly rather than neutralising them. Say how you read each stat in a comment
at the top of your file.

| Stat | Default | Range | Meaning |
|---|---|---|---|
| `playerSpeed` | 1 | 0.5 to 2.5 | Multiplier on how fast the player's own thing moves. |
| `worldSpeed` | 1 | 0.4 to 2 | Multiplier on how fast hazards and enemies move. |
| `goal` | 0.8 | 0.3 to 1.6 | Multiplier on how much must be done to clear the stage. Already includes the stage-length setting, so just multiply your full-size goal by it. |
| `size` | 1 | 0.5 to 2 | Multiplier on the player's size or reach (paddle width, hitbox). |
| `multi` | 1 | 1 to 4 | "More of the main thing": apples, balls, shots per press. |
| `magnet` | 0 | 0 to 3 | Good things drift towards the player; strength grows with the number. |
| `power` | 0 | 0 to 3 | The player's main action hits harder: shots pierce, the ball smashes through, each success counts for more. |
| `luck` | 0 | 0 to 3 | Bonus pickups (extra score, extra progress) appear more often. Every game should have some kind of bonus pickup from Beta on. |

The engine handles `shield`, `scoreMult`, `grace`, `tempo` and `choices` itself.

## Stages: the game must visibly grow up

This is the heart of the idea. A player must be able to tell the four stages of one game apart at
a glance, and feel the game getting more complete. Read `ctx.polish` in `create` and build the
game differently for each tier. The engine already changes the palette, the page styling, the
effects and the sound per stage; the game has to change its own drawing and its own features.

| `ctx.polish` | Who is playing it | Look | Game |
|---|---|---|---|
| 0 Alpha | A few personal friends, as a favour | Programmer art: outlines and plain boxes, no animation, placeholder labels, visible debug info (hitboxes, coordinates, grid numbers, "TODO" notes). Charmingly unfinished, never unreadable. | The bare core mechanic only. One or two obviously missing features. Harmless jank is welcome (a typo, a placeholder name) as long as it never costs the player a life unfairly. |
| 1 Beta | Strangers in an open beta | Flat filled shapes in loud colours, no finesse. First simple animation. | One real feature added. |
| 2 Test | QA | The designed look: proper shapes, readable detail, small animations. Particles and shake now appear by themselves through `ctx.fx`. | Another feature added; feature complete. |
| 3 Pre-release | Press and marketing | Everything polished: trails, eyes and faces, pulsing pickups, animated background, smooth interpolation. The engine adds glow and music on top. | Everything on, plus one showy extra (combos, a bonus round, a mini-boss...). |

Rules for stage features:

- The controls never change between stages of the same game.
- A stage must stay fair and take 15 to 30 seconds at default stats (`stats.goal` is 0.8 by
  default; with `goal` at 1 a stage should take roughly 20 to 35 seconds).
- Describe what each stage adds in `changelog` (a short phrase each; index 0 is `null`). The
  engine shows it on the promotion splash as "New in this build: ...".
- Take every colour from `ctx.colors`, never a hard-coded hex value, so the stage palettes work.
  In Alpha the palette is white, grey and loud placeholder colours on purpose. For a lighter or
  darker shade, use `g.globalAlpha` or draw twice.
- Difficulty comes from `ctx.difficulty`, not from the stage. Pre-release is the most complete
  version, not a punishment.

### Tester comments

`chatter` is four arrays of one-line comments (at most about 34 characters each, 8 or more per
stage) that the engine shows in the side panel while the stage is played. They are the voice of
whoever is testing that build, about your game specifically:

- Alpha: named friends and family ("Mum: Very nice, dear.", "Jonas: why is the apple pink").
- Beta: anonymous beta testers and forum posts, blunt and contradictory.
- Test: QA ticket titles ("QA-2041: snake can eat itself. intended?").
- Pre-release: press quotes and hype, convinced the Final Version is days away.

## Game-specific cards

Each game brings three upgrade cards of its own. They are offered only while that game is the
current project (the engine slips one into the offer about two times in three). When the game is
scrapped they stay in the player's hand as **legacy code**: greyed out, struck through, and
inert, because nobody knows which project will ship. That makes every one of them a bet.

Register them in your game file, next to `FV.registerGame`, with the `game` field set to your
game's id:

```js
FV.registerPerk({
  id: 'snake_tailrec', game: 'snake', tag: 'good', max: 1,   // prefix the id with your game id
  name: 'Tail recursion',
  desc: 'Biting your own tail cuts it off and scores it instead of costing a life.',
  apply(stats) {},        // optional: stat changes, applied only while this game is being played
});
```

Then implement the effect in your game with `ctx.has('snake_tailrec')` (read it once in `create`).
The engine never calls `apply` or the hooks of a card whose game is not the current one, and
`ctx.has` returns 0 for it. Rules for these cards:

- They must change how the game plays in a way a generic stat cannot: a new rule, a new ability,
  a twist on the main verb. One of the three should be double-edged or an outright gamble.
- Dry software-release humour in the name; the description says plainly what it does, in one
  short sentence, and never mentions other games or scrapping.
- Each must be noticeable within a few seconds of the next stage, and must work in all four
  stages of your game (in Alpha it can look as unfinished as everything else).
- Use `max` to stop stacking where stacking makes no sense.

## Design rules

- Instantly readable: the player gets under two seconds of splash and no tutorial when a new game
  starts. One clear objective, one or two controls.
- Never start a stage with the player already in danger.
- The game must be unable to stall: there must always be a way to finish the stage.
- Keep per-frame work small (the engine blurs the whole canvas for glow in Pre-release).

## Upgrades (`perks.js`)

```js
FV.registerPerk({
  id: 'shield', name: 'Error handling', tag: 'good',   // tag: 'good' | 'mixed' | 'bad'
  desc: 'The first hit in every stage is absorbed.',
  max: 3,                           // how many times it can be picked (default 3)
  available(run) { return true; },  // optional: hide the card until this is true
  apply(stats, run) {},             // change stats; called before every stage on fresh base stats, in pick order
  onPick(run) {},                   // one-off effect when picked (run.lives, run.score)
  onStageStart(api) {}, onStageClear(api) {}, onScrap(api) {}, onNewProject(api) {},
  onHurt(api) {},                   // return true to swallow the hit (the engine still gives a moment of safety)
});
```

`apply` may change the game stats above and the engine stats: `shield` (hits absorbed per stage,
0 to 3), `scoreMult`, `grace` (seconds of safety after a hit, 0.5 to 3), `tempo` (speed of the
whole game including the player, 0.6 to 1.4) and `choices` (upgrade cards offered, 2 to 5).

Hooks get `api`: `run` (`lives`, `score`, `perks`, `scrapped`, `project`, `stage`), `stats`,
`stage`, `stageName`, `stacks` (times this upgrade was picked), `memo` (an object kept for this
upgrade for the whole run), `lives`, `addLives(n)`, `addScore(n)`, `addShield(n)`, `toast(text)`.

Never mention scrapping or cancelled projects in an upgrade the player can see before their first
scrap: use `available(run) { return run.scrapped > 0; }` for those.

## Testing

- `index.html?game=<id>` plays only your game. Add `&level=3` to start at a later stage
  (1 Alpha, 2 Beta, 3 Test, 4 Pre-release, 5 = second project's Alpha with higher difficulty),
  `&perks=big,multi,magnet,fast` (ids from `perks.js` or your own cards) to test upgrades,
  `&mut=mirror` (ids from `mutators.js`, or `mut=none`) to force or disable the stage mutator, and
  `&projects=1` so the game is never scrapped and Pre-release can be finished.
- `node tools/check.js "game=<id>&level=3"` opens it in headless Chromium, presses some keys,
  saves screenshots to `tools/shots/` and fails on console errors. Playwright and Chromium are
  already installed (`require('playwright')` works; do not install anything).
- `node tools/flow.js` plays a whole run with forced stage clears and checks the scrap flow.
- In the page, `FV.debug` exposes `state`, `run`, `game`, `stage`, `offer`, `mutator`, `win()`,
  `hurt()`, `scrap()` and `appeal(true|false)` (forces the outcome of the next appeal).
