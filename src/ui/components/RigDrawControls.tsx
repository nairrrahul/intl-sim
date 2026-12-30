import { DRAW_STAGES, type DrawStage } from "../../engine/international/groupRigging";
import { useGame, useGameStore } from "../../store/gameStore";
import { Panel } from "./common";

function DrawOption({ stage }: { stage: DrawStage }) {
  const { world } = useGame();
  const request = useGameStore(s => s.requestGroupDraw);
  const queued = world.groupDrawRequests.some(r => r.stage === stage.key);
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2">
      <div className="text-sm">
        {stage.name}
        <div className={`text-xs ${queued ? "text-accent-yellow" : "text-navy-300"}`}>
          {queued ? "Simulation will pause at the next draw" : "Next draw only"}
        </div>
      </div>
      <button type="button" aria-pressed={queued} aria-label={`${queued ? "Cancel" : "Rig Draw"} · ${stage.name}`}
        className={`btn-sm shrink-0 ${queued ? "btn-ghost" : "btn-primary"}`}
        onClick={() => request(stage.key, !queued)}>{queued ? "Cancel request" : "Rig Draw"}</button>
    </div>
  );
}

export function RigDrawControls({ stage }: { stage: string }) {
  const { world } = useGame();
  if (!world.godMode) return null;
  const options = DRAW_STAGES.filter(s => s.key === stage || s.key.startsWith(stage + "-"));
  if (!options.length) return null;
  return (
    <div className="panel mb-4 divide-y divide-navy-700">
      {options.map(option => <DrawOption key={option.key} stage={option} />)}
    </div>
  );
}

export function RigDrawSettings() {
  const { world } = useGame();
  if (!world.godMode) return null;
  return (
    <Panel title="Rig Group Draw" right={<span className="text-accent-yellow">{world.groupDrawRequests.length} queued</span>}>
      <p className="px-4 pt-3 text-xs text-navy-200">
        Choose any upcoming group draws. Simulation pauses for each one so you can place the teams or keep the automatic draw.
        Turning off God Mode clears these requests.
      </p>
      <details>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-accent-purple-light">Manage upcoming draws</summary>
        <div className="max-h-96 divide-y divide-navy-700 overflow-y-auto">
          {DRAW_STAGES.map(stage => <DrawOption key={stage.key} stage={stage} />)}
        </div>
      </details>
    </Panel>
  );
}
