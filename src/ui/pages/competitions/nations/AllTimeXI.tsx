import { useMemo, useState } from "react";
import { allTimeSquads } from "../../../../engine/international/history/allTimeXI";
import { getFormationLayoutSlots, getFormationRequirements } from "../../../../engine/players/formations";
import { getPlayerName } from "../../../../engine/players/display";
import { useGame } from "../../../../store/gameStore";
import { Empty, OvrBadge, Panel, PlayerLink, PosBadge } from "../../../components/common";

export default function AllTimeXI({ code }: { code: string }) {
  const game = useGame();
  const squads = useMemo(() => allTimeSquads(game.world, code), [game, code]);
  const [choice, setChoice] = useState("");
  const squad = squads.find(s => s.formation === choice) ?? squads[0];
  const requirements = getFormationRequirements(squad.formation);
  if (!squads[0].count) return <Panel title="All-Time Best XI"><Empty>No senior caps recorded yet.</Empty></Panel>;

  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <p className="text-sm text-navy-200">Active and retired senior internationals. Ratings show career peaks.</p>
      <label className="text-sm">Formation <select className="input" value={choice} onChange={e => setChoice(e.target.value)}>
        <option value="">Best available ({squads[0].formation})</option>
        {squads.map(s => <option key={s.formation} value={s.formation}>{s.formation}</option>)}
      </select></label>
    </div>
    <div className="grid gap-4 xl:grid-cols-[minmax(20rem,2fr)_minmax(0,3fr)]">
      <div className="relative flex min-h-[32rem] flex-col justify-evenly gap-5 rounded-xl border-2 border-navy-500 bg-navy-900 px-2 py-5">
        <div className="absolute inset-x-0 top-1/2 border-t-2 border-navy-700" />
        <div className="absolute left-1/2 top-1/2 w-24 h-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-navy-700" />
        <div className="absolute inset-x-1/4 top-0 h-16 border-2 border-t-0 border-navy-700" />
        <div className="absolute inset-x-1/4 bottom-0 h-16 border-2 border-b-0 border-navy-700" />
        {getFormationLayoutSlots(squad.formation).map((line,i) => <div key={i} className="relative flex justify-evenly">
          {line.map(index => {
            const slot = squad.slots[index];
            return <div key={index} className="flex w-24 min-w-0 flex-col items-center gap-1 text-center">
              {slot ? <>
                <OvrBadge size="lg" value={slot.peak} />
                <div className="w-full truncate text-xs font-semibold" title={getPlayerName(slot.player)}>
                  <PlayerLink id={slot.player.id} name={slot.player.commonName || slot.player.lastName || slot.player.firstName} />
                </div>
              </> : <span className="py-4 text-navy-300">Vacant</span>}
              <span className="text-xs text-navy-300">{requirements[index]}</span>
            </div>;
          })}
        </div>)}
      </div>
      <div className="space-y-4 min-w-0">
        <Panel title={`All-Time Best XI · ${squad.formation}`}>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Role</th><th>Player</th><th>Peak</th><th>Caps</th><th>Goals</th><th>Assists</th><th title="Clean sheets">CS</th><th>Titles</th></tr></thead>
              <tbody>{squad.slots.map((c,i) => c && <tr key={c.player.id}>
                <td><PosBadge position={requirements[i]} /></td>
                <td><PlayerLink id={c.player.id} name={getPlayerName(c.player)} />
                  {c.player.isRetired && <span className="block text-xs text-navy-300">Retired</span>}</td>
                <td><OvrBadge value={c.peak} /></td>
                {[c.caps, c.goals, c.assists, c.cleanSheets, c.trophies].map((n,j) => <td key={j} className="num">{n}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </Panel>
        {squad.count < 11 && <p className="text-sm text-accent-yellow">Some roles have no eligible capped player in this formation.</p>}
        <details className="panel p-4 text-sm text-navy-200">
          <summary className="cursor-pointer font-semibold text-white">How the XI is selected</summary>
          <p className="mt-3">Peak overall contributes 60%. The remaining points reward caps (15), goals and assists or goalkeeper clean sheets (10), finals appearances (5), senior titles (6) and individual awards (4).</p>
          <p className="mt-2">Scoring targets vary by position. The selection fills as many roles as possible, then maximizes the combined score. Secondary roles carry their usual rating penalty. Changing formation here only previews the historical XI.</p>
        </details>
      </div>
    </div>
  </div>;
}
