import { pairKnockoutWinners } from "../../shared/knockout24";
import type { KnockoutPair } from "../../shared/knockout24";
import { getKnockoutLosers, THIRD_PLACE_MATCH_ID } from "./competitionFixtures";
import type { KnockoutFixture, KnockoutRound } from "./competitionFixtures";

export interface KnockoutProgress {
  knockout: KnockoutRound[] | null;
  completed: boolean;
  winner: string | null;
  runnerUp: string | null;
  thirdPlace?: string | null;
  semifinalists: string[];
}

export interface KnockoutFormat {
  idSeparator: "" | "-";
  thirdPlace: "match" | "null" | "omit";
  /** Some editions record both semifinal pairings when drawing the final, others store just the eliminated teams. */
  semifinalists: "losers-at-final-draw" | "all-at-final-draw" | "losers-at-completion";
}

type MakeFixture = (id: string, home: string, away: string) => KnockoutFixture;
type RoundLabel = KnockoutRound["label"];

const NEXT_ROUND = {
  "Round of 32": "Round of 16",
  "Round of 16": "Quarter-Finals",
  "Quarter-Finals": "Semi-Finals",
  "Semi-Finals": "Final"
} as const satisfies Record<Exclude<RoundLabel, "Final">, RoundLabel>;

const MATCH_ID_PREFIX: Record<RoundLabel, string> = {
  "Round of 32": "R32", "Round of 16": "R16", "Quarter-Finals": "QF", "Semi-Finals": "SF", "Final": "F"
};

export function createKnockoutRound(
  label: RoundLabel,
  pairings: readonly KnockoutPair[],
  makeFixture: MakeFixture,
  idSeparator: KnockoutFormat["idSeparator"]
): KnockoutRound {
  const prefix = MATCH_ID_PREFIX[label];
  return {
    label,
    matches: pairings.map(({ home, away }, index) =>
      makeFixture(label === "Final" ? prefix : `${prefix}${idSeparator}${index + 1}`, home, away))
  };
}

/** Advances only the latest decided round. The competition supplies fixture metadata and placement rules. */
export function advanceKnockout(
  edition: KnockoutProgress, roundIndex: number, format: KnockoutFormat, makeFixture: MakeFixture
): KnockoutRound | null {
  const { knockout } = edition;
  if (edition.completed || !knockout || roundIndex !== knockout.length - 1) return null;
  const round = knockout[roundIndex];
  if (!round?.matches.length) return null;
  const winners = round.matches.flatMap(match => match.winner ? [match.winner] : []);
  if (winners.length !== round.matches.length) return null;

  if (round.label === "Final") {
    const [final] = round.matches;
    edition.winner = winners[0];
    edition.runnerUp = final.home === edition.winner ? final.away : final.home;
    if (format.thirdPlace !== "omit") {
      edition.thirdPlace = round.matches.find(match => match.id === THIRD_PLACE_MATCH_ID)?.winner ?? null;
    }
    if (format.semifinalists === "losers-at-completion") {
      const semifinal = knockout.find(item => item.label === "Semi-Finals");
      edition.semifinalists = getKnockoutLosers(semifinal?.matches.filter(match => match.winner !== null) ?? []);
    }
    edition.completed = true;
    return null;
  }

  const next = createKnockoutRound(NEXT_ROUND[round.label], pairKnockoutWinners(winners), makeFixture, format.idSeparator);
  if (next.label === "Final") {
    if (format.thirdPlace === "match") {
      const [first, second] = getKnockoutLosers(round.matches);
      next.matches.push(makeFixture(THIRD_PLACE_MATCH_ID, first, second));
    }
    if (format.semifinalists === "all-at-final-draw") {
      edition.semifinalists = round.matches.flatMap(match => [match.home, match.away]);
    } else if (format.semifinalists === "losers-at-final-draw") {
      edition.semifinalists = getKnockoutLosers(round.matches);
    }
  }
  knockout.push(next);
  return next;
}
