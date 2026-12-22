import assert from "node:assert/strict";
import { join } from "node:path";
import type { Game } from "../../src/engine/game";
import { getActiveWindow } from "../../src/engine/international/calendar/windows";
import { COMPETITIONS } from "../../src/engine/international/editionInsights";
import { createLegacyPrimaryDecision } from "../../src/engine/international/nationalityCommitment";
import type { InternationalMatch } from "../../src/engine/international/types";
import { compareGraphs, serializeGraph } from "../../src/engine/save/graphSerializer";
import { gameFromSave, gameToSave, parseSaveText, verifySave } from "../../src/engine/save/saveFile";
import { loadGameFile, writeGameFile } from "../save-io";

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
  Object.assign(legacyWorld, { associationChanges: undefined, superstarRegens: undefined, nationKitOverrides: undefined });
  Object.assign(legacyWorld.international, { fixedCompetitionHosts: undefined });

  function loadFixture(version: number, world = legacyWorld) {
    return gameFromSave(parseSaveText(JSON.stringify({
      ...current, version, ...serializeGraph({ world })
    })));
  }
  const upgraded = loadFixture(2);
  const restoredWindow = getActiveWindow(upgraded.world.international.windows);
  const restoredRound = restoredWindow?.rounds.find(candidate => candidate.kind === "friendly" && candidate.matches.length > 0);
  assert.ok(restoredRound, "The migrated friendly should still be scheduled");
  assert.equal(restoredRound.matches[0].goalInfo, null);
  assert.deepEqual(restoredRound.matches[0].windowInfo, { windowYear: window.year, windowId: window.windowId });
  assert.equal(upgraded.world.players.find(candidate => candidate.id === player.id)?.primaryNationality, newNation);
  assert.ok(upgraded.world.associationChanges.some(change =>
    change.playerId === player.id && change.originalNation === originalNation && change.newNation === newNation));
  assert.equal(upgraded.world.superstarRegens, true);
  assert.deepEqual(upgraded.world.nationKitOverrides, {});
  assert.equal(verifySave(upgraded, gameToSave(upgraded)), null);

  legacyRound[0] = match;
  player.caps = 1;
  player.seniorCapsByNation = { [originalNation]: 1 };
  const capped = loadFixture(9).world.players.find(candidate => candidate.id === player.id);
  assert.deepEqual(capped?.nationalityDecision?.commitment,
    { nationCode: originalNation, age: null, year: null, rule: "senior-cap" });

  const preKits = gameFromSave(current).world;
  Object.assign(preKits, { nationKitOverrides: undefined });
  const version12 = loadFixture(12, preKits);
  assert.deepEqual(version12.world.nationKitOverrides, {});
  assert.equal(verifySave(version12, gameToSave(version12)), null);
}
