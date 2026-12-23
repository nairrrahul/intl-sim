import { readFile, writeFile } from "node:fs/promises";
import type { Game } from "../src/engine/game";
import type { RandomSource } from "../src/engine/shared/random";
import { compressText, readSaveText } from "../src/engine/save/compression";
import { createVerifiedSave, gameFromSave, parseSaveText } from "../src/engine/save/saveFile";

export async function loadGameFile(path: string, randomSource?: RandomSource): Promise<Game> {
  return gameFromSave(parseSaveText(await readSaveText(await readFile(path))), randomSource);
}

export async function writeGameFile(path: string, game: Game): Promise<void> {
  const { json } = createVerifiedSave(game);
  const content = path.toLowerCase().endsWith(".gz") ? await compressText(json) : json;
  await writeFile(path, content, { flag: "wx" });
}
