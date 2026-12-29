import { getCountriesByRegion } from "../../../nations/nations";
import { getCompetitivelyEligibleTeams } from "../eligibility";
import { createWorldCupPhase, createBalancedGroups, getStandings, makeTies, getThirdRoundQualification } from "./utils";
import type { WorldCupEdition, WorldCupRegionalQualifying } from "./types";

const rankedTeams = (teams: string[], ranks: Record<string, number>) =>
  [...teams].sort((a, b) => (ranks[a] ?? Number.MAX_SAFE_INTEGER) - (ranks[b] ?? Number.MAX_SAFE_INTEGER));

export function createConcacafQualifying(edition: WorldCupEdition, year: number, windowId: string): void {
  const teams = getCompetitivelyEligibleTeams(
    getCountriesByRegion("CONCACAF").map(nation => nation.code),
    edition.year
  )
    .filter(code => !edition.hosts.includes(code));
  const preliminaryCount = (teams.length - 6 * edition.concacafRound2GroupSize) * 2;
  const ranked = rankedTeams(teams, edition.seedRanks);
  const preliminaryTeams = ranked.slice(-preliminaryCount);
  const ties = makeTies(preliminaryTeams, `CCWCQ1-${edition.year}`, year, windowId);
  edition.regions.CONCACAF = {
    confederation: "CONCACAF", teams, phases: { CCWCQ1: createWorldCupPhase({ ties }, edition.seedRanks) },
    qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: []
  };
  const phase = edition.regions.CONCACAF.phases.CCWCQ1;
  phase.playoffTeams = preliminaryTeams;
}

export function completeConcacafPreliminary(edition: WorldCupEdition): void {
  const region = edition.regions.CONCACAF;
  const preliminary = region.phases.CCWCQ1;
  if (!preliminary) throw new Error("CONCACAF first qualifying round was not initialized.");
  const winners = preliminary.ties.map(tie => tie.winner).filter((team): team is string => team !== null);
  if (winners.length !== preliminary.ties.length) throw new Error("CONCACAF first qualifying round is incomplete.");
  const byes = region.teams.filter(team => !preliminary.playoffTeams.includes(team));
  const entrants = [...byes, ...winners];
  if (entrants.length !== 6 * edition.concacafRound2GroupSize) {
    throw new Error(`Unexpected CONCACAF second-round field of ${entrants.length} teams.`);
  }
  const groups = createBalancedGroups(entrants, 6, edition.seedRanks, 0, edition.concacafRound2GroupSize === 4);
  region.phases.CCWCQ2 = createWorldCupPhase({ groups }, edition.seedRanks);
  preliminary.completed = true;
  preliminary.qualifiers = winners;
}

export function completeConcacafSecondRound(edition: WorldCupEdition): void {
  const region = edition.regions.CONCACAF;
  const phase = region.phases.CCWCQ2;
  if (!phase) throw new Error("CONCACAF second qualifying round was not initialized.");
  const teams = phase.groups.flatMap(group => getStandings(group, edition.seedRanks).slice(0, 2).map(row => row.code));
  if (teams.length !== 12) throw new Error(`CONCACAF second round produced ${teams.length} third-round qualifiers.`);
  region.phases.CCWCQ3 = createWorldCupPhase({ groups: createBalancedGroups(teams, 3, edition.seedRanks) }, edition.seedRanks);
  phase.qualifiers = teams;
  phase.completed = true;
}

export function completeConcacafThirdRound(edition: WorldCupEdition): void {
  const region = edition.regions.CONCACAF;
  const phase = region.phases.CCWCQ3;
  if (!phase) throw new Error("CONCACAF third qualifying round was not initialized.");
  const { direct, intercontinental } = getThirdRoundQualification(edition, "CONCACAF", phase.groups);
  region.qualified = direct;
  region.intercontinental = intercontinental;
  phase.qualifiers = [...region.qualified];
  phase.playoffTeams = [...region.intercontinental];
  phase.completed = true;
}

export function createConcacafRegion(): WorldCupRegionalQualifying {
  return { confederation: "CONCACAF", teams: [], phases: {}, qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: [] };
}
