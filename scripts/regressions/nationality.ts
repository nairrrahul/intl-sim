import assert from "node:assert/strict";
import type { Game } from "../../src/engine/game";
import { forcePlayerCommitment, setGodMode } from "../../src/engine/godMode";
import { getActiveWindow, getWindowCalendarYear } from "../../src/engine/international/calendar/windows";
import { addRoundToWindow } from "../../src/engine/international/lanes";
import { createMatch } from "../../src/engine/international/matchInfo";
import {
  commitPlayerToNation, initializeNationalityDecision, initializeNationalityDecisions, processNationalityCommitmentWindow,
  refreshNationalitySquads
} from "../../src/engine/international/nationalityCommitment";
import { evaluateCommitmentProposal, updateWindowPreferences } from "../../src/engine/international/nationalityPolicy";
import type { PlayerSnapshot } from "../../src/engine/international/nationalityPolicy";
import { getMatchdayCallUp, SENIOR_SUBSTITUTE_COUNT } from "../../src/engine/international/squads";
import { simulateMatchday } from "../../src/engine/international/windowSimulation";
import { getFormationRequirements } from "../../src/engine/players/formations";
import { getPrimaryNationalityPreference, getSeniorNationCode, getYouthNationCode, isDualNational } from "../../src/engine/players/nationality";
import type { Position } from "../../src/engine/players/types";
import { gameFromSave, gameToSave } from "../../src/engine/save/saveFile";

function checkProposalOrder(game: Game) {
  const { world } = game;
  const player = world.players[0];
  Object.assign(player, { primaryNationality: "USA", secondaryNationality: "MEX", age: 19, potential: 89 });
  assert.ok(isDualNational(player));
  initializeNationalityDecision(world, player);
  const decision = player.nationalityDecision;
  assert.ok(decision);
  decision.primaryPreference = 0.779;
  const snapshot: PlayerSnapshot = {
    player, decision, primaryPreference: decision.primaryPreference,
    primary: { currentFit: true, potentialFit: true, score: 1 },
    secondary: { currentFit: false, potentialFit: false, score: 0 }
  };
  updateWindowPreferences([snapshot], decision.generationWindowOrdinal + 4);
  assert.equal(snapshot.primaryPreference, 0.779);
  assert.ok(getPrimaryNationalityPreference(player) > 0.78);
  assert.deepEqual(decision.preferenceHistory, [null]);
  assert.deepEqual(decision.eligibilityObservations, { USA: 1, MEX: 0 });
  assert.deepEqual(decision.persuasionAttempts, { USA: 3, MEX: 0 });

  decision.primaryPreference = 0.899;
  const nextSnapshot = { ...snapshot, primaryPreference: 0.899 };
  updateWindowPreferences([nextSnapshot], decision.generationWindowOrdinal + 5);
  assert.deepEqual(decision.preferenceHistory, [null, "USA"]);
  assert.deepEqual(decision.strongPreferenceStreak, { nationCode: "USA", windows: 1 });
  assert.equal(evaluateCommitmentProposal(nextSnapshot, getPrimaryNationalityPreference(player), 80, 80)?.rule, "clear-path");
  assert.equal(evaluateCommitmentProposal(nextSnapshot, 0.96, 80, 80)?.rule, "voluntary");
}

