import { createGame, simulateRestOfWindow } from "../src/engine/game";

const targetYear = Number(process.argv[2] ?? 2049);
const samples = Number(process.argv[3] ?? 1);
const showWindows = process.argv.includes("--windows");

if (!Number.isInteger(targetYear) || targetYear < 2026) {
  throw new Error("Target year must be an integer no earlier than 2026.");
}
if (!Number.isInteger(samples) || samples < 1) {
  throw new Error("Samples must be a positive integer.");
}

const seasonSamples = new Map<number, number[]>();
const seasonPopulations = new Map<number, { players: number; undecided: number }>();

for (let sample = 0; sample < samples; sample += 1) {
  let randomState = (0x9e3779b9 + sample) >>> 0;
  Math.random = () => {
    randomState += 0x6d2b79f5;
    let value = randomState;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
  const game = createGame();
  while (game.world.year <= targetYear) {
    const year = game.world.year;
    seasonPopulations.set(year, {
      players: game.world.players.length,
      undecided: game.world.players.filter(player =>
        !player.isRetired && player.nationalityDecision && !player.nationalityDecision.commitment
      ).length
    });
    const started = performance.now();
    const windowTimings: number[] = [];
    while (game.world.year === year) {
      const windowStarted = performance.now();
      const result = simulateRestOfWindow(game);
      if (!result.ok) throw new Error(result.error ?? `Could not finish season ${year}.`);
      windowTimings.push(performance.now() - windowStarted);
    }
    const elapsed = performance.now() - started;
    if (showWindows && year >= 2040) {
      console.log(`${year} windows: ${windowTimings.map(value => value.toFixed(1)).join(", ")} ms`);
    }
    const timings = seasonSamples.get(year) ?? [];
    timings.push(elapsed);
    seasonSamples.set(year, timings);
  }
}

console.log("year\tmedian_ms\tmin_ms\tmax_ms\tplayers\tundecided");
const overBudget: string[] = [];
for (const [year, timings] of seasonSamples) {
  if (year < 2040) continue;
  const sorted = [...timings].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const population = seasonPopulations.get(year)!;
  console.log(`${year}\t${median.toFixed(1)}\t${sorted[0].toFixed(1)}\t${sorted.at(-1)!.toFixed(1)}\t${population.players}\t${population.undecided}`);
  if (median >= 500) overBudget.push(`${year}: ${median.toFixed(1)} ms`);
}
if (overBudget.length > 0) {
  throw new Error(`Season performance budget exceeded (must be <500 ms): ${overBudget.join(", ")}`);
}
