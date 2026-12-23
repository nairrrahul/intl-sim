import { shuffledCopy } from "../../shared/random";
import type { LeagueSchedule } from "../../shared/bracketTypes";
import type { NationsLeagueGroup } from "./nationsLeague";

export const UEFA_SWISS_DIVISIONS = ["A", "B", "C"] as const;
export const UEFA_SWISS_POT_SIZE = 6;
export const UEFA_SWISS_GROUP_COUNT = 3;
export const UEFA_SWISS_GROUP_SIZE = 6;

export function drawSwissNationsLeagueGroups(pots: string[][]): NationsLeagueGroup[] {
  const shuffled = pots.map(shuffledCopy);
  return Array.from({ length: UEFA_SWISS_GROUP_COUNT }, (_, index) => ({
    name: String(index + 1),
    teams: shuffled.flatMap(pot => pot.slice(2 * index, 2 * index + 2))
  }));
}

/** The group lists the two teams from each pot together, in pot order. */
export function scheduleSwissNationsLeagueGroup(teams: string[]): LeagueSchedule<string> {
  const pots = [teams.slice(0, 2), teams.slice(2, 4), teams.slice(4, 6)];
  const [a, b, c] = pots;
  const firstLeg = pots.map(([homeTeam, awayTeam]) => ({ homeTeam, awayTeam }));
  const rounds: LeagueSchedule<string> = { 1: firstLeg };

  // Each pot hosts the next pot in the cycle. For any pair of pots these four rounds
  // cover all four pairings, and each of the two teams hosts exactly twice.
  const homeSlots = [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 0]];
  for (const [index, [homeA, homeB, homeC]] of homeSlots.entries()) {
    rounds[index + 2] = [
      { homeTeam: a[homeA], awayTeam: b[1 - homeB] },
      { homeTeam: b[homeB], awayTeam: c[1 - homeC] },
      { homeTeam: c[homeC], awayTeam: a[1 - homeA] }
    ];
  }
  rounds[6] = firstLeg.map(({ homeTeam, awayTeam }) => ({ homeTeam: awayTeam, awayTeam: homeTeam }));
  return rounds;
}

export function getSwissNationsLeagueMovement(division: string) {
  return {
    promotion: division === "B" || division === "C" ? 2 : 0,
    relegation: division === "A" || division === "B" ? 2 : 0
  };
}
