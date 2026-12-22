import hostOptionsRaw from "../data/tournament_hosts.json";
import { pairSeededOpponents } from "../../shared/knockout24";
import { getCountriesByRegion } from "../../nations/nations";
import { advanceTwentyFourTeamKnockout, startTwentyFourTeamRoundOf16 } from "./twentyFourTeamKnockout";
import { getDistributedInternationalRoundSchedule, getInternationalWindowType, getNextCompetitionWindow } from "../calendar/windowCalendar";
import { getCompetitivelyEligibleTeams } from "./eligibility";
import { getFixedInternationalCompetitionHosts, recordInternationalCompetitionHosts } from "./fixedHosts";
import type { FixedCompetitionHosts } from "./fixedHosts";
import {
  createInternationalCupGroupMatches, drawInternationalCupGroups, getInternationalCupStandings
} from "./cupCommon";
import type { InternationalCompetitionEdition, InternationalCompetitionGroup } from "./cupCommon";
import type { GoldCupPlayoffTie } from "./goldCup";
import { createMatch, qualifyingCompetition, setWindow, windowOptions } from "../matchInfo";
import type { InternationalMatch, InternationalRound } from "../types";
import { shuffledCopy } from "../../shared/random";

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

export interface AfconQualifyingEdition {
  id: string;
  year: number;
  tournamentYear: number;
  suffix: "1" | "2";
  hosts: string[];
  preliminaryTeams: string[];
  mainByes: string[];
  preliminaryTies: GoldCupPlayoffTie[];
  preliminaryComplete: boolean;
  mainGroups: InternationalCompetitionGroup[] | null;
  mainRoundsPlayed: number;
  mainQualifiers: string[];
  completed: boolean;
  seedRanks: Record<string, number>;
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
  const ranked = [...qualifiedTeams].sort((a, b) =>
    (worldRanks[a] ?? Number.MAX_SAFE_INTEGER) - (worldRanks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b)
  );
  const pots = Array.from({ length: 4 }, (_, index) => ranked.slice(index * 12, (index + 1) * 12));
  const groups = groupNames.map(() => [] as string[]);
  for (const pot of pots) shuffledCopy(pot).forEach((team, index) => groups[index].push(team));
  edition.mainGroups = groups.map((teams, index) => ({
    name: groupNames[index],
    teams,
    matches: createAfconGroupMatches(teams, groupNames[index], edition.id, year, windowId, edition.year)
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
  fixedCompetitionHosts: FixedCompetitionHosts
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
  const hosts = fixedHosts ?? [...eligible[Math.floor(Math.random() * eligible.length)]];
  const hostSet = new Set(hosts);
  const allTeams = getCountriesByRegion("CAF").map(nation => nation.code);
  if (allTeams.length !== 54) throw new Error(`AFCON qualifying expects 54 CAF nations, but found ${allTeams.length}.`);
  const ranked = getCompetitivelyEligibleTeams(allTeams, tournamentWindow.year);
  ranked.sort((a, b) =>
    (worldRanks[a] ?? Number.MAX_SAFE_INTEGER) - (worldRanks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b)
  );
  const nonHosts = ranked.filter(code => !hostSet.has(code));
  const preliminaryCount = Math.max(0, (nonHosts.length - 48) * 2);
  const preliminaryTeams = preliminaryCount > 0 ? nonHosts.slice(-preliminaryCount) : [];
  const preliminarySet = new Set(preliminaryTeams);
  const id = `CAFQ-${year}-${suffix}`;
  const ties: GoldCupPlayoffTie[] = pairSeededOpponents(preliminaryTeams).map(({ home: team1, away: team2 }, index) => {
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
    preliminaryTeams,
    mainByes: nonHosts.filter(code => !preliminarySet.has(code)),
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
    drawMainQualifiers(edition, nonHosts, year, windowId, worldRanks);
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
  penalties: { home: string[]; away: string[] } | null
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
  if (edition.preliminaryTies.some(tie => !tie.winner)) {
    throw new Error(`AFCON preliminary round "${qualifierId}" cannot complete before every tie is decided.`);
  }
  const winners = edition.preliminaryTies.map(tie => tie.winner as string);
  const qualifyingTeams = [...edition.mainByes, ...winners];
  drawMainQualifiers(edition, qualifyingTeams, year, windowId, worldRanks);
}

export function getAfconMainRounds(
  edition: AfconQualifyingEdition,
  year: number,
  windowId: string
): InternationalRound[] {
  if (!edition.mainGroups) throw new Error(`AFCON main qualifying groups are not drawn for "${edition.id}".`);
  const mainGroups = edition.mainGroups;
  const competitionType = getInternationalWindowType("CAF", year, windowId);
  const schedule = getDistributedInternationalRoundSchedule("CAF", competitionType, year, windowId, 6);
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
  worldRanks: Record<string, number>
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
  const id = `AFCON-${tournamentYear}-${qualifier.suffix}`;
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
        `AFCON-${tournamentYear}-${qualifier.suffix}`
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
  if (!qualifier.mainGroups || qualifier.mainRoundsPlayed !== 6) {
    throw new Error(`AFCON main qualifying "${qualifierId}" is not complete.`);
  }
  const groupStandings = qualifier.mainGroups.map(group => standings(group, qualifier.seedRanks));
  const winners = groupStandings.map(rows => rows[0].code);
  const runnersUp = groupStandings.flatMap(rows => [rows[1]]).sort((a, b) =>
    b.points - a.points ||
    b.goalDifference - a.goalDifference ||
    b.goalsFor - a.goalsFor ||
    (qualifier.seedRanks[a.code] ?? Number.MAX_SAFE_INTEGER) -
      (qualifier.seedRanks[b.code] ?? Number.MAX_SAFE_INTEGER)
  );
  qualifier.mainQualifiers = [...winners, ...runnersUp.slice(0, 12 - qualifier.hosts.length).map(row => row.code)];
  qualifier.completed = true;

  const tournamentWindow = getNextAfconTournamentWindow(year, windowId, qualifier.suffix);
  const edition = createAfconGroupEdition(
    qualifier,
    tournamentWindow.year,
    tournamentWindow.windowId,
    worldRanks
  );
  if (!state.editions.some(item => item.id === edition.id)) state.editions.push(edition);
  return edition;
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
