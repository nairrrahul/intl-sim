import { memo } from "react";
import type { GoalEvent, InternationalMatch, MatchSide } from "../../engine/international/types";
import type { MatchKits } from "../../engine/nations/matchKits";
import { getNationName } from "../../engine/nations/nations";
import { FlagIcon } from "../components/FlagIcon";
import "./Scorebug.css";

interface ScorebugProps {
  match: InternationalMatch;
  goal: GoalEvent | null;
  kits: MatchKits;
  scored: boolean;
}

export function KitStripe({ kit, className }: { kit: MatchKits[MatchSide]; className: string }) {
  const background = kit.style === "plain" ? kit.primary :
    `linear-gradient(to bottom, ${kit.primary} 50%, ${kit.secondary} 50%)`;
  return <span className={className} style={{ background }} />;
}

export const Scorebug = memo(function Scorebug({ match, goal, kits, scored }: ScorebugProps) {
  // Keep the final match score visible while penalties are tallied separately.
  const score = { home: 0, away: 0 };
  if (goal) {
    // Event order distinguishes goals recorded in the same minute.
    for (const event of match.goalInfo?.goals ?? []) {
      if (event === goal) break;
      score[event.side]++;
    }
    if (scored) score[goal.side]++;
  } else {
    score.home = match.goalInfo?.homeGoals ?? 0;
    score.away = match.goalInfo?.awayGoals ?? 0;
  }

  const team = (side: MatchSide) => {
    const code = match[side];
    return (
      <div title={getNationName(code)}
        className={`flex items-center gap-2 bg-navy-700 ${side === "away" ? "flex-row-reverse pl-3" : "pr-3"}`}>
        <KitStripe kit={kits[side]} className="w-1.5 self-stretch" />
        <FlagIcon code={code} size={1.1} className="max-[420px]:hidden" />
        <span className="min-w-[3ch] text-center text-sm font-bold tracking-wide">{code}</span>
      </div>
    );
  };
  const tally = (side: MatchSide) => (
    <span className={`grid min-w-9 place-items-center px-1 text-white ${
      scored && goal?.side === side ? "scorebug-goal" : ""
    }`}>{score[side]}</span>
  );

  return (
    <div role="status" aria-atomic="true"
      className="flex h-9 overflow-hidden rounded-md bg-navy-950 shadow-md ring-1 ring-white/10">
      {team("home")}
      <div className="flex items-stretch text-xl font-bold tabular-nums">
        {tally("home")}
        <span className="self-center px-1 text-sm text-navy-300">–</span>
        {tally("away")}
      </div>
      {team("away")}
    </div>
  );
});
