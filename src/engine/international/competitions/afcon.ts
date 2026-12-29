import hostOptionsRaw from "../data/tournament_hosts.json";
import { pairSeededOpponents } from "../../shared/knockout24";
import { getCountriesByRegion } from "../../nations/nations";
import { advanceTwentyFourTeamKnockout, startTwentyFourTeamRoundOf16 } from "./twentyFourTeamKnockout";
import { getDistributedInternationalRoundSchedule, getInternationalWindowType, getNextCompetitionWindow } from "../calendar/windowCalendar";
import { getCompetitivelyEligibleTeams } from "./eligibility";
import { afcon2027GroupCandidates, afcon2027Ties } from "./afcon2027";
import { resolveGroupCandidates } from "./groupDraw";
import { getFixedInternationalCompetitionHosts, recordInternationalCompetitionHosts } from "./fixedHosts";
import type { FixedCompetitionHosts } from "./fixedHosts";
import {
  createInternationalCupGroupMatches, drawInternationalCupGroups, getInternationalCupStandings
} from "./cupCommon";
import type { InternationalCompetitionEdition, InternationalCompetitionGroup } from "./cupCommon";
import type { Shootout } from "../../match/types";
import type { TwoLeggedTieWithPenalties } from "./competitionFixtures";
import { mainQualifyingEntrants, publishRegionalCupFinals, REGIONAL_CUP_MAIN_MATCHDAYS, selectMainGroupQualifiers } from "./regionalCupQualifying";
import type { RegionalCupQualifier } from "./regionalCupQualifying";
import { createMatch, qualifyingCompetition, setWindow, windowOptions } from "../matchInfo";
import type { InternationalMatch, InternationalRound } from "../types";
import { shuffledCopy, random } from "../../shared/random";

const hostOptions = (hostOptionsRaw as Record<string, string[]>).AFCON ?? [];
const groupNames = [..."ABCDEFGHIJKL"];
const tournamentGroupNames = [..."ABCDEF"];

export function getAfconWindowType(
  year: number,
  windowId: string
): "CAFQP1" | "CAFQP2" | "CAFQM1" | "CAFQM2" | "AFCON1" | "AFCON2" | null {
  const type = getInternationalWindowType("CAF", year, windowId);
  return /^(CAFQP|CAFQM|AFCON)[12]$/.test(type)
    ? type as "CAFQP1" | "CAFQP2" | "CAFQM1" | "CAFQM2" | "AFCON1" | "AFCON2"
    : null;
}

function getNextAfconTournamentWindow(year: number, windowId: string, suffix: "1" | "2") {
  return getNextCompetitionWindow(year, windowId, (candidateYear, candidateWindow) =>
    getAfconWindowType(candidateYear, candidateWindow) === `AFCON${suffix}`
  );
}

export interface AfconQualifyingEdition extends RegionalCupQualifier {
  year: number;
  tournamentYear: number;
  suffix: "1" | "2";
  hosts: string[];
  /** Locked when the preliminary draw is made. */
  hostsInGroups: boolean;
  groupCandidates?: Record<string, string[]>;
  preliminaryTeams: string[];
  initialSeedRanks?: Record<string, number>;
}

export interface AfconState {
  qualifyingEditions: AfconQualifyingEdition[];
  editions: InternationalCompetitionEdition[];
}

export function createAfconState(): AfconState {
  return { qualifyingEditions: [], editions: [] };
}

function createAfconGroupMatches(
  teams: string[],
  group: string,
  editionId: string,
  year: number,
  windowId: string,
  tournamentYear: number = year
): InternationalMatch[][] {
  const [a, b, c, d] = teams;
  const firstLegs: [string, string][][] = [
    [[a, d], [b, c]],
    [[a, c], [d, b]],
    [[a, b], [c, d]]
  ];
  const fixtures = [...firstLegs, ...firstLegs.map(round => round.map(([home, away]) => [away, home] as [string, string]))];
  return fixtures.map((matches, roundIndex) => matches.map(([home, away]) =>
    createMatch(home, away, "afconQualifier", {
      windowInfo: windowOptions(year, windowId),
      competitionInformation: qualifyingCompetition("afcon", tournamentYear, {
        qualifierId: editionId, stage: "main", group, round: roundIndex + 1
      })
    })
  ));
}

function standings(group: InternationalCompetitionGroup, seedRanks: Record<string, number>) {
  return getInternationalCupStandings({ seedRanks }, group);
}

