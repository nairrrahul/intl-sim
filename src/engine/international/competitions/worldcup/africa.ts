import { getCountriesByRegion } from "../../../nations/nations";
import { getCompetitivelyEligibleTeams } from "../eligibility";
import { getWorldCupAllocation } from "./allocations";
import { createWorldCupPhase, createBalancedGroups, drawPaths, getStandings, makeTies, rankGroupPlaces } from "./utils";
import type { WorldCupEdition, WorldCupRegionalQualifying } from "./types";

const rankedTeams = (teams: string[], ranks: Record<string, number>) =>
  [...teams].sort((a, b) => (ranks[a] ?? Number.MAX_SAFE_INTEGER) - (ranks[b] ?? Number.MAX_SAFE_INTEGER));

export function createAfricaPreliminary(edition: WorldCupEdition, year: number, windowId: string): void {
  const teams = getCompetitivelyEligibleTeams(
    getCountriesByRegion("CAF").map(nation => nation.code),
    edition.year
  )
    .filter(code => !edition.hosts.includes(code));
  const hostCount = edition.hosts.filter(code =>
    getCountriesByRegion("CAF").some(nation => nation.code === code)
  ).length;
  const groupCount = getWorldCupAllocation("CAF") - hostCount;
  const mainRoundTeamCount = groupCount * 6;
  const preliminaryTeamCount = (teams.length - mainRoundTeamCount) * 2;
  const region: WorldCupRegionalQualifying = {
    confederation: "CAF", teams, phases: {},
    qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: []
  };
  edition.regions.CAF = region;

  if (hostCount === 0) {
    if (teams.length !== mainRoundTeamCount) {
      throw new Error(`CAF qualifying needs ${mainRoundTeamCount} teams for nine groups of six; received ${teams.length}.`);
    }
    region.phases.CAFWCQ1 = createWorldCupPhase({ bye: true }, edition.seedRanks);
    region.phases.CAFWCQ = createWorldCupPhase({ groups: createBalancedGroups(teams, groupCount, edition.seedRanks) }, edition.seedRanks);
    return;
  }
  if (preliminaryTeamCount < 2 || preliminaryTeamCount > teams.length || preliminaryTeamCount % 2 !== 0) {
    throw new Error(`CAF preliminary round cannot reduce ${teams.length} teams to ${mainRoundTeamCount} main-round places.`);
  }

  const preliminaryTeams = rankedTeams(teams, edition.seedRanks).slice(-preliminaryTeamCount);
  const preliminary = createWorldCupPhase({
    ties: makeTies(preliminaryTeams, `CAFWCQ1-${edition.year}`, year, windowId)
  }, edition.seedRanks);
  region.phases.CAFWCQ1 = preliminary;
  preliminary.playoffTeams = preliminaryTeams;
}

export function completeAfricaPreliminary(edition: WorldCupEdition): void {
  const region = edition.regions.CAF;
  const preliminary = region.phases.CAFWCQ1;
  if (!preliminary) throw new Error("CAF preliminary qualifying round was not initialized.");
  const winners = preliminary.ties.map(tie => tie.winner).filter((team): team is string => team !== null);
  if (winners.length !== preliminary.ties.length) throw new Error("CAF preliminary qualifying round is incomplete.");
  const groupCount = getWorldCupAllocation("CAF") - edition.hosts.filter(code =>
    getCountriesByRegion("CAF").some(nation => nation.code === code)
  ).length;
  const remaining = region.teams.filter(team => !preliminary.playoffTeams.includes(team));
  const mainRoundTeams = [...remaining, ...winners];
  if (mainRoundTeams.length !== groupCount * 6) {
    throw new Error(`CAF preliminary round produced ${mainRoundTeams.length} main-round teams; expected ${groupCount * 6}.`);
  }
  region.phases.CAFWCQ = createWorldCupPhase({ groups: createBalancedGroups(mainRoundTeams, groupCount, edition.seedRanks) }, edition.seedRanks);
  preliminary.completed = true;
  preliminary.qualifiers = winners;
}

export function completeAfricaQualifying(edition: WorldCupEdition, year: number, windowId: string): void {
  const region = edition.regions.CAF;
  const phase = region.phases.CAFWCQ;
  if (!phase) throw new Error("CAF World Cup qualifying was not initialized.");
  region.qualified = phase.groups.map(group => getStandings(group, edition.seedRanks)[0].code);
  const runners = rankGroupPlaces(phase.groups, 2, edition.seedRanks, true)
    .sort((a, b) => b.points - a.points || b.goalDifference - a.goalDifference ||
      b.goalsFor - a.goalsFor ||
      (edition.seedRanks[a.code] ?? Number.MAX_SAFE_INTEGER) - (edition.seedRanks[b.code] ?? Number.MAX_SAFE_INTEGER))
    .slice(0, 4);
  phase.qualifiers = [...region.qualified];
  phase.playoffTeams = runners.map(row => row.code);
  phase.completed = true;
  if (edition.hosts.some(code => getCountriesByRegion("CAF").some(nation => nation.code === code))) {
    region.phases.CAFWCQP = createWorldCupPhase({ ties: makeTies(
      runners.map(row => row.code).sort((a, b) =>
        (edition.seedRanks[a] ?? Number.MAX_SAFE_INTEGER) - (edition.seedRanks[b] ?? Number.MAX_SAFE_INTEGER)),
      `CAFWCQP-${edition.year}`, year, windowId)
    }, edition.seedRanks);
  } else {
    region.phases.CAFWCQP = createWorldCupPhase({ paths: drawPaths(runners.map(row => row.code), 1, edition.seedRanks) }, edition.seedRanks);
  }
}

export function completeAfricaPlayoff(edition: WorldCupEdition): void {
  const region = edition.regions.CAF;
  const phase = region.phases.CAFWCQP;
  if (!phase) throw new Error("CAF World Cup playoff was not initialized.");
  if (edition.hosts.some(code => getCountriesByRegion("CAF").some(nation => nation.code === code))) {
    region.intercontinental = phase.ties.map(tie => tie.winner).filter((team): team is string => team !== null);
  } else {
    region.intercontinental = phase.paths.map(path => path.bracket.rounds.at(-1)?.[0]?.winner)
      .filter((team): team is string => team !== undefined && team !== null);
  }
  phase.playoffComplete = true;
  phase.completed = true;
}

export function createAfricaRegion(): WorldCupRegionalQualifying {
  return { confederation: "CAF", teams: [], phases: {}, qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: [] };
}
