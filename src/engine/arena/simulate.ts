import type { SquadFile } from "../save/squadFile";
import { systemRandom, withRandomSource } from "../shared/random";
import type { Arena, ArenaCompetition, ArenaMatch, ArenaStage, ArenaTeam, StageDefinition } from "./types";
import {
  afterPreviousStages, firstKnockoutDay, groupSchedule, nextKnockoutDay, nextPathDay, pathSchedule, pathWinners, seriesSchedule
} from "./draw";
import { bestPlaced, finishGroupStage } from "./standings";
import { playSquadMatch } from "./matches";

function waitingStage(definition: StageDefinition): ArenaStage {
  return {
    definition, days: [], groups: [], teams: [...definition.teams], day: 0, status: "waiting",
    winners: [], runnersUp: [], qualified: [], playoffs: [], promoted: [], relegated: [],
    pathRound: 0, pathWinners: new Map()
  };
}

export function createArena(competition: ArenaCompetition, squads: SquadFile): Arena {
  const senior = new Map(squads.squads.map(squad => [squad.nationCode, squad]));
  const rosters = competition.teamCategory === "olympics"
    ? (squads.seasonYear === competition.seasonYear ? squads.olympicSquads : undefined)
    : squads.u20Squads;
  const youth = new Map(rosters?.map(squad => [squad.nationCode, squad]));
  const participants = new Set(competition.stages.flatMap(stage => competition.scope === "stage" ? stage.teams :
    [...stage.teams, ...(stage.rules.fixedEntrants ?? [])]));
  const teams = new Map<string, ArenaTeam>();
  const playableTeams = new Set<string>();
  for (const team of competition.teams) {
    const roster = competition.teamCategory === "senior" ? senior.get(team.code) : youth.get(team.code);
    const overall = roster?.overall || team.overall || 0;
    if (overall && senior.has(team.code)) playableTeams.add(team.code);
    teams.set(team.code, { ...team, overall, squad: roster });
  }
  const arena: Arena = {
    competition, teams, playableTeams, stages: competition.stages.map(waitingStage), progress: { kind: "completed" }
  };
  checkPlayableTeams(arena, participants);
  withRandomSource(systemRandom, () => activateStage(arena, 0));
  return arena;
}

function checkPlayableTeams(arena: Arena, codes: Iterable<string>): void {
  const missing = [...codes].filter(code => !arena.playableTeams.has(code)).map(code => arena.teams.get(code)?.name ?? code);
  if (missing.length) {
    throw new Error(`The files are missing squads or ratings for ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ` and ${missing.length - 8} more` : ""}.`);
  }
}

function activateStage(arena: Arena, index: number): void {
  const stage = waitingStage(arena.stages[index].definition);
  const { teams, bottomSeeds } = afterPreviousStages(arena, stage.definition);
  stage.teams = teams;
  if (new Set(teams).size !== teams.length) throw new Error(`${stage.definition.label} selected a team more than once.`);
  switch (stage.definition.kind) {
    case "group": stage.days = groupSchedule(arena, stage); break;
    case "series": stage.days = seriesSchedule(arena, stage); break;
    case "path": {
      stage.paths = pathSchedule(stage, bottomSeeds);
      stage.pathBottomSeeds = bottomSeeds;
      const first = nextPathDay(arena, stage);
      if (first) stage.days.push(first);
      break;
    }
    case "knockout": stage.days.push(firstKnockoutDay(arena, stage)); break;
  }
  if (!stage.days[0]?.matches.length) throw new Error(`${stage.definition.label} has no playable fixtures.`);
  checkPlayableTeams(arena, stage.teams);
  stage.status = "active";
  arena.stages[index] = stage;
  arena.progress = { kind: "active", index };
}

function prepareNextStage(arena: Arena, index: number): void {
  if (index === arena.stages.length) {
    arena.progress = { kind: "completed" };
    return;
  }
  try {
    withRandomSource(systemRandom, () => activateStage(arena, index));
  } catch (error) {
    arena.progress = {
      kind: "preparation-failed", index,
      error: error instanceof Error ? error.message : "Unable to prepare this stage."
    };
  }
}

