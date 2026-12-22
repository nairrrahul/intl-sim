import { generateMatchDetails } from "../international/matchEvents";
import { createGoalInfo } from "../international/matchInfo";
import { resolveTwoLeggedTie, secondLegShootout, simulateFixtureResult } from "../match/fixtureResult";
import type { InternationalMatch } from "../international/types";
import type { Scoreline } from "../match/types";
import { getArenaMatchSquad } from "./squads";
import type { ArenaTeam } from "./types";

export function playSquadMatch(
  match: InternationalMatch, home: ArenaTeam | undefined, away: ArenaTeam | undefined, knockout = false,
  firstLeg?: Scoreline | null
): string | undefined {
  if (!home?.overall || !away?.overall) throw new Error("A fixture is missing a team's rating.");
  const { score, decider } = simulateFixtureResult(home, away, match.kind, knockout, match.rigged);
  const { homeGoals, awayGoals } = score;
  const tie = firstLeg ? resolveTwoLeggedTie(away, home, firstLeg, score) : null;
  if (tie || decider) {
    const penalties = tie ? secondLegShootout(tie.shootout) : decider?.shootout;
    match.homePenalties = penalties?.home;
    match.awayPenalties = penalties?.away;
  }
  match.goalInfo = createGoalInfo(homeGoals, awayGoals);
  if (home.squad && away.squad) {
    const details = generateMatchDetails(homeGoals, awayGoals,
      getArenaMatchSquad(home.squad), getArenaMatchSquad(away.squad), knockout);
    match.goalInfo.goals = details.goals;
    match.goalInfo.substitutions = details.substitutions;
  }
  return (tie ?? decider)?.winner;
}
