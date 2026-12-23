import { getWindowProgress, simulateRestOfWindow } from "../src/engine/game";
import type { Game } from "../src/engine/game";

export const DEFAULT_SEED = 0x9e3779b9;

export function integerArgument(value: string | number, label: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const parsed = typeof value === "string" && !/^\d+$/.test(value) ? NaN : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}.`);
  }
  return parsed;
}

export function runSeason(game: Game, timeWindows = false) {
  const year = game.world.year;
  const windows: { id: string; ms: number }[] = [];
  const started = performance.now();
  while (game.world.year === year) {
    const id = timeWindows ? getWindowProgress(game.world)?.windowId ?? "Unknown" : "";
    const windowStarted = timeWindows ? performance.now() : 0;
    const result = simulateRestOfWindow(game);
    if (!result.ok) throw new Error(result.error);
    if (timeWindows) windows.push({ id, ms: performance.now() - windowStarted });
  }
  return { year, ms: performance.now() - started, windows };
}
