import {
  getNationsLeagueEditionMovement, precedesUefaSwissFormat, rankDivisionTeams
} from "../../../engine/international/competitions/nationsLeague";
import type { NationsLeagueEdition } from "../../../engine/international/competitions/nationsLeague";
import { ROW_HIGHLIGHT } from "../../styles";
import type { RowHighlight } from "../../styles";

/** Team-specific colors override the usual fixed positions in each group. */
export function getNationsLeagueHighlights(edition: NationsLeagueEdition) {
  const colors = new Map<string, RowHighlight>();
  const { GREEN, YELLOW, RED } = ROW_HIGHLIGHT;
  const transition = precedesUefaSwissFormat(edition);
  if (edition.status === "complete" && (transition || edition.playoffs)) {
    const { promoted, relegated } = getNationsLeagueEditionMovement(edition);
    for (const code of Object.values(promoted).flat()) colors.set(code, GREEN);
    for (const code of Object.values(relegated).flat()) colors.set(code, RED);
    return colors;
  }
  if (!transition) return undefined;
  if (!edition.playoffWindowId) return colors;

  // Compare like-placed teams across groups using the same order as the playoff draw.
  for (const division of ["A", "B", "C", "D"]) {
    const ranked = rankDivisionTeams(edition, division);
    for (const { code, groupPosition } of ranked) {
      if (division === "D" || groupPosition === 1 || (division === "A" && groupPosition === 2)) {
        colors.set(code, GREEN);
      } else if ((division === "C" && groupPosition === 2) || (division === "B" && groupPosition === 4)) {
        colors.set(code, YELLOW);
      }
    }
    if (division === "A") {
      const fourth = ranked.filter(row => row.groupPosition === 4);
      fourth.forEach(({ code }, index) => colors.set(code, index < 2 ? YELLOW : RED));
    } else if (division === "B") {
      for (const row of ranked.filter(row => row.groupPosition === 2).slice(0, 2)) colors.set(row.code, YELLOW);
    }
  }

  // The promotion ties finish one matchday before the title match.
  if (edition.playoffs) {
    for (const tie of Object.values(edition.playoffs.ties).flat()) {
      if (!tie.winner) continue;
      colors.delete(tie.team1);
      colors.delete(tie.team2);
      if (tie.winner === tie.team1) {
        colors.set(tie.team1, GREEN);
        colors.set(tie.team2, RED);
      }
    }
  }
  return colors;
}