export function getAfconQualifierStandings(edition: AfconQualifyingEdition, group: InternationalCompetitionGroup) {
  if (!edition.mainGroups?.some(item => item.name === group.name)) {
    throw new Error(`Unknown AFCON qualifying group "${group.name}" in "${edition.id}".`);
  }
  return standings(group, edition.seedRanks).map((row, index) => ({ ...row, position: index + 1 }));
}

/** Put hosts first for the draw only. Standings still use the original world ranks. */
export function afconDrawRanks(hosts: string[], ranks: Record<string, number>): Record<string, number> {
  return Object.fromEntries([
    ...Object.entries(ranks).map(([code, rank]) => [code, rank + hosts.length]),
    ...hosts.map((code, index) => [code, index + 1])
  ]);
}

function drawRandomGroups(qualifiedTeams: string[], drawRanks: Record<string, number>) {
  const ranked = [...qualifiedTeams].sort((a, b) =>
    (drawRanks[a] ?? Number.MAX_SAFE_INTEGER) - (drawRanks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b)
  );
  const pots = Array.from({ length: 4 }, (_, index) => ranked.slice(index * 12, (index + 1) * 12));
  const groups = groupNames.map(name => ({ name, teams: [] as string[] }));
  for (const pot of pots) shuffledCopy(pot).forEach((team, index) => groups[index].teams.push(team));
  return groups;
}

function drawMainQualifiers(
  edition: AfconQualifyingEdition,
  qualifiedTeams: string[],
  year: number,
  windowId: string,
  worldRanks: Record<string, number>
): void {
  if (qualifiedTeams.length !== 48 || new Set(qualifiedTeams).size !== 48) {
    throw new Error(`AFCON ${edition.suffix} main qualifying requires 48 unique teams; received ${qualifiedTeams.length}.`);
  }
  edition.seedRanks = Object.fromEntries(qualifiedTeams.map(code => [code, worldRanks[code] ?? Number.MAX_SAFE_INTEGER]));
  const groups = edition.groupCandidates
    ? resolveGroupCandidates(edition.groupCandidates, qualifiedTeams, 4)
    : drawRandomGroups(qualifiedTeams, edition.hostsInGroups ? afconDrawRanks(edition.hosts, worldRanks) : worldRanks);
  edition.mainGroups = groups.map(({ name, teams }) => ({
    name,
    teams,
    matches: createAfconGroupMatches(teams, name, edition.id, year, windowId, edition.year)
  }));
  edition.mainRoundsPlayed = 0;
  edition.preliminaryComplete = true;
}

export function createAfconQualifierEdition(
  state: AfconState,
  year: number,
  suffix: "1" | "2",
  windowId: string,
  worldRanks: Record<string, number>,
  fixedCompetitionHosts: FixedCompetitionHosts,
  hostsInGroups = false,
  realLifeGroups = false
): AfconQualifyingEdition {
  const previous = [...state.qualifyingEditions].sort((a, b) => b.year - a.year)[0];
  const previousHosts = new Set(previous?.hosts ?? []);
  const tournamentWindow = getNextAfconTournamentWindow(year, windowId, suffix);
  const fixedHosts = getFixedInternationalCompetitionHosts("AFCON", tournamentWindow.year + 1, fixedCompetitionHosts);
  const eligible = hostOptions
    .map(option => option.split("|"))
    .filter(option => option.every(code => !previousHosts.has(code)));
  if (!fixedHosts && eligible.length === 0) {
    throw new Error(`No AFCON ${suffix} host configuration avoids hosting the previous edition.`);
  }
  const hosts = fixedHosts ?? [...eligible[Math.floor(random() * eligible.length)]];
  const hostSet = new Set(hosts);
  const allTeams = getCountriesByRegion("CAF").map(nation => nation.code);
  if (allTeams.length !== 54) throw new Error(`AFCON qualifying expects 54 CAF nations, but found ${allTeams.length}.`);
  const ranked = getCompetitivelyEligibleTeams(allTeams, tournamentWindow.year);
  ranked.sort((a, b) =>
    (worldRanks[a] ?? Number.MAX_SAFE_INTEGER) - (worldRanks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b)
  );
  const nonHosts = ranked.filter(code => !hostSet.has(code));
  const entrants = hostsInGroups ? [...hosts, ...nonHosts] : nonHosts;
  const groupCandidates = hostsInGroups && realLifeGroups && tournamentWindow.year + 1 === 2027
    ? afcon2027GroupCandidates(hosts) : undefined;
  const preliminaryCount = Math.max(0, (entrants.length - 48) * 2);
  const preliminaryTeams = groupCandidates
    ? afcon2027Ties.flatMap(tie => [tie.home, tie.away])
    : preliminaryCount > 0 ? nonHosts.slice(-preliminaryCount) : [];
  const pairings = groupCandidates ? afcon2027Ties : pairSeededOpponents(preliminaryTeams);
  const preliminarySet = new Set(preliminaryTeams);
  const id = `CAFQ-${year}-${suffix}`;
  const ties: TwoLeggedTieWithPenalties[] = pairings.map(({ home: team1, away: team2 }, index) => {
    const tieId = `${id}-T${index + 1}`;
    return {
      id: tieId,
      team1,
      team2,
      firstLeg: createMatch(team1, team2, "afconQualifier", {
        windowInfo: windowOptions(year, windowId),
        competitionInformation: qualifyingCompetition("afcon", year, {
          qualifierId: id, stage: "preliminary", tieId, leg: 1
        })
      }),
      secondLeg: createMatch(team2, team1, "afconQualifier", {
        windowInfo: windowOptions(year, windowId),
        competitionInformation: qualifyingCompetition("afcon", year, {
          qualifierId: id, stage: "preliminary", tieId, leg: 2
        })
      }),
      winner: null,
      penalties: null
    };
  });
  const edition: AfconQualifyingEdition = {
    id,
    year,
    tournamentYear: tournamentWindow.year + 1,
    suffix,
    hosts,
    hostsInGroups,
    ...(groupCandidates && { groupCandidates }),
    preliminaryTeams,
    mainByes: entrants.filter(code => !preliminarySet.has(code)),
    preliminaryTies: ties,
    preliminaryComplete: ties.length === 0,
    mainGroups: null,
    mainRoundsPlayed: 0,
    mainQualifiers: [],
    completed: false,
    seedRanks: {},
    initialSeedRanks: { ...worldRanks }
  };
  state.qualifyingEditions.push(edition);
  recordInternationalCompetitionHosts(fixedCompetitionHosts, "AFCON", tournamentWindow.year + 1, hosts);
  if (ties.length === 0) {
    drawMainQualifiers(edition, entrants, year, windowId, worldRanks);
  }
  return edition;
}

