import { advanceTwentyFourTeamKnockout, startTwentyFourTeamRoundOf16 } from "./twentyFourTeamKnockout";
import { shuffledCopy } from "../../shared/random";
import { assignHostsToGroups, createInternationalCupGroupMatches } from "./cupCommon";
import type { InternationalCompetitionEdition } from "./cupCommon";
import type { EuroQualifyingEdition } from "./euroQualifiers";
import type { InternationalRound } from "../types";
import { assignGroupDraw } from "./groupDraw";
import { isForbiddenUefaPairing } from "./uefaDrawRestrictions";

const groupNames = [..."ABCDEF"];

export interface EuroState {
  editions: InternationalCompetitionEdition[];
}

export function createEuroState(): EuroState {
  return { editions: [] };
}

export function getEuroTournament(state: EuroState, year: number): InternationalCompetitionEdition | null {
  return state.editions.find(edition => edition.year === year) ?? null;
}

function drawEuroGroups(
  teams: string[],
  hosts: string[],
  playoffTeams: string[],
  worldRanks: Record<string, number>
): { pots: string[][]; groups: string[][] } {
  if (teams.length !== 24 || hosts.length > 3 || playoffTeams.length !== 3) {
    throw new Error(`EURO draw needs 24 teams, up to three hosts, and three playoff qualifiers.`);
  }
  const rank = (a: string, b: string) =>
    (worldRanks[a] ?? Number.MAX_SAFE_INTEGER) - (worldRanks[b] ?? Number.MAX_SAFE_INTEGER) ||
    a.localeCompare(b);
  const hostSet = new Set(hosts);
  const playoffSet = new Set(playoffTeams);
  const potOne = [...hosts, ...teams.filter(team => !hostSet.has(team) && !playoffSet.has(team)).sort(rank)
    .slice(0, 6 - hosts.length)];
  const remaining = teams.filter(team => !potOne.includes(team) && !playoffSet.has(team)).sort(rank);
  const pots = [
    potOne,
    remaining.slice(0, 6),
    remaining.slice(6, 12),
    [...remaining.slice(12), ...playoffTeams]
  ];
  if (pots.some(pot => pot.length !== 6) || pots.flat().length !== 24) {
    throw new Error("EURO draw must produce four pots of six teams.");
  }
  const groups = groupNames.map(() => [] as string[]);
  const hostGroupIndexes = assignHostsToGroups(groups, groupNames, hosts);
  const nonHostGroupIndexes = groups.map((_, index) => index).filter(index => !hostGroupIndexes.has(index));
  assignGroupDraw(groups, [
    { teams: shuffledCopy(potOne.filter(team => !hostSet.has(team))), slots: nonHostGroupIndexes },
    ...pots.slice(1).map(pot => ({ teams: shuffledCopy(pot), slots: groups.map((_, index) => index) }))
  ], isForbiddenUefaPairing);
  return { pots, groups };
}

export function createEuroEdition(
  state: EuroState,
  qualifier: EuroQualifyingEdition,
  playoffWinners: string[],
  tournamentWindow: { year: number; windowId: string },
  worldRanks: Record<string, number>
): InternationalCompetitionEdition {
  if (!qualifier.playoffComplete || playoffWinners.length !== 3) {
    throw new Error(`EURO "${qualifier.id}" requires three completed qualifying playoff paths.`);
  }
  const teams = [...qualifier.hosts, ...qualifier.directQualifiers, ...playoffWinners];
  if (teams.length !== 24 || new Set(teams).size !== 24) {
    throw new Error(`EURO requires 24 unique teams; received ${teams.length}.`);
  }
  const { pots, groups } = drawEuroGroups(teams, qualifier.hosts, playoffWinners, worldRanks);
  const id = `EURO-${tournamentWindow.year}`;
  const edition: InternationalCompetitionEdition = {
    id,
    year: tournamentWindow.year,
    windowId: tournamentWindow.windowId,
    hosts: [...qualifier.hosts],
    teams,
    pots,
    seedRanks: Object.fromEntries(teams.map(code => [code, worldRanks[code] ?? Number.MAX_SAFE_INTEGER])),
    groups: groups.map((groupTeams, index) => ({
      name: groupNames[index],
      teams: groupTeams,
      matches: createInternationalCupGroupMatches(
        groupTeams,
        groupNames[index],
        tournamentWindow.year,
        tournamentWindow.windowId,
        "euro",
        id
      )
    })),
    knockout: null,
    completed: false,
    winner: null,
    runnerUp: null,
    semifinalists: [],
    playoffTeams: [...playoffWinners]
  };
  if (!state.editions.some(item => item.id === id)) state.editions.push(edition);
  return edition;
}

export function getEuroTournamentRounds(edition: InternationalCompetitionEdition): InternationalRound[] {
  return [0, 1, 2].map(roundIndex => ({
    kind: "euro", editionId: edition.id, stage: "group" as const,
    label: `EURO · Group stage · Matchday ${roundIndex + 1}`,
    leftOut: null,
    matches: edition.groups.flatMap(group => group.matches[roundIndex])
  }));
}

export function startEuroRoundOf16(edition: InternationalCompetitionEdition): InternationalRound | null {
  return startTwentyFourTeamRoundOf16(edition, "euro", "EURO");
}

export function advanceEuroKnockoutRound(edition: InternationalCompetitionEdition, roundIndex: number): InternationalRound | null {
  return advanceTwentyFourTeamKnockout(edition, roundIndex, "euro", "EURO");
}
