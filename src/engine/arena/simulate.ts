import { parseKOMatchWinner } from "../match/matchEngine";
import { generateMatchDetails } from "../international/matchEvents";
import { createGoalInfo } from "../international/matchInfo";
import { resolveTwoLeggedTie, simulateFixtureScore } from "../international/matchResolution";
import type { ArenaCompetition, ArenaSquads } from "./imports";
import type { Arena, ArenaMatch, ArenaStage, ArenaTeam } from "./types";
import {
  afterPreviousStages, firstKnockoutDay, groupSchedule, nextKnockoutDay, nextPathDay, pathSchedule, pathWinners, seriesSchedule
} from "./draw";
import { bestPlaced, finishGroupStage } from "./standings";
import { getArenaMatchSquad } from "./squads";

function participatingCodes(competition: ArenaCompetition) {
  return new Set(competition.stages.flatMap(stage => [
    ...stage.teams,
    ...(stage.groups ?? []).flatMap(group => group.teams),
    ...(stage.ties ?? []).flatMap(tie => tie.teams),
    ...(stage.paths ?? []).flatMap(path => path.teams),
    ...(stage.rounds ?? []).flatMap(round => round.fixtures.flatMap(match => [match.home, match.away]))
  ]));
}

export function createArena(competition: ArenaCompetition, squads: ArenaSquads): Arena {
  const senior = new Map(squads.squads.map(squad => [squad.nationCode, squad]));
  const youth = new Map(squads.u20Squads?.map(squad => [squad.nationCode, squad]));
  const participants = participatingCodes(competition);
  const teams = new Map<string, ArenaTeam>();
  const missing: string[] = [];
  for (const team of competition.teams) {
    const roster = competition.teamCategory === "u20" ? youth.get(team.code) : senior.get(team.code);
    const overall = roster?.overall || team.overall || 0;
    if (participants.has(team.code) && (!overall || !senior.has(team.code))) missing.push(team.name);
    teams.set(team.code, { ...team, overall, squad: roster });
    participants.delete(team.code);
  }
  missing.push(...participants);
  if (missing.length) {
    throw new Error(`The files are missing squads or ratings for ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ` and ${missing.length - 8} more` : ""}.`);
  }
  const arena: Arena = {
    competition, teams, active: 0,
    stages: competition.stages.map(definition => ({
      definition, days: [], groups: [], teams: [...definition.teams], day: 0, finished: false,
      winners: [], runnersUp: [], qualified: [], playoffs: [], promoted: [], relegated: [],
      pathRound: 0, pathWinners: new Map()
    }))
  };
  prepareStage(arena, arena.stages[0]);
  return arena;
}

function prepareStage(arena: Arena, stage: ArenaStage): void {
  const { teams, bottomSeeds } = afterPreviousStages(arena, stage.definition);
  stage.teams = teams;
  if (stage.definition.format === "GROUP" || stage.definition.format === "GROUPHA") {
    stage.days = groupSchedule(arena, stage);
  } else if (stage.definition.format === "HA") {
    stage.days = seriesSchedule(arena, stage);
  } else if (stage.definition.paths !== undefined) {
    stage.paths = pathSchedule(stage, bottomSeeds);
    stage.pathBottomSeeds = bottomSeeds;
    const first = nextPathDay(arena, stage);
    if (first) stage.days.push(first);
  } else {
    stage.days.push(firstKnockoutDay(arena, stage));
  }
  if (!stage.days.some(day => day.matches.length)) throw new Error(`${stage.definition.label} has no playable fixtures.`);
}

