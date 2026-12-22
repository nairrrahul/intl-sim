import { WINDOW_DEFS } from "../international/calendar/windows";
import { COMPETITIONS } from "../international/editionInsights";
import type { InternationalMatch, WindowRecord } from "../international/types";
import type { World } from "../world/world";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireSaveData(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error(`The save file has missing or invalid ${field}.`);
}

function isRecordList(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(isRecord);
}

/** Checks the containers migrations read. Fields supplied by a migration may still be absent. */
export function readWorldForMigration(root: unknown): World {
  requireSaveData(isRecord(root) && isRecord(root.world), "world data");
  const { world } = root;
  requireSaveData(Number.isSafeInteger(world.year) && Number.isSafeInteger(world.nextPlayerSeq) &&
    typeof world.godMode === "boolean", "world settings");
  requireSaveData(isRecordList(world.players) && world.players.every(player => isRecordList(player.progression)),
    "players or player progression");
  requireSaveData(world.associationChanges == null || isRecordList(world.associationChanges), "association history");
  requireSaveData(isRecord(world.international), "international data");

  const state = world.international;
  requireSaveData(isRecord(state.nations) && Object.values(state.nations).every(isRecord), "nations");
  requireSaveData(isRecordList(state.windows) && Array.isArray(state.rankingHistory), "window or ranking history");
  requireSaveData(isRecord(state.nationsLeague) && isRecord(state.nationsLeague.divisions) && isRecord(state.nationsLeague.pots),
    "Nations League divisions or pots");
  for (const key of ["nationsLeague", "goldCup", "copaAmerica", "afcon", "afcCup", "ofcCup", "euroQualifiers", "euro", "worldCup"]) {
    const competition = state[key];
    requireSaveData(isRecord(competition) && isRecordList(competition.editions), `${key} editions`);
  }
  for (const key of ["confedCup", "u20WorldCup", "u20Qualifying"]) {
    const competition = state[key];
    requireSaveData(competition == null || (isRecord(competition) && isRecordList(competition.editions)), `${key} editions`);
  }
  for (const key of ["afcon", "afcCup", "ofcCup"]) {
    const competition = state[key];
    requireSaveData(isRecord(competition) && isRecordList(competition.qualifyingEditions), `${key} qualifying editions`);
  }
  requireSaveData(isRecord(state.goldCup) && isRecordList(state.goldCup.playoffEditions), "Gold Cup playoff editions");

  // Domain checks run after migrations have filled the older representations.
  return world as unknown as World;
}

function validateOpenWindow(world: World, open: WindowRecord): void {
  requireSaveData(isRecord(open.callUps) && Object.values(open.callUps).every(
    ids => Array.isArray(ids) && ids.every(id => typeof id === "string")), "open-window call-ups");
  const { matchdaysPlayed } = open;
  requireSaveData(Number.isSafeInteger(matchdaysPlayed) && matchdaysPlayed >= 0, "open-window matchday cursor");

  const upcomingDays = new Set<number>();
  const upcomingFixtures = new Set<InternationalMatch>();
  let lastDay = 0;
  for (const round of open.rounds) {
    requireSaveData(isRecord(round) && typeof round.lane === "string" && Number.isSafeInteger(round.matchday) &&
      round.matchday >= 1 && Array.isArray(round.matches), "open-window rounds");
    lastDay = Math.max(lastDay, round.matchday);
    if (round.matchday <= matchdaysPlayed) continue;
    upcomingDays.add(round.matchday);
    for (const match of round.matches) {
      requireSaveData(isRecord(match) && typeof match.home === "string" && typeof match.away === "string" &&
        Object.hasOwn(world.international.nations, match.home) && Object.hasOwn(world.international.nations, match.away) &&
        typeof match.kind === "string" && match.goalInfo === null && !upcomingFixtures.has(match),
      "upcoming fixtures in the open window");
      upcomingFixtures.add(match);
    }
  }
  requireSaveData(upcomingDays.size === lastDay - matchdaysPlayed && (lastDay === 0 || upcomingDays.size > 0),
    "open-window matchday schedule");
}

/** Checks the normalized data needed to install a game and advance its open window. */
export function validateResumableWorld(world: World): void {
  const state = world.international;
  const open = state.windows.filter(window => window.status === "scheduled");
  requireSaveData(open.length === 1 && open[0] === state.windows.at(-1) && open[0].year === world.year &&
    WINDOW_DEFS.some(def => def.id === open[0].windowId), "open international window");
  for (const window of state.windows) {
    requireSaveData((window.status === "played" || window.status === "scheduled") && typeof window.label === "string" &&
      Array.isArray(window.rounds), "window history");
  }
  validateOpenWindow(world, open[0]);

  requireSaveData(isRecord(world.yearlyAwards) && isRecord(state.upsets) && isRecord(state.fixedCompetitionHosts),
    "awards, upsets, or fixed competition hosts");
  for (const edition of state.nationsLeague.editions) {
    requireSaveData(isRecord(edition.divisions) && Array.isArray(edition.matches), "Nations League edition data");
  }
  for (const edition of state.worldCup.editions) {
    const regions = ["UEFA", "CONCACAF", "CONMEBOL", "OFC", "AFC", "CAF"] as const;
    requireSaveData(isRecord(edition.regions) && isRecord(edition.intercontinental) &&
      regions.every(key => isRecord(edition.regions[key]?.phases)) &&
      isRecord(edition.intercontinental.phases), "World Cup qualifying regions");
  }
  for (const edition of state.u20Qualifying.editions) {
    requireSaveData(isRecord(edition.confederations), "U20 qualifying confederations");
  }
  for (const [key, info] of Object.entries(COMPETITIONS)) {
    for (const edition of info.editions(state)) {
      requireSaveData(Array.isArray(edition.teams) && isRecord(edition.seedRanks) && isRecordList(edition.groups) &&
        edition.groups.every(group => Array.isArray(group.teams) && Array.isArray(group.matches)) &&
        (edition.knockout == null || isRecordList(edition.knockout)), `${key} tournament draw`);
    }
  }
}
