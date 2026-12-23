import hostOptionsRaw from "../data/tournament_hosts.json";
import { getCountriesByRegion } from "../../nations/nations";
import { pairSeededOpponents } from "../../shared/knockout24";
import { shuffledCopy, random } from "../../shared/random";
import { getDistributedInternationalRoundSchedule, getInternationalWindowType, getNextCompetitionWindow } from "../calendar/windowCalendar";
import { getCompetitivelyEligibleTeams } from "./eligibility";
import { getFixedInternationalCompetitionHosts, recordInternationalCompetitionHosts } from "./fixedHosts";
import type { FixedCompetitionHosts } from "./fixedHosts";
import { createInternationalCupGroupMatches, drawInternationalCupGroups, getInternationalCupStandings } from "./cupCommon";
import type { InternationalCompetitionEdition, InternationalCompetitionGroup } from "./cupCommon";
import type { Shootout } from "../../match/types";
import type { TwoLeggedTieWithPenalties } from "./competitionFixtures";
import { mainQualifyingEntrants, publishRegionalCupFinals, REGIONAL_CUP_MAIN_MATCHDAYS, selectMainGroupQualifiers } from "./regionalCupQualifying";
import type { RegionalCupQualifier } from "./regionalCupQualifying";
import { advanceTwentyFourTeamKnockout, startTwentyFourTeamRoundOf16 } from "./twentyFourTeamKnockout";
import { createMatch, qualifyingCompetition, setWindow, windowOptions } from "../matchInfo";
import type { InternationalMatch, InternationalRound } from "../types";

const hostOptions = (hostOptionsRaw as Record<string, string[]>).AFCCUP ?? [];
const qualifyingGroupNames = [..."ABCDEFGHIJ"];
const tournamentGroupNames = [..."ABCDEF"];

export interface AfcCupQualifyingEdition extends RegionalCupQualifier {
  year: number;
  tournamentYear: number;
  hosts: string[];
  preliminaryTeams: string[];
  initialSeedRanks?: Record<string, number>;
}

export interface AfcCupState {
  qualifyingEditions: AfcCupQualifyingEdition[];
  editions: InternationalCompetitionEdition[];
}

export function createAfcCupState(): AfcCupState {
  return { qualifyingEditions: [], editions: [] };
}

export function getAfcCupWindowType(year: number, windowId: string): "AFCQP" | "AFCQM" | "AFCCUP" | null {
  const type = getInternationalWindowType("AFC", year, windowId);
  return type === "AFCQP" || type === "AFCQM" || type === "AFCCUP" ? type : null;
}

function createMainGroupMatches(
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
    createMatch(home, away, "afcCupQualifier", {
      windowInfo: windowOptions(year, windowId),
      competitionInformation: qualifyingCompetition("afcCup", tournamentYear, {
        qualifierId: editionId, stage: "main", group, round: roundIndex + 1
      })
    })
  ));
}

function standings(group: InternationalCompetitionGroup, seedRanks: Record<string, number>) {
  return getInternationalCupStandings({ seedRanks }, group);
}

export function getAfcCupQualifierStandings(
  edition: AfcCupQualifyingEdition,
  group: InternationalCompetitionGroup
) {
  if (!edition.mainGroups?.some(item => item.name === group.name)) {
    throw new Error(`Unknown Asian Cup qualifying group "${group.name}" in "${edition.id}".`);
  }
  return standings(group, edition.seedRanks).map((row, index) => ({ ...row, position: index + 1 }));
}

function drawMainQualifiers(
  edition: AfcCupQualifyingEdition,
  qualifiedTeams: string[],
  year: number,
  windowId: string,
  worldRanks: Record<string, number>
): void {
  if (qualifiedTeams.length !== 40 || new Set(qualifiedTeams).size !== 40) {
    throw new Error(`Asian Cup main qualifying requires 40 unique teams; received ${qualifiedTeams.length}.`);
  }
  edition.seedRanks = Object.fromEntries(qualifiedTeams.map(code => [code, worldRanks[code] ?? Number.MAX_SAFE_INTEGER]));
  const ranked = [...qualifiedTeams].sort((a, b) =>
    (worldRanks[a] ?? Number.MAX_SAFE_INTEGER) - (worldRanks[b] ?? Number.MAX_SAFE_INTEGER) ||
    a.localeCompare(b)
  );
  const pots = Array.from({ length: 4 }, (_, index) => ranked.slice(index * 10, (index + 1) * 10));
  const groups = qualifyingGroupNames.map(() => [] as string[]);
  for (const pot of pots) shuffledCopy(pot).forEach((team, index) => groups[index].push(team));
  edition.mainGroups = groups.map((teams, index) => ({
    name: qualifyingGroupNames[index],
    teams,
    matches: createMainGroupMatches(teams, qualifyingGroupNames[index], edition.id, year, windowId, edition.year)
  }));
  edition.mainRoundsPlayed = 0;
  edition.preliminaryComplete = true;
}

