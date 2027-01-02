import { SEASON_START_YEAR } from "../config";
import { LAST_WINDOW_ID, WINDOW_DEFS } from "../international/calendar/windows";
import { advanceGoldenGenerations } from "../international/goldenGeneration";
import { isPlayed } from "../international/matchInfo";
import { pendingGroupDraws } from "../international/groupRigging";
import { createInternationalState } from "../international/state";
import type { InternationalMatch, WindowRecord } from "../international/types";
import { openNextWindow } from "../international/windowBuilder";
import { completeWindow } from "../international/windowCompletion";
import { simulateMatchday } from "../international/windowSimulation";
import { DEVELOPMENT_FACILITY_RATING } from "../players/config";
import { formatPlayerId } from "../players/ids";
import { advancePlayerOneYear } from "../players/growth";
import { loadPlayersFromFile, nextSequenceAfter } from "../players/loader";
import { applyNewgenAdjustments, applyWonderkids, generateExtraNationNewgens, generateNationNewgens } from "../players/newgen";
import { pruneRetiredPlayers, retireScheduledPlayers, schedulePlayerRetirements } from "../players/retirement";
import type { World } from "./world";
import { createExtraRegensSettings, createMatchModalOptions } from "./world";
import type { Player } from "../players/types";
import type { RandomSource } from "../shared/random";
import { setWorldRandomSource, withWorldRandom } from "./random";
import {
  createYearlyAwards,
  finalizeYearlyAwards
} from "../players/awards";

/** A new world: players loaded from players.json, retirements scheduled, and the first window open. */
export function createWorld(randomSource?: RandomSource, realLifeGroups = true, realAfconQualifying = false): World {
  const players = loadPlayersFromFile(SEASON_START_YEAR);
  const world: World = {
    year: SEASON_START_YEAR,
    international: createInternationalState(),
    players,
    nextPlayerSeq: nextSequenceAfter(players),
    godMode: false,
    groupDrawRequests: [],
    realLifeGroups,
    realAfconQualifying,
    noRankingPointsOnKnockoutLoss: false,
    superstarRegens: true,
    extraRegens: createExtraRegensSettings(),
    matchModalOptions: createMatchModalOptions(),
    yearlyAwards: createYearlyAwards(),
    associationChanges: [],
    nationKitOverrides: {},
  };
  if (randomSource) setWorldRandomSource(world, randomSource);
  withWorldRandom(world, () => {
    schedulePlayerRetirements(world);
    openNextWindow(world);
  });
  return world;
}

export function allocatePlayerId(world: World): string {
  return formatPlayerId(world.nextPlayerSeq++);
}

function youthTier(rating: number): "high" | "mid" | "low" {
  if (rating > 115) return "high";
  if (rating >= 60) return "mid";
  return "low";
}

function generateSeasonNewgens(world: World): void {
  const groups = { high: [], mid: [], low: [] } as Record<"high" | "mid" | "low", Player[]>;
  for (const nation of Object.values(world.international.nations)) {
    const newgens = generateNationNewgens(
      nation.code, nation.youthRating, world.year, () => allocatePlayerId(world)
    );
    groups[youthTier(nation.youthRating)].push(...newgens);
  }
  applyNewgenAdjustments({
    highPot: groups.high,
    midPot: groups.mid,
    lowPot: groups.low
  });
  const intake = [...groups.high, ...groups.mid, ...groups.low];
  
  if (world.superstarRegens) applyWonderkids(intake);
  world.players.push(...intake);

  if (world.extraRegens.enabled) {
    for (const code of world.extraRegens.nationCodes) {
      const nation = world.international.nations[code];
      world.players.push(...generateExtraNationNewgens(
        code, nation.youthRating, world.year, () => allocatePlayerId(world)
      ));
    }
  }
}

/**
 * Rolls the world into the next season: scheduled players retire, unused players are
 * pruned, everyone ages a year but only active players develop, new retirements are scheduled and
 * each nation receives its newgens.
 */
function advanceYear(world: World): void {
  finalizeYearlyAwards(world);
  retireScheduledPlayers(world);
  pruneRetiredPlayers(world);
  world.year += 1;
  advanceGoldenGenerations(world.international);
  for (const player of world.players) {
    if (player.isRetired) player.age += 1; // retired players keep ageing, but their ratings and history are frozen
    else advancePlayerOneYear(player, world.year, DEVELOPMENT_FACILITY_RATING);
  }
  generateSeasonNewgens(world);
  schedulePlayerRetirements(world);
}

