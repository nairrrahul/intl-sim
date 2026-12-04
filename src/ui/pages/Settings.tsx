import { useRef, useState } from "react";
import { useGame, useGameStore } from "../../store/gameStore";
import { exportNationKits, nationKitsFilename } from "../../engine/save/kitFiles";
import { exportSeniorSquads, seniorSquadsFilename } from "../../engine/save/squadExport";
import { LoadGameButton, SaveGameButton } from "../components/SaveLoad";
import { PageHeader, Panel } from "../components/common";
import { downloadFile } from "../download";
import { readJsonFile } from "../readJsonFile";

export default function Settings() {
  const { world } = useGame();
  const setGodMode = useGameStore(state => state.setGodMode);
  const setSuperstarRegens = useGameStore(state => state.setSuperstarRegens);
  const importKits = useGameStore(state => state.importKits);
  const notify = useGameStore(state => state.notify);
  const kitInput = useRef<HTMLInputElement>(null);
  const [importingKits, setImportingKits] = useState(false);

  const saveSquads = () => {
    const json = JSON.stringify(exportSeniorSquads(world), null, 2);
    downloadFile(new Blob([json], { type: "application/json" }), seniorSquadsFilename());
  };

  function saveKits() {
    const json = JSON.stringify(exportNationKits(world), null, 2);
    downloadFile(new Blob([json], { type: "application/json" }), nationKitsFilename());
  }

  async function loadKits(file: File) {
    const { gameId } = useGameStore.getState();
    setImportingKits(true);
    try {
      const data = await readJsonFile(file);
      if (useGameStore.getState().gameId === gameId) importKits(data);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not read the kits file.");
    } finally {
      setImportingKits(false);
    }
  }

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
        <Panel title="Kits">
          <div className="space-y-2 p-4">
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost" onClick={saveKits}>Export Kits</button>
              <button type="button" className="btn-ghost" disabled={importingKits} onClick={() => kitInput.current?.click()}>
                {importingKits ? "Importing Kits…" : "Import Kits"}
              </button>
              <input ref={kitInput} type="file" className="hidden" accept=".kit.json"
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void loadKits(file);
                }} />
            </div>
            <p className="text-xs text-navy-300">Import replaces the kits for nations listed in the file.</p>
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
