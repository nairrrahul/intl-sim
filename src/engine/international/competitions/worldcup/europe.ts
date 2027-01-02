import { getConfederation, getCountriesByRegion } from "../../../nations/nations";
import { getCompetitivelyEligibleTeams, isInternationalTeamCompetitivelyEligible } from "../eligibility";
import { getWorldCupAllocation } from "./allocations";
import { getNationsLeagueDivisionHistory } from "../nationsLeague";
import { pickRandom } from "../../../shared/random";
import { createWorldCupPhase, drawPaths, getStandings } from "./utils";
import { drawUefaQualifyingLeague } from "./europeDraw";
import type { NationsLeagueEdition } from "../nationsLeague";
import type { WorldCupEdition, WorldCupRegionalQualifying } from "./types";

export function uefaDirectPlaces(hosts: string[]): number {
  return 12 - hosts.filter(host => getConfederation(host) === "UEFA").length;
}

type Standing = Pick<ReturnType<typeof getStandings>[number], "code" | "points" | "goalDifference" | "goalsFor">;

export function rankUefaLeague<Row extends Standing>(tables: { name: string; rows: Row[] }[], ranks: Record<string, number>) {
  return tables.flatMap(({ name, rows }) => rows.map((row, index) => ({ ...row, group: name, place: index + 1 })))
    .sort((a, b) => a.place - b.place || b.points - a.points || b.goalDifference - a.goalDifference ||
      b.goalsFor - a.goalsFor || (ranks[a.code] ?? Number.MAX_SAFE_INTEGER) - (ranks[b.code] ?? Number.MAX_SAFE_INTEGER) ||
      a.code.localeCompare(b.code));
}

export function selectUefaQualifiers(leagueA: string[], leagueB: string[], hosts: string[], directCount: number) {
  const homeTeams = new Set(hosts);
  const eligibleA = leagueA.filter(team => !homeTeams.has(team));
  const playoffEnd = directCount + 12;
  return {
    direct: eligibleA.slice(0, directCount),
    playoffA: eligibleA.slice(directCount, playoffEnd),
    nextBestA: eligibleA[playoffEnd],
    playoffB: leagueB.filter(team => !homeTeams.has(team)).slice(0, 4)
  };
}

export function createEuropeQualifying(
  edition: WorldCupEdition,
  nationsLeagueEditions: NationsLeagueEdition[]
): void {
  const teams = getCompetitivelyEligibleTeams(
    getCountriesByRegion("UEFA").map(nation => nation.code),
    edition.year
  );
  const aggregate = getNationsLeagueDivisionHistory(
    nationsLeagueEditions.filter(item => item.confederation === "UEFA")
  ).rows;
  const aggregateRanks = Object.fromEntries(aggregate.map(row => [row.code, row.aggregateRank]));
  if (teams.length !== 54 && teams.length !== 55) throw new Error(`UEFA qualifying expects 54 or 55 teams; found ${teams.length}.`);
  const fallback = Number.MAX_SAFE_INTEGER;
  teams.sort((a, b) => (aggregateRanks[a] ?? fallback) - (aggregateRanks[b] ?? fallback) ||
    (edition.seedRanks[a] ?? fallback) - (edition.seedRanks[b] ?? fallback) || a.localeCompare(b));
  const potSeedRanks = Object.fromEntries(teams.map((code, index) => [code, index + 1]));
  const a = drawUefaQualifyingLeague("A", teams.slice(0, 36), edition.hosts);
  const b = drawUefaQualifyingLeague("B", teams.slice(36), edition.hosts);
  edition.regions.UEFA = {
    confederation: "UEFA", teams,
    phases: { UEFAWCQM: {
      ...createWorldCupPhase({ groups: [...a.groups, ...b.groups] }, potSeedRanks),
      nationsLeagueRanks: aggregateRanks,
      uefaLeagues: {
        A: { groups: a.groups.map(group => group.name), pots: a.pots },
        B: { groups: b.groups.map(group => group.name), pots: b.pots }
      }
    } },
    qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: []
  };
}

