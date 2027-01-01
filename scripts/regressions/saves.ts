import assert from "node:assert/strict";
import { join } from "node:path";
import type { Game } from "../../src/engine/game";
import { simulateNextMatchday } from "../../src/engine/game";
import { getActiveWindow } from "../../src/engine/international/calendar/windows";
import { createU20QualifyingState } from "../../src/engine/international/competitions/u20Qualifying";
import { COMPETITIONS } from "../../src/engine/international/editionInsights";
import { createLegacyPrimaryDecision } from "../../src/engine/international/nationalityCommitment";
import type { InternationalMatch, ScheduledRound } from "../../src/engine/international/types";
import { createUpsetHistory } from "../../src/engine/international/upsets";
import { createYearlyAwards } from "../../src/engine/players/awards";
import { goldenBootName } from "../../src/engine/players/trophies";
import { readSaveText } from "../../src/engine/save/compression";
import { compareGraphs, serializeGraph } from "../../src/engine/save/graphSerializer";
import { createVerifiedSave, gameFromSave, gameToSave, parseSaveFile, parseSaveText, verifySave } from "../../src/engine/save/saveFile";
import { useGameStore } from "../../src/store/gameStore";
import { loadGameFile, writeGameFile } from "../save-io";
import { seededRandom } from "../../src/engine/shared/random";

export function pendingKnockout(game: Game) {
  const { international } = game.world;
  const window = getActiveWindow(international.windows);
  if (!window?.matchdaysPlayed) return undefined;
  const scheduled = new Set(window.rounds.filter(round => round.matchday > window.matchdaysPlayed)
    .flatMap(round => round.matches));
  for (const [competition, info] of Object.entries(COMPETITIONS)) {
    for (const edition of info.editions(international)) {
      for (const round of edition.knockout ?? []) {
        const match = round.matches.find(candidate => scheduled.has(candidate.fixture) && candidate.fixture.goalInfo === null);
        if (match) return { competition, year: edition.year, round: round.label, id: match.id, fixture: match.fixture };
      }
    }
  }
}

export async function checkSaveCheckpoint(game: Game, directory: string, checkpoint: string) {
  const originalKnockout = pendingKnockout(game);
  for (const extension of ["json", "json.gz"]) {
    const path = join(directory, `${checkpoint}.${extension}`);
    await writeGameFile(path, game);
    const reloaded = await loadGameFile(path);
    assert.equal(compareGraphs(game.world, reloaded.world), null, `${checkpoint}.${extension}`);
    if (originalKnockout) {
      const shared = pendingKnockout(reloaded);
      assert.ok(shared, "The reloaded bracket and scheduled round must share the pending fixture");
      assert.deepEqual([shared.competition, shared.year, shared.round, shared.id],
        [originalKnockout.competition, originalKnockout.year, originalKnockout.round, originalKnockout.id]);
    }
  }
}

export function checkRoundMetadataMigration(game: Game, checkPlayoff = false) {
  const file = gameToSave(game);
  const { world } = gameFromSave(file);
  for (const window of world.international.windows) {
    for (const round of window.rounds) {
      switch (round.kind) {
        case "friendly":
          Object.assign(round, { kind: undefined });
          break;
        case "nationsLeague":
        case "afconQualifier":
        case "afcCupQualifier":
        case "ofcCupQualifier":
        case "euroQualifier":
        case "worldCup":
        case "worldCupQualifier":
          break;
        case "goldCupPlayoff":
          Object.assign(round, { playoffId: undefined, leg: undefined });
          break;
        default:
          Object.assign(round, { editionId: undefined, stage: undefined, confederation: undefined });
          break;
      }
    }
  }
  for (const edition of world.international.worldCup.editions) {
    for (const region of [...Object.values(edition.regions), edition.intercontinental]) {
      for (const phase of Object.values(region.phases)) Object.assign(phase, { format: undefined });
    }
  }
  const migrated = gameFromSave({ ...file, version: 13, ...serializeGraph({ world }) }, seededRandom(42));
  assert.equal(migrated.world.international.squadsSeason, undefined);
  // Compare the other migration fields independently of the pending squad refresh.
  migrated.world.international.squadsSeason = game.world.international.squadsSeason;
  assert.equal(compareGraphs(game.world, migrated.world), null, "Version 13 must restore progression metadata and shared fixtures");

  if (checkPlayoff) {
    const open = getActiveWindow(migrated.world.international.windows);
    const next = open?.rounds.find(round => round.kind === "goldCupPlayoff" && round.leg === 2 &&
      round.matchday === open.matchdaysPlayed + 1);
    assert.ok(next?.kind === "goldCupPlayoff");
    next.label = "A display label with no leg number";
    const result = simulateNextMatchday(migrated);
    if (!result.ok) assert.fail(result.error);
    assert.ok(migrated.world.international.goldCup.playoffEditions.find(edition =>
      edition.id === next.playoffId)?.completed, "The second leg must settle the playoff independently of its label");
  }
}

