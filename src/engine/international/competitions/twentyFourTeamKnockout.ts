import { createTwentyFourTeamRoundOf16 } from "../../shared/knockout24";
import type { InternationalRound } from "../types";
import { advanceCupKnockout, getInternationalCupStandings, startCupKnockout } from "./cupCommon";
import type { InternationalCompetitionEdition } from "./cupCommon";
import type { KnockoutFormat } from "./knockoutProgression";

export type TwentyFourTeamCup = "afcon" | "u20WorldCup" | "afcCup" | "euro";

function formatFor(competition: TwentyFourTeamCup): KnockoutFormat {
  return {
    idSeparator: "-",
    thirdPlace: competition === "afcon" || competition === "u20WorldCup" ? "match" : "omit",
    semifinalists: "losers-at-completion"
  };
}

/** Draws the round of 16 from six groups of four, including the four best third-placed teams. */
export function startTwentyFourTeamRoundOf16(
  edition: InternationalCompetitionEdition,
  competition: TwentyFourTeamCup,
  label: string
): InternationalRound | null {
  return startCupKnockout(edition, competition, label, "Round of 16", formatFor(competition), () => {
    const standings = edition.groups.map(group => getInternationalCupStandings(edition, group).map((row, index) => ({
      group: group.name,
      code: row.code,
      position: index + 1,
      points: row.points,
      goalDifference: row.goalDifference,
      goalsFor: row.goalsFor,
      worldRank: edition.seedRanks[row.code] ?? Number.MAX_SAFE_INTEGER
    })));
    return createTwentyFourTeamRoundOf16(standings);
  });
}

export function advanceTwentyFourTeamKnockout(
  edition: InternationalCompetitionEdition, roundIndex: number, competition: TwentyFourTeamCup, label: string
): InternationalRound | null {
  return advanceCupKnockout(edition, roundIndex, competition, label, formatFor(competition));
}