export function completeEuropeQualifying(
  edition: WorldCupEdition, nationsLeagueEditions: NationsLeagueEdition[], worldRanks: Record<string, number>
): void {
  const region = edition.regions.UEFA;
  const phase = region.phases.UEFAWCQM;
  if (!phase) throw new Error("UEFA World Cup qualifying was not initialized.");
  if (phase.uefaLeagues) {
    const standings = phase.groups.map(group => ({ name: group.name, rows: getStandings(group, edition.seedRanks) }));
    const order = (league: "A" | "B") => rankUefaLeague(
      standings.filter(table => phase.uefaLeagues?.[league].groups.includes(table.name)), edition.seedRanks
    ).map(row => row.code);
    const { direct, playoffA, nextBestA, playoffB } = selectUefaQualifiers(
      order("A"), order("B"), edition.hosts, uefaDirectPlaces(edition.hosts)
    );
    const hasUefaHost = edition.hosts.some(host => getConfederation(host) === "UEFA");
    if (hasUefaHost) {
      const candidates = playoffA.slice(0, 3);
      if (candidates.length !== 3) throw new Error("UEFA World Cup playoff needs three League A candidates for ICPO.");
      if (!nextBestA) throw new Error("UEFA World Cup playoff is missing its next-best League A replacement.");
      const icpoTeam = pickRandom(candidates);
      playoffA.splice(playoffA.indexOf(icpoTeam), 1, nextBestA);
      region.intercontinental = [icpoTeam];
    }
    publishEuropeQualifiers(edition, direct, playoffA, playoffB, worldRanks);
    return;
  }

  // Qualifying rounds already drawn in older saves finish under their original rules.
  const standings = phase.groups.map(group => getStandings(group, edition.seedRanks));
  const direct = standings.map(rows => rows[0].code);
  const runners = standings.map(rows => rows[1].code);
  const additionalCount = getWorldCupAllocation("UEFA") - runners.length;
  const excluded = new Set([...edition.hosts, ...direct, ...runners]);
  const aggregate = getNationsLeagueDivisionHistory(
    nationsLeagueEditions.filter(item => item.confederation === "UEFA")
  ).rows;
  const bottomSeeds = aggregate.filter(row =>
    !excluded.has(row.code) && isInternationalTeamCompetitivelyEligible(row.code, edition.year)
  ).slice(0, additionalCount)
    .map(row => row.code);
  if (bottomSeeds.length !== additionalCount) {
    throw new Error(`UEFA World Cup playoff needs ${additionalCount} Nations League seeds; found ${bottomSeeds.length}.`);
  }
  publishEuropeQualifiers(edition, direct, runners, bottomSeeds, edition.seedRanks,
    Object.fromEntries(aggregate.map(row => [row.code, row.aggregateRank])));
}

function publishEuropeQualifiers(
  edition: WorldCupEdition, direct: string[], upperSeeds: string[], bottomSeeds: string[],
  ranks: Record<string, number>, nationsLeagueRanks?: Record<string, number>
): void {
  const region = edition.regions.UEFA;
  const phase = region.phases.UEFAWCQM;
  const playoffTeams = [...upperSeeds, ...bottomSeeds];
  if (playoffTeams.length !== 16) throw new Error(`UEFA World Cup playoff must have 16 teams; found ${playoffTeams.length}.`);
  region.qualified = direct;
  region.playoffQualifiers = playoffTeams;
  region.playoffBottomSeeds = bottomSeeds;
  phase.qualifiers = direct;
  phase.playoffTeams = playoffTeams;
  phase.bottomSeeds = bottomSeeds;
  phase.completed = true;
  const playoff = createWorldCupPhase({ paths: drawPaths(playoffTeams, 4, ranks, bottomSeeds) }, ranks);
  if (nationsLeagueRanks) playoff.nationsLeagueRanks = nationsLeagueRanks;
  playoff.playoffTeams = playoffTeams;
  playoff.bottomSeeds = bottomSeeds;
  region.phases.UEFAWCQP = playoff;
}

export function completeEuropePlayoff(edition: WorldCupEdition): void {
  const region = edition.regions.UEFA;
  const phase = region.phases.UEFAWCQP;
  if (!phase) throw new Error("UEFA World Cup playoff was not initialized.");
  const winners = phase.paths.map(path => path.bracket.rounds.at(-1)?.[0]?.winner);
  if (winners.some(winner => !winner)) throw new Error("UEFA World Cup playoff paths are incomplete.");
  region.qualified = [...region.qualified, ...winners as string[]];
  phase.playoffComplete = true;
  phase.completed = true;
}

export function createEuropeRegion(): WorldCupRegionalQualifying {
  return { confederation: "UEFA", teams: [], phases: {}, qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: [] };
}
