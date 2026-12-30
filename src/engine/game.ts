import { SEASON_START_YEAR } from "./config";
import { LAST_WINDOW_ID, getActiveWindow } from "./international/calendar/windows";
import { getWindowMatchdayCount } from "./international/lanes";
import { pendingGroupDraws } from "./international/groupRigging";
import { createWorld, getSimulationFailure, playMatchday, playWindow } from "./world/lifecycle";
import type { Player } from "./players/types";
import type { World } from "./world/world";
import type { RandomSource } from "./shared/random";
import { actionFailed } from "./actionResult";
import type { ActionResult } from "./actionResult";

export type { ActionResult } from "./actionResult";

/** The store publishes a new snapshot and revision when the world changes. */
export interface Game {
  world: World;
  revision: number;
}

export function createGame(randomSource?: RandomSource, { realLifeGroups = true, realAfconQualifying = false } = {}): Game {
  return { world: createWorld(randomSource, realLifeGroups, realAfconQualifying), revision: 0 };
}

export function getPlayer(game: Game, playerId: string): Player | null {
  return game.world.players.find(player => player.id === playerId) ?? null;
}

export function toggleShortlist(game: Game, playerId: string): ActionResult {
  const player = getPlayer(game, playerId);
  if (!player) return actionFailed("Player not found.");
  player.isShortlisted = !player.isShortlisted;
  return { ok: true, changed: true };
}

/** Plays the next matchday of the open window. */
export function simulateNextMatchday(game: Game): ActionResult {
  const outcome = playMatchday(game.world);
  return outcome.kind === "failed" ? actionFailed(outcome.error, outcome.changed) : { ok: true, changed: true };
}

/** Plays the rest of the open window. */
export function simulateRestOfWindow(game: Game): ActionResult {
  const outcome = playWindow(game.world);
  return outcome.kind === "failed" ? actionFailed(outcome.error, outcome.changed) : { ok: true, changed: true };
}

/** Plays `count` whole windows, starting with the open one. */
export function simulateWindows(game: Game, count: number): ActionResult {
  if (!Number.isSafeInteger(count) || count < 0) return actionFailed("Enter a whole number of windows to simulate.");
  for (let played = 0; played < count; played++) {
    const result = simulateRestOfWindow(game);
    if (!result.ok) return { ...result, changed: result.changed || played > 0 };
    if (pendingGroupDraws(game.world).length) break;
  }
  return { ok: true, changed: count > 0 };
}

/** Plays windows until the current season's last window has been played. */
export function finishSeason(game: Game): ActionResult {
  const seasonYear = game.world.year;
  let changed = false;
  while (game.world.year === seasonYear) {
    const result = simulateRestOfWindow(game);
    if (!result.ok) return { ...result, changed: result.changed || changed };
    changed = true;
    if (pendingGroupDraws(game.world).length) break;
  }
  return { ok: true, changed };
}

export interface WindowProgress {
  windowId: string;
  label: string;
  matchdaysPlayed: number;
  matchdayCount: number;
  isLastWindowOfSeason: boolean;
}

/** Progress of the open window (null when none is open). */
export function getWindowProgress(world: World): WindowProgress | null {
  const window = getActiveWindow(world.international.windows);
  if (!window) return null;
  return {
    windowId: window.windowId,
    label: window.label,
    matchdaysPlayed: window.matchdaysPlayed,
    matchdayCount: getWindowMatchdayCount(window),
    isLastWindowOfSeason: window.windowId === LAST_WINDOW_ID
  };
}

export { SEASON_START_YEAR, getSimulationFailure };
