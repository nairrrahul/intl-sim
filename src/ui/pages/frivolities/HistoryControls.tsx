import { useMemo } from "react";
import { getNationName } from "../../../engine/nations/nations";
import type { HistoryMatch } from "../../../engine/international/history/matches";
import { useGame } from "../../../store/gameStore";
import { useMatchInteractions } from "../../components/matchInteractions";
import { formatScore } from "../../format";

export function NationSelect({ label, value, onChange, exclude }: {
  label: string; value: string; onChange: (code: string) => void; exclude?: string;
}) {
  const nations = useGame().world.international.nations;
  const options = useMemo(() => Object.keys(nations).sort((a,b) => getNationName(a).localeCompare(getNationName(b))), [nations]);
  return <label className="grid gap-1 text-xs text-navy-200">
    {label}
    <select className="input max-w-full" value={value} onChange={e => onChange(e.target.value)}>
      {!exclude && <option value="">All nations</option>}
      {options.map(code => <option key={code} disabled={exclude === code} value={code}>{getNationName(code)}</option>)}
    </select>
  </label>;
}

export function MatchScore({ row, perspective }: { row: HistoryMatch; perspective?: string }) {
  const interactions = useMatchInteractions();
  const { match, penalties } = row;
  const { homeGoals, awayGoals } = match.goalInfo;
  const reverse = perspective === match.away;
  const score = formatScore(reverse
    ? { h: awayGoals, a: homeGoals, ph: penalties?.awayGoals, pa: penalties?.homeGoals }
    : { h: homeGoals, a: awayGoals, ph: penalties?.homeGoals, pa: penalties?.awayGoals });
  return <button className="link font-semibold tabular-nums text-accent-yellow" {...interactions.matchProps(match)}>
    {score}
  </button>;
}
