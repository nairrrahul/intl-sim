import { createInternationalPlayoffPaths } from "../international/competitions/playoffPaths";
import { createBalancedGroups, createGroupFixtures } from "../international/competitions/worldcup/utils";
import { resolveGroupCandidates } from "../international/competitions/groupDraw";
import { isInternationalTeamCompetitivelyEligible } from "../international/competitions/eligibility";
import { isForbiddenUefaPairing } from "../international/competitions/uefaDrawRestrictions";
import { createMatch } from "../international/matchInfo";
import { pairKnockoutWinners, pairSeededOpponents, resolveGroupKnockoutPairings } from "../shared/knockout24";
import { getKnockoutLosers } from "../international/competitions/cupCommon";
import type { EntrantSelector } from "../save/competitionFile";
import { arenaTables, bestPlaced } from "./standings";
import type { Arena, ArenaDay, ArenaMatch, ArenaStage, StageDefinition } from "./types";

type Paths = NonNullable<StageDefinition["paths"]>;

function sameField(a: string[], b: string[]): boolean {
  const set = new Set(a);
  return set.size === b.length && b.every(code => set.has(code));
}

function getStage(arena: Arena, id: string | undefined): ArenaStage {
  const stage = arena.stages.find(item => item.definition.id === id && item.status === "completed");
  if (!stage) throw new Error(`The export is missing the completed stage ${String(id)}.`);
  return stage;
}

function selectEntrants(stage: ArenaStage, take: EntrantSelector): string[] {
  switch (take) {
    case "tieWinners":
    case "pathWinner": return stage.winners;
    case "topTwoPerGroup": return arenaTables(stage).flatMap(table => table.rows.slice(0, 2).map(row => row.code));
    case "bestRunnersUp": return stage.runnersUp.slice(0, stage.definition.rules.bestRunnersUp?.count ?? 4);
    case "runnersUp": return stage.runnersUp;
    case "uefaPlayoffTeams": return stage.playoffs;
  }
}

function playoffEntrants(arena: Arena, definition: StageDefinition, source: ArenaStage) {
  const rules = definition.rules;
  const euro = arena.competition.code === "EUROQ";
  const ranks = definition.seeding?.nationsLeagueRanks;
  const qualifiers = source.qualified.length ? source.qualified : source.winners;
  const entrants = euro ? [
    ...bestPlaced(source, 3).map(row => row.code),
    ...source.runnersUp.filter(code => !qualifiers.includes(code))
  ] : source.runnersUp;
  const excluded = new Set([...arena.competition.hosts, ...qualifiers, ...entrants]);
  const needed = (rules.entrants ?? 0) - entrants.length;
  const candidates = Object.keys(ranks ?? {}).sort((a, b) => ranks![a] - ranks![b]).filter(code =>
    arena.teams.has(code) && !excluded.has(code) && isInternationalTeamCompetitivelyEligible(code, arena.competition.seasonYear)
  );
  // Early award exports may have no saved aggregate ranking. Preserve the available seeds and fill
  // any remaining slots from the eligible field using the saved world ranks.
  const saved = (definition.seeding?.bottomSeeds ?? []).filter(code => arena.teams.has(code) && !excluded.has(code));
  const fallback = source.teams.filter(code => !excluded.has(code)).sort(bySeed(definition));
  const bottomSeeds = [...new Set([...candidates, ...saved, ...fallback])].slice(0, Math.max(0, needed));
  if (entrants.length + bottomSeeds.length !== rules.entrants) throw new Error(`${definition.label} could not fill its playoff field.`);
  return { teams: [...entrants, ...bottomSeeds], bottomSeeds };
}

export function afterPreviousStages(arena: Arena, definition: StageDefinition) {
  const rules = definition.rules;
  if (arena.competition.scope === "stage") return { teams: definition.teams, bottomSeeds: definition.seeding?.bottomSeeds ?? [] };
  const sources = rules.entrantsFrom;
  if (sources?.length) {
    const teams = sources.flatMap(source => typeof source === "string" ? getStage(arena, source).playoffs :
      selectEntrants(getStage(arena, source.stage), source.take));
    return { teams: [...(rules.fixedEntrants ?? []), ...teams], bottomSeeds: [] };
  }
  if (rules.from) {
    const source = getStage(arena, rules.from);
    if (rules.fillRemainingEntrants) return playoffEntrants(arena, definition, source);
    if (rules.take === "uefaPlayoffTeams") return { teams: source.playoffs, bottomSeeds: source.playoffs.slice(-4) };
    if (rules.take) return { teams: selectEntrants(source, rules.take), bottomSeeds: [] };
  }
  return { teams: definition.teams, bottomSeeds: definition.seeding?.bottomSeeds ?? [] };
}

function bySeed(definition: StageDefinition) {
  const ranks = definition.seeding?.ranks ?? {};
  return (a: string, b: string) => (ranks[a] ?? Number.MAX_SAFE_INTEGER) -
    (ranks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b);
}

