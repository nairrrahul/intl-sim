import { useGame, useGameStore } from "../../store/gameStore";
import { exportSeniorSquads, seniorSquadsFilename } from "../../engine/save/squadExport";
import { LoadGameButton, SaveGameButton } from "../components/SaveLoad";
import { PageHeader, Panel } from "../components/common";
import { downloadFile } from "../download";

export default function Settings() {
  const { world } = useGame();
  const setGodMode = useGameStore(state => state.setGodMode);
  const setSuperstarRegens = useGameStore(state => state.setSuperstarRegens);

  const saveSquads = () => {
    const json = JSON.stringify(exportSeniorSquads(world), null, 2);
    downloadFile(new Blob([json], { type: "application/json" }), seniorSquadsFilename());
  };

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" />
      <div className="space-y-4">
        <Panel title="Saved game">
          <div className="flex flex-wrap gap-2 p-4">
            <LoadGameButton label="Load a save" confirmReplace />
            <SaveGameButton />
          </div>
        </Panel>
        <Panel title="Squad export">
          <div className="p-4">
            <button type="button" className="btn-ghost" onClick={saveSquads}>Export senior squads</button>
          </div>
        </Panel>
        <Panel title="Simulation">
          <div className="divide-y divide-navy-700">
            <label className="flex cursor-pointer items-start gap-3 p-4">
              <input
                type="checkbox"
                className="mt-1 accent-accent-yellow"
                checked={world.godMode}
                onChange={event => setGodMode(event.target.checked)}
              />
              <span>
                <span className="block text-sm font-semibold">God Mode</span>
                <span className="block text-xs text-navy-300">Enable manual edits to players, national teams, and fixtures.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 p-4">
              <input
                type="checkbox"
                className="mt-1 accent-accent-yellow"
                checked={world.superstarRegens}
                onChange={event => setSuperstarRegens(event.target.checked)}
              />
              <span>
                <span className="block text-sm font-semibold">Superstar regens</span>
                <span className="block text-xs text-navy-300">Give a few randomly selected players in each future intake a chance at superstar potential.</span>
              </span>
            </label>
          </div>
        </Panel>
      </div>
    </div>
  );
}