type LegacyFixture = Pick<InternationalMatch, "home" | "away" | "kind"> & {
  homeGoals: number | null;
  awayGoals: number | null;
  homeChange: number | null;
  windowYear: number;
  windowId: string;
};

export function checkLegacySaves(game: Game) {
  // Focused synthetic fixtures for migration branches. These are not archived saves.
  const current = gameToSave(game);
  const legacyWorld = gameFromSave(current).world;
  const window = getActiveWindow(legacyWorld.international.windows);
  assert.ok(window, "The legacy fixture needs an open window");
  const migratedSquads = gameFromSave({ ...current, version: 14 }, seededRandom(42));
  assert.equal(migratedSquads.world.international.squadsSeason, undefined);
  assert.deepEqual(getActiveWindow(migratedSquads.world.international.windows)?.callUps, window.callUps);
  const round = window.rounds.find(round => round.kind === "friendly" && round.matches.length > 0);
  assert.ok(round, "The legacy fixture needs a friendly in the first window");
  const [match] = round.matches;
  const fixture: LegacyFixture = {
    home: match.home, away: match.away, kind: match.kind, homeGoals: null, awayGoals: null, homeChange: null,
    windowYear: window.year, windowId: window.windowId
  };
  const legacyRound = round.matches as (InternationalMatch | LegacyFixture)[];
  legacyRound[0] = fixture;

  const player = legacyWorld.players.find(player => player.primaryNationality === "USA" && player.caps === 0);
  assert.ok(player, "The legacy fixture needs an uncapped United States player");
  const originalNation = player.primaryNationality;
  const newNation = "MEX";
  player.secondaryNationality = newNation;
  player.nationalityDecision = createLegacyPrimaryDecision(player, legacyWorld.year, legacyWorld.international.windows.length);
  assert.ok(player.nationalityDecision, "The legacy fixture needs a dual-national decision");
  player.seniorCapsByNation = {};
  player.nationalityDecision.commitment = {
    nationCode: newNation, age: player.age, year: legacyWorld.year, rule: "manual"
  };
  Object.assign(legacyWorld, {
    realLifeGroups: undefined, realAfconQualifying: undefined, noRankingPointsOnKnockoutLoss: undefined, matchModalOptions: undefined,
    associationChanges: undefined, superstarRegens: undefined, extraRegens: undefined, nationKitOverrides: undefined
  });
  Object.assign(legacyWorld.international, { fixedCompetitionHosts: undefined, olympics: undefined });

  function loadFixture(version: number, world = legacyWorld) {
    return gameFromSave(parseSaveText(JSON.stringify({
      ...current, version, ...serializeGraph({ world })
    })));
  }
  const upgraded = loadFixture(2);
  assert.deepEqual(upgraded.world.international.olympics.editions, []);
  assert.equal(upgraded.world.international.fixedCompetitionHosts.OLY[2032], "AUS");
  const restoredWindow = getActiveWindow(upgraded.world.international.windows);
  const restoredRound = restoredWindow?.rounds.find(candidate => candidate.kind === "friendly" && candidate.matches.length > 0);
  assert.ok(restoredRound, "The migrated friendly should still be scheduled");
  assert.equal(restoredRound.matches[0].goalInfo, null);
  assert.deepEqual(restoredRound.matches[0].windowInfo, { windowYear: window.year, windowId: window.windowId });
  assert.equal(upgraded.world.players.find(candidate => candidate.id === player.id)?.primaryNationality, newNation);
  assert.ok(upgraded.world.associationChanges.some(change =>
    change.playerId === player.id && change.originalNation === originalNation && change.newNation === newNation));
  assert.equal(upgraded.world.superstarRegens, true);
  assert.equal(upgraded.world.realLifeGroups, true);
  assert.equal(upgraded.world.realAfconQualifying, false);
  assert.equal(upgraded.world.noRankingPointsOnKnockoutLoss, false);
  assert.equal(upgraded.world.extraRegens.enabled, false);
  assert.equal(upgraded.world.extraRegens.nationCodes.length, 11);
  assert.deepEqual(upgraded.world.nationKitOverrides, {});
  assert.deepEqual(upgraded.world.matchModalOptions, {
    viewYellowCards: false, viewAllSubstitutions: false, generateMatchMomentumGraph: false
  });
  Object.assign(legacyWorld, { matchModalOptions: { viewYellowCards: true, viewAllSubstitutions: false } });
  assert.deepEqual(loadFixture(2).world.matchModalOptions, {
    viewYellowCards: true, viewAllSubstitutions: false, generateMatchMomentumGraph: false
  });
  upgraded.world.matchModalOptions.viewAllSubstitutions = true;
  upgraded.world.matchModalOptions.generateMatchMomentumGraph = true;
  upgraded.world.noRankingPointsOnKnockoutLoss = true;
  const reloaded = gameFromSave(parseSaveText(createVerifiedSave(upgraded).json));
  assert.equal(reloaded.world.noRankingPointsOnKnockoutLoss, true);
  assert.deepEqual(reloaded.world.matchModalOptions, upgraded.world.matchModalOptions);
  assert.deepEqual(reloaded.world.associationChanges, upgraded.world.associationChanges);
  assert.ok(simulateNextMatchday(reloaded).ok, "The upgraded v2 save should resume");
  legacyWorld.associationChanges = upgraded.world.associationChanges;
  assert.deepEqual(loadFixture(2).world.associationChanges, upgraded.world.associationChanges);

  legacyRound[0] = match;
  player.caps = 1;
  player.seniorCapsByNation = { [originalNation]: 1 };
  const capped = loadFixture(9).world.players.find(candidate => candidate.id === player.id);
  assert.deepEqual(capped?.nationalityDecision?.commitment,
    { nationCode: originalNation, age: null, year: null, rule: "senior-cap" });

  player.caps = 3;
  player.seniorCapsByNation = { [newNation]: 1, [originalNation]: 2 };
  player.nationalityDecision.commitment = { nationCode: originalNation, age: null, year: null, rule: "legacy" };
  const conflictingCaps = loadFixture(9);
  const restoredLock = conflictingCaps.world.players.find(candidate => candidate.id === player.id);
  assert.equal(restoredLock?.primaryNationality, newNation);
  assert.deepEqual(restoredLock?.seniorCapsByNation, player.seniorCapsByNation);
  assert.deepEqual(restoredLock?.nationalityDecision?.commitment,
    { nationCode: newNation, age: null, year: null, rule: "senior-cap" });
  assert.deepEqual(conflictingCaps.world.associationChanges, legacyWorld.associationChanges);
  assert.ok(!getActiveWindow(conflictingCaps.world.international.windows)?.callUps[originalNation]?.includes(player.id));

  player.caps = 0;
  player.seniorCapsByNation = {};
  player.nationalityDecision.commitment = { nationCode: newNation, age: null, year: null, rule: "legacy" };
  legacyWorld.associationChanges = legacyWorld.associationChanges.filter(change => change.playerId !== player.id);
  const undated = loadFixture(6);
  const undatedPlayer = undated.world.players.find(candidate => candidate.id === player.id);
  assert.equal(undatedPlayer?.primaryNationality, newNation);
  assert.deepEqual(undatedPlayer?.nationalityDecision?.commitment, player.nationalityDecision.commitment);
  assert.ok(!undated.world.associationChanges.some(change => change.playerId === player.id));

  const preKits = gameFromSave(current).world;
  Object.assign(preKits, { nationKitOverrides: undefined });
  const version12 = loadFixture(12, preKits);
  assert.deepEqual(version12.world.nationKitOverrides, {});
  assert.equal(verifySave(version12, gameToSave(version12)), null);

  const currentWindow = getActiveWindow(preKits.international.windows);
  assert.ok(currentWindow);
  const legacyRounds: Pick<ScheduledRound, "kind" | "matches" | "leftOut" | "lane" | "matchday">[] = currentWindow.rounds;
  legacyRounds.push({
    kind: "u20Qualifier", matches: [], leftOut: null, lane: "u20Qualifier:", matchday: 1
  });
  const emptyRoundGame = loadFixture(13, preKits);
  const migratedEmpty = getActiveWindow(emptyRoundGame.world.international.windows)?.rounds.at(-1);
  assert.ok(migratedEmpty?.kind === "u20Qualifier");
  assert.equal(migratedEmpty.stage, "empty");
  assert.ok(simulateNextMatchday(emptyRoundGame).ok, "Legacy rounds without a fixture or a region can be skipped safely");
  legacyRounds.pop();

  preKits.players = [];
  Object.assign(preKits, { yearlyAwards: undefined });
  Object.assign(preKits.international, { upsets: undefined, u20Qualifying: undefined });
  const withoutProgression = loadFixture(2, preKits).world;
  assert.deepEqual(withoutProgression.yearlyAwards, createYearlyAwards());
  assert.deepEqual(withoutProgression.international.upsets, createUpsetHistory());
  assert.deepEqual(withoutProgression.international.u20Qualifying, createU20QualifyingState());
}

