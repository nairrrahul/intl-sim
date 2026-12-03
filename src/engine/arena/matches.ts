import { generateMatchDetails } from "../international/matchEvents";
import { createGoalInfo } from "../international/matchInfo";
import { resolveTwoLeggedTie, simulateFixtureScore } from "../international/matchResolution";
import type { InternationalMatch, MatchGoalInfo } from "../international/types";
import { parseKOMatchWinner } from "../match/matchEngine";
import { getArenaMatchSquad } from "./squads";
import type { ArenaTeam } from "./types";

export function playSquadMatch(
  match: InternationalMatch, home: ArenaTeam | undefined, away: ArenaTeam | undefined, knockout = false,
  firstLeg?: MatchGoalInfo | null
): string | undefined {
  if (!home?.overall || !away?.overall) throw new Error("A fixture is missing a team's rating.");
  const result = simulateFixtureScore(home, away, match.kind, knockout, match.rigged);
  const homeGoals = result.homeGoalInfo.homeGoals;
  const awayGoals = result.awayGoalInfo.awayGoals;
  let winner: string | undefined;
  if (firstLeg) {
    const tie = resolveTwoLeggedTie(away, home, firstLeg, { homeGoals, awayGoals });
    winner = tie.winner;
    match.homePenalties = tie.shootout?.awayGoalInfo.penalties ?? undefined;
    match.awayPenalties = tie.shootout?.homeGoalInfo.penalties ?? undefined;
  } else if (knockout) {
    winner = parseKOMatchWinner(result).code;
    match.homePenalties = result.homeGoalInfo.penalties ?? undefined;
    match.awayPenalties = result.awayGoalInfo.penalties ?? undefined;
  }
  match.goalInfo = createGoalInfo(homeGoals, awayGoals);
  if (home.squad && away.squad) {
    const details = generateMatchDetails(homeGoals, awayGoals,
      getArenaMatchSquad(home.squad), getArenaMatchSquad(away.squad), knockout);
    match.goalInfo.goals = details.goals;
    match.goalInfo.substitutions = details.substitutions;
  }
  return winner;
}
