# International Soccer Simulator

An observer-mode simulation of international football: every national team, every confederation's
competitions, World Cup cycle included. There is no club management; you watch (and step through)
the simulation, browse players and nations, shortlist players and save/load the world.

Stack: React 18 · TypeScript · Vite · Tailwind · Zustand · React Router (unchanged).

## Running

```bash
npm install
npm run dev        # development server
npm run typecheck  # tsc --noEmit
npm run build
```

## Simulation scripts

```bash
npm run sim:season                            # finish the first season
npm run sim:season -- 2030 --seed 42 --save run.json.gz
npm run sim:season -- 2031 --load run.json.gz --windows
npm run perf:season -- 2049 3 --windows
npm run sim:verify-save -- run.json.gz
```

Years refer to the start of the season. The simulator finishes the target season before saving.
Use `--load` to resume a browser or CLI save. Saves can be plain JSON or gzip, and the output path
must be new. A seed makes a run reproducible from the same starting state.
When loading a save, the CLI starts a fresh random stream using `--seed` or the default seed.
Version 14 saves store the world and omit the random stream position.
`sim:verify-save` loads and upgrades the input, then checks a fresh round trip of the loaded world.
Browser and CLI exports use that same round-trip check on the JSON they write.
New saves use version 14 to store round progression and World Cup phase formats explicitly.
Supported saves from versions 2 through 13 are upgraded when loaded.

The benchmark starts a fresh game per sample and reports median, minimum and maximum season times.
By default it reports 2040 through 2049 and exits with an error if any season median reaches
500 ms. Use `--from YEAR`, `--budget-ms MS`, or `--seed N` to customize a run, and
`npm run --silent perf:season -- 2049 3 --json` for machine-readable output.
Add `--switches` to report nationality switches per seed, including each age's count,
the total under 22, and the total at ages 22–26. Switch counts cover the full simulation
through the final rollover. `--from` limits the timing report.

## Regression baseline

Use Node 22 to reproduce the Phase 0 baseline.

```bash
npm run typecheck
npm run typecheck:cli
npm run build
npm run check:regressions
npm run --silent perf:season -- 2030 3 --from 2026 --seed 42 --budget-ms 500 --json
```

The regression command compares seed 42 across seasons 2026–27 through 2030–31 against
[`season-baseline.json`](scripts/regressions/season-baseline.json). The baseline records window
progress, tournament winners, and digests of fixture results, standings, qualifying outcomes,
knockouts, and player careers. It excludes timestamps and performance timings. To inspect a
candidate baseline, run `npm run --silent check:regressions -- --print-baseline` and compare it
with the checked-in file before changing any expected results.

The command also checks plain and gzip saves at window opening, with a knockout pending
mid-window, and after rollover. It checks shared fixture identity after load, CLI dispatch and
argument failures, an aggregate winner whose second-leg ranking result differs, and Arena
group, two-leg, knockout, and path replays. The Arena import checks reject missing dependencies
before play. Legacy save coverage includes synthetic fixtures for versions 2, 6, 9, 12, and 13.
The suite exercises the engine and CLI. The release browser smoke was run separately.

The lifecycle checks compare a season played matchday by matchday with the same season played
window by window. They also cover newly added knockout days, invalid schedules, an empty window,
and save recovery after an injected failure partway through a matchday.

Save checks cover invalid metadata and gzip files, rejection without replacing the active game,
legacy history and tournament backfills, and shared fixture references after reload. Phase 2 was
also exercised manually with saves produced by the original v2 implementation at window opening
and season rollover.
Phase 3 checks that version 13 round metadata can be restored, that a Gold Cup second leg
advances independently of its label, and that world and Arena penalty results agree.
Phase 4 checks all nine finals formats, verifies that completed rounds and windows do not
repeat their effects, and confirms that predictions leave live fixtures and randomness intact.
Phase 5 checks version 1 Arena exports in both competition and single-stage scope. It covers
invalid files, undrawn stages that depend on earlier results, preparation failure and retry,
senior and U20 squad selection, rating fallback, and restoring the imported lineup.
Phase 6 checks nationality rule precedence, simultaneous release decisions and deadline fallback,
first senior-cap locks, youth appearances, and save reloads after God Mode switches. Legacy cases
also cover undated commitments and cap histories that list two nations.
Phase 7 checks that successful and silent mutations publish one game revision, while rejected
actions and no-ops leave it alone. It also checks that partial simulation failures refresh the
store, replacing the world resets its revision, and fixture projections follow match results.
Phase 8 checks that timed and untimed runs produce the same world, interleaved worlds and Arena
draws stay independent, and player names keep their seeded draw order.
Phase 9 checks that a projected fixture can still be rigged through its original match and that
shared tie snapshots display shootouts stored on either the tie or its second leg.