export function getAfconQualifier(
  state: AfconState,
  id: string
): AfconQualifyingEdition {
  const edition = state.qualifyingEditions.find(item => item.id === id);
  if (!edition) throw new Error(`Unknown AFCON qualifying edition "${id}".`);
  return edition;
}

export function getAfconPreliminaryRounds(edition: AfconQualifyingEdition): InternationalRound[] {
  if (edition.preliminaryTies.length === 0) return [];
  return [
    {
      kind: "afconQualifier",
      label: "AFCON Qualifying · Preliminary · First legs",
      leftOut: null,
      afconQualifierId: edition.id,
      afconStage: "preliminary",
      matches: edition.preliminaryTies.map(tie => tie.firstLeg)
    },
    {
      kind: "afconQualifier",
      label: "AFCON Qualifying · Preliminary · Second legs",
      leftOut: null,
      afconQualifierId: edition.id,
      afconStage: "preliminary",
      matches: edition.preliminaryTies.map(tie => tie.secondLeg)
    }
  ];
}

export function resolveAfconPreliminaryTie(
  state: AfconState,
  qualifierId: string,
  tieId: string,
  winner: string,
  penalties: Shootout | null
): void {
  const edition = getAfconQualifier(state, qualifierId);
  const tie = edition.preliminaryTies.find(item => item.id === tieId);
  if (!tie) throw new Error(`Unknown AFCON preliminary tie "${tieId}".`);
  tie.winner = winner;
  tie.penalties = penalties;
}

export function completeAfconPreliminary(
  state: AfconState,
  qualifierId: string,
  year: number,
  windowId: string,
  worldRanks: Record<string, number>
): void {
  const edition = getAfconQualifier(state, qualifierId);
  if (edition.preliminaryComplete) return;
  drawMainQualifiers(edition, mainQualifyingEntrants(edition, "AFCON"), year, windowId, worldRanks);
}

export function getAfconMainRounds(
  edition: AfconQualifyingEdition,
  year: number,
  windowId: string
): InternationalRound[] {
  if (!edition.mainGroups) throw new Error(`AFCON main qualifying groups are not drawn for "${edition.id}".`);
  const mainGroups = edition.mainGroups;
  const competitionType = getInternationalWindowType("CAF", year, windowId);
  const schedule = getDistributedInternationalRoundSchedule("CAF", competitionType, year, windowId, REGIONAL_CUP_MAIN_MATCHDAYS);
  if (edition.mainRoundsPlayed !== schedule.start) {
    throw new Error(`AFCON qualifying expected matchday ${schedule.start + 1}, but ${edition.mainRoundsPlayed} matchdays have been played.`);
  }
  return Array.from({ length: schedule.count }, (_, offset) => {
    const roundIndex = schedule.start + offset;
    const matches = mainGroups.flatMap(group => group.matches[roundIndex]);
    matches.forEach(match => {
      setWindow(match, year, windowId);
    });
    return {
      kind: "afconQualifier" as const,
      label: `AFCON Qualifying · Main round · Matchday ${roundIndex + 1}`,
      leftOut: null,
      afconQualifierId: edition.id,
      afconStage: "main" as const,
      afconRound: roundIndex + 1,
      matches
    };
  });
}

