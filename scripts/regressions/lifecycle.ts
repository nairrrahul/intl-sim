import assert from "node:assert/strict";
import { createGame, getSimulationFailure, simulateNextMatchday } from "../../src/engine/game";
import { FIRST_WINDOW_ID, LAST_WINDOW_ID, WINDOW_DEFS } from "../../src/engine/international/calendar/windows";
import { getWindowMatchdayCount } from "../../src/engine/international/lanes";
import { compareGraphs } from "../../src/engine/save/graphSerializer";
import { gameToSave } from "../../src/engine/save/saveFile";
import { playMatchday, playWindow } from "../../src/engine/world/lifecycle";
import { useGameStore } from "../../src/store/gameStore";
import { seededRandom } from "../season-runner";
import { BASELINE_SEED } from "./season-snapshot";

function checkAdvancementEquivalence() {
  Math.random = seededRandom(BASELINE_SEED);
  const stepped = createGame().world;
  const season = stepped.year;
  let addedMatchday = false;
  for (const { id } of WINDOW_DEFS) {
    const open = stepped.international.windows.at(-1)!;
    assert.equal(open.windowId, id);
    let outcome;
    do {
      const previousCount = getWindowMatchdayCount(open);
      outcome = playMatchday(stepped);
      if (outcome.kind === "failed") assert.fail(outcome.error);
      assert.equal(outcome.window, open);
      if (outcome.kind === "matchday-played" && outcome.matchday === previousCount) {
        assert.equal(open.status, "scheduled");
        assert.ok(getWindowMatchdayCount(open) > previousCount);
        addedMatchday = true;
      }
    } while (outcome.kind === "matchday-played");
    assert.equal(outcome.window.status, "played");
    assert.equal(outcome.seasonRolledOver, id === LAST_WINDOW_ID);
    assert.deepEqual(stepped.international.windows.filter(window => window.status === "scheduled"), [outcome.nextWindow]);
    assert.equal(outcome.nextWindow.matchdaysPlayed, 0);
    if (outcome.seasonRolledOver) {
      assert.equal(outcome.nextWindow.windowId, FIRST_WINDOW_ID);
      assert.equal(stepped.year, season + 1);
    }
  }
  assert.ok(addedMatchday, "The last scheduled day must be able to extend a window");

  Math.random = seededRandom(BASELINE_SEED);
  const batched = createGame().world;
  for (const { id } of WINDOW_DEFS) {
    const outcome = playWindow(batched);
    assert.equal(outcome.kind, "window-completed");
    assert.equal(outcome.window.windowId, id);
    assert.equal(outcome.matchday, getWindowMatchdayCount(outcome.window));
    assert.equal(outcome.seasonRolledOver, id === LAST_WINDOW_ID);
  }
  assert.equal(compareGraphs(stepped, batched), null, "Stepping and batching should produce the same world");
}

function checkWindowPreflight() {
  const game = createGame();
  const { world } = game;
  const [open] = world.international.windows;
  world.international.windows.push({ ...open });
  assert.match(simulateNextMatchday(game).error ?? "", /more than one open/);
  assert.equal(open.matchdaysPlayed, 0);
  assert.equal(getSimulationFailure(world), undefined, "Preflight failure did not start the transition");
  world.international.windows.pop();

  open.matchdaysPlayed = getWindowMatchdayCount(open);
  assert.match(simulateNextMatchday(game).error ?? "", /cursor does not match/);
  open.matchdaysPlayed = 0;

  const round = open.rounds.find(round => round.matchday === 1 && round.matches.length > 0)!;
  round.matches.push(round.matches[0]);
  assert.match(simulateNextMatchday(game).error ?? "", /played or duplicate fixture/);
  round.matches.pop();
  assert.equal(round.matches[0].goalInfo, null);

  open.rounds = [];
  const empty = playMatchday(world);
  assert.equal(empty.kind, "window-completed");
  assert.equal(empty.matchday, null);
  assert.equal(empty.window.matchdaysPlayed, 0);
  assert.equal(empty.nextWindow.windowId, WINDOW_DEFS[1].id);
  assert.equal(empty.nextWindow.matchdaysPlayed, 0);
}

function checkPartialFailureRecovery() {
  const store = useGameStore.getState();
  const checkpoint = gameToSave(createGame());
  assert.equal(store.loadSave(checkpoint), null);
  const live = useGameStore.getState().game!;
  const window = live.world.international.windows.at(-1)!;
  const [first, second] = window.rounds.find(round => round.matchday === 1 && round.matches.length >= 2)!.matches;

  Object.defineProperty(second, "rigged", {
    get() { throw new Error("Injected failure after the first fixture"); }
  });
  store.playMatchday();
  const failure = getSimulationFailure(live.world);
  assert.match(failure ?? "", /Injected failure after the first fixture.*Load an earlier save/);
  assert.equal(useGameStore.getState().toasts.at(-1)?.text, failure);
  assert.ok(first.goalInfo, "The first result was stored before the injected failure");
  assert.equal(second.goalInfo, null);
  assert.equal(window.matchdaysPlayed, 0);
  const firstResult = first.goalInfo;
  const points = live.world.international.nations[first.home].points;

  store.playWindow();
  store.playWindows(2);
  store.finishSeason();
  assert.strictEqual(first.goalInfo, firstResult, "A blocked world must not replay a result");
  assert.equal(live.world.international.nations[first.home].points, points);
  assert.equal(window.matchdaysPlayed, 0);
  assert.equal(store.exportSave(), null);

  assert.equal(store.loadSave(checkpoint), null);
  const recovered = useGameStore.getState().game!;
  assert.notStrictEqual(recovered.world, live.world);
  assert.equal(getSimulationFailure(recovered.world), undefined);
  store.playMatchday();
  assert.equal(recovered.world.international.windows[0].matchdaysPlayed, 1);
  store.playWindows(2);
  assert.equal(recovered.world.international.windows.at(-1)?.windowId, WINDOW_DEFS[2].id);
  store.finishSeason();
  assert.equal(recovered.world.year, live.world.year + 1);
  assert.equal(recovered.world.international.windows.at(-1)?.windowId, FIRST_WINDOW_ID);
}

export function checkLifecycle() {
  checkAdvancementEquivalence();
  checkWindowPreflight();
  checkPartialFailureRecovery();
}
