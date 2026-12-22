import { finishSeason, getWindowProgress, simulateRestOfWindow } from "../src/engine/game";
import type { Game } from "../src/engine/game";

export const DEFAULT_SEED = 0x9e3779b9;

export function integerArgument(value: string | number, label: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const parsed = typeof value === "string" && !/^\d+$/.test(value) ? NaN : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}.`);
  }
  return parsed;
}

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function runSeason(game: Game, timeWindows = false) {
  const year = game.world.year;
  const windows: { id: string; ms: number }[] = [];
  const started = performance.now();
  if (timeWindows) {
    while (game.world.year === year) {
      const id = getWindowProgress(game.world)?.windowId;
      const windowStarted = performance.now();
      const result = simulateRestOfWindow(game);
      if (!result.ok) throw new Error(result.error ?? `Could not finish season ${year}.`);
      windows.push({ id: id ?? "Unknown", ms: performance.now() - windowStarted });
    }
  } else {
    const result = finishSeason(game);
    if (!result.ok) throw new Error(result.error ?? `Could not finish season ${year}.`);
  }
  return { year, ms: performance.now() - started, windows };
}
