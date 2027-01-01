import assert from "node:assert/strict";
import { createGame, getSimulationFailure, simulateNextMatchday } from "../../src/engine/game";
import { FIRST_WINDOW_ID, LAST_WINDOW_ID, WINDOW_DEFS } from "../../src/engine/international/calendar/windows";
import { getWindowMatchdayCount } from "../../src/engine/international/lanes";
import { isYouthMatch } from "../../src/engine/international/matchResolution";
import { getNationMatches } from "../../src/engine/international/nationViews";
import { NEWGENS_PER_NATION } from "../../src/engine/players/config";
import { compareGraphs } from "../../src/engine/save/graphSerializer";
import { gameFromSave, gameToSave } from "../../src/engine/save/saveFile";
import { playMatchday, playWindow } from "../../src/engine/world/lifecycle";
import { useGameStore } from "../../src/store/gameStore";
import { seededRandom } from "../../src/engine/shared/random";
import { BASELINE_SEED } from "./season-snapshot";
import { runSeason } from "../season-runner";

function checkAdvancementEquivalence() {
  const stepped = createGame(seededRandom(BASELINE_SEED)).world;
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

  const batched = createGame(seededRandom(BASELINE_SEED)).world;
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
  const duplicateWindow = simulateNextMatchday(game);
  assert.equal(duplicateWindow.ok, false);
  assert.equal(duplicateWindow.changed, false);
  assert.match(duplicateWindow.error, /more than one open/);
  assert.equal(open.matchdaysPlayed, 0);
  assert.equal(getSimulationFailure(world), undefined, "Preflight failure did not start the transition");
  world.international.windows.pop();

  open.matchdaysPlayed = getWindowMatchdayCount(open);
  const badCursor = simulateNextMatchday(game);
  assert.equal(badCursor.ok, false);
  assert.equal(badCursor.changed, false);
  assert.match(badCursor.error, /cursor does not match/);
  open.matchdaysPlayed = 0;

  const round = open.rounds.find(round => round.matchday === 1 && round.matches.length > 0)!;
  round.matches.push(round.matches[0]);
  const duplicateFixture = simulateNextMatchday(game);
  assert.equal(duplicateFixture.ok, false);
  assert.equal(duplicateFixture.changed, false);
  assert.match(duplicateFixture.error, /played or duplicate fixture/);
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
  assert.equal(store.loadSave(checkpoint).ok, true);
  const live = useGameStore.getState().game!;
  const window = live.world.international.windows.at(-1)!;
  const [first, second] = window.rounds.find(round => round.matchday === 1 && round.matches.length >= 2)!.matches;

  Object.defineProperty(second, "rigged", {
    get() { throw new Error("Injected failure after the first fixture"); }
  });
  const result = store.playMatchday();
  assert.equal(result.ok, false);
  assert.equal(result.changed, true);
  const stopped = useGameStore.getState().game!;
  assert.equal(stopped.revision, live.revision + 1);
  const failure = getSimulationFailure(live.world);
  assert.match(failure ?? "", /Injected failure after the first fixture.*Load an earlier save/);
  assert.equal(useGameStore.getState().toasts.at(-1)?.text, failure);
  assert.ok(first.goalInfo, "The first result was stored before the injected failure");
  assert.equal(second.goalInfo, null);
  assert.equal(window.matchdaysPlayed, 0);
  const firstResult = first.goalInfo;
  const points = live.world.international.nations[first.home].points;

  assert.equal(store.playWindow().changed, false);
  assert.equal(store.playWindows(2).changed, false);
  assert.equal(store.finishSeason().changed, false);
  assert.equal(useGameStore.getState().game, stopped);
  assert.strictEqual(first.goalInfo, firstResult, "A blocked world must not replay a result");
  assert.equal(live.world.international.nations[first.home].points, points);
  assert.equal(window.matchdaysPlayed, 0);
  assert.equal(store.exportSave().ok, false);

  assert.equal(store.loadSave(checkpoint).ok, true);
  const recovered = useGameStore.getState().game!;
  assert.notStrictEqual(recovered.world, live.world);
  assert.equal(getSimulationFailure(recovered.world), undefined);
  assert.equal(recovered.revision, 0);
  store.playMatchday();
  assert.equal(recovered.world.international.windows[0].matchdaysPlayed, 1);
  store.playWindows(2);
  assert.equal(recovered.world.international.windows.at(-1)?.windowId, WINDOW_DEFS[2].id);
  store.finishSeason();
  assert.equal(recovered.world.year, live.world.year + 1);
  assert.equal(recovered.world.international.windows.at(-1)?.windowId, FIRST_WINDOW_ID);
}

