import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEASON_START_YEAR, createGame, simulateNextMatchday } from "../src/engine/game";
import { WINDOW_DEFS, getActiveWindow } from "../src/engine/international/calendar/windows";
import { checkGoalAnimations } from "./regressions/goalAnimations";
import { checkGoalDetails } from "./regressions/goalDetails";
import { checkGroupRigging } from "./regressions/groupRigging";
import { checkMatchKits } from "./regressions/matchKits";
import { checkMatchMomentum } from "./regressions/matchMomentum";
import { checkDiscipline } from "./regressions/discipline";
import { checkSubstitutions } from "./regressions/substitutions";
import { checkArena, checkArenaExports } from "./regressions/arena";
import { checkAfconQualifying } from "./regressions/afcon";
import { checkCompetitionProgression } from "./regressions/competitionProgression";
import { checkLifecycle } from "./regressions/lifecycle";
import { checkNationalityCommitments } from "./regressions/nationality";
import { checkNationFixtures } from "./regressions/nationFixtures";
import { checkNationsLeague, checkPlayoffSave, checkSwissSave } from "./regressions/nationsLeague";
import { checkOlympics } from "./regressions/olympics";
import { checkRandomness } from "./regressions/randomness";
import baseline from "./regressions/season-baseline.json";
import { checkLegacySaves, checkRoundMetadataMigration, checkSaveCheckpoint, checkSaveValidation, checkTournamentBackfill, pendingKnockout } from "./regressions/saves";
import { checkOptimizedSquadSelection } from "./regressions/squadSelection";
import { BASELINE_SEED, FINAL_SEASON, seasonSnapshot } from "./regressions/season-snapshot";
import { checkTie } from "./regressions/tie";
import { checkTournamentHistory } from "./regressions/tournamentHistory";
import { checkRecords } from "./regressions/records";
import { checkUefaDraws } from "./regressions/uefaDraws";
import { checkUefaWorldCupQualifying } from "./regressions/uefaWorldCupQualifying";
import { loadGameFile } from "./save-io";
import { seededRandom } from "../src/engine/shared/random";

function checkCli(args: string[], exitCode: number, expected: RegExp) {
  const result = spawnSync(process.execPath, ["scripts/run.mjs", ...args], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, exitCode, result.stderr || result.stdout);
  assert.match(exitCode === 0 ? result.stdout : result.stderr, expected);
}

async function runCycle(directory?: string) {
  // Keep the original seeded simulation as the regression baseline for random draws.
  const game = createGame(seededRandom(BASELINE_SEED), { realLifeGroups: false });
  if (directory) await checkSaveCheckpoint(game, directory, "open");
  const seasons: ReturnType<typeof seasonSnapshot>[] = [];
  let checkedKnockout = false;
  let checkedSecondLeg = false;
  let checkedNationFixture = false;
  const checkedSwissSaves = new Set<number>();
  while (game.world.year <= FINAL_SEASON) {
    const year = game.world.year;
    while (game.world.year === year) {
      const previous = getActiveWindow(game.world.international.windows);
      assert.ok(previous, "A running season has an open window");
      if (directory && !checkedNationFixture && previous.matchdaysPlayed === 0) {
        checkedNationFixture = checkNationFixtures(game.world);
      }
      const result = simulateNextMatchday(game);
      if (!result.ok) assert.fail(result.error);
      const open = getActiveWindow(game.world.international.windows);
      if (directory && open && (open.year === 2028 || open.year === 2030) &&
        open.windowId === "IW2" && !checkedSwissSaves.has(open.year)) {
        checkSwissSave(game);
        checkedSwissSaves.add(open.year);
      }
      if (directory && !checkedSecondLeg && open?.rounds.some(round =>
        round.kind === "goldCupPlayoff" && round.leg === 2 && round.matchday === open.matchdaysPlayed + 1)) {
        checkRoundMetadataMigration(game, true);
        checkedSecondLeg = true;
      }
      if (directory && !checkedKnockout && pendingKnockout(game)) {
        await checkSaveCheckpoint(game, directory, "knockout");
        checkedKnockout = true;
      }
    }
    const played = game.world.international.windows.filter(window => window.year === year && window.status === "played");
    assert.deepEqual(played.map(window => window.windowId), WINDOW_DEFS.map(window => window.id));
    seasons.push(seasonSnapshot(game.world, played));
    if (directory && year === SEASON_START_YEAR) {
      const open = game.world.international.windows.filter(window => window.status === "scheduled");
      assert.deepEqual(open.map(window => [window.year, window.windowId, window.matchdaysPlayed]),
        [[year + 1, WINDOW_DEFS[0].id, 0]]);
      await checkSaveCheckpoint(game, directory, "rollover");
      checkTournamentBackfill(game);
      checkArenaExports(game.world, false);
    }
  }
  if (directory) {
    assert.ok(checkedKnockout, "The cycle must exercise a save with a scheduled knockout");
    assert.ok(checkedSecondLeg, "The cycle must exercise migration with a scheduled second leg");
    assert.ok(checkedNationFixture, "The cycle must exercise rigging a projected fixture through its original match");
    assert.deepEqual([...checkedSwissSaves], [2028, 2030], "Reload both UEFA Nations League Swiss schedules");
    checkNationsLeague(game.world);
    checkUefaDraws(game.world);
    checkUefaWorldCupQualifying(game.world);
    checkTournamentHistory(game.world.international);
    checkRecords(game.world);
    checkRoundMetadataMigration(game);
    checkCompetitionProgression(game);
    checkArenaExports(game.world, true);
    checkOlympics(game);
  }
  assert.ok(game.world.international.worldCup.editions.some(edition =>
    edition.tournament?.completed && edition.tournament.year === FINAL_SEASON - 1));
  return { seed: BASELINE_SEED, seasons };
}

