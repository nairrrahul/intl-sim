import { getNationKits, isValidNationKits, storeNationKits } from "../nations/jerseys";
import type { NationKitsConfig } from "../nations/jerseys";
import type { World } from "../world/world";
import { exportTimestamp } from "./exportTimestamp";

export function nationKitsFilename(date = new Date()): string {
  return `national-team_${exportTimestamp(date)}.kit.json`;
}

export function exportNationKits(world: World): Record<string, NationKitsConfig> {
  const kits: Record<string, NationKitsConfig> = {};
  for (const code of Object.keys(world.international.nations).sort()) {
    const config = getNationKits(world.nationKitOverrides, code);
    if (config) kits[code] = config;
  }
  return kits;
}

/** Validates the entire file before applying it. Nations omitted from the file keep their kits. */
export function importNationKits(world: World, parsed: unknown): { count: number; changed: boolean } {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Object.keys(parsed).length) {
    throw new Error("The kits file must contain at least one nation's kits.");
  }

  const overrides = { ...world.nationKitOverrides };
  const entries = Object.entries(parsed);
  let changed = false;
  for (const [code, config] of entries) {
    if (!Object.hasOwn(world.international.nations, code)) throw new Error(`Unknown nation in kits file: ${code}.`);
    if (!isValidNationKits(config)) {
      throw new Error(`Invalid kits for ${code}. Include home and away kits with valid presets and six-digit hex colors.`);
    }
    if (storeNationKits(overrides, code, config)) changed = true;
  }
  if (changed) world.nationKitOverrides = overrides;
  return { count: entries.length, changed };
}
