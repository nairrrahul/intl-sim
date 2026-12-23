import { parseArgs } from "node:util";
import { createGame, getWindowProgress } from "../src/engine/game";
import { seasonDisplay } from "../src/engine/config";
import { seededRandom } from "../src/engine/shared/random";
import { loadGameFile, writeGameFile } from "./save-io";
import { DEFAULT_SEED, integerArgument, runSeason } from "./season-runner";

export async function main(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      seed: { type: "string" },
      load: { type: "string" },
      save: { type: "string" },
      windows: { type: "boolean" },
      help: { type: "boolean", short: "h" }
    }
  });
  if (values.help) {
    console.log("Usage: npm run sim:season -- [year] [--seed N] [--load FILE] [--save FILE] [--windows]");
    console.log("Finishes the current season by default, or plays through the specified start year inclusive.");
    console.log("Loading a save starts a new random stream using the supplied or default seed.");
    return;
  }
  if (positionals.length > 1) throw new Error("Provide at most one target year.");

  const seed = integerArgument(values.seed ?? DEFAULT_SEED, "Seed", 0, 0xffffffff);
  const randomSource = seededRandom(seed);
  const game = values.load ? await loadGameFile(values.load, randomSource) : createGame(randomSource);
  const target = integerArgument(positionals[0] ?? game.world.year, "Target year", game.world.year);
  console.log(`Starting at ${seasonDisplay(game.world.year)} with seed ${seed}.`);
  while (game.world.year <= target) {
    const timing = runSeason(game, values.windows);
    console.log(`Finished ${seasonDisplay(timing.year)} in ${timing.ms.toFixed(1)} ms.`);
    for (const window of timing.windows) console.log(`  ${window.id}: ${window.ms.toFixed(1)} ms`);
  }
  const nextWindow = getWindowProgress(game.world);
  console.log(`Now at ${seasonDisplay(game.world.year)}${nextWindow ? ` · ${nextWindow.label}` : ""}.`);
  if (values.save) {
    await writeGameFile(values.save, game);
    console.log(`Saved to ${values.save}.`);
  }
}
