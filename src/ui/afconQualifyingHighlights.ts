import { directGroupQualifiers } from "../engine/international/competitions/regionalCupQualifying";
import { ROW_HIGHLIGHT } from "./styles";
import type { RowHighlights } from "./styles";

export function afconQualifyingHighlights(rows: { code: string }[], hosts: string[]): RowHighlights {
  const advancing = [...hosts, ...directGroupQualifiers(rows, 2, hosts)];
  const highlights: RowHighlights = {};
  rows.forEach(({ code }, index) => {
    if (advancing.includes(code)) highlights[index + 1] = ROW_HIGHLIGHT.GREEN;
  });
  return highlights;
}
