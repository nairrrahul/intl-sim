export const SAVE_FORMAT = "international-soccer-simulator-save";

/**
 * v1: the world (season year, international competitions, random players).
 * v2: players loaded from players.json, nation squads/formations, retirement, God Mode, rigged matches.
 *     (v2 saves made before goals/assists/trophies/Confederations Cup are upgraded when loaded.)
 * v3: InternationalMatch is nested (goalInfo, nationsLeagueInfo, windowInfo, competitionInformation, matchChangeInfo).
 *     v2 saves hold flat matches and are converted when loaded (see legacyMatches.ts).
 * v4: save-backed custom international competition hosts.
 * v5: players have secondary-position ratings.
 * v6: players store dual-national decisions and nation-attributed senior/youth cap totals.
 * v7: committed secondary nationals become the player's primary nationality.
 * v8: players store their five most recent senior or U20 match appearances.
 * v9: the world retains a history of changes of association.
 * v10: senior caps permanently lock national-team eligibility.
 * v11: senior national teams have ten substitutes.
 * v12: saves store whether superstar regens are enabled.
 * v13: saves store custom national team kits.
 * v14: scheduled rounds carry progression metadata and World Cup phases record their format.
 * v15: national squads refresh with role flow when the next window opens.
 * v16: saves store extra regen settings and the selected nations.
 * v17: AFCON qualifying stores the format separately for each edition and for future draws.
 * v18: World Cup editions retain the AFC qualifying format and calendar they started with.
 * v19: World Cup editions retain their CONCACAF second-round group size and calendar.
 * v20: Olympic editions store their own squads, fixtures and results.
 */
export const SAVE_VERSION = 20;
const OLDEST_LOADABLE_VERSION = 2;

export interface SaveMeta {
  season: string;
  year: number;
  /** The open window at the time of saving (null if none). */
  window: string | null;
  savedAt: string;
}

export interface SaveFile {
  format: string;
  version: number;
  meta: SaveMeta;
  root: unknown;
  nodes: unknown[];
}

/** Checks the file header before the save is shown in a confirmation dialog or decoded. */
export function parseSaveFile(value: unknown): SaveFile {
  const file = value as Partial<SaveFile> | null;
  if (!file || typeof file !== "object" || file.format !== SAVE_FORMAT) {
    throw new Error("This file is not an International Soccer Simulator save.");
  }
  const { version, meta } = file;
  if (typeof version !== "number" || !Number.isSafeInteger(version)) {
    throw new Error("The save file has an invalid version.");
  }
  if (version > SAVE_VERSION) {
    throw new Error("This save was created by a newer version of the game and cannot be loaded.");
  }
  if (version < OLDEST_LOADABLE_VERSION) {
    throw new Error("This save was created by an older version of the game and cannot be loaded.");
  }
  if (!meta || typeof meta !== "object" ||
      typeof meta.season !== "string" || !meta.season.trim() || !Number.isSafeInteger(meta.year) ||
      (meta.window !== null && (typeof meta.window !== "string" || !meta.window.trim())) ||
      typeof meta.savedAt !== "string" || !Number.isFinite(Date.parse(meta.savedAt))) {
    throw new Error("The save file has invalid season, window, or timestamp metadata.");
  }
  if (!Array.isArray(file.nodes) || file.root === undefined) {
    throw new Error("The save file is incomplete or corrupted.");
  }
  return { format: SAVE_FORMAT, version, meta, root: file.root, nodes: file.nodes };
}

export function parseSaveText(text: string): SaveFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON, so it cannot be a game save.");
  }
  return parseSaveFile(parsed);
}