function playMatch(arena: Arena, stage: ArenaStage, match: ArenaMatch) {
  const home = arena.teams.get(match.home);
  const away = arena.teams.get(match.away);
  if (!home?.overall || !away?.overall) throw new Error("A fixture is missing a team's rating.");
  const result = simulateFixtureScore(home, away, match.kind, Boolean(match.decider), match.rigged);
  const homeGoals = result.homeGoalInfo.homeGoals;
  const awayGoals = result.awayGoalInfo.awayGoals;
  const firstLeg = match.tie && stage.day === 1 ? stage.days[0].matches.find(first => first.tie === match.tie)?.goalInfo : undefined;
  if (firstLeg) {
    const tie = resolveTwoLeggedTie(away, home, firstLeg, { homeGoals, awayGoals });
    match.winner = tie.winner;
    match.homePenalties = tie.shootout?.awayGoalInfo.penalties ?? undefined;
    match.awayPenalties = tie.shootout?.homeGoalInfo.penalties ?? undefined;
  } else if (match.decider) {
    match.winner = parseKOMatchWinner(result).code;
    match.homePenalties = result.homeGoalInfo.penalties ?? undefined;
    match.awayPenalties = result.awayGoalInfo.penalties ?? undefined;
  }
  match.goalInfo = createGoalInfo(homeGoals, awayGoals);
  if (home.squad && away.squad) {
    const details = generateMatchDetails(homeGoals, awayGoals,
      getArenaMatchSquad(home.squad), getArenaMatchSquad(away.squad), Boolean(match.decider));
    match.goalInfo.goals = details.goals;
    match.goalInfo.substitutions = details.substitutions;
  }
  if (match.path && match.winner) stage.pathWinners.set(match.id, match.winner);
}

function finishStage(arena: Arena, stage: ArenaStage): void {
  const rules = stage.definition.rules ?? {};
  if (stage.groups.length) {
    finishGroupStage(stage);
    const advance = rules.advance as { perGroup?: number; bestThirds?: number } | undefined;
    if (advance && typeof advance.perGroup === "number") {
      stage.qualified = [
        ...Array.from({ length: advance.perGroup }, (_, index) => bestPlaced(stage, index + 1).map(row => row.code)).flat(),
        ...bestPlaced(stage, 3).slice(0, advance.bestThirds ?? 0).map(row => row.code)
      ];
    }
  } else {
    const last = stage.days.at(-1)!;
    stage.winners = stage.paths ? pathWinners(stage) : last.matches.filter(match => !match.thirdPlace).map(match => match.winner!);
    const final = !stage.paths && stage.definition.format !== "HA" ? last.matches[0] : undefined;
    const runnerUp = final ? final.winner === final.home ? final.away : final.home : undefined;
    const qualifiers = rules.qualifies as { autoQualified?: string[]; tieWinners?: boolean; direct?: number; intercontinental?: number } | undefined;
    if (rules.winnersToIntercontinental) stage.playoffs = stage.winners;
    if (qualifiers?.intercontinental) {
      const pathFinal = last.matches.find(match => match.winner === stage.winners[0]);
      const pathRunnerUp = pathFinal && (pathFinal.winner === pathFinal.home ? pathFinal.away : pathFinal.home);
      stage.playoffs = qualifiers.direct ? pathRunnerUp ? [pathRunnerUp] : [] : stage.winners;
      if (qualifiers.direct) stage.qualified = stage.winners;
    }
    if (qualifiers?.tieWinners || rules.tieWinnersQualify || rules.winnerQualifies || rules.winnerPerPath) {
      stage.qualified = [...(qualifiers?.autoQualified ?? rules.autoQualified as string[] ?? []), ...stage.winners];
    }
    if (runnerUp && rules.runnerUpTo) stage.playoffs = [runnerUp];
    if (!stage.qualified.length && arena.competition.scope === "stage" && !stage.playoffs.length &&
      (rules.winnerAdvancesTo || stage.definition.format === "PO")) stage.qualified = stage.winners;
  }
  stage.finished = true;
}

export function playArenaMatchday(arena: Arena): void {
  const stage = arena.stages[arena.active];
  if (!stage) return;
  const day = stage.days[stage.day];
  day.matches.forEach(match => playMatch(arena, stage, match));
  stage.day++;
  if (stage.day < stage.days.length) return;
  const next = stage.paths ? nextPathDay(arena, stage) : day.matches.every(match => match.decider) ?
    nextKnockoutDay(arena, stage, day) : undefined;
  if (next) {
    stage.days.push(next);
    return;
  }
  finishStage(arena, stage);
  arena.active++;
  const upcoming = arena.stages[arena.active];
  if (upcoming) prepareStage(arena, upcoming);
}

export function playArenaCompetition(arena: Arena): void {
  while (arena.active < arena.stages.length) playArenaMatchday(arena);
}

