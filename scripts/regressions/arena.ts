import assert from "node:assert/strict";
import { readArenaCompetition, readArenaSquads } from "../../src/engine/arena/imports";
import { createArena, playArenaCompetition, playArenaMatchday, retryArenaStage } from "../../src/engine/arena/simulate";
import { setArenaFormation } from "../../src/engine/arena/squads";
import type { Arena } from "../../src/engine/arena/types";
import matchImportance from "../../src/engine/international/data/match_importance.json";
import { COMPETITIONS } from "../../src/engine/international/tournamentRules";
import type { CompetitionKey } from "../../src/engine/international/tournamentRules";
import type { WorldCupConfederation } from "../../src/engine/international/competitions/worldcup/types";
import { FORMATIONS } from "../../src/engine/players/formations";
import {
  competitionExportPayload, currentExportSeedRanks, exportEuroQualifiers, exportFinals, exportGoldCupPlayoff,
  exportNationsLeague, exportOfcQualifiers, exportTwoRoundQualifiers, exportWorldCupQualifiers, exportYouthQualifiers
} from "../../src/engine/save/competitionExport";
import type { CompetitionExport, CompetitionExportStage } from "../../src/engine/save/competitionExport";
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
  assert.equal(arena.progress.kind, "active");
  const stage = arena.stages[arena.progress.index];
  for (const match of stage.days[stage.day].matches) match.rigged = { homeGoals, awayGoals };
}

