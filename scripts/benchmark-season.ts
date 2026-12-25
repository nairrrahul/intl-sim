import { parseArgs } from "node:util";
import { SEASON_START_YEAR } from "../src/engine/config";
import { createGame } from "../src/engine/game";
import { seededRandom } from "../src/engine/shared/random";
import type { AssociationChange } from "../src/engine/world/world";
import { DEFAULT_SEED, integerArgument, runSeason } from "./season-runner";

function summarizeSwitches(changes: readonly AssociationChange[]) {
  const by_age: Record<number, number> = {};
  let under_22 = 0;
  let ages_22_to_26 = 0;
  for (const { age } of changes) {
    by_age[age] = (by_age[age] ?? 0) + 1;
    if (age < 22) under_22 += 1;
    else if (age <= 26) ages_22_to_26 += 1;
  }
  return { total: changes.length, under_22, ages_22_to_26, by_age };
}

export function main(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      from: { type: "string" },
      seed: { type: "string" },
      "budget-ms": { type: "string" },
      windows: { type: "boolean" },
      switches: { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" }
    }
  });
  if (values.help) {
    console.log("Usage: npm run perf:season -- [target year] [samples] [--from YEAR] [--budget-ms MS] [--seed N] [--windows] [--switches] [--json]");
    console.log("--switches reports ages and totals from world creation through the final rollover for each seed.");
    console.log("Defaults to 2040–2049, one sample, and a strict median budget below 500 ms.");
    return;
  }
  if (positionals.length > 2) throw new Error("Provide a target year and optional sample count.");
  const targetYear = integerArgument(positionals[0] ?? 2049, "Target year", SEASON_START_YEAR);
  const samples = integerArgument(positionals[1] ?? 1, "Samples", 1);
  const firstYear = integerArgument(values.from ?? Math.min(2040, targetYear), "First reported year", SEASON_START_YEAR, targetYear);
  const budget = integerArgument(values["budget-ms"] ?? 500, "Budget in milliseconds", 1);
  const seed = integerArgument(values.seed ?? DEFAULT_SEED, "Seed", 0, 0xffffffff);

  const byYear = new Map<number, { timing: ReturnType<typeof runSeason>; players: number; undecided: number }[]>();
  const switchSamples: ({ seed: number } & ReturnType<typeof summarizeSwitches>)[] = [];
  for (let sample = 0; sample < samples; sample++) {
    const sampleSeed = (seed + sample) >>> 0;
    const game = createGame(seededRandom(sampleSeed));
    while (game.world.year <= targetYear) {
      const year = game.world.year;
      if (year < firstYear) {
        runSeason(game);
        continue;
      }
      const players = game.world.players.length;
      const undecided = game.world.players.filter(player =>
        !player.isRetired && player.nationalityDecision && !player.nationalityDecision.commitment
      ).length;
      const timing = runSeason(game, values.windows);
      const seasonSamples = byYear.get(year) ?? [];
      seasonSamples.push({ timing, players, undecided });
      byYear.set(year, seasonSamples);
    }
    if (values.switches) {
      switchSamples.push({ seed: sampleSeed, ...summarizeSwitches(game.world.associationChanges) });
    }
  }

  const report = [...byYear].map(([year, runs]) => {
    const sorted = runs.map(run => run.timing.ms).sort((a, b) => a - b);
    const lower = sorted[Math.floor((sorted.length - 1) / 2)];
    const upper = sorted[Math.floor(sorted.length / 2)];
    return {
      year,
      median_ms: (lower + upper) / 2,
      min_ms: sorted[0],
      max_ms: sorted[sorted.length - 1],
      players: runs[runs.length - 1].players,
      undecided: runs[runs.length - 1].undecided
    };
  });

  if (values.json) {
    console.log(JSON.stringify({
      seed, samples, budget_ms: budget, seasons: report,
      ...(values.switches ? { switches: switchSamples } : {}),
      ...(values.windows ? { windows: [...byYear].map(([year, runs]) => ({
        year, samples: runs.map(run => run.timing.windows)
      })) } : {})
    }, null, 2));
  } else {
    if (values.windows) {
      for (const [year, runs] of byYear) {
        runs.forEach(({ timing }, index) => {
          const windows = timing.windows.map(window => `${window.id} ${window.ms.toFixed(1)}`).join(", ");
          console.log(`${year} sample ${index + 1} windows: ${windows} ms`);
        });
      }
    }
    console.log("year\tmedian_ms\tmin_ms\tmax_ms\tplayers\tundecided");
    for (const { year, median_ms, min_ms, max_ms, players, undecided } of report) {
      console.log(`${year}\t${median_ms.toFixed(1)}\t${min_ms.toFixed(1)}\t${max_ms.toFixed(1)}\t${players}\t${undecided}`);
    }
    if (values.switches) {
      console.log("seed\tswitches\tunder_22\tages_22_to_26\tcount_by_age");
      for (const sample of switchSamples) {
        const ages = Object.entries(sample.by_age).map(([age, count]) => `${age}=${count}`).join(", ");
        console.log(`${sample.seed}\t${sample.total}\t${sample.under_22}\t${sample.ages_22_to_26}\t${ages || "-"}`);
      }
    }
  }

  const overBudget = report.filter(row => row.median_ms >= budget);
  if (overBudget.length) {
    const seasons = overBudget.map(row => `${row.year}: ${row.median_ms.toFixed(1)} ms`);
    throw new Error(`Season performance budget exceeded (must be <${budget} ms): ${seasons.join(", ")}`);
  }
}
