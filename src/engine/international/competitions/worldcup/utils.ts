import { shuffledCopy } from "../../../shared/random";
import { pairSeededOpponents } from "../../../shared/knockout24";
import { createInternationalPlayoffPaths } from "../playoffPaths";
import { getConfederation } from "../../../nations/nations";
import { getWorldCupAllocation } from "./allocations";
import type { InternationalCompetitionGroup } from "../cupCommon";
import { assignGroupDraw } from "../groupDraw";
import type { GroupPairRestriction } from "../groupDraw";
import {
  createMatch, getPlayoff, playoffCompetition, qualifyingCompetition, setCompetitionInformation,
  setWindow, windowOptions
} from "../../matchInfo";
import type { CompetitionOptions, InternationalMatch, InternationalRound } from "../../types";
import { isWorldCupPhaseName, isWorldCupPlayoffOnlyStage } from "./phases";
import type { WorldCupPhaseName } from "./phases";
import type { WorldCupEdition, WorldCupPath, WorldCupPhase, WorldCupTie } from "./types";

export function createWorldCupPhase(
  draw: { groups: InternationalCompetitionGroup[] } | { ties: WorldCupTie[] } | { paths: WorldCupPath[] } | { bye: true },
  seedRanks?: Record<string, number>
): WorldCupPhase {
  const base = {
    seedRanks,
    groups: [] as [],
    roundsPlayed: 0,
    completed: false,
    qualifiers: [],
    playoffTeams: [],
    bottomSeeds: [],
    ties: [] as [],
    paths: [] as [],
    playoffRoundsPlayed: 0,
    playoffComplete: false
  };
  if ("groups" in draw) return { ...base, format: "groups", groups: draw.groups };
  if ("ties" in draw) return { ...base, format: "ties", ties: draw.ties };
  if ("paths" in draw) return { ...base, format: "paths", paths: draw.paths };
  return { ...base, format: "bye", completed: true };
}

export function findWorldCupTie(edition: WorldCupEdition, tieId: string): WorldCupTie | null {
  for (const region of Object.values(edition.regions).concat([edition.intercontinental])) {
    for (const phase of Object.values(region.phases)) {
      const tie = phase.ties.find(item => item.id === tieId);
      if (tie) return tie;
    }
  }
  return null;
}

export function createRoundRobinGroups(
  teams: string[],
  groupSize: number,
  groupCount: number,
  seedRanks: Record<string, number>,
  nameOffset = 0
): InternationalCompetitionGroup[] {
  if (teams.length !== groupCount * groupSize) {
    throw new Error(`World Cup qualifying draw needs ${groupCount * groupSize} teams; received ${teams.length}.`);
  }
  const ranked = [...teams].sort((a, b) =>
    (seedRanks[a] ?? Number.MAX_SAFE_INTEGER) - (seedRanks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b)
  );
  const pots = Array.from({ length: groupSize }, (_, index) =>
    ranked.slice(index * groupCount, (index + 1) * groupCount)
  );
  const groups = Array.from({ length: groupCount }, (_, index) => ({
    name: String.fromCharCode(65 + nameOffset + index),
    teams: [] as string[],
    matches: [] as InternationalMatch[][]
  }));
  for (const pot of pots) {
    shuffledCopy(pot).forEach((team, index) => groups[index].teams.push(team));
  }
  return groups.map(group => ({ ...group, matches: createGroupFixtures(group.teams) }));
}