export function checkArena(world: World) {
  const exportedSquads = exportSeniorSquads(world);
  const squads = readArenaSquads(JSON.parse(JSON.stringify({
    ...exportedSquads, squads: exportedSquads.squads.filter(squad => teams.includes(squad.nationCode))
  })));
  function file(stages: CompetitionExportStage[], singleStage = false, youth = false) {
    return competitionExportPayload({
      code: "GC", editionId: "arena-regression", seasonYear: world.year, tournamentYear: world.year + 1,
      hosts: [], teams, stages, youth
    }, world.international, singleStage ? stages[0] : undefined);
  }
  function load(stages: CompetitionExportStage[], singleStage = false) {
    return createArena(readArenaCompetition(JSON.parse(JSON.stringify(file(stages, singleStage)))), squads);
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
  assert.deepEqual(replay.progress, { kind: "completed" });
  assert.deepEqual(replay.stages.map(stage => stage.status), ["completed", "completed"]);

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

  assert.throws(() => load([groups, { ...series, rules: { from: "missing", take: "runnersUp" } }]), /depends on missing or later stage/);
  assert.throws(() => load([groups, { ...series, rules: { from: "groups", take: "tieWinners" } }]), /cannot select tieWinners/);
  const invalidSelector = file([groups, series]);
  assert.throws(() => readArenaCompetition({ ...invalidSelector, stages: [invalidSelector.stages[0],
    { ...invalidSelector.stages[1], rules: { from: "groups", take: "unknown" } }] }), /invalid take rule/);
  assert.throws(() => load([{ ...groups, rules: { points: { win: 3, draw: -1, loss: 0 } } }]), /invalid points rule/);
  const missingTeam = file([groups]);
  assert.throws(() => readArenaCompetition({ ...missingTeam, teams: missingTeam.teams.filter(team => team.code !== "USA") }),
    /unknown team USA/);
  assert.throws(() => load([{ ...knockout, rounds: undefined }]), /inconsistent knockout draw/);
  assert.throws(() => load([{ ...paths, paths: [{ ...paths.paths![0], rounds: [
    paths.paths![0].rounds[0], [{ id: "3", sources: ["1", "missing"] }]
  ] }] }]), /inconsistent path draw/);

  const failed = load([groups, {
    ...series, rules: { fixedEntrants: ["USA", "CAN"], entrantsFrom: [{ stage: "groups", take: "runnersUp" }] }
  }]);
  rigDay(failed, 0, 2);
  playArenaCompetition(failed);
  assert.deepEqual(failed.stages.map(stage => stage.status), ["completed", "waiting"]);
  assert.equal(failed.progress.kind, "preparation-failed");
  assert.match(failed.progress.error, /selected a team more than once/);
  assert.equal(failed.stages[1].days.length, 0);
  const priorScore = failed.stages[0].days[0].matches[0].goalInfo;
  retryArenaStage(failed);
  playArenaMatchday(failed);
  assert.equal(failed.progress.kind, "preparation-failed");
  assert.equal(failed.stages[0].days[0].matches[0].goalInfo, priorScore);
  assert.deepEqual(failed.stages[0].qualified, ["MEX", "CRC"]);

  const retry = load([groups, { ...groups, id: "next", drawn: false, groups: undefined,
    rules: { groupCount: 2, fixedEntrants: ["MEX", "CRC"], entrantsFrom: [{ stage: "groups", take: "runnersUp" }] } }]);
  const random = Math.random;
  try {
    // Let the final matchday finish, then inject a failure specifically into the new draw.
    for (const match of retry.stages[0].days[0].matches) {
      retry.teams.get(match.home)!.squad = undefined;
      retry.teams.get(match.away)!.squad = undefined;
    }
    rigDay(retry, 0, 2);
    Math.random = () => { throw new Error("Draw interrupted"); };
    playArenaMatchday(retry);
  } finally {
    Math.random = random;
  }
  assert.deepEqual(retry.progress, { kind: "preparation-failed", index: 1, error: "Draw interrupted" });
  retryArenaStage(retry);
  assert.deepEqual(retry.progress, { kind: "active", index: 1 });
  assert.equal(retry.stages[1].days[0].matches.length, 2);
  playArenaCompetition(retry);
  assert.deepEqual(retry.progress, { kind: "completed" });

  const senior = load([groups]).teams.get("USA")!;
  const imported = senior.squad!;
  assert.equal(imported, squads.squads.find(squad => squad.nationCode === "USA"));
  const importedOverall = senior.overall;
  assert.ok(Object.keys(FORMATIONS).some(formation => setArenaFormation(senior, formation)));
  assert.notEqual(senior.squad, imported);
  assert.equal(setArenaFormation(senior, null), true);
  assert.equal(senior.squad, imported);
  assert.equal(senior.overall, importedOverall);

  const youthFile = file([groups], true, true);
  // The opening window has not formed every youth squad yet. Supply file ratings for those teams.
  for (const team of youthFile.teams) team.overall ||= world.international.nations[team.code].overall;
  const youthCompetition = readArenaCompetition(youthFile);
  const youthRoster = squads.u20Squads?.find(squad => squad.nationCode === "USA");
  assert.ok(youthRoster && youthRoster.overall > 0);
  const youth = createArena(youthCompetition, squads);
  assert.equal(youth.teams.get("USA")?.squad, youthRoster);
  assert.equal(youth.teams.get("USA")?.overall, youthRoster.overall);
  const legacy = readArenaSquads({ seasonYear: squads.seasonYear, squads: squads.squads });
  const ratingOnly = createArena(youthCompetition, legacy);
  assert.equal(ratingOnly.teams.get("USA")?.squad, undefined);
  assert.equal(ratingOnly.teams.get("USA")?.overall, youthCompetition.teams.find(team => team.code === "USA")?.overall);
  playArenaCompetition(ratingOnly);
  assert.deepEqual(ratingOnly.progress, { kind: "completed" });
}

const worldCupStageIds: Record<WorldCupConfederation, string[]> = {
  UEFA: ["UEFAWCQM", "UEFAWCQP"], CONCACAF: ["CCWCQ1", "CCWCQ2", "CCWCQ3"], CONMEBOL: ["SAWCQ"],
  OFC: ["OFCWCQ1", "OFCWCQ2", "OFCWCQ3"], AFC: ["AFCWCQ1", "AFCWCQ2", "AFCWCQ3", "AFCWCQ4", "AFCWCQ5"],
  CAF: ["CAFWCQ1", "CAFWCQ", "CAFWCQP"], ICPO: ["ICPO"]
};

export function checkArenaExports(world: World, replay: boolean) {
  const state = world.international;
  const ranks = currentExportSeedRanks(state);
  const finals = (Object.keys(COMPETITIONS) as CompetitionKey[])
    .flatMap(key => COMPETITIONS[key].editions(state).map(edition => exportFinals(key, edition)));
  const exports: CompetitionExport[] = [
    ...finals,
    ...state.worldCup.editions.flatMap(edition => (Object.keys(worldCupStageIds) as WorldCupConfederation[])
      .map(region => exportWorldCupQualifiers(edition, region, worldCupStageIds[region].map(id => ({ id, label: id })), state))),
    ...state.euroQualifiers.editions.map(edition => exportEuroQualifiers(edition, state)),
    ...state.afcon.qualifyingEditions.map(edition => exportTwoRoundQualifiers("AFCONQ", edition, ranks)),
    ...state.afcCup.qualifyingEditions.map(edition => exportTwoRoundQualifiers("AFCCUPQ", edition, ranks)),
    ...state.ofcCup.qualifyingEditions.map(exportOfcQualifiers),
    ...state.goldCup.playoffEditions.map(exportGoldCupPlayoff),
    ...state.u20Qualifying.editions.map(exportYouthQualifiers),
    ...state.nationsLeague.editions.map(exportNationsLeague)
  ];
  const squads = replay ? readArenaSquads(JSON.parse(JSON.stringify(exportSeniorSquads(world)))) : undefined;
  for (const competition of exports.filter(item => item.stages[0]?.drawn)) {
    for (const stage of [undefined, ...competition.stages.filter(stage => stage.drawn)]) {
      const payload = competitionExportPayload(competition, state, stage);
      const description = `${competition.code}/${competition.editionId}/${stage?.id ?? "full competition"}`;
      try {
        const imported = readArenaCompetition(JSON.parse(JSON.stringify(payload)));
        if (!squads) continue;
        const arena = createArena(imported, squads);
        playArenaCompetition(arena);
        assert.equal(arena.progress.kind, "completed",
          arena.progress.kind === "preparation-failed" ? arena.progress.error : undefined);
        if (competition.code === "WCQCONCACAF" && !stage) {
          const second = arena.stages.find(item => item.definition.id === "CCWCQ2")!;
          assert.equal(second.days.length, 6);
          assert.equal(second.teams.length, 24);
          assert.equal(second.qualified.length, 12);
        }
      } catch (error) {
        throw new Error(`Arena export failed for ${description}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
  }
}