export function createAfcCupQualifierEdition(
  state: AfcCupState,
  year: number,
  windowId: string,
  worldRanks: Record<string, number>,
  fixedCompetitionHosts: FixedCompetitionHosts
): AfcCupQualifyingEdition {
  const tournamentWindow = getNextCompetitionWindow(year, windowId, (candidateYear, candidateWindow) =>
    getAfcCupWindowType(candidateYear, candidateWindow) === "AFCCUP"
  );
  const fixedHosts = getFixedInternationalCompetitionHosts("AFCCUP", tournamentWindow.year + 1, fixedCompetitionHosts);
  const hostsOption = fixedHosts ? null : hostOptions[Math.floor(random() * hostOptions.length)];
  if (!fixedHosts && !hostsOption) throw new Error("No Asian Cup host configuration is available.");
  const hosts = fixedHosts ?? hostsOption!.split("|");
  const hostSet = new Set(hosts);
  const allTeams = getCountriesByRegion("AFC").map(nation => nation.code);
  if (allTeams.length !== 46) throw new Error(`Asian Cup qualifying expects 46 AFC nations; found ${allTeams.length}.`);
  const ranked = getCompetitivelyEligibleTeams(allTeams, tournamentWindow.year);
  ranked.sort((a, b) =>
    (worldRanks[a] ?? Number.MAX_SAFE_INTEGER) - (worldRanks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b)
  );
  const nonHosts = ranked.filter(code => !hostSet.has(code));
  const preliminaryCount = Math.max(0, (nonHosts.length - 40) * 2);
  const preliminaryTeams = preliminaryCount > 0 ? nonHosts.slice(-preliminaryCount) : [];
  const preliminarySet = new Set(preliminaryTeams);
  const id = `AFCQ-${year}`;
  const ties: TwoLeggedTieWithPenalties[] = pairSeededOpponents(preliminaryTeams).map(({ home: team1, away: team2 }, index) => {
    const tieId = `${id}-T${index + 1}`;
    return {
      id: tieId,
      team1,
      team2,
      firstLeg: createMatch(team1, team2, "afcCupQualifier", {
        windowInfo: windowOptions(year, windowId),
        competitionInformation: qualifyingCompetition("afcCup", year, {
          qualifierId: id, stage: "preliminary", tieId, leg: 1
        })
      }),
      secondLeg: createMatch(team2, team1, "afcCupQualifier", {
        windowInfo: windowOptions(year, windowId),
        competitionInformation: qualifyingCompetition("afcCup", year, {
          qualifierId: id, stage: "preliminary", tieId, leg: 2
        })
      }),
      winner: null,
      penalties: null
    };
  });
  const edition: AfcCupQualifyingEdition = {
    id,
    year,
    tournamentYear: tournamentWindow.year + 1,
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
  recordInternationalCompetitionHosts(fixedCompetitionHosts, "AFCCUP", tournamentWindow.year + 1, hosts);
  if (ties.length === 0) drawMainQualifiers(edition, nonHosts, year, windowId, worldRanks);
  return edition;
}

export function findAfcCupQualifier(state: AfcCupState, year: number): AfcCupQualifyingEdition | null {
  return state.qualifyingEditions.find(item => item.year === year) ?? null;
}

export function getAfcCupQualifier(state: AfcCupState, id: string): AfcCupQualifyingEdition {
  const edition = state.qualifyingEditions.find(item => item.id === id);
  if (!edition) throw new Error(`Unknown Asian Cup qualifying edition "${id}".`);
  return edition;
}

export function getAfcCupPreliminaryRounds(edition: AfcCupQualifyingEdition): InternationalRound[] {
  if (edition.preliminaryTies.length === 0) return [];
  return [
    {
      kind: "afcCupQualifier",
      label: "Asian Cup Qualifying · Preliminary · First legs",
      leftOut: null,
      afcCupQualifierId: edition.id,
      afcCupStage: "preliminary",
      matches: edition.preliminaryTies.map(tie => tie.firstLeg)
    },
    {
      kind: "afcCupQualifier",
      label: "Asian Cup Qualifying · Preliminary · Second legs",
      leftOut: null,
      afcCupQualifierId: edition.id,
      afcCupStage: "preliminary",
      matches: edition.preliminaryTies.map(tie => tie.secondLeg)
    }
  ];
}

export function resolveAfcCupPreliminaryTie(
  state: AfcCupState,
  qualifierId: string,
  tieId: string,
  winner: string,
  penalties: Shootout | null
): void {
  const tie = getAfcCupQualifier(state, qualifierId).preliminaryTies.find(item => item.id === tieId);
  if (!tie) throw new Error(`Unknown Asian Cup preliminary tie "${tieId}".`);
  tie.winner = winner;
  tie.penalties = penalties;
}

export function completeAfcCupPreliminary(
  state: AfcCupState,
  qualifierId: string,
  year: number,
  windowId: string,
  worldRanks: Record<string, number>
): void {
  const edition = getAfcCupQualifier(state, qualifierId);
  if (edition.preliminaryComplete) return;
  drawMainQualifiers(edition, mainQualifyingEntrants(edition, "Asian Cup"), year, windowId, worldRanks);
}

export function getAfcCupMainRounds(
  edition: AfcCupQualifyingEdition,
  year: number,
  windowId: string
): InternationalRound[] {
  if (!edition.mainGroups) throw new Error(`Asian Cup main qualifying groups are not drawn for "${edition.id}".`);
  const competitionType = getInternationalWindowType("AFC", year, windowId);
  const schedule = getDistributedInternationalRoundSchedule("AFC", competitionType, year, windowId, REGIONAL_CUP_MAIN_MATCHDAYS);
  if (edition.mainRoundsPlayed !== schedule.start) {
    throw new Error(`Asian Cup qualifying expected matchday ${schedule.start + 1}, but ${edition.mainRoundsPlayed} matchdays have been played.`);
  }
  return Array.from({ length: schedule.count }, (_, offset) => {
    const roundIndex = schedule.start + offset;
    const matches = edition.mainGroups!.flatMap(group => group.matches[roundIndex]);
    matches.forEach(match => {
      setWindow(match, year, windowId);
    });
    return {
      kind: "afcCupQualifier" as const,
      label: `Asian Cup Qualifying · Main round · Matchday ${roundIndex + 1}`,
      leftOut: null,
      afcCupQualifierId: edition.id,
      afcCupStage: "main" as const,
      afcCupRound: roundIndex + 1,
      matches
    };
  });
}

function createAfcCupEdition(
  qualifier: AfcCupQualifyingEdition,
  tournamentWindow: { year: number; windowId: string },
  worldRanks: Record<string, number>,
  id: string
): InternationalCompetitionEdition {
  const teams = [...qualifier.hosts, ...qualifier.mainQualifiers];
  if (teams.length !== 24 || new Set(teams).size !== 24) {
    throw new Error(`Asian Cup requires 24 unique teams; received ${teams.length}.`);
  }
  const { pots, groups } = drawInternationalCupGroups(teams, qualifier.hosts, worldRanks, tournamentGroupNames);
  return {
    id,
    year: tournamentWindow.year,
    windowId: tournamentWindow.windowId,
    hosts: [...qualifier.hosts],
    teams,
    pots,
    seedRanks: Object.fromEntries(teams.map(code => [code, worldRanks[code] ?? Number.MAX_SAFE_INTEGER])),
    groups: groups.map((groupTeams, index) => ({
      name: tournamentGroupNames[index],
      teams: groupTeams,
      matches: createInternationalCupGroupMatches(
        groupTeams, tournamentGroupNames[index], tournamentWindow.year, tournamentWindow.windowId, "afcCup", id
      )
    })),
    knockout: null,
    completed: false,
    winner: null,
    runnerUp: null,
    semifinalists: []
  };
}

export function completeAfcCupMainQualifiers(
  state: AfcCupState,
  qualifierId: string,
  year: number,
  windowId: string,
  worldRanks: Record<string, number>
): InternationalCompetitionEdition {
  const qualifier = getAfcCupQualifier(state, qualifierId);
  const qualifiers = selectMainGroupQualifiers(qualifier, "Asian Cup", 2, 4 - qualifier.hosts.length);
  const tournamentWindow = getNextCompetitionWindow(year, windowId, (candidateYear, candidateWindow) =>
    getAfcCupWindowType(candidateYear, candidateWindow) === "AFCCUP"
  );
  const finalsId = `AFC-${tournamentWindow.year}`;
  return publishRegionalCupFinals(qualifier, qualifiers, state.editions, finalsId, () =>
    createAfcCupEdition(qualifier, tournamentWindow, worldRanks, finalsId));
}

export function getAfcCupTournamentRounds(edition: InternationalCompetitionEdition): InternationalRound[] {
  return [0, 1, 2].map(roundIndex => ({
    kind: "afcCup", editionId: edition.id, stage: "group" as const,
    label: `Asian Cup · Group stage · Matchday ${roundIndex + 1}`,
    leftOut: null,
    matches: edition.groups.flatMap(group => group.matches[roundIndex])
  }));
}

export function startAfcCupRoundOf16(edition: InternationalCompetitionEdition): InternationalRound | null {
  return startTwentyFourTeamRoundOf16(edition, "afcCup", "Asian Cup");
}

export function advanceAfcCupKnockoutRound(edition: InternationalCompetitionEdition, roundIndex: number): InternationalRound | null {
  return advanceTwentyFourTeamKnockout(edition, roundIndex, "afcCup", "Asian Cup");
}

export function getAfcCupTournament(state: AfcCupState, year: number): InternationalCompetitionEdition | null {
  return state.editions.find(item => item.year === year) ?? null;
}