export async function checkSaveValidation(game: Game) {
  const file = gameToSave(game);
  for (const version of [2.5, NaN, Infinity, "13"]) {
    assert.throws(() => parseSaveFile({ ...file, version }), /invalid version/);
  }
  assert.throws(() => parseSaveFile({ ...file, version: 1 }), /older version/);
  assert.throws(() => parseSaveFile({ ...file, version: file.version + 1 }), /newer version/);
  for (const invalid of [{ season: false }, { year: 2026.5 }, { window: undefined }, { savedAt: "unknown" }]) {
    assert.throws(() => parseSaveFile({ ...file, meta: { ...file.meta, ...invalid } }), /invalid.*metadata/);
  }
  assert.throws(() => parseSaveText("not JSON"), /not valid JSON/);
  assert.throws(() => gameFromSave({ ...file, root: { $r: -1 } }), /invalid reference/);
  await assert.rejects(readSaveText(Uint8Array.of(0x1f, 0x8b, 0x08)), /could not be decompressed/);

  const { world } = gameFromSave(file);
  const open = getActiveWindow(world.international.windows);
  assert.ok(open);
  world.international.windows.push({ ...open });
  const twoWindows = { ...file, ...serializeGraph({ world }) };
  const store = useGameStore.getState();
  assert.deepEqual(store.loadSave(file), { ok: true, changed: true });
  const installed = useGameStore.getState().game;
  const gameId = useGameStore.getState().gameId;
  const rejected = store.loadSave(twoWindows);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.changed, false);
  assert.match(rejected.error, /invalid open international window/);
  assert.equal(useGameStore.getState().gameId, gameId);
  assert.strictEqual(useGameStore.getState().game, installed, "A rejected file must not replace the current game");
  world.international.windows.pop();

  open.matchdaysPlayed = 999;
  assert.throws(() => gameFromSave({ ...file, ...serializeGraph({ world }) }), /invalid open-window matchday schedule/);
  open.matchdaysPlayed = 0;
  const match = open.rounds.flatMap(round => round.matches)[0];
  const originalMetadata = match.competitionInformation;
  Object.assign(match, { competitionInformation: {
    competitionName: "afcon", tournamentYear: world.year, playoffOptions: { stage: "playoff" }
  } });
  assert.throws(() => gameFromSave({ ...file, ...serializeGraph({ world }) }), /invalid competition stages/);
  match.competitionInformation = originalMetadata;
  const editions = world.international.worldCup.editions;
  Object.assign(world.international.worldCup, { editions: null });
  assert.throws(() => gameFromSave({ ...file, ...serializeGraph({ world }) }), /invalid worldCup editions/);
  world.international.worldCup.editions = editions;
}

