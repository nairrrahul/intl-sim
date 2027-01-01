import { shuffledCopy } from "../../shared/random";
import { QUARTERFINAL_PAIRINGS, resolveGroupKnockoutPairings } from "../../shared/knockout24";
import hostGroupAllocationRaw from "../data/host_group_allocation.json";
import { createMatch, finalsCompetition, isPlayed, windowOptions } from "../matchInfo";
import type { CupRoundKind, InternationalMatch, InternationalRound, PredictedTier, StatLeaders } from "../types";
import type { KnockoutPair } from "../../shared/knockout24";
import type { KnockoutFixture, KnockoutRound } from "./competitionFixtures";
import { GROUP_ROUND_LABELS } from "./cupGroupRounds";
import { advanceKnockout, createKnockoutRound } from "./knockoutProgression";
import type { KnockoutFormat, KnockoutProgress } from "./knockoutProgression";

export { getKnockoutLosers, THIRD_PLACE_MATCH_ID } from "./competitionFixtures";
export type { KnockoutFixture as InternationalCompetitionKnockoutMatch, KnockoutRound as InternationalCompetitionKnockoutRound } from "./competitionFixtures";

export type InternationalCup = CupRoundKind;
const GROUP_PAIRINGS = [
  [[0, 1], [2, 3]],
  [[0, 2], [3, 1]],
  [[0, 3], [1, 2]]
];

const EDITION_PREFIXES: Record<InternationalCup, string> = {
  goldCup: "GC", copaAmerica: "COPA", confedCup: "CC", olympics: "OLY", u20WorldCup: "U20WC",
  afcon: "AFCON", afcCup: "AFC", ofcCup: "OFC", euro: "EURO"
};

export interface InternationalCompetitionGroup {
  name: string;
  teams: string[];
  matches: InternationalMatch[][];
}

export interface InternationalCompetitionEdition extends KnockoutProgress {
  id: string;
  year: number;
  suffix?: "1" | "2";
  windowId: string;
  hosts: string[];
  teams: string[];
  pots: string[][];
  seedRanks: Record<string, number>;
  groups: InternationalCompetitionGroup[];
  /** Set once the winner's players have been given the trophy. */
  trophyAwarded?: boolean;
  /** Frozen at completion: predicted and actual rankings, plus the top-10 stat leaders. */
  predictedRanking?: PredictedTier[];
  actualRanking?: PredictedTier[];
  statLeaders?: StatLeaders;
  youthRatingImpactApplied?: boolean;
  playoffTeams?: string[];
}

export function drawInternationalCupGroups(
  teams: string[],
  hosts: string[],
  worldRanks: Record<string, number>,
  groupNames: string[] = ["A", "B", "C", "D"]
): { pots: string[][]; groups: string[][] } {
  if (groupNames.length === 0 || teams.length % groupNames.length !== 0) {
    throw new Error("International cup teams must divide evenly among the groups.");
  }
  const teamsPerGroup = teams.length / groupNames.length;
  if (hosts.length > groupNames.length || new Set(hosts).size !== hosts.length ||
      hosts.some(host => !teams.includes(host))) {
    throw new Error("International cup hosts must be unique teams in the tournament field and fit in Pot 1.");
  }
  const hostSet = new Set(hosts);
  const ranked = [...teams].sort((a, b) =>
    (worldRanks[a] ?? Number.MAX_SAFE_INTEGER) - (worldRanks[b] ?? Number.MAX_SAFE_INTEGER) ||
    a.localeCompare(b)
  );
  const potOne = [
    ...ranked.filter(code => hostSet.has(code)),
    ...ranked.filter(code => !hostSet.has(code)).slice(0, groupNames.length - hosts.length)
  ];
  const remaining = ranked.filter(code => !potOne.includes(code));
  const pots = [
    potOne,
    ...Array.from({ length: teamsPerGroup - 1 }, (_, index) =>
      remaining.slice(index * groupNames.length, (index + 1) * groupNames.length))
  ];
  const groups = groupNames.map(() => [] as string[]);
  const hostGroupIndexes = assignHostsToGroups(groups, groupNames, hosts);
  const firstPotTeams = shuffledCopy(pots[0].filter(team => !hostSet.has(team)));
  const nonHostGroupIndexes = groups.map((_, index) => index).filter(index => !hostGroupIndexes.has(index));
  if (firstPotTeams.length !== nonHostGroupIndexes.length) {
    throw new Error("International cup Pot 1 does not match the available host-group slots.");
  }
  firstPotTeams.forEach((team, index) => groups[nonHostGroupIndexes[index]].push(team));
  for (const pot of pots.slice(1)) {
    shuffledCopy(pot).forEach((team, index) => groups[index].push(team));
  }
  return { pots, groups };
}

