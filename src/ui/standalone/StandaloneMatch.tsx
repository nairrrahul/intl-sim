import type { InternationalMatch } from "../../engine/international/types";
import { NationLink } from "../components/common";
import { useMatchInteractions } from "../components/matchInteractions";

export function StandaloneMatch({ match, onSimulate }: { match: InternationalMatch; onSimulate: () => void }) {
  const interactions = useMatchInteractions();
  const score = match.goalInfo;
  return (
    <div className="relative grid gap-1 border-b border-navy-700 p-2 last:border-b-0 lg:px-32">
      <div className={`grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 rounded px-2 py-2 text-base ${interactions.matchClass(match)}`}
        {...interactions.matchProps(match)}>
        <div className="flex justify-end text-right"><NationLink code={match.home} className="whitespace-normal" /></div>
        <span className="w-[4.5rem] whitespace-nowrap rounded bg-navy-900 py-1 text-center font-bold tabular-nums">
          {score ? `${score.homeGoals}–${score.awayGoals}` : "–"}
        </span>
        <div><NationLink code={match.away} className="whitespace-normal" /></div>
      </div>
      <div className="flex min-h-6 items-center justify-end lg:absolute lg:inset-y-0 lg:right-2">
        <button type="button" className="btn-ghost btn-sm w-[7.5rem] whitespace-nowrap" onClick={onSimulate}>
          {score ? "Resimulate Match" : "Simulate Match"}
        </button>
      </div>
    </div>
  );
}