export function checkTournamentBackfill(game: Game) {
  const file = gameToSave(game);
  const { world } = gameFromSave(file);
  const goldCup = world.international.goldCup.editions.find(edition => edition.completed);
  assert.ok(goldCup, "The rollover checkpoint needs a completed Gold Cup");
  const semiFinal = goldCup.knockout?.find(round => round.label === "Semi-Finals");
  assert.ok(semiFinal, "The completed Gold Cup needs a semifinal round");
  Object.assign(semiFinal, { label: "Semi-finals" });
  for (const info of Object.values(COMPETITIONS)) {
    for (const edition of info.editions(world.international)) {
      if (!edition.completed || !edition.statLeaders?.goals[0]) continue;
      const scorer = edition.statLeaders.goals[0].playerId;
      const season = world.players.find(player => player.id === scorer)?.progression.find(row => row.year === edition.year);
      const award = goldenBootName(info.name);
      if (!season?.trophies.includes(award)) continue;

      const previousTrophies = [...season.trophies];
      edition.actualRanking = undefined;
      const upgraded = gameFromSave({ ...file, ...serializeGraph({ world }) });
      const newSeason = upgraded.world.players.find(player => player.id === scorer)?.progression.find(row => row.year === edition.year);
      assert.deepEqual(newSeason?.trophies, previousTrophies, "Backfilling a snapshot must not repeat an existing award");
      assert.ok(info.editions(upgraded.world.international).some(candidate => candidate.year === edition.year && candidate.actualRanking));
      assert.ok(upgraded.world.international.goldCup.editions.find(candidate => candidate.id === goldCup.id)
        ?.knockout?.some(round => round.label === "Semi-Finals"), "Historical Gold Cup brackets must support the Copa América draw");
      assert.equal(verifySave(upgraded, gameToSave(upgraded)), null);
      return;
    }
  }
  assert.fail("The rollover checkpoint needs a completed tournament with a Golden Boot recipient");
}