interface PlayedMatchday {
  kind: "matchday-played";
  window: WindowRecord;
  matchday: number;
}

interface CompletedWindow {
  kind: "window-completed";
  window: WindowRecord;
  /** The final matchday, or null if the window had no scheduled rounds. */
  matchday: number | null;
  nextWindow: WindowRecord;
  seasonRolledOver: boolean;
}

interface AdvancementFailure {
  kind: "failed";
  error: string;
  changed: boolean;
}

export type MatchdayOutcome = PlayedMatchday | CompletedWindow | AdvancementFailure;
export type WindowOutcome = CompletedWindow | AdvancementFailure | { kind: "draw-pending" };

// A partial transition may have updated fixtures, players or editions already.
// Keep that world blocked for this session. A newly created or loaded world can advance.
const simulationFailures = new WeakMap<World, string>();

export function getSimulationFailure(world: World): string | undefined {
  return simulationFailures.get(world);
}

function failure(error: string, changed = false): AdvancementFailure {
  return { kind: "failed", error, changed };
}

/** Plays one matchday, or closes an empty window. A completed window opens its successor before returning. */
export function playMatchday(world: World): MatchdayOutcome {
  const previousFailure = getSimulationFailure(world);
  if (previousFailure) return failure(previousFailure);
  if (pendingGroupDraws(world).length) return failure("Resolve the pending group draws before advancing.");

  const windows = world.international.windows;
  const openWindows = windows.filter(window => window.status === "scheduled");
  if (openWindows.length === 0) return failure("There is no open international window.");
  if (openWindows.length !== 1) return failure("There is more than one open international window.");

  const [window] = openWindows;
  if (window !== windows.at(-1) || window.year !== world.year || !WINDOW_DEFS.some(def => def.id === window.windowId)) {
    return failure("The open international window does not match the current season and calendar.");
  }

  const { matchdaysPlayed } = window;
  if (!Number.isSafeInteger(matchdaysPlayed) || matchdaysPlayed < 0 ||
      window.rounds.some(round => !Number.isSafeInteger(round.matchday) || round.matchday < 1)) {
    return failure(`Invalid matchday schedule for ${window.label}.`);
  }

  const emptyWindow = window.rounds.length === 0;
  const matchday = matchdaysPlayed + 1;
  const roundsToPlay = window.rounds.filter(round => round.matchday === matchday);
  if (emptyWindow ? matchdaysPlayed !== 0 : roundsToPlay.length === 0) {
    return failure(`The matchday cursor does not match the schedule for ${window.label}.`);
  }
  const fixtures = new Set<InternationalMatch>();
  for (const round of roundsToPlay) {
    for (const match of round.matches) {
      if (isPlayed(match) || fixtures.has(match)) {
        return failure(`Matchday ${matchday} of ${window.label} contains a played or duplicate fixture.`);
      }
      fixtures.add(match);
    }
  }

  try {
    return withWorldRandom<MatchdayOutcome>(world, () => {
      if (!emptyWindow && !simulateMatchday(world, window, matchday, roundsToPlay)) {
        return { kind: "matchday-played", window, matchday };
      }

      completeWindow(world.international, window, world.realLifeGroups);
      const seasonRolledOver = window.windowId === LAST_WINDOW_ID;
      if (seasonRolledOver) advanceYear(world);
      const nextWindow = openNextWindow(world);
      return { kind: "window-completed", window, matchday: emptyWindow ? null : matchday, nextWindow, seasonRolledOver };
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const message = `Simulation stopped while advancing ${window.label} (${detail}). Load an earlier save or start a new game to continue.`;
    simulationFailures.set(world, message);
    return failure(message, true);
  }
}

/** Advances through the open window without playing any matchdays in the successor. */
export function playWindow(world: World): WindowOutcome {
  let outcome = playMatchday(world);
  while (outcome.kind === "matchday-played") {
    if (pendingGroupDraws(world).length) return { kind: "draw-pending" };
    outcome = playMatchday(world);
    if (outcome.kind === "failed") return { ...outcome, changed: true };
  }
  return outcome;
}
