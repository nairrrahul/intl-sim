import { getConfederation, getCountriesByRegion } from "../../../nations/nations";
import { pairKnockoutWinners } from "../../../shared/knockout24";
import { getInternationalWindowType, getNextCompetitionWindow } from "../../calendar/windowCalendar";
import { getCompetitivelyEligibleTeams } from "../eligibility";
import { createWorldCupPhase, createBalancedGroups, getStandings, makeTies, getThirdRoundQualification, rankWorldCupGroups } from "./utils";
import type { WorldCupEdition, WorldCupPhase, WorldCupRegionalQualifying } from "./types";

export function afcHostCount(edition: WorldCupEdition): number {
  return edition.hosts.filter(code => getConfederation(code) === "AFC").length;
}

export function afcLastRound(edition: WorldCupEdition): number {
  return edition.afcFormat === "threeRounds" ? 3 : afcHostCount(edition) >= 2 ? 4 : 5;
}

/** Round 4 has groups only with zero, one or two AFC hosts. */
export function afcGroupPlaces(round: "AFCWCQ3" | "AFCWCQ4", hosts: number) {
  if (round === "AFCWCQ3") return hosts === 3 ? { direct: 5, next: 4 } : { direct: 6, next: 6 };
  return { direct: hosts === 0 ? 2 : 0, next: hosts === 1 ? 4 : 2 };
}

export function afcGroupResults(edition: WorldCupEdition, round: "AFCWCQ3" | "AFCWCQ4") {
  const phase = edition.regions.AFC.phases[round];
  const ranked = rankWorldCupGroups(phase.groups, phase.seedRanks ?? edition.seedRanks);
  const { direct, next } = afcGroupPlaces(round, afcHostCount(edition));
  return { direct: ranked.slice(0, direct), next: ranked.slice(direct, direct + next) };
}

function secondRoundSize(edition: WorldCupEdition) {
  return edition.afcFormat === "threeRounds" ? 40 : 36;
}

const rankedTeams = (teams: string[], ranks: Record<string, number>) =>
  [...teams].sort((a, b) => (ranks[a] ?? Number.MAX_SAFE_INTEGER) - (ranks[b] ?? Number.MAX_SAFE_INTEGER));

const realLifeSeededPreliminaryTeams = [
  "TKM", "YEM", "SIN", "HKG", "MYA", "AFG", "MDV", "CAM", "TPE", "NEP"
];
const realLifeUnseededPreliminaryTeams = [
  "BAN", "SRI", "LAO", "MNG", "BHU", "MAC", "BRU", "PAK", "TLS", "GUM"
];

export function createAsiaQualifying(
  edition: WorldCupEdition,
  year: number,
  windowId: string,
  realLifeGroups = false
): void {
  const teams = getCompetitivelyEligibleTeams(
    getCountriesByRegion("AFC").map(nation => nation.code),
    edition.year
  )
    .filter(code => !edition.hosts.includes(code));
  const preliminaryCount = (teams.length - secondRoundSize(edition)) * 2;
  const realLifePreliminaryTeams = [
    ...rankedTeams(realLifeSeededPreliminaryTeams, edition.seedRanks),
    ...rankedTeams(realLifeUnseededPreliminaryTeams, edition.seedRanks)
  ];
  const useRealLifeDraw = realLifeGroups &&
    realLifePreliminaryTeams.length === preliminaryCount &&
    realLifePreliminaryTeams.every(team => teams.includes(team));
  const preliminaryTeams = useRealLifeDraw
    ? realLifePreliminaryTeams
    : rankedTeams(teams, edition.seedRanks).slice(-preliminaryCount);
  const phase = createWorldCupPhase({
    ties: makeTies(preliminaryTeams, `AFCWCQ1-${edition.year}`, year, windowId)
  }, edition.seedRanks);
  phase.playoffTeams = preliminaryTeams;
  if (useRealLifeDraw) phase.realLifeDraw = true;
  edition.regions.AFC = {
    confederation: "AFC", teams, phases: { AFCWCQ1: phase },
    qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: []
  };
}

export function completeAsiaPreliminary(edition: WorldCupEdition): void {
  const region = edition.regions.AFC;
  const phase = region.phases.AFCWCQ1;
  if (!phase) throw new Error("AFC first qualifying round was not initialized.");
  const winners = phase.ties.map(tie => tie.winner).filter((team): team is string => team !== null);
  if (winners.length !== phase.ties.length) throw new Error("AFC first qualifying round is incomplete.");
  const remaining = region.teams.filter(team => !phase.playoffTeams.includes(team));
  const entrants = [...remaining, ...winners];
  if (entrants.length !== secondRoundSize(edition)) throw new Error("Unexpected AFC second-round field size.");
  const drawRanks = phase.realLifeDraw
    ? Object.fromEntries([
      ...rankedTeams(remaining, edition.seedRanks),
      ...rankedTeams(winners, edition.seedRanks)
    ].map((team, rank) => [team, rank]))
    : edition.seedRanks;
  region.phases.AFCWCQ2 = createWorldCupPhase({
    groups: createBalancedGroups(entrants, entrants.length / 4, drawRanks)
  }, edition.seedRanks);
  phase.completed = true;
  phase.qualifiers = winners;
}