export function createBalancedGroups(
  teams: string[],
  groupCount: number,
  seedRanks: Record<string, number>,
  nameOffset = 0,
  homeAndAway = true,
  restricted?: GroupPairRestriction
): InternationalCompetitionGroup[] {
  if (groupCount < 1 || teams.length < groupCount) {
    throw new Error(`World Cup qualifying cannot distribute ${teams.length} teams into ${groupCount} groups.`);
  }
  const ranked = [...teams].sort((a, b) =>
    (seedRanks[a] ?? Number.MAX_SAFE_INTEGER) - (seedRanks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b)
  );
  const sizes = Array.from({ length: groupCount }, (_, index) =>
    Math.floor(teams.length / groupCount) + (index < teams.length % groupCount ? 1 : 0)
  );
  const pots = Array.from({ length: Math.max(...sizes) }, (_, potIndex) =>
    sizes.flatMap((size, groupIndex) => size > potIndex ? [groupIndex] : [])
  );
  const groups = Array.from({ length: groupCount }, (_, index) => ({
    name: String.fromCharCode(65 + nameOffset + index),
    teams: [] as string[],
    matches: [] as InternationalMatch[][]
  }));
  let teamIndex = 0;
  const draw = pots.map(slots => {
    const drawn = shuffledCopy(ranked.slice(teamIndex, teamIndex + slots.length));
    teamIndex += slots.length;
    return { teams: drawn, slots };
  });
  assignGroupDraw(groups.map(group => group.teams), draw, restricted);
  return groups.map(group => ({ ...group, matches: createGroupFixtures(group.teams, homeAndAway) }));
}

/** World Cup edition IDs are `WCQ-<tournament year>`. */
export function worldCupTournamentYear(editionId: string): number {
  return Number(editionId.split("-").at(-1));
}

/**
 * The competition record of a World Cup qualifying or play-off match. Play-off-only phases (and path matches)
 * are playoff matches; everything else is ordinary qualifying.
 */
export function worldCupQualifyingCompetition(
  editionId: string,
  stage: WorldCupPhaseName,
  details: { group?: string; round?: number; matchIndex?: number; tieId?: string; leg?: 1 | 2 }
): CompetitionOptions {
  const tournamentYear = worldCupTournamentYear(editionId);
  if (isWorldCupPlayoffOnlyStage(stage)) {
    return playoffCompetition("worldCup", tournamentYear, {
      playoffId: editionId, stage, tieId: details.tieId, leg: details.leg, matchIndex: details.matchIndex
    });
  }
  return qualifyingCompetition("worldCup", tournamentYear, { qualifierId: editionId, stage, ...details });
}

export function createGroupFixtures(
  teams: string[],
  homeAndAway = true
): InternationalMatch[][] {
  const rotating: (string | null)[] = teams.length % 2 === 0 ? [...teams] : [...teams, null];
  const firstLegs: [string, string][][] = [];
  for (let round = 0; round < rotating.length - 1; round++) {
    const fixtures: [string, string][] = [];
    for (let i = 0; i < rotating.length / 2; i++) {
      const home = rotating[i];
      const away = rotating[rotating.length - 1 - i];
      if (home && away) fixtures.push(round % 2 === 0 ? [home, away] : [away, home]);
    }
    firstLegs.push(fixtures);
    rotating.splice(1, 0, rotating.pop()!);
  }
  const rounds = homeAndAway
    ? [...firstLegs, ...firstLegs.map(round => round.map(([home, away]) => [away, home] as [string, string]))]
    : firstLegs;
  return rounds
    .map(fixtures => fixtures.map(([home, away]) => createMatch(home, away, "worldCupQualifier")));
}

export function createWorldCupGroupRounds(
  phase: WorldCupPhase,
  editionId: string,
  stage: WorldCupPhaseName,
  year: number,
  windowId: string,
  roundsPerWindow: number,
  totalRounds?: number,
  scheduledStartRound = phase.roundsPlayed
): InternationalRound[] {
  const roundCount = totalRounds ?? Math.max(...phase.groups.map(group => group.matches.length));
  if (phase.roundsPlayed !== scheduledStartRound) {
    throw new Error(
      `${stage} expected matchday ${scheduledStartRound + 1}, but ${phase.roundsPlayed} matchdays have been played.`
    );
  }
  const count = Math.min(roundsPerWindow, roundCount - scheduledStartRound);
  if (count < 1) return [];
  return Array.from({ length: count }, (_, offset) => {
    const roundIndex = scheduledStartRound + offset;
    const matches = phase.groups.flatMap(group => group.matches[roundIndex] ?? []);
    matches.forEach((match, matchIndex) => {
      match.kind = "worldCupQualifier";
      setWindow(match, year, windowId);
      setCompetitionInformation(match, worldCupQualifyingCompetition(editionId, stage, {
        round: roundIndex + 1,
        group: phase.groups.find(group => group.matches[roundIndex]?.includes(match))?.name,
        matchIndex
      }));
    });
    return {
      kind: "worldCupQualifier",
      label: `${stage} · Matchday ${roundIndex + 1}`,
      leftOut: null,
      worldCupEditionId: editionId,
      worldCupStage: stage,
      worldCupPhase: stage,
      worldCupRound: roundIndex + 1,
      matches
    };
  });
}

