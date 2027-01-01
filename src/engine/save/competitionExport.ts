import type { InternationalMatch, InternationalState } from "../international/types";
import { exportTimestamp } from "./exportTimestamp";
import type { AfconQualifyingEdition } from "../international/competitions/afcon";
import { afconDrawRanks } from "../international/competitions/afcon";
import type { AfcCupQualifyingEdition } from "../international/competitions/afcCup";
import type { OfcCupQualifyingEdition } from "../international/competitions/ofcCup";
import type { GoldCupPlayoffEdition } from "../international/competitions/goldCup";
import type { EuroQualifyingEdition } from "../international/competitions/euroQualifiers";
import type { NationsLeagueEdition } from "../international/competitions/nationsLeague";
import { getNationsLeagueDivisionHistory, getNationsLeagueMovement } from "../international/competitions/nationsLeague";
import type { U20QualifyingEdition } from "../international/competitions/u20Qualifying";
import type { WorldCupConfederation, WorldCupEdition } from "../international/competitions/worldcup/types";
import type { CompetitionKey, CupEditionLike } from "../international/tournamentRules";
import type { Bracket } from "../shared/bracketTypes";
import { getWorldCupAllocation } from "../international/competitions/worldcup/allocations";
import { afcGroupPlaces, afcLastRound } from "../international/competitions/worldcup/asia";
import { uefaDirectPlaces } from "../international/competitions/worldcup/europe";
import { WORLD_CUP_ROUND_OF_32_PAIRINGS } from "../international/competitions/worldcup/tournament";
import { QUARTERFINAL_PAIRINGS, ROUND_OF_16_PAIRINGS, SEMIFINAL_PAIRINGS } from "../shared/knockout24";
import { computeRankings, MATCH_IMPORTANCE } from "../international/rankings";
import { getConfederation, getNationName } from "../nations/nations";
import thirdPlace24 from "../international/data/p3_24.json";
import thirdPlace48 from "../international/data/p3_48.json";
import type { CompetitionExportStage, CompetitionFile, CompetitionFixture, GroupStageFormat, Seeds, StageRules } from "./competitionFile";

type Group = { name: string; teams: string[]; matches: InternationalMatch[][] };
type Tie = { id: string; team1: string; team2: string; firstLeg: InternationalMatch; secondLeg: InternationalMatch };
type Round = { label: string; matches: { id: string; home: string; away: string; fixture: InternationalMatch }[] };
type Path = { name: string; teams: string[]; bracket: Bracket<string> };
export type { CompetitionExportStage } from "./competitionFile";

export interface CompetitionExport {
  code: string;
  editionId: string;
  seasonYear: number;
  tournamentYear: number;
  hosts: string[];
  teams: string[];
  stages: CompetitionExportStage[];
  youth?: boolean;
}

function fixture(match: InternationalMatch, id?: string): CompetitionFixture {
  return {
    ...(id ? { id } : {}),
    home: match.home,
    away: match.away,
    kind: match.kind,
    window: match.windowInfo,
    neutral: Boolean(match.competitionInformation?.finalsInfo),
    rankingImportance: MATCH_IMPORTANCE[match.kind] ?? null
  };
}

function grouped(id: string, label: string, format: GroupStageFormat, groups: Group[] | null | undefined,
  options: Partial<Pick<CompetitionExportStage, "teams" | "seeding" | "rules">> = {}
): CompetitionExportStage {
  return {
    id, label, format, drawn: Boolean(groups?.some(group => group.teams.length > 0)),
    teams: groups?.flatMap(group => group.teams) ?? options.teams ?? [],
    ...(groups?.length ? { groups: groups.map(group => ({
      name: group.name, teams: group.teams, matchdays: group.matches.map(round => round.map(match => fixture(match)))
    })) } : {}),
    seeding: options.seeding,
    rules: {
      ...(format === "SWISS" ? {} : { legsPerPair: format === "GROUPHA" ? 2 : 1 }),
      points: { win: 3, draw: 1, loss: 0 },
      tieBreakers: ["points", "goalDifference", "goalsFor", "seedRank", "drawOrder"],
      ...options.rules
    }
  };
}

