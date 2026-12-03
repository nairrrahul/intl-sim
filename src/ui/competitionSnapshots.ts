import type { InternationalMatch } from "../engine/international/types";
import type { EuroTieSnap, ScoreSnap, TeamRef } from "./bracketTypes";

export function scoreSnapshot(match: InternationalMatch): ScoreSnap | null {
  const score = match.goalInfo;
  if (!score) return null;
  return {
    h: score.homeGoals, a: score.awayGoals,
    ...(match.homePenalties && match.awayPenalties ? {
      ph: match.homePenalties.filter(kick => kick === "O").length,
      pa: match.awayPenalties.filter(kick => kick === "O").length
    } : {})
  };
}

/** Both leg scores are displayed in the first leg's home/away order. */
export function twoLeggedTieSnapshot(
  id: string, firstLeg: InternationalMatch, secondLeg: InternationalMatch, home: TeamRef, away: TeamRef, winner?: string | null
): EuroTieSnap {
  const first = scoreSnapshot(firstLeg);
  const second = scoreSnapshot(secondLeg);
  return {
    id, home, away, bye: false, fixtures: [firstLeg, secondLeg],
    legs: [
      ...(first ? [{ matchday: 1, score: first }] : []),
      ...(second ? [{ matchday: 2, score: { h: second.a, a: second.h } }] : [])
    ],
    aggregate: first && second ? { h: first.h + second.a, a: first.a + second.h } : null,
    tiebreak: second?.ph !== undefined ? { h: 0, a: 0, ph: second.pa, pa: second.ph } : null,
    winner: winner ? winner === firstLeg.home ? home : away : null
  };
}
