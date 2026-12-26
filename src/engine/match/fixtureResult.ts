import { parseKOMatchWinner, simulateMatch, simulatePenaltyShootoutOnly } from "./matchEngine";
import type { FixtureResult, MatchDecider, MatchResult, MatchTeam, Scoreline, Shootout } from "./types";

function matchDecider(result: MatchResult): MatchDecider {
  const home = result.homeGoalInfo.penalties;
  const away = result.awayGoalInfo.penalties;
  return { winner: parseKOMatchWinner(result).code, shootout: home && away ? { home, away } : null };
}

/** Scores a single fixture. A league or group match has no knockout decider. */
export function simulateFixtureResult(home: MatchTeam, away: MatchTeam, kind: string, knockout: boolean, forced?: Scoreline): FixtureResult {
  if (forced) {
    if (!knockout) return { score: forced, decider: null };
    if (forced.homeGoals === forced.awayGoals) {
      return { score: forced, decider: matchDecider(simulatePenaltyShootoutOnly(home, away)) };
    }
    return {
      score: forced,
      decider: { winner: forced.homeGoals > forced.awayGoals ? home.code : away.code, shootout: null }
    };
  }
  const result = simulateMatch(home, away, knockout, kind);
  return {
    score: { homeGoals: result.homeGoalInfo.homeGoals, awayGoals: result.awayGoalInfo.awayGoals },
    decider: knockout ? matchDecider(result) : null
  };
}

/** Returns the aggregate winner and any penalties in first-leg home/away order. */
export function resolveTwoLeggedTie(
  firstHome: MatchTeam, firstAway: MatchTeam, firstLeg: Scoreline, secondLeg: Scoreline
): MatchDecider {
  const firstHomeAggregate = firstLeg.homeGoals + secondLeg.awayGoals;
  const firstAwayAggregate = firstLeg.awayGoals + secondLeg.homeGoals;
  if (firstHomeAggregate !== firstAwayAggregate) {
    return { winner: firstHomeAggregate > firstAwayAggregate ? firstHome.code : firstAway.code, shootout: null };
  }
  return matchDecider(simulatePenaltyShootoutOnly(firstHome, firstAway));
}

/** The second-leg home and away sides are reversed relative to the tie record. */
export function secondLegShootout(shootout: Shootout | null): Shootout | null {
  if (!shootout) return null;
  const reversed: Shootout = { home: [...shootout.away], away: [...shootout.home] };
  if (shootout.takers) reversed.takers = { home: shootout.takers.away, away: shootout.takers.home };
  return reversed;
}
