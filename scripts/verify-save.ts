import { parseArgs } from "node:util";
import { createVerifiedSave } from "../src/engine/save/saveFile";
import { loadGameFile } from "./save-io";

export async function main(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" } }
  });
  if (values.help) {
    console.log("Usage: npm run sim:verify-save -- FILE");
    console.log("Loads and upgrades the save, then verifies a fresh round trip of the loaded world.");
    return;
  }
  if (positionals.length !== 1) throw new Error("Provide one .json or .json.gz save file.");
  const game = await loadGameFile(positionals[0]);
  const { file } = createVerifiedSave(game);
  console.log(`Verified ${positionals[0]} (${file.meta.season}, ${game.world.players.length} players) by round-tripping the loaded world.`);
}