const hostGroupAllocations = hostGroupAllocationRaw as Record<string, Record<string, string[]>>;

export function assignHostsToGroups(
  groups: string[][],
  groupNames: string[],
  hosts: string[]
): Set<number> {
  if (hosts.length === 0) return new Set();
  const allocations = hostGroupAllocations[String(hosts.length)];
  if (!allocations) {
    throw new Error(`Host-group allocation is missing for ${hosts.length} hosts.`);
  }
  const configuredGroups = allocations[String(groupNames.length)] ?? allocations.Z;
  if (!configuredGroups || configuredGroups.length !== hosts.length ||
      new Set(configuredGroups).size !== hosts.length ||
      configuredGroups.some(name => !groupNames.includes(name))) {
    throw new Error(`Host-group allocation is invalid for ${hosts.length} hosts and ${groupNames.length} groups.`);
  }
  const hostGroupIndexes = new Set<number>();
  shuffledCopy(hosts).forEach((host, index) => {
    const groupIndex = groupNames.indexOf(configuredGroups[index]);
    if (groupIndex < 0 || !groups[groupIndex]) {
      throw new Error(`Could not assign host "${host}" to Group ${configuredGroups[index]}.`);
    }
    groups[groupIndex].push(host);
    hostGroupIndexes.add(groupIndex);
  });
  return hostGroupIndexes;
}

export function createInternationalCupGroupMatches(
  teams: string[],
  group: string,
  year: number,
  windowId: string,
  competition: InternationalCup = "goldCup",
  competitionEditionId?: string
): InternationalMatch[][] {
  const editionId = competitionEditionId ?? `${EDITION_PREFIXES[competition]}-${year}-${windowId}`;
  return GROUP_PAIRINGS.map((pairing, roundIndex) =>
    pairing.map(([homeIndex, awayIndex]) =>
      createMatch(teams[homeIndex], teams[awayIndex], `${competition}Group`, {
        windowInfo: windowOptions(year, windowId),
        competitionInformation: finalsCompetition(competition, year, {
          editionId, stage: "group", group, round: roundIndex + 1
        })
      })
    )
  );
}

export function getInternationalCupStandings(
  edition: Pick<InternationalCompetitionEdition, "seedRanks">,
  group: InternationalCompetitionGroup
) {
  return tallyGroupStandings(group).sort((a, b) =>
    b.points - a.points ||
    b.goalDifference - a.goalDifference ||
    b.goalsFor - a.goalsFor ||
    (edition.seedRanks[a.code] ?? Number.MAX_SAFE_INTEGER) -
      (edition.seedRanks[b.code] ?? Number.MAX_SAFE_INTEGER)
  );
}

export function getCupKnockoutPairings(edition: InternationalCompetitionEdition, pairings: readonly (readonly string[])[]) {
  const groups = edition.groups.map(group => getInternationalCupStandings(edition, group).map((row, index) => ({
    code: row.code, group: group.name, position: index + 1
  })));
  return resolveGroupKnockoutPairings(groups, pairings);
}

const standardGroupPoints = { win: 3, draw: 1, loss: 0 };