function matchKind(arena: Arena, definition: StageDefinition): string {
  return definition.rules.matchKind ?? definition.rounds?.[0]?.fixtures[0]?.kind ??
    (arena.competition.teamCategory === "u20" ? "u20Qualifier" : "worldCupQualifier");
}

function drawArenaGroups(arena: Arena, stage: ArenaStage) {
  const { definition, teams } = stage;
  const { groupCandidates, teamsPerGroup, groupCount } = definition.rules;
  const homeAndAway = definition.format === "GROUPHA";
  if (groupCandidates) {
    return resolveGroupCandidates(groupCandidates, teams, teamsPerGroup ?? 0)
      .map(group => ({ ...group, matches: createGroupFixtures(group.teams, homeAndAway) }));
  }
  const { code } = arena.competition;
  const uefaGroup = code === "EURO" || code === "EUROQ" || code === "NLUEFA" || code === "WCQUEFA" ||
    (code === "U20WCQ" && definition.id === "UEFA");
  return createBalancedGroups(teams, groupCount ?? 0, definition.seeding?.ranks ?? {},
    0, homeAndAway, uefaGroup ? isForbiddenUefaPairing : undefined);
}

export function groupSchedule(arena: Arena, stage: ArenaStage): ArenaDay[] {
  const { definition, teams } = stage;
  const useDraw = definition.drawn && definition.groups?.length && sameField(definition.teams, teams);
  if (definition.format === "SWISS" && !useDraw) {
    throw new Error(`${definition.label} requires its original Swiss draw and teams.`);
  }
  const groups = useDraw && definition.groups
    ? definition.groups.map(group => ({
        name: group.name, teams: group.teams,
        matches: group.matchdays.map(day => day.map(match =>
          createMatch(match.home, match.away, match.kind, { windowInfo: match.window })))
      }))
    : drawArenaGroups(arena, stage)
      .map(group => ({
        ...group, matches: group.matches.map(day => day.map(match => ({ ...match, kind: matchKind(arena, definition) })))
      }));
  stage.groups = groups.map(group => ({ name: group.name, teams: group.teams }));
  return Array.from({ length: Math.max(0, ...groups.map(group => group.matches.length)) }, (_, index) => ({
    label: `Matchday ${index + 1}`,
    matches: groups.flatMap(group => (group.matches[index] ?? []).map((match, slot) => ({
      ...match, id: `${definition.id}/${group.name}/${index}/${slot}`, group: group.name
    })))
  })).filter(day => day.matches.length > 0);
}

export function seriesSchedule(arena: Arena, stage: ArenaStage): ArenaDay[] {
  const { definition, teams } = stage;
  const { pairings } = definition.rules;
  // Replaying the groups can change the pairings even with the same four teams.
  const byStanding = arena.competition.scope === "competition" &&
    (pairings === "outerByStanding" || pairings === "adjacentByStanding");
  const ranked = byStanding ? teams : [...teams].sort(bySeed(definition));
  const pair = pairings === "adjacentByStanding" ? pairKnockoutWinners : pairSeededOpponents;
  if (ranked.length % 2 || !ranked.length) throw new Error(`${definition.label} requires an even field for its two-legged ties.`);
  const ties = !byStanding && definition.drawn && definition.ties?.length && sameField(definition.teams, teams) ? definition.ties :
    pair(ranked).map(({ home, away }, index) => ({
      id: String(index + 1),
      legs: [[home, away], [away, home]].map(([home, away]) =>
        ({ home, away, kind: matchKind(arena, definition), window: null }))
    }));
  return ["First leg", "Second leg"].map((label, leg) => ({
    label,
    matches: ties.map(tie => ({
      id: `${definition.id}/${tie.id}/${leg}`, tie: tie.id,
      ...createMatch(tie.legs[leg].home, tie.legs[leg].away, tie.legs[leg].kind, { windowInfo: tie.legs[leg].window })
    }))
  }));
}

export function pathSchedule(stage: ArenaStage, bottomSeeds: string[]): Paths {
  const { definition, teams } = stage;
  const savedBottomSeeds = definition.seeding?.bottomSeeds ?? [];
  if (definition.drawn && definition.paths?.length && sameField(definition.teams, teams) && sameField(savedBottomSeeds, bottomSeeds)) {
    return definition.paths;
  }
  const draw = createInternationalPlayoffPaths(teams, definition.rules.pathCount ?? 1, definition.seeding?.ranks ?? {}, bottomSeeds);
  return draw.paths.map((path, index) => ({
    name: String.fromCharCode(65 + index), teams: path.teams,
    rounds: path.bracket.rounds.map((round, index) => round.map(match => ({
      id: match.id, sources: match.sources,
      ...(index === 0 ? { home: match.player1?.team ?? null, away: match.player2?.team ?? null } : {})
    })))
  }));
}

export const pathMatchId = (stage: ArenaStage, path: string, match: string) => `${stage.definition.id}/${path}/${match}`;