function createAfconGroupEdition(
  qualifier: AfconQualifyingEdition,
  tournamentYear: number,
  tournamentWindowId: string,
  worldRanks: Record<string, number>,
  id: string
): InternationalCompetitionEdition {
  const teams = [...qualifier.hosts, ...qualifier.mainQualifiers];
  if (teams.length !== 24 || new Set(teams).size !== 24) {
    throw new Error(`AFCON ${qualifier.suffix} requires 24 unique teams; received ${teams.length}.`);
  }
  const { pots, groups } = drawInternationalCupGroups(
    teams,
    qualifier.hosts,
    worldRanks,
    tournamentGroupNames
  );
  return {
    id,
    year: tournamentYear,
    suffix: qualifier.suffix,
    windowId: tournamentWindowId,
    hosts: [...qualifier.hosts],
    teams,
    pots,
    seedRanks: Object.fromEntries(teams.map(code => [code, worldRanks[code] ?? Number.MAX_SAFE_INTEGER])),
    groups: groups.map((groupTeams, index) => ({
      name: tournamentGroupNames[index],
      teams: groupTeams,
      matches: createInternationalCupGroupMatches(
        groupTeams,
        tournamentGroupNames[index],
        tournamentYear,
        tournamentWindowId,
        "afcon",
        id
      )
    })),
    knockout: null,
    completed: false,
    winner: null,
    runnerUp: null,
    semifinalists: []
  };
}

export function completeAfconMainQualifiers(
  state: AfconState,
  qualifierId: string,
  year: number,
  windowId: string,
  worldRanks: Record<string, number>
): InternationalCompetitionEdition {
  const qualifier = getAfconQualifier(state, qualifierId);
  const qualifiers = qualifier.hostsInGroups
    ? selectMainGroupQualifiers(qualifier, "AFCON", 2, 0, qualifier.hosts)
    : selectMainGroupQualifiers(qualifier, "AFCON", 1, 12 - qualifier.hosts.length);
  const tournamentWindow = getNextAfconTournamentWindow(year, windowId, qualifier.suffix);
  const finalsId = `AFCON-${tournamentWindow.year}-${qualifier.suffix}`;
  return publishRegionalCupFinals(qualifier, qualifiers, state.editions, finalsId, () =>
    createAfconGroupEdition(qualifier, tournamentWindow.year, tournamentWindow.windowId, worldRanks, finalsId));
}

export function getAfconTournamentRounds(edition: InternationalCompetitionEdition): InternationalRound[] {
  return [0, 1, 2].map(roundIndex => ({
    kind: "afcon", editionId: edition.id, stage: "group" as const,
    label: `AFCON ${edition.suffix} · Group stage · Matchday ${roundIndex + 1}`,
    leftOut: null,
    matches: edition.groups.flatMap(group => group.matches[roundIndex])
  }));
}

export function startAfconRoundOf16(edition: InternationalCompetitionEdition): InternationalRound | null {
  return startTwentyFourTeamRoundOf16(edition, "afcon", `AFCON ${edition.suffix}`);
}

export function advanceAfconKnockoutRound(
  edition: InternationalCompetitionEdition,
  roundIndex: number
): InternationalRound | null {
  return advanceTwentyFourTeamKnockout(edition, roundIndex, "afcon", `AFCON ${edition.suffix}`);
}

export function findAfconQualifierForWindow(
  state: AfconState,
  year: number,
  suffix: "1" | "2"
): AfconQualifyingEdition | null {
  return state.qualifyingEditions.find(item => item.year === year && item.suffix === suffix) ?? null;
}

export function getAFCONTournament(state: AfconState, year: number, suffix: "1" | "2"): InternationalCompetitionEdition | null {
  return state.editions.find(item => item.year === year && item.suffix === suffix) ?? null;
}

export function beginAfconQualifyingMainRounds(
  edition: AfconQualifyingEdition,
  year: number,
  windowId: string
): InternationalRound[] {
  return getAfconMainRounds(edition, year, windowId);
}
