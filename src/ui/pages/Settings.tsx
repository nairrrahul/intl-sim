import { useRef, useState } from "react";
import { useGame, useGameStore } from "../../store/gameStore";
import { getNationName } from "../../engine/nations/nations";
import { exportNationKits, nationKitsFilename } from "../../engine/save/kitFiles";
import { exportSeniorSquads, seniorSquadsFilename } from "../../engine/save/squadExport";
import { LoadGameButton, SaveGameButton } from "../components/SaveLoad";
import { PageHeader, Panel } from "../components/common";
import { FlagIcon } from "../components/FlagIcon";
import { MatchModalOptionsPanel } from "../components/MatchModalOptionsPanel";
import { RigDrawSettings } from "../components/RigDrawControls";
import { RealLifeGroupsToggle } from "../components/RealLifeGroupsToggle";
import { RealAfconQualifyingToggle } from "../components/RealAfconQualifyingToggle";
import { downloadFile } from "../download";
import { readJsonFile } from "../readJsonFile";

export default function Settings() {
  const { world } = useGame();
  const setRealLifeGroups = useGameStore(state => state.setRealLifeGroups);
  const setRealAfconQualifying = useGameStore(state => state.setRealAfconQualifying);
  const setNoRankingPointsOnKnockoutLoss = useGameStore(state => state.setNoRankingPointsOnKnockoutLoss);
  const setGodMode = useGameStore(state => state.setGodMode);
  const setSuperstarRegens = useGameStore(state => state.setSuperstarRegens);
  const setMatchModalOption = useGameStore(state => state.setMatchModalOption);
  const setExtraRegens = useGameStore(state => state.setExtraRegens);
  const setExtraRegenNation = useGameStore(state => state.setExtraRegenNation);
  const importKits = useGameStore(state => state.importKits);
  const notify = useGameStore(state => state.notify);
  const kitInput = useRef<HTMLInputElement>(null);
  const [importingKits, setImportingKits] = useState(false);
  const [extraRegenNation, setExtraRegenNationChoice] = useState("");
  const availableNations = Object.keys(world.international.nations)
    .filter(code => !world.extraRegens.nationCodes.includes(code))
    .map(code => ({ code, name: getNationName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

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
    <div className="max-w-3xl lg:max-w-6xl">
      <PageHeader title="Settings" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Panel title="Saved game">
            <div className="flex flex-wrap gap-2 p-4">
              <LoadGameButton label="Load a save" confirmReplace />
              <SaveGameButton />
            </div>
          </Panel>
          <RigDrawSettings />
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
              <div className="p-4">
                <RealLifeGroupsToggle checked={world.realLifeGroups} onChange={setRealLifeGroups} />
              </div>
              <div className="p-4">
                <RealAfconQualifyingToggle checked={world.realAfconQualifying} onChange={setRealAfconQualifying} />
              </div>
              <label className="flex cursor-pointer items-start gap-3 p-4">
                <input
                  type="checkbox"
                  className="mt-1 accent-accent-yellow"
                  checked={world.noRankingPointsOnKnockoutLoss}
                  onChange={event => setNoRankingPointsOnKnockoutLoss(event.target.checked)}
                />
                <span>
                  <span className="block text-sm font-semibold">No Ranking Points on Knockout Loss</span>
                  <span className="block text-xs text-navy-300">
                    Teams lose no ranking points for knockout defeats at tournaments like the World Cup and EUROs.
                    Winners earn points as usual.
                  </span>
                </span>
              </label>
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
        <div className="min-w-0 space-y-4">
          <Panel title="Enable Extra Regens">
            <div className="space-y-4 p-4">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 accent-accent-yellow"
                  checked={world.extraRegens.enabled}
                  onChange={event => setExtraRegens(event.target.checked)}
                />
                <span>
                  <span className="block text-sm font-semibold">Generate extra regens each season</span>
                  <span className="block text-xs text-navy-300">
                    Each selected country gets 5–10 extra players at 85% of its youth rating.
                    Their dual nationality chance is 1.5 times the usual rate, up to 85%.
                  </span>
                </span>
              </label>
              {world.extraRegens.nationCodes.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label="Selected extra regen countries">
                  {world.extraRegens.nationCodes.map(code => (
                    <li key={code} className="flex items-center gap-2 rounded-md bg-navy-700 py-1 pl-2 pr-1 text-sm">
                      <FlagIcon code={code} />
                      <span>{getNationName(code)}</span>
                      <button
                        type="button"
                        className="rounded px-2 py-1 text-navy-300 hover:bg-navy-600 hover:text-white"
                        aria-label={`Remove ${getNationName(code)} from extra regen countries`}
                        onClick={() => setExtraRegenNation(code, false)}
                      >×</button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-navy-300">No countries selected.</p>}
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Country to add"
                  className="input min-w-0 max-w-full"
                  value={extraRegenNation}
                  disabled={!availableNations.length}
                  onChange={event => setExtraRegenNationChoice(event.target.value)}
                >
                  <option value="">Choose a country</option>
                  {availableNations.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                </select>
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={!extraRegenNation}
                  onClick={() => {
                    if (setExtraRegenNation(extraRegenNation, true).ok) setExtraRegenNationChoice("");
                  }}
                >Add country</button>
              </div>
            </div>
          </Panel>
          <MatchModalOptionsPanel options={world.matchModalOptions} onChange={setMatchModalOption} />
        </div>
      </div>
    </div>
  );
}
