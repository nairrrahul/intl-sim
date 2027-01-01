import { getConfederation } from "../../nations/nations";
import { getYouthNationCode } from "../../players/nationality";
import type { Player } from "../../players/types";
import { pickRandom, shuffledCopy } from "../../shared/random";
import hostOptions from "../data/tournament_hosts.json";
import { buildU20SquadState, createEmptySquadState, U20_SUBSTITUTE_COUNT } from "../squads";
import { rankByOverall, selectAvailableXI, selectBestOptimizedSquad } from "../squads/squadSelection";
import type { InternationalState, SquadState } from "../types";
import { createInternationalCupGroupMatches, drawInternationalCupGroups, type InternationalCompetitionEdition } from "./cupCommon";
import { isInternationalTeamCompetitivelyEligible } from "./eligibility";
import { getFixedInternationalCompetitionHosts, recordInternationalCompetitionHosts } from "./fixedHosts";

const FIRST_YEAR = 2028;
const INTERVAL = 4;
const SLOTS = { UEFA: 4, CAF: 3, CONCACAF: 3, OFC: 1, CONMEBOL: 2, AFC: 3 };
const FIRST_POOLS: Record<string, string[]> = {
  UEFA: ["ESP", "FRA", "GER", "NOR", "POR", "GRE", "CZE", "ITA"],
  CAF: ["MAR", "EGY", "MLI", "COD", "GHA", "NGA"],
  CONCACAF: ["USA", "MEX", "CAN"],
  OFC: ["NZL"],
  CONMEBOL: ["ARG", "BRA", "COL"],
  AFC: ["JPN", "KOR", "AUS", "UZB", "IRQ"]
};

export interface OlympicsEdition extends InternationalCompetitionEdition {
  squads: Record<string, SquadState>;
}

export function isOlympicsWindow(season: number, windowId: string): boolean {
  return windowId === "IW6" && season + 1 >= FIRST_YEAR && (season + 1 - FIRST_YEAR) % INTERVAL === 0;
}

export function getOlympicsEdition(state: InternationalState, season: number): OlympicsEdition {
  const edition = state.olympics.editions.findLast(item => item.year === season);
  if (!edition) throw new Error(`No Olympic draw for ${season + 1}.`);
  return edition;
}

function chooseHost(state: InternationalState, season: number): string {
  const year = season + 1;
  const fixed = getFixedInternationalCompetitionHosts("OLY", year, state.fixedCompetitionHosts);
  const eligible = (code: string) => state.nations[code] && isInternationalTeamCompetitivelyEligible(code, season);
  if (fixed) {
    if (fixed.length !== 1 || !eligible(fixed[0])) throw new Error(`Invalid Olympic host for ${year}.`);
    return fixed[0];
  }
  const adjacent = [year - INTERVAL, year + INTERVAL].map(y => state.fixedCompetitionHosts.OLY?.[y]);
  return pickRandom(hostOptions.OLY.filter(code => eligible(code) && !adjacent.includes(code)));
}

export function selectOlympicTeams(state: InternationalState, season: number, host: string): string[] {
  const latest = state.u20WorldCup.editions.findLast(edition => edition.completed && edition.year <= season);
  const ranking = latest?.actualRanking?.flatMap(tier => tier.teams) ?? [];
  const field = [host];
  for (const [region, slots] of Object.entries(SLOTS)) {
    const needed = slots - Number(getConfederation(host) === region);
    const candidates = season + 1 === FIRST_YEAR ? shuffledCopy(FIRST_POOLS[region]) : ranking;
    const available = (code: string) => code !== host && getConfederation(code) === region &&
      isInternationalTeamCompetitivelyEligible(code, season);
    const qualifiers = candidates.filter(available).slice(0, needed);
    // Older saves can lack a U20 finals edition or have too few entrants from a region.
    if (qualifiers.length < needed) {
      const reserves = Object.values(state.nations)
        .filter(nation => available(nation.code) && !qualifiers.includes(nation.code))
        .sort((a, b) => b.u20.overall - a.u20.overall || a.code.localeCompare(b.code));
      qualifiers.push(...reserves.slice(0, needed - qualifiers.length).map(nation => nation.code));
    }
    field.push(...qualifiers);
  }
  return field;
}

/** Only the top three overage candidates compete for a place in the normal youth XI and bench. */
export function buildOlympicSquad(available: Player[]): SquadState {
  const overage = rankByOverall(available.filter(player => player.age >= 23)).slice(0, 3);
  const pool = [...available.filter(player => player.age < 23), ...overage];
  const squad = buildU20SquadState(pool, createEmptySquadState());
  if (squad.formed) return squad;

  // Some 2028 pools lack a specialist or a full bench. Keep both eligibility limits intact.
  const formation = selectBestOptimizedSquad(pool, "xi")?.formation ?? "4-4-2";
  const { starters, bench, overall } = selectAvailableXI(pool, formation);
  return {
    formed: true, formationLocked: false, formation, overall,
    startingXI: starters.map(player => player.id),
    substitutes: rankByOverall(bench).slice(0, U20_SUBSTITUTE_COUNT).map(player => player.id)
  };
}

/** Draw after the June senior call-ups. Store the actual rosters with the edition for later seasons. */
export function createOlympicsEdition(
  state: InternationalState, season: number, windowId: string, players: Player[], callUps: Record<string, string[]>
): OlympicsEdition {
  const host = chooseHost(state, season);
  const teams = selectOlympicTeams(state, season, host);
  const senior = new Set(Object.values(callUps).flat());
  const pools = new Map(teams.map(code => [code, [] as Player[]]));
  for (const player of players) {
    if (!player.isRetired && !senior.has(player.id)) pools.get(getYouthNationCode(player))?.push(player);
  }
  const squads = Object.fromEntries([...pools].map(([code, pool]) => [code, buildOlympicSquad(pool)]));
  const ranked = [...teams].sort((a, b) => squads[b].overall - squads[a].overall || a.localeCompare(b));
  const seedRanks = Object.fromEntries(ranked.map((code, index) => [code, index + 1]));
  const { pots, groups } = drawInternationalCupGroups(teams, [host], seedRanks);
  const edition: OlympicsEdition = {
    id: `OLY-${season}-${windowId}`, year: season, windowId, hosts: [host], teams, squads, seedRanks, pots,
    groups: groups.map((group, index) => {
      const name = "ABCD"[index];
      return { name, teams: group, matches: createInternationalCupGroupMatches(group, name, season, windowId, "olympics") };
    }),
    knockout: null, completed: false, winner: null, runnerUp: null, semifinalists: []
  };
  state.olympics.editions.push(edition);
  recordInternationalCompetitionHosts(state.fixedCompetitionHosts, "OLY", season + 1, [host]);
  return edition;
}
