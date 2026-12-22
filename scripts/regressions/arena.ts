import assert from "node:assert/strict";
import { readArenaCompetition, readArenaSquads } from "../../src/engine/arena/imports";
import { createArena, playArenaCompetition, playArenaMatchday } from "../../src/engine/arena/simulate";
import type { Arena } from "../../src/engine/arena/types";
import matchImportance from "../../src/engine/international/data/match_importance.json";
import { competitionExportPayload } from "../../src/engine/save/competitionExport";
import type { CompetitionExportStage } from "../../src/engine/save/competitionExport";
import { exportSeniorSquads } from "../../src/engine/save/squadExport";
import type { World } from "../../src/engine/world/world";

const teams = ["USA", "MEX", "CAN", "CRC"];
const fixture = (home: string, away: string) => ({
  home, away, kind: "goldCupGroup", window: null, neutral: false, rankingImportance: matchImportance.goldCupGroup
});

const groups: CompetitionExportStage = {
  id: "groups", label: "Groups", format: "GROUP", drawn: true, teams,
  groups: [
    { name: "A", teams: ["USA", "MEX"], matchdays: [[fixture("USA", "MEX")]] },
    { name: "B", teams: ["CAN", "CRC"], matchdays: [[fixture("CAN", "CRC")]] }
  ],
  rules: { advance: { perGroup: 1 } }
};

const series: CompetitionExportStage = {
  id: "series", label: "Two-legged series", format: "HA", drawn: false, teams: [],
  rules: { from: "groups", take: "runnersUp", tieWinnersQualify: true }
};

const knockout: CompetitionExportStage = {
  id: "knockout", label: "Knockout", format: "KO", drawn: true, teams,
  rounds: [{ label: "Semi-finals", fixtures: [fixture("USA", "MEX"), fixture("CAN", "CRC")] }],
  rules: { thirdPlaceMatch: true }
};

const paths: CompetitionExportStage = {
  id: "paths", label: "Playoff path", format: "PO", drawn: true, teams,
  paths: [{ name: "A", teams, rounds: [
    [{ id: "1", sources: [], home: "USA", away: "MEX" }, { id: "2", sources: [], home: "CAN", away: "CRC" }],
    [{ id: "3", sources: ["1", "2"] }]
  ] }],
  rules: { winnerPerPath: true }
};

function rigDay(arena: Arena, homeGoals: number, awayGoals: number) {
  const stage = arena.stages[arena.active];
  for (const match of stage.days[stage.day].matches) match.rigged = { homeGoals, awayGoals };
}

export function checkArena(world: World) {
  const exportedSquads = exportSeniorSquads(world);
  const squads = readArenaSquads(JSON.parse(JSON.stringify({
    ...exportedSquads, squads: exportedSquads.squads.filter(squad => teams.includes(squad.nationCode))
  })));
  function load(stages: CompetitionExportStage[], singleStage = false) {
    const document = competitionExportPayload({
      code: "GC", editionId: "arena-regression", seasonYear: world.year, tournamentYear: world.year + 1,
      hosts: [], teams, stages
    }, world.international, singleStage ? stages[0] : undefined);
    return createArena(readArenaCompetition(JSON.parse(JSON.stringify(document))), squads);
  }

  const replay = load([groups, series]);
  rigDay(replay, 0, 2);
  playArenaMatchday(replay);
  assert.deepEqual(replay.stages[0].qualified, ["MEX", "CRC"]);
  const tieStage = replay.stages[1];
  const firstLeg = tieStage.days[0].matches[0];
  assert.deepEqual([firstLeg.home, firstLeg.away].sort(), ["CAN", "USA"]);
  rigDay(replay, 3, 0);
  playArenaMatchday(replay);
  assert.equal(firstLeg.winner, undefined);
  rigDay(replay, 1, 0);
  playArenaCompetition(replay);
  assert.deepEqual(tieStage.qualified, [firstLeg.home]);
  assert.equal(replay.active, 2);

  const cup = load([knockout], true);
  rigDay(cup, 2, 0);
  playArenaMatchday(cup);
  assert.equal(cup.stages[0].days[1].matches[1].thirdPlace, true);
  rigDay(cup, 2, 0);
  playArenaCompetition(cup);
  assert.equal(cup.stages[0].winners.length, 1);

  const playoff = load([paths], true);
  rigDay(playoff, 2, 0);
  playArenaMatchday(playoff);
  assert.deepEqual(playoff.stages[0].days[1].matches.map(match => [match.home, match.away]), [["USA", "CAN"]]);
  rigDay(playoff, 2, 0);
  playArenaCompetition(playoff);
  assert.deepEqual(playoff.stages[0].qualified, ["USA"]);

  // Existing behavior for a valid-shaped file with an invalid stage dependency.
  // Phase 5 should replace this assertion when validation moves to import.
  const invalid = load([groups, { ...series, rules: { from: "missing", take: "runnersUp" } }]);
  assert.throws(() => playArenaMatchday(invalid), /missing the completed stage missing/);
  assert.equal(invalid.stages[0].finished, true);
  assert.equal(invalid.active, 1);
  assert.equal(invalid.stages[1].days.length, 0);
}