function series(id: string, label: string, ties: Tie[], rules?: StageRules): CompetitionExportStage {
  return {
    id, label, format: "HA", drawn: ties.length > 0, teams: ties.flatMap(tie => [tie.team1, tie.team2]),
    ties: ties.map(tie => ({ id: tie.id, teams: [tie.team1, tie.team2], legs: [fixture(tie.firstLeg), fixture(tie.secondLeg)] })),
    rules: { legs: 2, tiebreak: "aggregateThenPenalties", ...rules }
  };
}

function knockout(id: string, label: string, rounds: Round[] | null, rules: StageRules): CompetitionExportStage {
  return {
    id, label, format: "KO", drawn: Boolean(rounds?.[0]?.matches.length),
    teams: [...new Set(rounds?.[0]?.matches.flatMap(match => [match.home, match.away]) ?? [])],
    rounds: rounds?.map(round => ({
      label: round.label, fixtures: round.matches.map(match => fixture(match.fixture, match.id))
    })),
    rules: { legs: 1, tiebreak: "penalties", ...rules }
  };
}

function pathsStage(id: string, label: string, paths: Path[], seeding: CompetitionExportStage["seeding"],
  rules: StageRules
): CompetitionExportStage {
  return {
    id, label, format: "PO", drawn: paths.length > 0, teams: paths.flatMap(path => path.teams),
    paths: paths.map(path => ({
      name: path.name, teams: path.teams,
      rounds: path.bracket.rounds.map((round, index) => round.map(match => ({
        id: match.id, sources: match.sources,
        ...(index === 0 ? { home: match.player1?.team ?? null, away: match.player2?.team ?? null } : {})
      })))
    })),
    seeding,
    rules: { legs: 1, tiebreak: "penalties", byeAdvances: true, bracketSeeding: "balanced", ...rules }
  };
}