function checkStoreRevisions() {
  const store = useGameStore.getState();
  const previousId = useGameStore.getState().gameId;
  store.startGame();
  const started = useGameStore.getState().game!;
  const gameId = useGameStore.getState().gameId;
  assert.equal(gameId, previousId + 1);
  assert.equal(started.revision, 0);

  const observed: number[] = [];
  const unsubscribe = useGameStore.subscribe((current, previous) => {
    if (current.game !== previous.game && current.game) observed.push(current.game.revision);
  });
  try {
    const initial = gameToSave(started);
    const player = started.world.players[0];
    const wasShortlisted = player.isShortlisted;
    assert.deepEqual(store.toggleShortlist(player.id), { ok: true, changed: true });
    assert.equal(player.isShortlisted, !wasShortlisted);
    assert.equal(useGameStore.getState().toasts.length, 0, "Shortlisting is silent");
    const changed = useGameStore.getState().game!;
    assert.equal(changed.world, started.world);
    assert.equal(changed.revision, 1);
    assert.equal(useGameStore.getState().gameId, gameId);

    const missing = store.toggleShortlist("missing");
    assert.equal(missing.ok, false);
    assert.equal(missing.changed, false);
    assert.match(missing.error, /Player not found/);
    assert.equal(useGameStore.getState().game, changed);
    assert.deepEqual(store.playWindows(0), { ok: true, changed: false });
    assert.equal(store.playWindows(-1).ok, false);
    assert.equal(store.setSuperstarRegens(started.world.superstarRegens).changed, false);
    assert.equal(useGameStore.getState().game, changed);
    assert.deepEqual(observed, [1]);

    assert.equal(store.setGodMode(true).changed, true);
    assert.equal(store.setGodMode(true).changed, false);
    const added = store.godAddPlayer({
      firstName: "Store", lastName: "Regression", position: "GK", age: 18, overall: 60, potential: 70,
      primaryNationality: "USA", secondaryNationality: null
    });
    assert.equal(added.ok, true);
    assert.equal(added.changed, true);
    assert.equal(started.world.players.at(-1)?.id, added.playerID);
    assert.equal(added.link?.to, `/player/${added.playerID}`);

    const window = started.world.international.windows[0];
    const fixture = window.rounds.filter(round => round.matchday === 1)
      .flatMap(round => round.matches).find(match => !isYouthMatch(match))!;
    const rows = () => {
      const game = useGameStore.getState().game!;
      return getNationMatches(game.world.international, fixture.home, game.world.year, { revision: game.revision });
    };
    assert.ok(rows().some(row => row.scheduled && row.windowId === window.windowId && row.opponent === fixture.away));
    assert.equal(store.godRigMatch(fixture, 1, 0).changed, true);
    assert.equal(store.godRigMatch(fixture, 1, 0).changed, false);
    assert.equal(store.playMatchday().changed, true);
    assert.ok(rows().some(row => !row.scheduled && row.match === fixture && row.goalsFor === 1));
    assert.ok(!rows().some(row => row.scheduled && row.match === fixture));
    assert.deepEqual(observed, [1, 2, 3, 4, 5]);

    assert.deepEqual(store.loadSave(initial), { ok: true, changed: true });
    const loaded = useGameStore.getState();
    assert.equal(loaded.gameId, gameId + 1);
    assert.notEqual(loaded.game?.world, started.world);
    assert.equal(loaded.game?.revision, 0);
    assert.deepEqual(observed, [1, 2, 3, 4, 5, 0]);
    assert.equal(loaded.game?.world.noRankingPointsOnKnockoutLoss, false);
    assert.equal(store.setNoRankingPointsOnKnockoutLoss(true).changed, true);
    assert.equal(store.setNoRankingPointsOnKnockoutLoss(true).changed, false);
    assert.equal(useGameStore.getState().game?.world.noRankingPointsOnKnockoutLoss, true);
  } finally {
    unsubscribe();
  }
}

