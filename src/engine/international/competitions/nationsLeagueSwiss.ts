import { shuffledCopy } from "../../shared/random";
import type { LeagueSchedule } from "../../shared/bracketTypes";
import type { NationsLeagueGroup } from "./nationsLeague";
import { assignGroupDraw } from "./groupDraw";
import { isForbiddenUefaPairing } from "./uefaDrawRestrictions";

export const UEFA_SWISS_DIVISIONS = ["A", "B", "C"] as const;
export const UEFA_SWISS_POT_SIZE = 6;
export const UEFA_SWISS_GROUP_COUNT = 3;
export const UEFA_SWISS_GROUP_SIZE = 6;

export function drawSwissNationsLeagueGroups(pots: string[][]): NationsLeagueGroup[] {
  const groups = Array.from({ length: UEFA_SWISS_GROUP_COUNT }, (_, index) => ({
    name: String(index + 1), teams: [] as string[]
  }));
  // The last group receives the extra Pot 3 team when League C has 19 entrants.
  assignGroupDraw(groups.map(group => group.teams), pots.map(pot => ({
    teams: shuffledCopy(pot), slots: pot.map((_, index) => Math.min(Math.floor(index / 2), UEFA_SWISS_GROUP_COUNT - 1))
  })), isForbiddenUefaPairing);
  return groups;
}

// Slots 0–1 and 2–3 are the top pots, and 4–6 are Pot 3. Every round has one bye.
// The repeated fixtures have opposite venues. The single fixtures form three directed
// triangles (0→2→6→0, 1→3→5→1, and 4→5→6→4), so they balance home and away too.
const SEVEN_TEAM_ROUNDS = [
  [[0, 1], [2, 3], [4, 5]],
  [[0, 5], [1, 6], [2, 4]],
  [[3, 4], [2, 6], [5, 1]],
  [[5, 6], [0, 2], [1, 3]],
  [[4, 2], [6, 0], [3, 5]],
  [[5, 0], [6, 1], [4, 3]],
  [[1, 0], [3, 2], [6, 4]]
] as const;

function scheduleSevenTeamGroup(teams: string[]): LeagueSchedule<string> {
  // The draw has already shuffled the teams within each pot. Also randomize which
  // of the top pots shares a skipped Pot 3 opponent, so the roles are interchangeable.
  const topPots = shuffledCopy([teams.slice(0, 2), teams.slice(2, 4)]);
  const slots = [...topPots.flat(), ...teams.slice(4)];
  return Object.fromEntries(SEVEN_TEAM_ROUNDS.map((round, index) => [
    index + 1,
    round.map(([home, away]) => ({ homeTeam: slots[home], awayTeam: slots[away] }))
  ]));
}

/** The group lists the two teams from each pot together, in pot order. */
export function scheduleSwissNationsLeagueGroup(teams: string[]): LeagueSchedule<string> {
  if (teams.length === UEFA_SWISS_GROUP_SIZE + 1) return scheduleSevenTeamGroup(teams);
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
    promotion: division === "B" || division === "C" ? 1 : 0,
    relegation: division === "A" || division === "B" ? 1 : 0
  };
}
