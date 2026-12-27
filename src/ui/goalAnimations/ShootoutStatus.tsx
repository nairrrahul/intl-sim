import { memo } from "react";
import type { InternationalMatch, MatchSide } from "../../engine/international/types";
import { getNationName } from "../../engine/nations/nations";
import type { MatchKits } from "../../engine/nations/matchKits";
import { KitStripe } from "./Scorebug";
import type { ShootoutKick } from "./shootout";

interface Props {
  match: InternationalMatch;
  kits: MatchKits;
  kicks: ShootoutKick[];
  index: number;
  revealed: boolean;
}

export const ShootoutStatus = memo(function ShootoutStatus({ match, kits, kicks, index, revealed }: Props) {
  const current = kicks[index];
  const completed = kicks.slice(0, index + Number(revealed));
  const score = { home: 0, away: 0 };
  for (const kick of completed) if (kick.result === "Scored") score[kick.side]++;
  const last = completed.length === kicks.length;
  const winner = score.home > score.away ? match.home : match.away;
  const firstRound = Math.floor((current.round - 1) / 5) * 5 + 1;

  const row = (side: MatchSide) => {
    const taken = completed.filter(kick => kick.side === side);
    return (
      <div className="flex items-center gap-1 sm:gap-[5px]">
        <KitStripe kit={kits[side]} className="h-3.5 w-1 sm:h-5 sm:w-2" />
        <span className={`w-6 sm:w-7 ${side === current.side ? "text-accent-yellow" : ""}`}>{match[side]}</span>
        <span className="w-4 text-center text-xs font-bold tabular-nums sm:w-5 sm:text-base">{score[side]}</span>
        {Array.from({ length: 5 }, (_, i) => {
          const round = firstRound + i;
          const kick = taken[round - 1];
          const active = !kick && round === current.round && current.side === side;
          const style = kick ? (kick.result === "Scored" ? "bg-[#00bf8f]" : "bg-[#ed0000]") :
            active ? "border-2 sm:border-[3px] border-accent-yellow bg-accent-yellow/25" : "border-2 border-navy-400";
          return (
            <span key={round} role="img" aria-label={`Kick ${round} · ${kick?.result ?? (active ? "Current" : "Pending")}`}
              className={`h-3.5 w-3.5 sm:h-[22px] sm:w-[23px] ${kick ? "rounded-[27%]" : "rounded-[18%]"} ${style}`} />
          );
        })}
      </div>
    );
  };

  return (
    <div role="status" aria-atomic="true" className="pointer-events-none absolute inset-0">
      <div className="absolute left-1 top-1 space-y-0.5 rounded-md bg-navy-950/95 px-2 py-1 text-[10px] font-semibold shadow-lg sm:left-4 sm:top-4 sm:space-y-1 sm:px-3 sm:py-2 sm:text-xs">
        <div className="flex items-center justify-between uppercase tracking-wider text-navy-200">
          <span>{firstRound === 1 ? "Penalties" : "Sudden death"}</span>
          <span className="text-[9px] font-bold tracking-normal sm:text-[10px]">Round {current.round}</span>
        </div>
        {row("home")}
        {row("away")}
      </div>
      {revealed && (
        <div className="absolute inset-x-0 bottom-[8%] flex justify-center">
          <div className="rounded-md bg-navy-950/90 px-4 py-1.5 text-sm font-semibold shadow-lg sm:text-base">
            <span className={current.result === "Scored" ? "text-green-400" : "text-red-400"}>{current.result}</span>
            {last && <span> · {getNationName(winner)} win on penalties</span>}
          </div>
        </div>
      )}
    </div>
  );
});
