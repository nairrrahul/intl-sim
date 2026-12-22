import type { Shootout } from "../../match/types";
import type { InternationalMatch } from "../types";

export interface TwoLeggedTie {
  id: string;
  team1: string;
  team2: string;
  firstLeg: InternationalMatch;
  secondLeg: InternationalMatch;
  winner: string | null;
}

export interface TwoLeggedTieWithPenalties extends TwoLeggedTie {
  /** Penalties in first-leg home and away order. */
  penalties: Shootout | null;
}

export interface KnockoutFixture {
  id: string;
  home: string;
  away: string;
  fixture: InternationalMatch;
  winner: string | null;
}

export interface KnockoutRound {
  label: "Round of 32" | "Round of 16" | "Quarter-Finals" | "Semi-Finals" | "Final";
  matches: KnockoutFixture[];
}

export const THIRD_PLACE_MATCH_ID = "Third Place";

/** Returns the losing sides in fixture order. */
export function getKnockoutLosers(matches: readonly Pick<KnockoutFixture, "home" | "away" | "winner">[]): string[] {
  return matches.map(match => {
    if (!match.winner) throw new Error("Cannot find the losers of an unfinished knockout round.");
    return match.winner === match.home ? match.away : match.home;
  });
}