function checkSwitchAges(game: Game) {
  const { world } = game;
  const player = world.players[0];
  Object.assign(player, { primaryNationality: "USA", secondaryNationality: "MEX", overall: 65, potential: 75 });
  assert.ok(isDualNational(player));
  initializeNationalityDecision(world, player);
  const decision = player.nationalityDecision;
  assert.ok(decision);
  const snapshot: PlayerSnapshot = {
    player, decision, primaryPreference: 0.14,
    primary: { currentFit: false, potentialFit: false, score: 0 },
    secondary: { currentFit: true, potentialFit: true, score: 1 }
  };
  const evaluate = (age: number, afterPersuasion = snapshot.primaryPreference) => {
    player.age = age;
    return evaluateCommitmentProposal(snapshot, afterPersuasion, 80, 65);
  };

  assert.equal(evaluate(17, 0.04), null, "Strong preference must respect the minimum switch age");
  assert.equal(evaluate(20), null, "Regular switches cannot use the early exception");
  assert.equal(evaluate(20, 0.11)?.nationCode, "MEX", "Age 20 can qualify with a lower immediate threshold");
  assert.equal(evaluate(20, 0.12), null, "Age 20 still requires strong preference");
  assert.equal(evaluate(20, 0.04)?.nationCode, "MEX", "Strong preference can qualify for the early exception");
  assert.equal(evaluate(21, 0.11)?.nationCode, "MEX", "Age 21 can also use the lower immediate threshold");
  snapshot.primary = { currentFit: false, potentialFit: true, score: 0.65 };
  assert.equal(evaluate(20, 0.11), null, "The lower threshold requires no projected primary path");
  assert.equal(evaluate(21, 0.04), null, "A projected primary path blocks the early exception");
  snapshot.primary = { currentFit: false, potentialFit: false, score: 0 };

  assert.equal(evaluate(22), null, "Age 22 requires a stronger preference");
  assert.equal(evaluate(23)?.rule, "clear-path", "The same preference can qualify a year later");
  snapshot.secondary = { currentFit: false, potentialFit: true, score: 0.65 };
  assert.equal(evaluate(23), null, "Potential alone is insufficient for a clear-path switch");
  assert.equal(evaluate(21, 0.04), null, "The early exception requires current secondary fit");
  snapshot.secondary = { currentFit: true, potentialFit: true, score: 1 };

  snapshot.primaryPreference = 0.35;
  assert.equal(evaluate(25), null);
  assert.equal(evaluate(26)?.rule, "clear-path");
  assert.equal(evaluate(27)?.rule, "age-27-fallback", "The late fallback remains available");

  player.potential = 89;
  assert.equal(evaluate(17), null, "The high-performer rule begins at 18");
  assert.equal(evaluate(18)?.rule, "high-performer");
  assert.equal(evaluate(18)?.nationCode, "MEX", "High performers can take an available secondary senior path");
  snapshot.primary = { currentFit: false, potentialFit: true, score: 0.68 };
  assert.equal(evaluate(18), null, "A strong primary path protects against an early high-performer switch");
  snapshot.primary = { currentFit: true, potentialFit: true, score: 1 };
  snapshot.primaryPreference = 0.65;
  assert.equal(evaluate(18)?.rule, "high-performer");
  assert.equal(evaluate(18)?.nationCode, "USA", "High performers can commit early to their primary team");

  player.potential = 75;
  decision.generationPotential = 89;
  snapshot.primary = { currentFit: false, potentialFit: false, score: 0 };
  assert.equal(evaluate(21), null, "Generation high performers can wait until their deadline");
  assert.equal(evaluate(22)?.rule, "high-performer-deadline");
  assert.equal(evaluate(22)?.nationCode, "MEX", "The deadline can pick the available secondary team");
  snapshot.primaryPreference = 0.80;
  assert.equal(evaluate(22)?.rule, "high-performer-deadline");
  assert.equal(evaluate(22)?.nationCode, "USA", "Strong primary preference can prevail at the deadline");
}

function checkSimultaneousDepartures(game: Game) {
  const { world } = game;
  const template = world.players[0];
  const reserves: Position[] = ["GK", "RB", "CB", "LB", "CM", "RM", "LM", "ST", "RW", "LW", "GK", "GK"];
  world.players = [...getFormationRequirements("4-4-2"), ...reserves].map((position, index) => ({
    ...structuredClone(template), id: `test-${String(index).padStart(2, "0")}`, primaryNationality: "USA",
    secondaryNationality: position === "GK" ? "MEX" : null, position, age: 27, overall: 70, potential: 70,
    caps: 0, u20Caps: 0, seniorCapsByNation: {}, youthCapsByNation: {}, isRetired: false, nationalityDecision: null
  }));
  const keepers = world.players.filter(player => player.position === "GK");
  assert.equal(keepers.length, 4);
  const [first, second, deadline, deferred] = keepers;
  deadline.age = 28;
  refreshNationalitySquads(world, ["USA", "MEX"]);
  initializeNationalityDecisions(world, keepers);
  keepers.forEach((player, index) => {
    assert.ok(player.nationalityDecision);
    player.nationalityDecision.primaryPreference = 0.01 + index * 0.01;
  });
  const historyStart = world.associationChanges.length;
  const callUps = structuredClone(getActiveWindow(world.international.windows)?.callUps);
  assert.equal(processNationalityCommitmentWindow(world, world.international.windows.length + 4, world.year + 1), 3);
  assert.deepEqual(world.associationChanges.slice(historyStart).map(change => change.playerId), [first.id, second.id]);
  assert.equal(getSeniorNationCode(first), "MEX");
  assert.equal(getYouthNationCode(second), "MEX");
  assert.equal(deadline.nationalityDecision?.commitment?.rule, "age-28-roster-safety");
  assert.equal(getSeniorNationCode(deadline), "USA");
  assert.equal(deferred.nationalityDecision?.commitment, null);
  assert.equal(world.international.nations.USA.substitutes.length, SENIOR_SUBSTITUTE_COUNT);
  assert.ok(!getMatchdayCallUp(world.international.nations.USA).includes(first.id));
  assert.ok(getMatchdayCallUp(world.international.nations.MEX).includes(first.id));
  assert.deepEqual(getActiveWindow(world.international.windows)?.callUps, callUps);
}

