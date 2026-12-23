import { generateMatchDetails } from "../international/matchEvents";
import { createGoalInfo } from "../international/matchInfo";
import { resolveTwoLeggedTie, secondLegShootout, simulateFixtureResult } from "../match/fixtureResult";
import type { InternationalMatch } from "../international/types";
import type { Scoreline } from "../match/types";
import { systemRandom, withRandomSource } from "../shared/random";
import { getArenaMatchSquad } from "./squads";
import type { ArenaTeam } from "./types";

export function playSquadMatch(
  match: InternationalMatch, home: ArenaTeam | undefined, away: ArenaTeam | undefined, knockout = false,
  firstLeg?: Scoreline | null
): string | undefined {
  if (!home?.overall || !away?.overall) throw new Error("A fixture is missing a team's rating.");
  return withRandomSource(systemRandom, () => {
    const { score, decider } = simulateFixtureResult(home, away, match.kind, knockout, match.rigged);
    const { homeGoals, awayGoals } = score;
    const tie = firstLeg ? resolveTwoLeggedTie(away, home, firstLeg, score) : null;
    const penalties = tie ? secondLegShootout(tie.shootout) : decider?.shootout;
    const goalInfo = createGoalInfo(homeGoals, awayGoals);
    if (home.squad && away.squad) {
      const details = generateMatchDetails(homeGoals, awayGoals,
        getArenaMatchSquad(home.squad), getArenaMatchSquad(away.squad), knockout);
      goalInfo.goals = details.goals;
      goalInfo.substitutions = details.substitutions;
    }
    match.goalInfo = goalInfo;
    match.homePenalties = penalties?.home;
    match.awayPenalties = penalties?.away;
    return (tie ?? decider)?.winner;
  });
}
