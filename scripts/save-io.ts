import { readFile, writeFile } from "node:fs/promises";
import type { Game } from "../src/engine/game";
import { compressText, readSaveText } from "../src/engine/save/compression";
import { gameFromSave, gameToSave, parseSaveText, verifySave } from "../src/engine/save/saveFile";

export async function loadGameFile(path: string): Promise<Game> {
  return gameFromSave(parseSaveText(await readSaveText(await readFile(path))));
}

export function verifiedGameFile(game: Game) {
  const file = gameToSave(game);
  const problem = verifySave(game, file);
  if (problem) throw new Error(`Save round trip failed: ${problem}`);
  return file;
}

export async function writeGameFile(path: string, game: Game): Promise<void> {
  const json = JSON.stringify(verifiedGameFile(game));
  const content = path.toLowerCase().endsWith(".gz") ? await compressText(json) : json;
  await writeFile(path, content, { flag: "wx" });
}