function rankPots(teams: string[], potSize: number, ranks: Seeds = {}, bottomSeeds: string[] = []): string[][] {
  if (!teams.length || potSize < 1) return [];
  const bottom = new Set(bottomSeeds);
  const ranked = [...teams].sort((a, b) => Number(bottom.has(a)) - Number(bottom.has(b)) ||
    (ranks[a] ?? Number.MAX_SAFE_INTEGER) - (ranks[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b));
  return Array.from({ length: Math.ceil(teams.length / potSize) }, (_, index) =>
    ranked.slice(index * potSize, (index + 1) * potSize));
}

function groupPots(groups: Group[]): string[][] {
  return Array.from({ length: Math.max(0, ...groups.map(group => group.teams.length)) }, (_, index) =>
    groups.flatMap(group => group.teams[index] ? [group.teams[index]] : []));
}

function potRankRanges(potSize: number, teamCount: number) {
  return Array.from({ length: Math.ceil(teamCount / potSize) }, (_, index) => ({
    first: index * potSize + 1,
    last: Math.min((index + 1) * potSize, teamCount)
  }));
}

const FINALS_CODES: Record<CompetitionKey, string> = {
  worldCup: "WC", euro: "EURO", afcon: "AFCON", afcCup: "AFCCUP", ofcCup: "OFCCUP",
  copaAmerica: "COPA", goldCup: "GC", confedCup: "CONFED", olympics: "OLY", u20WorldCup: "U20WC"
};

export function exportFinals(key: CompetitionKey, edition: CupEditionLike): CompetitionExport {
  const bestThirds = key === "worldCup" ? 8 : edition.groups.length === 6 ? 4 : 0;
  const firstRoundPairings = key === "worldCup"
    ? WORLD_CUP_ROUND_OF_32_PAIRINGS
    : bestThirds ? ROUND_OF_16_PAIRINGS
    : edition.groups.length === 2 ? SEMIFINAL_PAIRINGS : QUARTERFINAL_PAIRINGS;
  return {
    code: FINALS_CODES[key], editionId: edition.id, seasonYear: edition.year,
    tournamentYear: edition.year + (key === "confedCup" ? 0 : 1), hosts: edition.hosts, teams: edition.teams,
    youth: key === "u20WorldCup",
    stages: [
      grouped("groups", "Group stage", "GROUP", edition.groups, {
        seeding: { ranks: edition.seedRanks, pots: edition.pots },
        rules: { neutral: true, advance: { perGroup: 2, bestThirds, to: "knockout" } }
      }),
      knockout("knockout", "Knockout bracket", edition.knockout, {
        neutral: true, from: "groups", firstRoundPairings, laterPairings: "adjacentWinners",
        matchKind: `${key}Knockout`,
        thirdPlaceMatch: ["worldCup", "goldCup", "ofcCup", "confedCup", "afcon", "u20WorldCup", "olympics"].includes(key),
        ...(bestThirds ? {
          thirdPlaceAssignments: bestThirds === 8 ? thirdPlace48 : thirdPlace24,
          thirdPlaceTieBreakers: ["points", "goalDifference", "goalsFor", "seedRank"],
          assignmentKey: "sortedThirdPlaceGroupLetters",
          assignmentIndexBase: 0
        } : {})
      })
    ]
  };
}

export function exportTwoRoundQualifiers(
  code: "AFCONQ" | "AFCCUPQ", edition: AfconQualifyingEdition | AfcCupQualifyingEdition, fallbackRanks: Seeds
): CompetitionExport {
  const groupCount = code === "AFCONQ" ? 12 : 10;
  const ranks = edition.mainGroups ? edition.seedRanks : edition.initialSeedRanks ?? fallbackRanks;
  const hostsInGroups = "hostsInGroups" in edition && edition.hostsInGroups;
  const groupCandidates = "groupCandidates" in edition ? edition.groupCandidates : undefined;
  const drawRanks = hostsInGroups ? afconDrawRanks(edition.hosts, ranks) : ranks;
  const entrants = edition.mainGroups?.flatMap(group => group.teams) ?? edition.mainByes;
  const prelim = {
    ...series("preliminary", "Preliminary round", edition.preliminaryTies, { winnerAdvancesTo: "main" }),
    seeding: edition.initialSeedRanks ? { ranks: edition.initialSeedRanks, source: "preliminary draw snapshot" } : undefined
  };
  return {
    code, editionId: edition.id, seasonYear: edition.year, tournamentYear: edition.tournamentYear,
    hosts: edition.hosts, teams: [...new Set([...prelim.teams, ...entrants])],
    stages: [
      ...(prelim.drawn ? [prelim] : []),
      grouped("main", "Main round", "GROUPHA", edition.mainGroups, {
        teams: entrants,
        seeding: {
          ranks: drawRanks, standingsRanks: hostsInGroups ? ranks : undefined,
          pots: edition.mainGroups ? groupCandidates ? groupPots(edition.mainGroups) : rankPots(entrants, groupCount, drawRanks) : undefined,
          potRankRanges: groupCandidates ? undefined : potRankRanges(groupCount, groupCount * 4),
          source: edition.mainGroups ? "main-round draw" : edition.initialSeedRanks ? "preliminary draw snapshot" : "current world ranks"
        },
        rules: {
          groupCount, groupCandidates, teamsPerGroup: 4, fixedEntrants: edition.mainByes,
          matchKind: code === "AFCONQ" ? "afconQualifier" : "afcCupQualifier",
          entrantsFrom: prelim.drawn ? [{ stage: "preliminary", take: "tieWinners" }] : [],
          draw: groupCandidates ? "place preliminary winners into their assigned groups" : hostsInGroups
            ? "place hosts in pot 1, fill remaining slots by rank, shuffle each pot and distribute one per group"
            : "rank entrants into pots of groupCount, shuffle each pot, and distribute one per group",
          qualifies: hostsInGroups ? { perGroup: 2, autoQualified: edition.hosts } : code === "AFCONQ"
            ? { groupWinners: true, bestRunnersUp: 12 - edition.hosts.length, autoQualified: edition.hosts }
            : { perGroup: 2, bestThirds: 4 - edition.hosts.length, autoQualified: edition.hosts }
        }
      })
    ]
  };
}

export function exportOfcQualifiers(edition: OfcCupQualifyingEdition): CompetitionExport {
  return {
    code: "OFCCUPQ", editionId: edition.id, seasonYear: edition.year, tournamentYear: edition.tournamentYear,
    hosts: edition.hosts, teams: edition.teams,
    stages: [grouped("main", "Main round", "GROUPHA", edition.groups, {
      seeding: { ranks: edition.seedRanks, pots: edition.pots },
      rules: { qualifies: { perGroup: 3, bestFourthPlaces: 1, autoQualified: edition.hosts } }
    })]
  };
}

export function exportGoldCupPlayoff(edition: GoldCupPlayoffEdition): CompetitionExport {
  return {
    code: "GCPO", editionId: edition.id, seasonYear: edition.year, tournamentYear: edition.year + 1,
    hosts: [], teams: [...edition.entrants, ...edition.directQualifiers],
    stages: [series("current", "Gold Cup playoff", edition.ties, {
      qualifies: { tieWinners: true, autoQualified: edition.directQualifiers },
      nationsLeagueEditionId: edition.nationsLeagueEditionId
    })]
  };
}

function latestUefaNationsLeagueRanks(state: InternationalState): Seeds {
  const editions = state.nationsLeague.editions.filter(edition => edition.confederation === "UEFA");
  return Object.fromEntries(getNationsLeagueDivisionHistory(editions).rows.map(row => [row.code, row.aggregateRank]));
}

export function exportEuroQualifiers(edition: EuroQualifyingEdition, state: InternationalState): CompetitionExport {
  const teams = edition.groups.flatMap(group => group.teams);
  const playoffsDrawn = edition.playoffPaths.length > 0;
  const playoffRanks = edition.playoffSeedRanks ?? (playoffsDrawn ? undefined : currentExportSeedRanks(state));
  return {
    code: "EUROQ", editionId: edition.id, seasonYear: edition.tournamentYear, tournamentYear: edition.tournamentYear + 1,
    hosts: edition.hosts, teams,
    stages: [
      grouped("main", "Main round", "GROUPHA", edition.groups, {
        seeding: { ranks: edition.seedRanks, nationsLeagueRanks: edition.nationsLeagueRanks,
          pots: groupPots(edition.groups) },
        rules: { qualifies: { groupWinners: true, runnersUp: edition.hosts.length === 2 ? 9 : edition.groupCount },
          playoff: { perGroupPlace: 3, includeRemainingRunnerUp: edition.hosts.length === 2, to: "playoffs" } }
      }),
      pathsStage("playoffs", "Play-offs", edition.playoffPaths, {
        ranks: playoffRanks, bottomSeeds: edition.playoffBottomSeeds, pots: edition.playoffPots,
        nationsLeagueRanks: edition.playoffNationsLeagueRanks ?? (playoffsDrawn ? undefined : latestUefaNationsLeagueRanks(state)),
        source: playoffsDrawn ? "playoff draw" : "current world ranks and latest completed Nations League edition",
        potRankRanges: potRankRanges(3, 12)
      }, {
        from: "main", pathCount: 3, entrants: 12, winnerPerPath: true, matchKind: "euroQualifier",
        fillRemainingEntrants: { ranking: "nationsLeague", exclude: ["hosts", "directQualifiers", "existingPlayoffTeams"], bottomSeeds: true },
        draw: "rank by world rank with Nations League additions last; one team from each pot per path"
      })
    ]
  };
}

type WorldCupStageConfig = { id: string; label: string };

function worldCupRules(id: string, region: WorldCupConfederation, hostCount: number, mainByes: string[], edition: WorldCupEdition): StageRules {
  const qualify = region === "ICPO" ? 2 : getWorldCupAllocation(region) - hostCount;
  const modernAfc = region === "AFC" && edition.afcFormat === "fiveRounds";
  if (modernAfc && (id === "AFCWCQ3" || id === "AFCWCQ4" || id === "AFCWCQ5")) {
    if (id === "AFCWCQ4" && hostCount === 3) {
      return { entrantsFrom: ["AFCWCQ3"], pairings: "outerByStanding", winnersToIntercontinental: true };
    }
    if (id === "AFCWCQ5") {
      return { entrantsFrom: ["AFCWCQ4"], pairings: "adjacentByStanding", ...(hostCount === 1
        ? { qualifies: { direct: 1, intercontinental: 2 } }
        : { winnersToIntercontinental: true }) };
    }
    const { direct, next } = afcGroupPlaces(id, hostCount);
    return {
      groupCount: id === "AFCWCQ3" ? 3 : 2, teamsPerGroup: id === "AFCWCQ3" ? 6 : 3,
      entrantsFrom: id === "AFCWCQ3" ? [{ stage: "AFCWCQ2", take: "topTwoPerGroup" }] : ["AFCWCQ3"],
      crossGroupOrder: ["groupPlace", "points", "goalDifference", "goalsFor", "seedRank"],
      qualifies: id === "AFCWCQ4" && hostCount === 2
        ? { top: direct, nextToIntercontinental: next } : { top: direct, nextToRound: next }
    };
  }
  switch (id) {
    case "CAFWCQ1": return { winnerAdvancesTo: "CAFWCQ" };
    case "AFCWCQ1": return { winnerAdvancesTo: "AFCWCQ2" };
    case "CCWCQ1": return { winnerAdvancesTo: "CCWCQ2" };
    case "OFCWCQ1": return { pathCount: 1, winnerAdvancesTo: "OFCWCQ2" };
    case "CAFWCQ": return { groupCount: qualify, teamsPerGroup: 6, fixedEntrants: mainByes,
      entrantsFrom: hostCount ? [{ stage: "CAFWCQ1", take: "tieWinners" }] : [],
      qualifies: { perGroup: 1 }, bestRunnersUp: { count: 4, to: "CAFWCQP" } };
    case "CAFWCQP": return { from: "CAFWCQ", take: "bestRunnersUp", entrants: 4,
      pathCount: hostCount ? 2 : 1, winnersToIntercontinental: true };
    case "UEFAWCQM": return { groupCount: 12 - hostCount, qualifies: { perGroup: 1 },
      runnersUpTo: "UEFAWCQP", draw: "balanced pots ranked by Nations League aggregate ranking, falling back to world rank" };
    case "UEFAWCQP": return { from: "UEFAWCQM", take: "runnersUp", pathCount: 4, entrants: 16, winnerPerPath: true,
      fillRemainingEntrants: { ranking: "nationsLeague", exclude: ["hosts", "groupWinners", "runnersUp"], bottomSeeds: true } };
    case "AFCWCQ2": return { groupCount: modernAfc ? 9 : 10, teamsPerGroup: 4, fixedEntrants: mainByes,
      entrantsFrom: [{ stage: "AFCWCQ1", take: "tieWinners" }], advance: { perGroup: 2, to: "AFCWCQ3" } };
    case "CCWCQ2": return { groupCount: 6, teamsPerGroup: edition.concacafRound2GroupSize, fixedEntrants: mainByes,
      entrantsFrom: [{ stage: "CCWCQ1", take: "tieWinners" }], advance: { perGroup: 2, to: "CCWCQ3" } };
    case "AFCWCQ3": case "CCWCQ3": return {
      groupCount: id === "AFCWCQ3" ? 4 : 3, teamsPerGroup: id === "AFCWCQ3" ? 5 : 4,
      entrantsFrom: [{ stage: id === "AFCWCQ3" ? "AFCWCQ2" : "CCWCQ2", take: "topTwoPerGroup" }],
      crossGroupOrder: ["groupPlace", "points", "goalDifference", "goalsFor", "seedRank"],
      qualifies: { top: qualify, nextToIntercontinental: hostCount ? 2 : 1 }
    };
    case "OFCWCQ2": return { groupCount: 2, teamsPerGroup: 4, fixedEntrants: mainByes,
      entrantsFrom: [{ stage: "OFCWCQ1", take: "pathWinner" }], advance: { perGroup: 2, to: "OFCWCQ3" } };
    case "OFCWCQ3": return { from: "OFCWCQ2", take: "topTwoPerGroup", entrants: 4,
      pathCount: hostCount ? 2 : 1, qualifies: { direct: hostCount ? 0 : 1, intercontinental: hostCount ? 2 : 1 } };
    case "SAWCQ": return { groupCount: 1, qualifies: { top: qualify, nextToIntercontinental: hostCount ? 2 : 1 } };
    case "ICPO": return { pathCount: 2, winnerPerPath: true, confederationSeparation: "when possible" };
    default: return {};
  }
}

export function exportWorldCupQualifiers(
  edition: WorldCupEdition, confederation: WorldCupConfederation, configs: WorldCupStageConfig[], state: InternationalState
): CompetitionExport {
  const region = confederation === "ICPO" ? edition.intercontinental : edition.regions[confederation];
  const hostCount = edition.hosts.filter(code => getConfederation(code) === confederation).length;
  const modernAfc = confederation === "AFC" && edition.afcFormat === "fiveRounds";
  const first = region.phases[configs[0]?.id];
  const uefaLeagues = region.phases.UEFAWCQM?.uefaLeagues;
  const firstTeams = new Set(first?.ties.length ? first.ties.flatMap(tie => [tie.team1, tie.team2]) : first?.playoffTeams ?? []);
  const mainByes = region.teams.filter(code => !firstTeams.has(code));
  const stages = configs.flatMap(({ id, label }): CompetitionExportStage[] => {
    if (id === "CAFWCQ1" && hostCount === 0) return [];
    if (confederation === "AFC" && Number(id.at(-1)) > afcLastRound(edition)) return [];
    const phase = region.phases[id];
    const swissMain = id === "UEFAWCQM" && uefaLeagues;
    const swissPlayoff = id === "UEFAWCQP" && uefaLeagues;
    const rules: StageRules = swissMain
      ? { uefaLeagues: { A: uefaLeagues.A.groups, B: uefaLeagues.B.groups, direct: uefaDirectPlaces(edition.hosts) },
          draw: "Nations League aggregate ranks, drawn within each qualifying league" }
      : swissPlayoff
        ? { from: "UEFAWCQM", take: "uefaPlayoffTeams", pathCount: 4, entrants: 16, winnerPerPath: true }
        : worldCupRules(id, confederation, hostCount, mainByes, edition);
    const ranks = phase?.seedRanks ?? (swissPlayoff ? currentExportSeedRanks(state) : edition.seedRanks);
    const nationsLeagueRanks = phase?.nationsLeagueRanks ??
      (id === "UEFAWCQP" && !swissPlayoff && first && !phase?.paths.length ? latestUefaNationsLeagueRanks(state) : undefined);
    const source = phase?.seedRanks ? "stage draw snapshot" : swissPlayoff ? "world ranks at export" : "edition world-rank snapshot";
    if (phase?.ties.length) return [{ ...series(id, label, phase.ties, rules), seeding: { ranks, source } }];
    if (id === "AFCWCQ5" || (id === "AFCWCQ4" && hostCount === 3)) {
      return [series(id, label, [], { ...rules, matchKind: "worldCupQualifier" })];
    }
    if (!phase?.paths.length && (id === "CAFWCQP" || id === "OFCWCQ3") && hostCount > 0) {
      return [{ ...series(id, label, [], { ...rules, pairings: "highestAgainstLowest", matchKind: "worldCupQualifier" }),
        seeding: { ranks, source } }];
    }
    if (phase?.paths.length || ["UEFAWCQP", "CAFWCQP", "OFCWCQ1", "OFCWCQ3", "ICPO"].includes(id)) {
      const paths = phase?.paths ?? [];
      const pathCount = paths.length || Number(rules.pathCount ?? 1);
      const bottomSeeds = phase?.bottomSeeds;
      return [pathsStage(id, label, paths, {
        ranks, nationsLeagueRanks, source, bottomSeeds,
        pots: paths.length ? Array.from({ length: Math.max(...paths.map(path => path.teams.length)) }, (_, index) =>
          paths.flatMap(path => path.teams[index] ? [path.teams[index]] : [])) : undefined,
        potRankRanges: Number(rules.entrants) > 0 ? potRankRanges(pathCount, Number(rules.entrants)) : undefined
      }, { ...rules, pathCount, draw: "oneTeamPerPotPerPath", matchKind: "worldCupQualifier" })];
    }
    if (["CAFWCQ1", "AFCWCQ1", "CCWCQ1"].includes(id)) return [series(id, label, [], rules)];
    const groups = phase?.groups;
    const entrants = groups?.length ? groups.flatMap(group => group.teams) :
      ["AFCWCQ2", "CCWCQ2", "OFCWCQ2", "CAFWCQ"].includes(id) ? mainByes : [];
    const groupCount = groups?.length || Number(rules.groupCount ?? 0);
    const singleRoundRobin = id === "AFCWCQ4" || (id === "CCWCQ2" && edition.concacafRound2GroupSize === 5);
    return [grouped(id, label, swissMain ? "SWISS" : singleRoundRobin ? "GROUP" : "GROUPHA", groups, {
      teams: entrants, seeding: { ranks, nationsLeagueRanks, source, standingsRanks: modernAfc ? ranks : edition.seedRanks,
        pots: swissMain ? [...uefaLeagues.A.pots, ...uefaLeagues.B.pots] : groups?.length ? groupPots(groups) : undefined,
        potRankRanges: groupCount > 0 && Number(rules.teamsPerGroup) > 0
          ? potRankRanges(groupCount, groupCount * Number(rules.teamsPerGroup)) : undefined },
      rules: { ...rules, groupCount, draw: rules.draw ?? "balanced pots ranked by world rank", matchKind: "worldCupQualifier" }
    })];
  });
  return {
    code: confederation === "ICPO" ? "WCQICPO" : `WCQ${confederation}`, editionId: edition.id,
    seasonYear: edition.year, tournamentYear: edition.year + 1, hosts: edition.hosts, teams: region.teams, stages
  };
}

export function exportYouthQualifiers(edition: U20QualifyingEdition): CompetitionExport {
  const regions = Object.values(edition.confederations);
  const stages = regions.flatMap((region): CompetitionExportStage[] => {
    const code = region.confederation;
    if (region.ties.length) return [series(code, code, region.ties, { tieWinnersQualify: true })];
    if (region.knockout.length) return [knockout(code, code, region.knockout, {
      autoQualified: region.autoQualified, winnerQualifies: true, runnerUpTo: "ICPO", laterPairings: "adjacentWinners"
    })];
    return [grouped(code, code, ["UEFA", "CONCACAF"].includes(code) ? "GROUPHA" : "GROUP", region.groups, {
      seeding: { source: "U20 ratings at draw", pots: groupPots(region.groups) },
      rules: {
        tieBreakers: ["points", "goalsFor", "goalDifference", "countryCode"], qualifies: { perGroup: 1 },
        ...(["CONCACAF", "AFC", "CAF"].includes(code) ? { bestRunnerUpTo: "ICPO" } : {})
      }
    })];
  });
  stages.push({ ...knockout("ICPO", "Intercontinental playoff", edition.playoff, {
    entrantsFrom: ["CONCACAF", "CONMEBOL", "AFC", "CAF"], winnerQualifies: true,
    matchKind: "u20Qualifier",
    firstRoundSeeding: { by: "u20Overall", pairs: [[1, 4], [2, 3]] }, laterPairings: "adjacentWinners"
  }), format: "PO" });
  return {
    code: "U20WCQ", editionId: edition.id, seasonYear: edition.year, tournamentYear: edition.year + 1,
    hosts: [], teams: [...new Set(regions.flatMap(region => [...region.teams, ...region.autoQualified]))], stages, youth: true
  };
}

export function exportNationsLeague(edition: NationsLeagueEdition): CompetitionExport {
  const stages = Object.entries(edition.divisions).sort(([a], [b]) => a.localeCompare(b)).map(([division, groups]) => {
    const fixtures = new Map<string, InternationalMatch[][]>();
    for (const match of edition.matches) {
      const info = match.nationsLeagueInfo;
      if (!info || info.leagueDivision !== division) continue;
      const rounds = fixtures.get(info.leagueGroup) ?? [];
      (rounds[info.leagueRound - 1] ??= []).push(match);
      fixtures.set(info.leagueGroup, rounds);
    }
    return grouped(division, `Division ${division}`, edition.format === "swiss" ? "SWISS" : "GROUPHA",
      groups.map(group => ({ ...group, matches: fixtures.get(group.name) ?? [] })), {
        seeding: { pots: edition.drawPots?.[division], source: "Nations League division pots" },
        rules: {
          tieBreakers: ["points", "goalDifference", "goalsFor", "countryCode"],
          divisionOrder: ["groupPlace", "points", "goalDifference", "goalsFor", "countryCode"],
          ...getNationsLeagueMovement(edition, division)
        }
      });
  });
  return {
    code: `NL${edition.confederation}`, editionId: edition.id, seasonYear: edition.year, tournamentYear: edition.year,
    hosts: [], teams: stages.flatMap(stage => stage.teams), stages
  };
}

export function currentExportSeedRanks(state: InternationalState): Seeds {
  return Object.fromEntries(computeRankings(state).map(row => [row.code, row.rank]));
}

export function competitionExportPayload(competition: CompetitionExport, state: InternationalState, stage?: CompetitionExportStage): CompetitionFile {
  const teams = stage ? stage.teams : [
    ...new Set([...competition.teams, ...competition.hosts, ...competition.stages.flatMap(item => item.teams)])
  ];
  const olympicSquads = competition.code === "OLY"
    ? state.olympics.editions.find(edition => edition.id === competition.editionId)?.squads : undefined;
  return {
    format: "international-soccer-simulator-competition",
    version: 1,
    scope: stage ? "stage" : "competition",
    code: competition.code,
    editionId: competition.editionId,
    seasonYear: competition.seasonYear,
    tournamentYear: competition.tournamentYear,
    hosts: competition.hosts,
    teamCategory: olympicSquads ? "olympics" : competition.youth ? "u20" : "senior",
    ratingsAsOf: "export",
    teams: teams.map(code => ({
      code, name: getNationName(code), confederation: getConfederation(code),
      overall: olympicSquads?.[code]?.overall ?? (competition.youth ? state.nations[code]?.u20.overall : state.nations[code]?.overall) ?? null
    })),
    stages: (stage ? [stage] : competition.stages).map(item => ({
      number: competition.stages.indexOf(item) + 1,
      ...item
    }))
  };
}

export function competitionExportFilename(competition: CompetitionExport, stage?: CompetitionExportStage, date = new Date()): string {
  const stageSuffix = stage ? `_${competition.stages.indexOf(stage) + 1}` : "";
  return `${competition.code}${stageSuffix}_${exportTimestamp(date)}.comp.json`;
}
