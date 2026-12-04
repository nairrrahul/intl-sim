import type { RefObject } from "react";
import { readArenaSquads } from "../../engine/arena/imports";
import type { ArenaSquads } from "../../engine/arena/imports";
import { readJsonFile } from "../readJsonFile";

export const simulatorFileInputClass = "input w-full text-sm file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-navy-700 file:px-3 file:py-1 file:font-semibold file:text-white hover:file:bg-navy-600";

export type LoadedSquads = { filename: string; data: ArenaSquads };

export async function readSimulatorSquads(file: File): Promise<LoadedSquads> {
  if (!file.name.toLowerCase().endsWith(".squads.json")) {
    throw new Error("Choose a squad file ending in .squads.json.");
  }
  return { filename: file.name, data: readArenaSquads(await readJsonFile(file)) };
}

export function SimulatorSquadInput({ inputRef }: { inputRef: RefObject<HTMLInputElement> }) {
  return (
    <label className="block space-y-2">
      <span className="block font-semibold">Squad file</span>
      <span className="block text-sm text-navy-300">Choose a .squads.json file exported from Settings.</span>
      <input ref={inputRef} className={simulatorFileInputClass} type="file" accept=".squads.json" required />
    </label>
  );
}