export function completeAsiaSecondRound(edition: WorldCupEdition): void {
  const region = edition.regions.AFC;
  const phase = region.phases.AFCWCQ2;
  if (!phase) throw new Error("AFC second qualifying round was not initialized.");
  const legacy = edition.afcFormat === "threeRounds";
  const ranks = legacy ? edition.seedRanks : phase.seedRanks ?? edition.seedRanks;
  const teams = phase.groups.flatMap(group => getStandings(group, ranks).slice(0, 2).map(row => row.code));
  if (teams.length !== secondRoundSize(edition) / 2) throw new Error(`AFC second round produced ${teams.length} third-round qualifiers.`);
  region.phases.AFCWCQ3 = createWorldCupPhase({ groups: createBalancedGroups(teams, legacy ? 4 : 3, edition.seedRanks) }, edition.seedRanks);
  phase.qualifiers = teams;
  phase.completed = true;
}

function drawAsiaTies(edition: WorldCupEdition, round: "AFCWCQ4" | "AFCWCQ5", teams: string[], year: number, windowId: string) {
  const slot = getNextCompetitionWindow(year, windowId, (y, id) => getInternationalWindowType("AFC", y, id) === round);
  // Round 4 pairs the remaining runner-up with the worst third. Round 5 pairs like finishes.
  const ties = makeTies(teams, `${round}-${edition.year}`, slot.year, slot.windowId,
    round === "AFCWCQ5" ? pairKnockoutWinners : undefined);
  return createWorldCupPhase({ ties }, edition.seedRanks);
}

export function completeAsiaThirdRound(edition: WorldCupEdition, year: number, windowId: string): void {
  const region = edition.regions.AFC;
  const phase = region.phases.AFCWCQ3;
  if (!phase) throw new Error("AFC third qualifying round was not initialized.");
  if (edition.afcFormat === "threeRounds") {
    const { direct, intercontinental } = getThirdRoundQualification(edition, "AFC", phase.groups);
    region.qualified = direct;
    region.intercontinental = intercontinental;
    phase.playoffTeams = [...intercontinental];
  } else {
    const { direct, next } = afcGroupResults(edition, "AFCWCQ3");
    region.qualified = direct;
    phase.playoffTeams = next;
    region.phases.AFCWCQ4 = afcHostCount(edition) === 3
      ? drawAsiaTies(edition, "AFCWCQ4", next, year, windowId)
      : createWorldCupPhase({ groups: createBalancedGroups(next, 2, edition.seedRanks, 0, false) }, edition.seedRanks);
  }
  phase.qualifiers = [...region.qualified];
  phase.completed = true;
}

function tieWinners(phase: WorldCupPhase): string[] {
  return phase.ties.map(tie => {
    if (!tie.winner) throw new Error(`AFC qualifying tie ${tie.id} is incomplete.`);
    return tie.winner;
  });
}

export function completeAsiaFourthRound(edition: WorldCupEdition, year: number, windowId: string): void {
  const region = edition.regions.AFC;
  const phase = region.phases.AFCWCQ4;
  const { direct, next } = phase.format === "ties"
    ? { direct: [], next: tieWinners(phase) }
    : afcGroupResults(edition, "AFCWCQ4");
  phase.qualifiers = direct;
  phase.playoffTeams = next;
  phase.completed = true;
  region.qualified.push(...direct);
  if (afcLastRound(edition) === 4) region.intercontinental = [...next];
  else region.phases.AFCWCQ5 = drawAsiaTies(edition, "AFCWCQ5", next, year, windowId);
}

export function completeAsiaFifthRound(edition: WorldCupEdition): void {
  const region = edition.regions.AFC;
  const phase = region.phases.AFCWCQ5;
  const winners = tieWinners(phase);
  if (afcHostCount(edition) === 1) {
    const first = phase.ties[0];
    const loser = first.team1 === winners[0] ? first.team2 : first.team1;
    phase.qualifiers = [winners[0]];
    phase.playoffTeams = [loser, winners[1]];
  } else {
    phase.playoffTeams = winners;
  }
  region.qualified.push(...phase.qualifiers);
  region.intercontinental = [...phase.playoffTeams];
  phase.completed = true;
}

export function createAsiaRegion(): WorldCupRegionalQualifying {
  return { confederation: "AFC", teams: [], phases: {}, qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: [] };
}