function checkManualSwitch(game: Game) {
  const { world } = game;
  const window = getActiveWindow(world.international.windows);
  assert.ok(window);
  const player = world.players.find(player => player.primaryNationality === "USA" && window.callUps.USA.includes(player.id) &&
    !player.caps && !player.isRetired);
  assert.ok(player);
  Object.assign(player, {
    secondaryNationality: "MEX", nationalityDecision: null, u20Caps: 2, youthCapsByNation: { USA: 2 }
  });
  initializeNationalityDecision(world, player);
  assert.throws(() => commitPlayerToNation(world, player, "CAN", "manual", world.year), /not eligible/);
  assert.equal(Boolean(player.nationalityDecision?.commitment), false);
  const historyStart = world.associationChanges.length;
  assert.ok(setGodMode(game, true).ok);
  const result = forcePlayerCommitment(game, player.id, "MEX");
  if (!result.ok) assert.fail(result.error);
  assert.equal(player.primaryNationality, "MEX");
  assert.equal(player.secondaryNationality, "USA");
  assert.deepEqual([getSeniorNationCode(player), getYouthNationCode(player)], ["MEX", "MEX"]);
  assert.deepEqual(player.youthCapsByNation, { USA: 2 });
  assert.equal(player.nationalityDecision?.commitment?.rule, "manual");
  assert.equal(world.associationChanges.length, historyStart + 1);
  assert.equal(world.associationChanges.at(-1)?.year, getWindowCalendarYear(window.year, window.windowId));
  assert.ok(!window.callUps.USA.includes(player.id));
  for (const code of ["USA", "MEX"]) assert.deepEqual(window.callUps[code], getMatchdayCallUp(world.international.nations[code]));
  assert.equal(forcePlayerCommitment(game, player.id, "MEX").ok, false);

  const reloaded = gameFromSave(gameToSave(game));
  const restored = reloaded.world.players.find(candidate => candidate.id === player.id);
  assert.ok(restored);
  assert.deepEqual(restored.nationalityDecision, player.nationalityDecision);
  assert.deepEqual(reloaded.world.associationChanges, world.associationChanges);
  assert.deepEqual(getActiveWindow(reloaded.world.international.windows)?.callUps, window.callUps);
}

function checkYouthAndSeniorAppearances(game: Game) {
  const { world } = game;
  const window = getActiveWindow(world.international.windows);
  assert.ok(window);
  const player = world.players.find(player => player.primaryNationality === "USA" && !player.caps && !player.isRetired);
  assert.ok(player);
  Object.assign(player, {
    secondaryNationality: "MEX", nationalityDecision: null, u20Caps: 0, youthCapsByNation: {}, seniorCapsByNation: {}
  });
  initializeNationalityDecision(world, player);
  world.international.nations.USA.u20.startingXI = [player.id];
  world.international.nations.USA.u20.substitutes = [];
  window.callUps.USA = [player.id];
  window.rounds = [];
  const youth = createMatch("USA", "MEX", "u20Qualifier");
  const senior = createMatch("USA", "MEX", "friendly");
  youth.rigged = senior.rigged = { homeGoals: 0, awayGoals: 0 };
  const youthRound = addRoundToWindow(window, {
    kind: "u20Qualifier", stage: "group", confederation: "CONCACAF", editionId: "test",
    matches: [youth], leftOut: null
  });
  simulateMatchday(world, window, 1, [youthRound]);
  assert.equal(player.nationalityDecision?.commitment, null);
  assert.equal(player.caps, 0);
  assert.deepEqual(player.youthCapsByNation, { USA: 1 });

  const historyStart = world.associationChanges.length;
  addRoundToWindow(window, { kind: "friendly", matches: [], leftOut: null });
  const seniorRound = addRoundToWindow(window, { kind: "friendly", matches: [senior], leftOut: null });
  const callUps = window.callUps;
  const usaCallUp = callUps.USA;
  simulateMatchday(world, window, 2, [seniorRound]);
  assert.deepEqual(player.nationalityDecision?.commitment, {
    nationCode: "USA", year: world.year, age: player.age, rule: "senior-cap"
  });
  assert.deepEqual(player.seniorCapsByNation, { USA: 1 });
  assert.equal(window.callUps, callUps);
  assert.equal(window.callUps.USA, usaCallUp);
  assert.equal(world.associationChanges.length, historyStart);
  assert.ok(setGodMode(game, true).ok);
  const blocked = forcePlayerCommitment(game, player.id, "MEX");
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /senior cap permanently locks/);
}

export function checkNationalityCommitments(game: Game) {
  const save = gameToSave(game);
  checkProposalOrder(gameFromSave(save));
  checkSwitchAges(gameFromSave(save));
  checkSimultaneousDepartures(gameFromSave(save));
  checkManualSwitch(gameFromSave(save));
  checkYouthAndSeniorAppearances(gameFromSave(save));
}
