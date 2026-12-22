import { parseArgs } from "node:util";
import { loadGameFile, verifiedGameFile } from "./save-io";

export async function main(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" } }
  });
  if (values.help) {
    console.log("Usage: npm run sim:verify-save -- FILE");
    return;
  }
  if (positionals.length !== 1) throw new Error("Provide one .json or .json.gz save file.");
  const game = await loadGameFile(positionals[0]);
  const save = verifiedGameFile(game);
  console.log(`Verified ${positionals[0]} (${save.meta.season}, ${game.world.players.length} players).`);
}