function checkRealLifeGroups() {
  const store = useGameStore.getState();
  store.startGame();
  const game = useGameStore.getState().game!;
  assert.equal(game.world.realLifeGroups, true);
  const uefa = game.world.international.nationsLeague.editions.find(edition => edition.confederation === "UEFA")!;
  assert.deepEqual(Object.entries(uefa.divisions).flatMap(([division, groups]) =>
    groups.map(group => division + group.name + " " + group.teams.join(" "))), [
    "A1 FRA BEL ITA TUR", "A2 GER NED GRE SRB", "A3 ENG ESP CRO CZE", "A4 POR NOR DEN WAL",
    "B1 SUI SVN SCO MKD", "B2 NIR HUN UKR GEO", "B3 AUT IRL KVX ISR", "B4 SWE BIH POL ROU",
    "C1 ALB BLR FIN SMR", "C2 MNE CYP ARM LVA", "C3 SVK FRO MDA KAZ", "C4 ISL EST BUL LUX",
    "D1 MLT AND GIB", "D2 AZE LTU LIE"
  ]);
  assert.equal(uefa.matches.length, 156);
  assert.equal(store.setRealLifeGroups(false).changed, true);
  assert.equal(store.setRealLifeGroups(false).changed, false);
  const restored = gameFromSave(gameToSave(game)).world;
  assert.equal(restored.realLifeGroups, false);
  assert.deepEqual(restored.international.nationsLeague.editions.find(e => e.confederation === "UEFA")?.divisions, uefa.divisions);

  store.startGame(false);
  const random = useGameStore.getState().game!.world;
  assert.equal(random.realLifeGroups, false);
  const drawn = random.international.nationsLeague.editions.find(e => e.confederation === "UEFA")!;
  // Random Division D draws must separate the two top seeds.
  assert.ok(drawn.divisions.D.every(group => group.teams.includes("AZE") !== group.teams.includes("LTU")));
}

function checkExtraRegens() {
  const initial = gameToSave(createGame(seededRandom(BASELINE_SEED)));
  const store = useGameStore.getState();
  assert.ok(store.loadSave(initial).ok);
  const { game } = useGameStore.getState();
  assert.ok(game);
  assert.deepEqual(game.world.extraRegens, {
    enabled: false,
    nationCodes: ["FRA", "GER", "USA", "CAN", "POR", "ESP", "ITA", "ENG", "SWE", "NED", "BEL"]
  });
  assert.ok(store.setExtraRegenNation("FRA", false).changed);
  assert.ok(store.setExtraRegenNation("BER", true).changed);
  assert.equal(store.setExtraRegenNation("BER", true).changed, false);
  assert.ok(store.setExtraRegens(true).changed);

  const control = gameFromSave(initial, seededRandom(BASELINE_SEED));
  const enabled = gameFromSave(gameToSave(game), seededRandom(BASELINE_SEED));
  assert.deepEqual(enabled.world.extraRegens, game.world.extraRegens);
  runSeason(control);
  runSeason(enabled);

  const regularIds = new Set(control.world.players.map(player => player.id));
  const extra = enabled.world.players.filter(player => !regularIds.has(player.id));
  const selected = new Set(enabled.world.extraRegens.nationCodes);
  for (const code of Object.keys(enabled.world.international.nations)) {
    const count = extra.filter(player => player.primaryNationality === code).length;
    assert.ok(selected.has(code) ? count >= 5 && count <= 10 : count === 0, `Extra intake size for ${code}: ${count}`);
    assert.equal(control.world.players.filter(player => player.age === 15 && player.primaryNationality === code &&
      player.progression[0].year === control.world.year).length, NEWGENS_PER_NATION);
  }
  assert.equal(new Set(extra.map(player => player.id)).size, extra.length);
  assert.ok(extra.every(player => player.age === 15 && Boolean(player.nationalityDecision) === Boolean(player.secondaryNationality)));
}

export function checkLifecycle() {
  checkAdvancementEquivalence();
  checkWindowPreflight();
  checkPartialFailureRecovery();
  checkStoreRevisions();
  checkRealLifeGroups();
  checkExtraRegens();
}
