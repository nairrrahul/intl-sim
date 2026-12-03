import type { ArenaTeam } from "../../engine/arena/types";
import { nationInfo } from "../../engine/nations/nations";
import { normalizeText } from "../format";

type MatchPair = { home: string; away: string };
type EntryIssue = { line: number; entry: string; reason: string };

const countryKey = (text: string) => normalizeText(text.trim().replace(/\s+/g, " "));
const nationCodes = new Map(Object.entries(nationInfo).flatMap(([name, { threeLetterCode }]) => [
  [countryKey(name), threeLetterCode] as const,
  [countryKey(threeLetterCode), threeLetterCode] as const
]));

export function parseMatchEntries(text: string, teams: ReadonlyMap<string, ArenaTeam>) {
  const uploadedNames = new Map([...teams.values()].flatMap(team => [
    [countryKey(team.name), team.code] as const,
    [countryKey(team.code), team.code] as const
  ]));
  const pairs: MatchPair[] = [];
  const issues: EntryIssue[] = [];
  const lines = text.split(/\r\n|\r|\n/);
  lines.forEach((line, index) => {
    const entry = line.trim();
    if (!entry) return;
    const sides = entry.split(",").map(side => side.trim());
    if (sides.length !== 2 || sides.some(side => !side)) {
      issues.push({ line: index + 1, entry, reason: "Enter two teams separated by one comma." });
      return;
    }
    const [home, away] = sides.map(side => {
      const key = countryKey(side);
      return nationCodes.get(key) ?? uploadedNames.get(key);
    });
    const errors = [home, away].flatMap((code, side) => {
      if (!code) return [`“${sides[side]}” is an unknown country or team code.`];
      if (!teams.get(code)?.overall) return [`“${sides[side]}” has no playable squad in the uploaded file.`];
      return [];
    });
    if (home && away && !errors.length) pairs.push({ home, away });
    else issues.push({ line: index + 1, entry, reason: [...new Set(errors)].join(" ") });
  });
  return { pairs, issues };
}