The Phase 0 Windows benchmark on Node 22.14.0 used three samples, starting at seed 42. Season
medians from 2026 through 2030 were 186, 212, 252, 224, and 210 ms, all below the 500 ms budget.
A Phase 9 back-to-back run on Node 22.14.0 measured Phase 0 medians of 142, 153, 177, 164,
and 191 ms, and Phase 9 medians of 179, 190, 254, 219, and 311 ms. Both met the 500 ms budget.
See the refactor plan for the release coverage and timing variability observed during the checks.

## How simulation works

The calendar is six international windows per season (`IW1`–`IW6`) on a four-year cycle
(`src/engine/international/data/team_windows.csv` says which competition each confederation plays in each
window). The world always has exactly one *open* window: its call-ups are made and its fixtures drawn, but
no match is played until you simulate it.

* **Simulate window** plays every remaining matchday of the open window, then opens the next one.
* **Next matchday** plays a single matchday of the open window.
* **Play N / Finish season** chain whole windows.

If simulation stops with an error after a transition has begun, that session blocks further play
and save export because it may contain partial results. Load an earlier save or start a new game
to continue.

Matchdays are **left-aligned by competition** (`engine/international/lanes.ts`). Each competition in a
window is a *lane*; matchday N plays the Nth round of every lane. Knockout rounds are drawn when the
previous round finishes and join their lane on the next free matchday:

```
MD1  Friendlies · Set 1  | Copa América · Group MD1
MD2  Friendlies · Set 2  | Copa América · Group MD2
MD3                      | Copa América · Group MD3
MD4                      | Copa América · Quarter-Finals
MD5                      | Copa América · Semi-Finals
MD6                      | Copa América · Final
```

After `IW6` the season rolls over: every player ages one year and develops (`players/growth.ts`).

## Layout

```
src/
  config.ts                      season start year, season labels
  engine/
    game.ts                      the Game facade the UI talks to (actions + window progress)
    queries.ts                   read-only views for the UI
    world/                       World state, creation, matchday/window/year lifecycle
    match/                       match engine (scoreline model, penalties) + data
    nations/                     nation metadata (codes, flags, confederations)
    players/                     types, name generation, initial generation, yearly growth, config
    international/
      types.ts                   match, round, window and state types
      state.ts                   fresh international state
      calendar/                  window calendar (cycle, window types, labels)
      windowBuilder.ts           opens a window: call-ups, draws, friendlies, lanes
      worldCupWindow.ts          World Cup part of window opening
      windowSimulation.ts        plays matchdays, awards caps
      matchResolution.ts         one match: result, ranking points, ties, knockout winners
      roundProgression.ts        what happens after each round (standings, next rounds, qualifying)
      windowCompletion.ts        closes a window and draws what follows
      rankings.ts, nationStrength.ts, callUps.ts, friendlies.ts, lanes.ts
      nationViews.ts, trophies.ts  per-nation fixtures/results and trophies
      competitions/              one module per competition (+ shared cup helpers)
    save/                        lossless graph serializer + save-file format
    shared/                      random helpers, bracket/schedule builders
  store/gameStore.ts             Zustand store
  ui/                            pages, components, sidebar catalog (competitions.ts)
```

## Players, squads and nation overall

* **Loading:** a new world loads its players from `src/engine/players/data/players.json`.
* **Squads:** each nation picks the best starting XI across every formation its players can fill
  (`players/formations.ts`), plus 7 substitutes (always including a backup goalkeeper when one exists).
  A nation's overall is the rounded average of its XI (`international/squads.ts`). Squads are refreshed whenever a
  window opens. Retired players are never selected. The XI + substitutes are the window's matchday squad (caps).
* **Retirement:** players aged 34+ get a yearly chance to retire at the end of the season
  (`players/retirement.ts`). Retired players stay in the pool (shortlist keeps them under a Retired tab).
* **Newgens:** at the start of every season after the first, each nation gets 11 fifteen-year-olds
  (1 GK, 4 DEF, 3 MID, 3 FWD) generated from its youth rating (`players/newgen.ts`). The formula's 1-200
  ability scale is mapped onto the game's rating scale by `RATING_MIN/RATING_MAX` in `players/config.ts`.

## God Mode

Toggle it from the gear menu in the header. It unlocks: editing a nation's youth rating (Nation page → Overview),
adding players (sidebar → Add Player), choosing a nation's formation (Nation page → Starting XI), and rigging
unplayed fixtures by right-clicking them (nation fixtures, group panels, knockout trees, window page). A rigged
match has a red outline; a rigged knockout draw goes to randomized penalties.