export function getStandings(group: InternationalCompetitionGroup, ranks: Record<string, number>) {
  const table = new Map(group.teams.map(code => [code, {
    code, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0
  }]));
  for (const match of group.matches.flat()) {
    if (match.goalInfo === null) continue;
    const { homeGoals, awayGoals } = match.goalInfo;
    const home = table.get(match.home);
    const away = table.get(match.away);
    if (!home || !away) throw new Error(`Invalid World Cup qualifying fixture in Group ${group.name}.`);
    home.played++;
    away.played++;
    home.goalsFor += homeGoals;
    home.goalsAgainst += awayGoals;
    away.goalsFor += awayGoals;
    away.goalsAgainst += homeGoals;
    if (homeGoals > awayGoals) {
      home.won++; away.lost++; home.points += 3;
    } else if (homeGoals < awayGoals) {
      away.won++; home.lost++; away.points += 3;
    } else {
      home.drawn++; away.drawn++; home.points++; away.points++;
    }
  }
  return [...table.values()].map(row => ({ ...row, goalDifference: row.goalsFor - row.goalsAgainst }))
    .sort((a, b) => b.points - a.points || b.goalDifference - a.goalDifference ||
      b.goalsFor - a.goalsFor || (ranks[a.code] ?? Number.MAX_SAFE_INTEGER) -
      (ranks[b.code] ?? Number.MAX_SAFE_INTEGER));
}

/** Compare teams by group finish first, then by their record across groups. */
export function rankWorldCupGroups(groups: InternationalCompetitionGroup[], ranks: Record<string, number>) {
  return groups.flatMap(group => getStandings(group, ranks).map((row, index) => ({ ...row, index })))
    .sort((a, b) => a.index - b.index || b.points - a.points || b.goalDifference - a.goalDifference ||
      b.goalsFor - a.goalsFor || (ranks[a.code] ?? Number.MAX_SAFE_INTEGER) - (ranks[b.code] ?? Number.MAX_SAFE_INTEGER))
    .map(row => row.code);
}

/** Final-round places for legacy AFC and CONCACAF editions. */
export function getThirdRoundQualification(
  edition: WorldCupEdition, confederation: "AFC" | "CONCACAF", groups: InternationalCompetitionGroup[]
) {
  const ranked = rankWorldCupGroups(groups, edition.seedRanks);
  const hostCount = edition.hosts.filter(host => getConfederation(host) === confederation).length;
  const directCount = getWorldCupAllocation(confederation) - hostCount;
  return {
    direct: ranked.slice(0, directCount),
    intercontinental: ranked.slice(directCount, directCount + (hostCount > 0 ? 2 : 1))
  };
}

export function rankGroupPlaces(
  groups: InternationalCompetitionGroup[],
  position: number,
  ranks: Record<string, number>,
  discardLastPlaceResults = false
) {
  return groups.map(group => {
    let rows = getStandings(group, ranks);
    let row = rows[position - 1];
    if (!row) throw new Error(`Group ${group.name} has no position ${position}.`);
    if (discardLastPlaceResults && group.teams.length !== Math.min(...groups.map(item => item.teams.length))) {
      const bottom = rows[rows.length - 1].code;
      const discarded = group.matches.flat().filter(match => match.home === bottom || match.away === bottom);
      let points = 0, goalDifference = 0, goalsFor = 0;
      for (const match of group.matches.flat()) {
        if (match.goalInfo === null ||
          match.home === bottom || match.away === bottom) continue;
        const isHome = match.home === row.code;
        if (!isHome && match.away !== row.code) continue;
        const gf = isHome ? match.goalInfo.homeGoals : match.goalInfo.awayGoals;
        const ga = isHome ? match.goalInfo.awayGoals : match.goalInfo.homeGoals;
        goalsFor += gf;
        goalDifference += gf - ga;
        points += gf > ga ? 3 : gf === ga ? 1 : 0;
      }
      void discarded;
      row = { ...row, points, goalDifference, goalsFor };
    }
    return { ...row, group: group.name };
  });
}

