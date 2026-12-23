import { seasonDisplay } from "../config";
import type { Game } from "../game";
import { getActiveWindow } from "../international/calendar/windows";
import { initializeSavedTournamentInsights } from "../international/editionInsights";
import { getPlayersById } from "../players/lookup";
import { getSimulationFailure } from "../world/lifecycle";
import type { World } from "../world/world";
import type { RandomSource } from "../shared/random";
import { setWorldRandomSource } from "../world/random";
import { compareGraphs, deserializeGraph, serializeGraph } from "./graphSerializer";
import { SAVE_FORMAT, SAVE_VERSION, parseSaveFile, parseSaveText } from "./saveEnvelope";
import type { SaveFile } from "./saveEnvelope";
import { migrateSavedWorld } from "./saveMigrations";
import { readWorldForMigration, validateResumableWorld } from "./saveValidation";

export { SAVE_FORMAT, SAVE_VERSION, parseSaveFile, parseSaveText } from "./saveEnvelope";
export type { SaveFile, SaveMeta } from "./saveEnvelope";

function describeOpenWindow(world: World): string | null {
  const open = getActiveWindow(world.international.windows);
  return open ? `${open.windowId} ${open.year}` : null;
}

export function gameToSave(game: Game): SaveFile {
  const failure = getSimulationFailure(game.world);
  if (failure) throw new Error(failure);

  const { root, nodes } = serializeGraph({ world: game.world });
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    meta: {
      season: seasonDisplay(game.world.year),
      year: game.world.year,
      window: describeOpenWindow(game.world),
      savedAt: new Date().toISOString()
    },
    root,
    nodes
  };
}

export function gameFromSave(input: SaveFile, randomSource?: RandomSource): Game {
  const file = parseSaveFile(input);
  const world = readWorldForMigration(deserializeGraph(file.root, file.nodes));
  try {
    migrateSavedWorld(world, file.version);
  } catch (error) {
    throw new Error(`Could not upgrade save data: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  validateResumableWorld(world);
  try {
    initializeSavedTournamentInsights(world.international, getPlayersById(world.players));
  } catch (error) {
    throw new Error(`Could not restore saved tournament insights: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error });
  }
  if (randomSource) setWorldRandomSource(world, randomSource);
  return { world, revision: 0 };
}

function compareReloadedWorld(game: Game, json: string): string | null {
  const reloaded = gameFromSave(parseSaveText(json));
  return compareGraphs({ world: game.world }, { world: reloaded.world });
}

/** Returns the first difference or load error when round-tripping a save, or null on success. */
export function verifySave(game: Game, file: SaveFile): string | null {
  try {
    return compareReloadedWorld(game, JSON.stringify(file));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Builds a new save and checks the exact JSON that the browser or CLI will export. */
export function createVerifiedSave(game: Game): { file: SaveFile; json: string } {
  const file = gameToSave(game);
  const json = JSON.stringify(file);
  let problem: string | null;
  try {
    problem = compareReloadedWorld(game, json);
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  if (problem) throw new Error(`Save round trip failed: ${problem}`);
  return { file, json };
}

export function saveFileName(game: Game): string {
  const open = describeOpenWindow(game.world)?.split(" ")[0] ?? "done";
  return `international-save_${seasonDisplay(game.world.year)}_${open}.json`;
}
