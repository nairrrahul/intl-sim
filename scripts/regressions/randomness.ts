import assert from "node:assert/strict";
import { generateNameSplit } from "fifa-name-generator";
import { playSquadMatch } from "../../src/engine/arena/matches";
import { createGame, simulateRestOfWindow } from "../../src/engine/game";
import { WINDOW_DEFS } from "../../src/engine/international/calendar/windows";
import { createMatch } from "../../src/engine/international/matchInfo";
import { simulateMatch } from "../../src/engine/match/matchEngine";
import { generateNameForNationalities } from "../../src/engine/players/names/nameGenerator";
import { compareGraphs } from "../../src/engine/save/graphSerializer";
import { gameFromSave, gameToSave } from "../../src/engine/save/saveFile";
import { random, seededRandom, withRandomSource } from "../../src/engine/shared/random";
import { withWorldRandom } from "../../src/engine/world/random";
import type { World } from "../../src/engine/world/world";
import { runSeason } from "../season-runner";
import { BASELINE_SEED } from "./season-snapshot";

function checkNameDrawOrder(world: World) {
  const codes = Object.keys(world.international.nations);
  const originalRandom = Math.random;
  try {
    for (const seed of [0, 1, BASELINE_SEED]) {
      const originalSource = seededRandom(seed);
      const scopedSource = seededRandom(seed);
      Math.random = originalSource;
      for (const [index, primary] of codes.entries()) {
        const second = codes[(index + 1) % codes.length];
        for (const secondary of [null, second]) {
          const expected = generateNameSplit(primary, secondary ?? undefined);
          const name = withRandomSource(scopedSource, () => generateNameForNationalities(primary, secondary));
          assert.deepEqual(name, expected, `${primary}/${secondary} with seed ${seed}`);
          assert.equal(scopedSource(), originalSource(), "The name draw must advance by the same number of samples");
        }
      }
    }
  } finally {
    Math.random = originalRandom;
  }
}

function checkExtremeMatchSkew() {
  const favorite = { code: "ESP", overall: 85 };
  const underdog = { code: "GIB", overall: 50 };
  // A high skew draw used to round every goal-difference weight to zero for the home favorite.
  withRandomSource(() => 0.99, () => {
    const home = simulateMatch(favorite, underdog, false, "euroQualifier");
    const away = simulateMatch(underdog, favorite, false, "euroQualifier");
    assert.ok(home.homeGoalInfo.homeGoals > home.awayGoalInfo.awayGoals);
    assert.ok(away.awayGoalInfo.awayGoals > away.homeGoalInfo.homeGoals);
  });
}

export function checkRandomness(world: World) {
  checkExtremeMatchSkew();
  checkNameDrawOrder(world);
  const originalRandom = Math.random;
  const ambient = seededRandom(101);
  let ambientAllowed = false;
  let arenaDraws = 0;
  const ambientProbe = () => {
    assert.ok(ambientAllowed, "A seeded world drew from Math.random");
    arenaDraws++;
    return ambient();
  };
  Math.random = ambientProbe;
  try {
    const first = createGame(seededRandom(BASELINE_SEED));
    const second = createGame(seededRandom(BASELINE_SEED));
    const timed = createGame(seededRandom(BASELINE_SEED));
    const untimed = createGame(seededRandom(BASELINE_SEED));
    const checkpoint = gameToSave(first);
    const year = first.world.year;
    const home = { code: "USA", name: "United States", confederation: "CONCACAF", overall: 80 };
    const away = { code: "MEX", name: "Mexico", confederation: "CONCACAF", overall: 75 };

    while (first.world.year === year) {
      assert.ok(simulateRestOfWindow(first).ok);
      ambientAllowed = true;
      // The Arena uses its own randomness even if called from inside a world operation.
      withWorldRandom(first.world, () => playSquadMatch(createMatch(home.code, away.code, "friendly"), home, away));
      ambientAllowed = false;
      assert.ok(simulateRestOfWindow(second).ok);
    }
    assert.ok(arenaDraws > 0);
    assert.equal(Math.random, ambientProbe, "World advancement must never replace Math.random");
    assert.equal(compareGraphs(first.world, second.world), null);
    assert.deepEqual(runSeason(timed, true).windows.map(window => window.id), WINDOW_DEFS.map(window => window.id));
    assert.deepEqual(runSeason(untimed).windows, []);
    assert.equal(compareGraphs(timed.world, untimed.world), null);
    assert.equal(compareGraphs(first.world, timed.world), null);

    let loadDraws = 0;
    const fresh = seededRandom(9);
    const resumed = gameFromSave(checkpoint, () => { loadDraws++; return fresh(); });
    const control = gameFromSave(checkpoint, seededRandom(9));
    assert.equal(loadDraws, 0, "Restoring a save must leave the supplied stream at its first draw");
    assert.ok(simulateRestOfWindow(resumed).ok);
    assert.ok(simulateRestOfWindow(control).ok);
    assert.ok(loadDraws > 0);
    assert.equal(compareGraphs(resumed.world, control.world), null);

    withRandomSource(() => 0.25, () => {
      assert.throws(() => withRandomSource(() => 0.75, () => {
        assert.equal(random(), 0.75);
        throw new Error("Interrupted random scope");
      }), /Interrupted random scope/);
      assert.equal(random(), 0.25);
    });
  } finally {
    Math.random = originalRandom;
  }
}