export function makeTies(teams: string[], idPrefix: string, year: number, windowId: string,
  pairTeams = pairSeededOpponents): WorldCupTie[] {
  if (teams.length % 2 !== 0) throw new Error(`${idPrefix} needs an even number of teams to form ties.`);
  const [stage, tournamentYear] = idPrefix.split("-");
  if (!isWorldCupPhaseName(stage)) throw new Error(`Unknown World Cup phase in tie prefix "${idPrefix}".`);
  return pairTeams(teams).map(({ home: team1, away: team2 }, index) => {
    const tieId = `${idPrefix}-${index + 1}`;
    const leg = (home: string, away: string, legNumber: 1 | 2): InternationalMatch => createMatch(home, away, "worldCupQualifier", {
      windowInfo: windowOptions(year, windowId),
      competitionInformation: worldCupQualifyingCompetition(`WCQ-${tournamentYear}`, stage, { tieId, leg: legNumber })
    });
    return {
      id: tieId,
      team1, team2, winner: null,
      firstLeg: leg(team1, team2, 1),
      secondLeg: leg(team2, team1, 2)
    };
  });
}

export function getWorldCupTieRounds(
  phase: WorldCupPhase,
  editionId: string,
  phaseName: WorldCupPhaseName,
  year: number,
  windowId: string): InternationalRound[] {
  if (phase.ties.length === 0) return [];
  return ([1, 2] as const).map(leg => ({
    kind: "worldCupQualifier",
    label: `${phaseName} · ${leg === 1 ? "First" : "Second"} leg`,
    leftOut: null,
    worldCupEditionId: editionId,
    worldCupStage: phaseName,
    worldCupPhase: phaseName,
    worldCupRound: leg,
    matches: phase.ties.map(tie => {
      const match = leg === 1 ? tie.firstLeg : tie.secondLeg;
      match.kind = "worldCupQualifier";
      setWindow(match, year, windowId);
      setCompetitionInformation(match, worldCupQualifyingCompetition(editionId, phaseName, {
        tieId: tie.id, leg
      }));
      return match;
    })
  }));
}

function settleWorldCupByes(paths: WorldCupPath[], roundIndex: number): void {
  for (const path of paths) {
    for (const match of path.bracket.rounds[roundIndex] ?? []) {
      if (match.winner) continue;
      const home = match.player1?.team ?? null;
      const away = match.player2?.team ?? null;
      if (home && !away) match.winner = home;
      else if (away && !home) match.winner = away;
    }
  }
}

export function getWorldCupPathRound(
  phase: WorldCupPhase,
  editionId: string,
  phaseName: WorldCupPhaseName,
  year: number,
  windowId: string): InternationalRound | null {
  const roundIndex = phase.playoffRoundsPlayed;
  settleWorldCupByes(phase.paths, roundIndex);
  const matches = phase.paths.flatMap(path =>
    (path.bracket.rounds[roundIndex] ?? []).flatMap((bracketMatch, matchIndex) => {
      const home = bracketMatch.player1?.team;
      const away = bracketMatch.player2?.team;
      if (!home || !away) return [];
      return [createMatch(home, away, "worldCupQualifier", {
        windowInfo: windowOptions(year, windowId),
        competitionInformation: playoffCompetition("worldCup", worldCupTournamentYear(editionId), {
          playoffId: editionId, stage: phaseName, path: path.name, pathRound: roundIndex + 1, pathMatch: matchIndex
        })
      })];
    })
  );
  if (matches.length === 0) return null;
  return {
    kind: "worldCupQualifier",
    label: `${phaseName} · Round ${roundIndex + 1}`,
    leftOut: null,
    worldCupEditionId: editionId,
    worldCupStage: phaseName,
    worldCupPhase: phaseName,
    worldCupRound: roundIndex + 1,
    matches
  };
}