export async function main(args: string[]) {
  const originalRandom = Math.random;
  try {
    if (args.length === 1 && args[0] === "--print-baseline") {
      console.log(JSON.stringify(await runCycle(), null, 2));
      return;
    }
    if (args.length) throw new Error("Usage: npm run check:regressions [-- --print-baseline]");

    checkGoalDetails();
    checkGoalAnimations();
    checkMatchKits();
    checkMatchMomentum();
    checkDiscipline();
    checkSubstitutions();
    checkOptimizedSquadSelection();
    checkAfconQualifying();
    checkGroupRigging();

    const directory = await mkdtemp(join(tmpdir(), "intl-sim-regressions-"));
    try {
      const actual = await runCycle(directory);
      assert.equal(actual.seed, baseline.seed);
      assert.equal(actual.seasons.length, baseline.seasons.length);
      for (const [index, season] of actual.seasons.entries()) {
        assert.deepEqual(season, baseline.seasons[index], `Simulation baseline for season ${season.year}`);
      }
      console.log("Seeded competition cycle and current save checkpoints passed.");

      checkPlayoffSave();
      checkLifecycle();
      console.log("World advancement equivalence, preflight, and partial failure recovery passed.");

      Math.random = seededRandom(BASELINE_SEED);
      const game = createGame(seededRandom(BASELINE_SEED));
      checkLegacySaves(game);
      await checkSaveValidation(game);
      checkTie();
      checkArena(game.world);
      console.log("Legacy save fixtures, aggregate ranking, and Arena replay cases passed.");
      checkNationalityCommitments(game);
      console.log("Nationality policy, roster arbitration, cap locks, and manual switch reload passed.");
      checkRandomness(game.world);
      console.log("Window timing equivalence, world random isolation, name draw order, and seeded load passed.");

      checkCli(["verify-save", join(directory, "knockout.json.gz")], 0, /Verified .*knockout\.json\.gz/);
      const resumedPath = join(directory, "resumed.json.gz");
      checkCli(["simulate-season", "--load", join(directory, "rollover.json"), "--seed", String(BASELINE_SEED),
        "--save", resumedPath], 0, /Finished 2027-28/);
      assert.equal((await loadGameFile(resumedPath)).world.year, SEASON_START_YEAR + 2);
      checkCli(["benchmark-season", "--help"], 0, /Usage: npm run perf:season/);
      checkCli(["benchmark-season", "2026", "0"], 1, /Samples must be an integer/);
      checkCli(["benchmark-season", "2026", "--switches", "--json", "--budget-ms", "10000"], 0, /"by_age":/);
      checkCli(["simulate-season", "--seed", "invalid"], 1, /Seed must be an integer/);
      checkCli(["verify-save"], 1, /Provide one .json or .json.gz save file/);
      checkCli(["missing-command"], 1, /Unknown simulation script/);
      console.log("Bundled CLI commands and argument error exit codes passed.");
    } finally {
      for (const file of await readdir(directory)) await unlink(join(directory, file));
      await rmdir(directory);
    }
  } finally {
    Math.random = originalRandom;
  }
}
