import thirdPlaceAssignmentsRaw from "../international/data/p3_24.json";

interface ThirdPlaceAssignmentMap {
  [qualifiedGroups: string]: string;
}

export interface TwentyFourTeamStanding {
  group: string;
  code: string;
  position: number;
  points: number;
  goalDifference: number;
  goalsFor: number;
  worldRank: number;
}

export interface KnockoutPair {
  home: string;
  away: string;
}

const thirdPlaceAssignments = thirdPlaceAssignmentsRaw as ThirdPlaceAssignmentMap;

export const ROUND_OF_16_PAIRINGS = [
  ["2A", "2C"], ["1D", "T3"], ["1B", "T1"], ["1F", "2E"],
  ["1C", "T2"], ["1E", "2D"], ["1A", "T0"], ["2B", "2F"]
];
export const QUARTERFINAL_PAIRINGS = [["1A", "2B"], ["1C", "2D"], ["1B", "2A"], ["1D", "2C"]];
export const SEMIFINAL_PAIRINGS = [["1A", "2B"], ["1B", "2A"]];

/** Resolves group places and indexed third-place assignments into a knockout draw. */
export function resolveGroupKnockoutPairings(
  groups: { code: string; group: string; position: number }[][],
  pairings: readonly (readonly string[])[],
  thirdPlaceAssignment = ""
): KnockoutPair[] {
  const slots = new Map<string, string>(groups.flatMap(group => group.map(row => [`${row.position}${row.group}`, row.code] as const)));
  for (const [index, group] of [...thirdPlaceAssignment].entries()) {
    const code = slots.get(`3${group}`);
    if (code) slots.set(`T${index}`, code);
  }
  return pairings.map(([homeSlot, awaySlot]) => {
    const home = slots.get(homeSlot);
    const away = slots.get(awaySlot);
    if (!home || !away) throw new Error(`Missing group-stage qualifier for ${homeSlot} vs ${awaySlot}.`);
    return { home, away };
  });
}

/** Builds the fixed 24-team round of 16, including the configured third-place matchups. */
export function createTwentyFourTeamRoundOf16(groups: TwentyFourTeamStanding[][]): KnockoutPair[] {
  if (groups.length !== 6 || groups.some(group => group.length !== 4)) {
    throw new Error("A 24-team knockout draw requires six completed groups of four teams.");
  }

  const bestThirds = groups.flatMap(group => group.filter(row => row.position === 3))
    .sort((a, b) =>
      b.points - a.points ||
      b.goalDifference - a.goalDifference ||
      b.goalsFor - a.goalsFor ||
      a.worldRank - b.worldRank
    )
    .slice(0, 4);
  const qualifiedGroups = bestThirds.map(team => team.group).sort().join("");
  const assignment = thirdPlaceAssignments[qualifiedGroups];
  if (!assignment || assignment.length !== 4) {
    throw new Error(`No round-of-16 third-place assignment is configured for groups "${qualifiedGroups}".`);
  }

  return resolveGroupKnockoutPairings(groups, ROUND_OF_16_PAIRINGS, assignment);
}

/** Matches the highest remaining seed with the lowest for each two-legged tie. */
export function pairSeededOpponents(teams: readonly string[]): KnockoutPair[] {
  if (teams.length % 2 !== 0) throw new Error("An even number of teams is required to form ties.");
  return teams.slice(0, teams.length / 2).map((home, index) => ({ home, away: teams[teams.length - 1 - index] }));
}

/** Pairs adjacent winners to create the next single-elimination round. */
export function pairKnockoutWinners(winners: readonly string[]): KnockoutPair[] {
  if (winners.length < 2 || winners.length % 2 !== 0) {
    throw new Error("A knockout round must have an even number of at least two winners.");
  }
  return Array.from({ length: winners.length / 2 }, (_, index) => ({
    home: winners[index * 2],
    away: winners[index * 2 + 1]
  }));
}