export function nextPathDay(arena: Arena, stage: ArenaStage): ArenaDay | undefined {
  const paths = stage.paths ?? [];
  for (let index = stage.pathRound; index < Math.max(...paths.map(path => path.rounds.length)); index++) {
    stage.pathRound = index + 1;
    const matches: ArenaMatch[] = [];
    for (const path of paths) for (const match of path.rounds[index] ?? []) {
      const id = pathMatchId(stage, path.name, match.id);
      const [home, away] = index === 0 ? [match.home, match.away] :
        match.sources.map(source => stage.pathWinners.get(pathMatchId(stage, path.name, source)));
      if (home && away) matches.push({
        ...createMatch(home, away, matchKind(arena, stage.definition)), id, path: path.name, decider: true
      });
      else if (home || away) stage.pathWinners.set(id, (home ?? away)!);
    }
    if (matches.length) return { label: `Round ${index + 1}`, matches };
  }
  return undefined;
}

export function pathWinners(stage: ArenaStage): string[] {
  return (stage.paths ?? []).flatMap(path => {
    const final = path.rounds.at(-1)?.[0];
    const winner = final && stage.pathWinners.get(pathMatchId(stage, path.name, final.id));
    return winner ? [winner] : [];
  });
}

export function firstKnockoutDay(arena: Arena, stage: ArenaStage): ArenaDay {
  const { definition, teams } = stage;
  const rules = definition.rules;
  const first = definition.rounds?.[0];
  let pairs: string[][] | undefined;
  if (arena.competition.scope === "competition" && rules.firstRoundPairings) {
    const source = getStage(arena, rules.from);
    const groups = arenaTables(source).map(group => group.rows.map((row, index) => ({
      code: row.code, group: group.name, position: index + 1
    })));
    const assignments = rules.thirdPlaceAssignments;
    let assignment: string | undefined;
    if (assignments) {
      const count = source.definition.rules.advance?.bestThirds ??
        (arena.competition.code === "WC" ? 8 : 4);
      const key = bestPlaced(source, 3, rules.thirdPlaceTieBreakers).slice(0, count).map(row => row.group).sort().join("");
      assignment = assignments[key];
      if (!assignment) throw new Error("The knockout export is missing its third-place assignment.");
    }
    pairs = resolveGroupKnockoutPairings(groups, rules.firstRoundPairings, assignment).map(pair => [pair.home, pair.away]);
  } else if (arena.competition.scope === "competition" && rules.firstRoundSeeding) {
    const ranked = [...teams].sort((a, b) =>
      (arena.teams.get(b)?.overall ?? 0) - (arena.teams.get(a)?.overall ?? 0) || a.localeCompare(b));
    pairs = rules.firstRoundSeeding.pairs.map(([a, b]) => [ranked[a - 1], ranked[b - 1]]);
  } else if (definition.drawn && first) {
    pairs = first.fixtures.map(match => [match.home, match.away]);
  }
  if (!pairs?.length || pairs.some(pair => pair.length !== 2 || pair.some(code => !arena.teams.has(code)))) {
    throw new Error(`${definition.label} is missing its knockout matchup rules.`);
  }
  const field = pairs.flat();
  if (new Set(field).size !== field.length || !Number.isInteger(Math.log2(pairs.length))) {
    throw new Error(`${definition.label} needs a complete knockout draw with distinct teams.`);
  }
  stage.teams = field;
  return knockoutDay(arena, stage, 0, pairs);
}

function knockoutDay(arena: Arena, stage: ArenaStage, round: number, pairs: string[][], thirdPlace = false): ArenaDay {
  const mainMatches = pairs.length - Number(thirdPlace);
  const defaultLabel = mainMatches === 1 ? "Final" : mainMatches === 2 ? "Semi-finals" :
    mainMatches === 4 ? "Quarter-finals" : `Round of ${mainMatches * 2}`;
  return {
    label: stage.definition.rounds?.[round]?.label ?? defaultLabel,
    matches: pairs.map(([home, away], index) => ({
      ...createMatch(home, away, matchKind(arena, stage.definition), {
        windowInfo: stage.definition.rounds?.[round]?.fixtures[index]?.window
      }),
      id: `${stage.definition.id}/${round}/${index}`, decider: true, thirdPlace: thirdPlace && index === pairs.length - 1
    }))
  };
}

export function nextKnockoutDay(arena: Arena, stage: ArenaStage, day: ArenaDay): ArenaDay | undefined {
  const winners = day.matches.map(match => match.winner!);
  if (winners.length === 1 || day.matches.some(match => match.thirdPlace)) return undefined;
  const pairs = pairKnockoutWinners(winners).map(pair => [pair.home, pair.away]);
  const thirdPlace = winners.length === 2 && stage.definition.rules.thirdPlaceMatch === true;
  if (thirdPlace) pairs.push(getKnockoutLosers(day.matches.map(({ home, away, winner }) => ({ home, away, winner: winner ?? null }))));
  return knockoutDay(arena, stage, stage.day, pairs, thirdPlace);
}