export function tallyGroupStandings(group: InternationalCompetitionGroup, points = standardGroupPoints) {
  const rows = new Map(group.teams.map(code => [code, {
    code, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0
  }]));
  for (const match of group.matches.flat()) {
    if (match.goalInfo === null) continue;
    const { homeGoals, awayGoals } = match.goalInfo;
    const home = rows.get(match.home);
    const away = rows.get(match.away);
    if (!home || !away) throw new Error(`Invalid fixture in international Group ${group.name}.`);
    home.played++;
    away.played++;
    home.goalsFor += homeGoals;
    home.goalsAgainst += awayGoals;
    away.goalsFor += awayGoals;
    away.goalsAgainst += homeGoals;
    if (homeGoals > awayGoals) {
      home.won++;
      away.lost++;
      home.points += points.win;
      away.points += points.loss;
    } else if (homeGoals < awayGoals) {
      away.won++;
      home.lost++;
      away.points += points.win;
      home.points += points.loss;
    } else {
      home.drawn++;
      away.drawn++;
      home.points += points.draw;
      away.points += points.draw;
    }
  }
  return [...rows.values()].map(row => ({
    ...row,
    goalDifference: row.goalsFor - row.goalsAgainst
  }));
}

function makeKnockoutMatch(
  edition: InternationalCompetitionEdition,
  id: string,
  home: string,
  away: string,
  competition: InternationalCup
): KnockoutFixture {
  const fixture = createMatch(home, away, `${competition}Knockout`, {
    windowInfo: windowOptions(edition.year, edition.windowId),
    competitionInformation: finalsCompetition(competition, edition.year, {
      editionId: edition.id, stage: "knockout", knockoutMatchId: id
    })
  });
  return { id, home, away, fixture, winner: null };
}

export function groupStageComplete(groups: InternationalCompetitionGroup[]): boolean {
  return groups.every(group => group.matches.every(day => day.every(isPlayed)));
}

function cupKnockoutRound(
  edition: InternationalCompetitionEdition, competition: InternationalCup, label: string, round: KnockoutRound
): InternationalRound {
  return {
    kind: competition, editionId: edition.id, stage: "knockout",
    label: `${label} · ${round.label}`, leftOut: null, matches: round.matches.map(match => match.fixture)
  };
}

export function startCupKnockout(
  edition: InternationalCompetitionEdition,
  competition: InternationalCup,
  name: string,
  opening: KnockoutRound["label"],
  format: KnockoutFormat,
  pairings: () => KnockoutPair[]
): InternationalRound | null {
  if (edition.completed || edition.knockout?.length || !groupStageComplete(edition.groups)) return null;
  const round = createKnockoutRound(opening, pairings(),
    (id, home, away) => makeKnockoutMatch(edition, id, home, away, competition), format.idSeparator);
  edition.knockout = [round];
  return cupKnockoutRound(edition, competition, name, round);
}

export function advanceCupKnockout(
  edition: InternationalCompetitionEdition, roundIndex: number, competition: InternationalCup, name: string, format: KnockoutFormat
): InternationalRound | null {
  const next = advanceKnockout(edition, roundIndex, format,
    (id, home, away) => makeKnockoutMatch(edition, id, home, away, competition));
  return next && cupKnockoutRound(edition, competition, name, next);
}

export function advanceInternationalCupRound(
  edition: InternationalCompetitionEdition,
  roundIndex: number,
  competition: "goldCup" | "copaAmerica" | "olympics" = "goldCup"
): InternationalRound | null {
  const name = GROUP_ROUND_LABELS[competition];
  const format: KnockoutFormat = {
    idSeparator: "", thirdPlace: competition === "copaAmerica" ? "null" : "match", semifinalists: "losers-at-final-draw"
  };
  if (roundIndex === -1) {
    return startCupKnockout(edition, competition, name, "Quarter-Finals", format,
      () => getCupKnockoutPairings(edition, QUARTERFINAL_PAIRINGS));
  }
  return advanceCupKnockout(edition, roundIndex, competition, name, format);
}

export function setInternationalCupKnockoutWinner(
  edition: InternationalCompetitionEdition,
  matchId: string,
  winner: string
): void {
  const match = edition.knockout?.flatMap(round => round.matches).find(item => item.id === matchId);
  if (!match) throw new Error(`Unknown cup knockout match "${matchId}".`);
  match.winner = winner;
}