export function recordWorldCupPathRound(phase: WorldCupPhase, matches: InternationalMatch[]): boolean {
  const roundIndex = phase.playoffRoundsPlayed;
  for (const match of matches) {
    const playoff = getPlayoff(match, "worldCup");
    const path = phase.paths.find(item => item.name === playoff?.path);
    const index = playoff?.pathMatch;
    const bracketMatch = index === undefined ? undefined : path?.bracket.rounds[roundIndex]?.[index];
    if (!path || !bracketMatch || !playoff?.winner) throw new Error("World Cup playoff result does not match the drawn bracket.");
    if (match.goalInfo === null) {
      throw new Error("World Cup playoff result is missing its score.");
    }
    path.results[bracketMatch.id] = {
      homeGoals: match.goalInfo.homeGoals,
      awayGoals: match.goalInfo.awayGoals,
      ...(match.homePenalties ? { homePenalties: [...match.homePenalties] } : {}),
      ...(match.awayPenalties ? { awayPenalties: [...match.awayPenalties] } : {}),
      fixture: match
    };
    bracketMatch.winner = playoff.winner;
  }
  settleWorldCupByes(phase.paths, roundIndex);
  if (!phase.paths.every(path =>
    path.bracket.rounds[roundIndex] === undefined ||
    path.bracket.rounds[roundIndex].every(match => match.winner)
  )) return false;
  phase.playoffRoundsPlayed++;
  for (const path of phase.paths) {
    const previous = path.bracket.rounds[roundIndex];
    path.bracket.rounds[roundIndex + 1]?.forEach((match, index) => {
      const first = previous[index * 2]?.winner;
      const second = previous[index * 2 + 1]?.winner;
      if (!first || !second) throw new Error(`World Cup Path ${path.name} is missing a prior-round winner.`);
      match.player1 = { team: first };
      match.player2 = { team: second };
    });
  }
  if (phase.paths.every(path => phase.playoffRoundsPlayed >= path.bracket.rounds.length)) {
    phase.playoffComplete = true;
    phase.completed = true;
    phase.qualifiers = phase.paths.map(path => path.bracket.rounds.at(-1)?.[0]?.winner)
      .filter((team): team is string => Boolean(team));
    return true;
  }
  return false;
}

export function drawPaths(teams: string[], pathCount: number, ranks: Record<string, number>, bottomSeeds: string[] = []): WorldCupPath[] {
  const draw = createInternationalPlayoffPaths(teams, pathCount, ranks, bottomSeeds);
  return draw.paths.map((path, index) => ({
    ...path,
    name: String.fromCharCode(65 + index),
    results: {}
  }));
}

export function recordPathWinners(paths: WorldCupPath[], matches: InternationalMatch[], roundIndex: number): boolean {
  for (const match of matches) {
    const playoff = getPlayoff(match, "worldCup");
    const path = paths.find(item => item.name === playoff?.path);
    const index = playoff?.pathMatch;
    const bracketMatch = index === undefined ? undefined : path?.bracket.rounds[roundIndex]?.[index];
    if (!bracketMatch) throw new Error("World Cup playoff fixture does not map to a bracket match.");
    if (!playoff?.winner) throw new Error("World Cup playoff fixture has no recorded winner.");
    bracketMatch.winner = playoff.winner;
  }
  if (!paths.every(path => path.bracket.rounds[roundIndex]?.every(match => match.winner))) return false;
  return true;
}

export function advancePathRound(paths: WorldCupPath[], roundIndex: number): void {
  for (const path of paths) {
    const round = path.bracket.rounds[roundIndex];
    for (const match of round) {
      if (!match.winner) throw new Error(`World Cup path ${path.name} has an unresolved match.`);
    }
    const next = path.bracket.rounds[roundIndex + 1];
    if (!next) continue;
    next.forEach((match, index) => {
      const first = round[index * 2]?.winner;
      const second = round[index * 2 + 1]?.winner;
      if (!first || !second) throw new Error(`World Cup path ${path.name} has missing winners for the next round.`);
      match.player1 = { team: first };
      match.player2 = { team: second };
    });
  }
}