export function retryArenaStage(arena: Arena): void {
  if (arena.progress.kind === "preparation-failed") prepareNextStage(arena, arena.progress.index);
}

function playMatch(arena: Arena, stage: ArenaStage, fixture: ArenaMatch): ArenaMatch {
  const match = { ...fixture };
  const firstLeg = match.tie && stage.day === 1 ? stage.days[0].matches.find(first => first.tie === match.tie)?.goalInfo : undefined;
  match.winner = playSquadMatch(match, arena.teams.get(match.home), arena.teams.get(match.away), match.decider, firstLeg,
    arena, stage.definition.kind === "knockout" && stage.days[stage.day].matches.length === 4);
  return match;
}

function finishStage(arena: Arena, stage: ArenaStage): void {
  const rules = stage.definition.rules;
  if (stage.definition.kind === "group") {
    finishGroupStage(stage, arena.competition.hosts);
    const advance = rules.advance;
    if (advance) {
      const places = Math.min(advance.perGroup, Math.max(...stage.groups.map(group => group.teams.length)));
      stage.qualified = [
        ...Array.from({ length: places }, (_, index) => bestPlaced(stage, index + 1).map(row => row.code)).flat(),
        ...bestPlaced(stage, 3).slice(0, advance.bestThirds ?? 0).map(row => row.code)
      ];
    }
  } else {
    const last = stage.days.at(-1)!;
    stage.winners = stage.paths ? pathWinners(stage) : last.matches.filter(match => !match.thirdPlace).map(match => match.winner!);
    const final = stage.definition.kind === "knockout" ? last.matches[0] : undefined;
    const runnerUp = final ? final.winner === final.home ? final.away : final.home : undefined;
    const qualifiers = rules.qualifies;
    if (rules.winnersToIntercontinental) stage.playoffs = stage.winners;
    if (stage.definition.kind === "series" && rules.pairings === "adjacentByStanding" && qualifiers?.direct === 1) {
      const first = last.matches[0];
      const loser = first.winner === first.home ? first.away : first.home;
      stage.qualified = [stage.winners[0]];
      stage.playoffs = [loser, stage.winners[1]];
    } else if (qualifiers?.intercontinental) {
      const pathFinal = last.matches.find(match => match.winner === stage.winners[0]);
      const pathRunnerUp = pathFinal && (pathFinal.winner === pathFinal.home ? pathFinal.away : pathFinal.home);
      stage.playoffs = qualifiers.direct ? pathRunnerUp ? [pathRunnerUp] : [] : stage.winners;
      if (qualifiers.direct) stage.qualified = stage.winners;
    }
    if (qualifiers?.tieWinners || rules.tieWinnersQualify || rules.winnerQualifies || rules.winnerPerPath) {
      stage.qualified = [...(qualifiers?.autoQualified ?? rules.autoQualified ?? []), ...stage.winners];
    }
    if (runnerUp && rules.runnerUpTo) stage.playoffs = [runnerUp];
    if (!stage.qualified.length && arena.competition.scope === "stage" && !stage.playoffs.length &&
      (rules.winnerAdvancesTo || stage.definition.format === "PO")) stage.qualified = stage.winners;
  }
  stage.status = "completed";
}

export function playArenaMatchday(arena: Arena): void {
  if (arena.progress.kind !== "active") return;
  const { index } = arena.progress;
  const stage = arena.stages[index];
  const day = stage.days[stage.day];
  const played = day.matches.map(fixture => playMatch(arena, stage, fixture));
  played.forEach((match, index) => {
    Object.assign(day.matches[index], match);
    if (match.path && match.winner) stage.pathWinners.set(match.id, match.winner);
  });
  stage.day++;
  if (stage.day < stage.days.length) return;
  const next = stage.definition.kind === "path" ? nextPathDay(arena, stage) : stage.definition.kind === "knockout" ?
    nextKnockoutDay(arena, stage, day) : undefined;
  if (next) {
    stage.days.push(next);
    return;
  }
  finishStage(arena, stage);
  prepareNextStage(arena, index + 1);
}

export function playArenaCompetition(arena: Arena): void {
  while (arena.progress.kind === "active") playArenaMatchday(arena);
}

