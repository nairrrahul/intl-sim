import { seasonDisplay } from "../config";
import type { Game } from "../game";
import { createConfedCupState } from "../international/competitions/confedCup";
import { createU20WorldCupState } from "../international/competitions/u20WorldCup";
import { createEmptySquadState, getMatchdaySquads, refreshAllNationSquads, refreshNationSquad } from "../international/squads";
import { initializeSavedTournamentInsights } from "../international/editionInsights";
import { getPlayersById } from "../players/lookup";
import { getPlayerName } from "../players/display";
import { migrateLegacyMatches } from "./legacyMatches";
import { compareGraphs, deserializeGraph, serializeGraph } from "./graphSerializer";
import type { World } from "../world/world";
import { createU20QualifyingState } from "../international/competitions/u20Qualifying";
import { createYearlyAwards } from "../players/awards";
import { createUpsetHistory } from "../international/upsets";
import {
  createFixedCompetitionHosts, recordInternationalCompetitionHosts
} from "../international/competitions/fixedHosts";
import { FIRST_WINDOW_ID, getActiveWindow } from "../international/calendar/windows";
import { getInternationalWindowType, getNextCompetitionWindow } from "../international/calendar/windowCalendar";
import { createLegacyPrimaryDecision } from "../international/nationalityCommitment";
import { getSeniorNationCode, swapPrimaryAndSecondaryNationalities } from "../players/nationality";
import { getSimulationFailure } from "../world/lifecycle";

export const SAVE_FORMAT = "international-soccer-simulator-save";

/**
 * v1: the world (season year, international competitions, random players).
 * v2: players loaded from players.json, nation squads/formations, retirement, God Mode, rigged matches.
 *     (v2 saves made before goals/assists/trophies/Confederations Cup are upgraded when loaded.)
 * v3: InternationalMatch is nested (goalInfo, nationsLeagueInfo, windowInfo, competitionInformation, matchChangeInfo).
 *     v2 saves hold flat matches and are converted when loaded (see legacyMatches.ts).
 * v4: save-backed custom international competition hosts.
 * v5: players have secondary-position ratings.
 * v6: players store dual-national decisions and nation-attributed senior/youth cap totals.
 * v7: committed secondary nationals become the player's primary nationality.
 * v8: players store their five most recent senior or U20 match appearances.
 * v9: the world retains a history of changes of association.
 * v10: senior caps permanently lock national-team eligibility.
 * v11: senior national teams have ten substitutes.
 * v12: saves store whether superstar regens are enabled.
 * v13: saves store custom national team kits.
 */
export const SAVE_VERSION = 13;
const OLDEST_LOADABLE_VERSION = 2;

export interface SaveMeta {
  season: string;
  year: number;
  /** The open window at the time of saving (null if none). */
  window: string | null;
  savedAt: string;
}

export interface SaveFile {
  format: string;
  version: number;
  meta: SaveMeta;
  root: unknown;
  nodes: unknown[];
}

interface WorldRoot {
  world: World;
}

function describeOpenWindow(world: World): string | null {
  const open = world.international.windows.find(window => window.status === "scheduled");
  return open ? `${open.windowId} ${open.year}` : null;
}

export function gameToSave(game: Game): SaveFile {
  const failure = getSimulationFailure(game.world);
  if (failure) throw new Error(failure);

  const { root, nodes } = serializeGraph({ world: game.world } satisfies WorldRoot);
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    meta: {
      season: seasonDisplay(game.world.year),
      year: game.world.year,
      window: describeOpenWindow(game.world),
      savedAt: new Date().toISOString()
    },
    root,
    nodes
  };
}

/** Throws a user-readable Error if `value` is not a loadable save file. */
export function parseSaveFile(value: unknown): SaveFile {
  const file = value as Partial<SaveFile> | null;
  if (!file || typeof file !== "object" || file.format !== SAVE_FORMAT) {
    throw new Error("This file is not an International Soccer Simulator save.");
  }
  if (typeof file.version !== "number" || file.version > SAVE_VERSION) {
    throw new Error("This save was created by a newer version of the game and cannot be loaded.");
  }
  if (file.version < OLDEST_LOADABLE_VERSION) {
    throw new Error("This save was created by an older version of the game and cannot be loaded.");
  }
  if (!file.meta || !Array.isArray(file.nodes) || file.root === undefined) {
    throw new Error("The save file is incomplete or corrupted.");
  }
  return file as SaveFile;
}

export function parseSaveText(text: string): SaveFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON, so it cannot be a game save.");
  }
  return parseSaveFile(parsed);
}

function validateWorld(root: unknown): World {
  const world = (root as Partial<WorldRoot> | null)?.world;
  const international = world?.international;
  const valid =
    !!world && typeof world.year === "number" && typeof world.nextPlayerSeq === "number" &&
    typeof world.godMode === "boolean" &&
    Array.isArray(world.players) &&
    !!international && !!international.nations && Array.isArray(international.windows) &&
    Array.isArray(international.rankingHistory) && !!international.nationsLeague &&
    !!international.nationsLeague.divisions && !!international.nationsLeague.pots &&
    Array.isArray(international.nationsLeague.editions);
  if (!valid) throw new Error("The save file is corrupted: the game data is missing or inconsistent.");
  return world;
}

function restoreSeniorCapCommitments(world: World): void {
  const changedNations = new Set<string>();
  for (const player of world.players) {
    if (!player.secondaryNationality || player.caps === 0) continue;
    // Cap entries are inserted when first earned. In an old save with caps for both teams,
    // the first recorded nation keeps the player going forward.
    const nationCode = Object.keys(player.seniorCapsByNation).find(code =>
      player.seniorCapsByNation[code] > 0 && (code === player.primaryNationality || code === player.secondaryNationality)
    );
    if (!nationCode || player.nationalityDecision?.commitment?.nationCode === nationCode) continue;

    const previousNation = getSeniorNationCode(player);
    const decision = player.nationalityDecision ?? createLegacyPrimaryDecision(
      player, world.year, world.international.windows.length
    );
    if (!decision) continue;
    player.nationalityDecision = decision;
    if (nationCode === player.secondaryNationality) swapPrimaryAndSecondaryNationalities(player);
    decision.commitment = { nationCode, age: null, year: null, rule: "senior-cap" };
    if (!player.isRetired && previousNation !== nationCode) {
      changedNations.add(previousNation);
      changedNations.add(nationCode);
    }
  }

  const activeWindow = getActiveWindow(world.international.windows);
  for (const code of changedNations) {
    const nation = world.international.nations[code];
    if (!nation) continue;
    refreshNationSquad(world, nation);
    if (!activeWindow) continue;
    const callUp = getMatchdaySquads({ [code]: nation })[code];
    if (callUp) activeWindow.callUps[code] = callUp;
    else delete activeWindow.callUps[code];
  }
}

export function gameFromSave(file: SaveFile): Game {
  const world = validateWorld(deserializeGraph(file.root, file.nodes));
  world.associationChanges ??= [];
  world.superstarRegens ??= true;
  world.nationKitOverrides ??= {};
  if (file.version < 3) migrateLegacyMatches(world.international);
  world.international.fixedCompetitionHosts ??= createFixedCompetitionHosts();
  for (const edition of world.international.afcon.qualifyingEditions) {
    if (!Number.isInteger(edition.tournamentYear)) {
      edition.tournamentYear = getNextCompetitionWindow(edition.year, FIRST_WINDOW_ID, (year, windowId) =>
        getInternationalWindowType("CAF", year, windowId) === `AFCON${edition.suffix}`
      ).year + 1;
    }
  }
  for (const edition of world.international.afcCup.qualifyingEditions) {
    if (!Number.isInteger(edition.tournamentYear)) {
      edition.tournamentYear = getNextCompetitionWindow(edition.year, FIRST_WINDOW_ID, (year, windowId) =>
        getInternationalWindowType("AFC", year, windowId) === "AFCCUP"
      ).year + 1;
    }
  }
  for (const edition of world.international.ofcCup.qualifyingEditions) {
    if (!Number.isInteger(edition.tournamentYear)) {
      edition.tournamentYear = getNextCompetitionWindow(edition.year, FIRST_WINDOW_ID, (year, windowId) =>
        getInternationalWindowType("OFC", year, windowId) === "OFCCUP"
      ).year + 1;
    }
  }
  const recordHosts = (competition: string, year: number, hosts: string[]) => {
    if (Number.isInteger(year) && hosts.length > 0) {
      recordInternationalCompetitionHosts(world.international.fixedCompetitionHosts, competition, year, hosts);
    }
  };
  for (const edition of world.international.worldCup.editions) {
    recordHosts("WC", edition.year + 1, edition.hosts);
  }
  for (const edition of world.international.afcon.qualifyingEditions) {
    recordHosts("AFCON", edition.tournamentYear, edition.hosts);
  }
  for (const edition of world.international.afcon.editions) {
    recordHosts("AFCON", edition.year + 1, edition.hosts);
  }
  for (const edition of world.international.afcCup.qualifyingEditions) {
    recordHosts("AFCCUP", edition.tournamentYear, edition.hosts);
  }
  for (const edition of world.international.afcCup.editions) {
    recordHosts("AFCCUP", edition.year + 1, edition.hosts);
  }
  for (const edition of world.international.ofcCup.qualifyingEditions) {
    recordHosts("OFCCUP", edition.tournamentYear, edition.hosts);
  }
  for (const edition of world.international.ofcCup.editions) {
    recordHosts("OFCCUP", edition.year + 1, edition.hosts);
  }
  for (const edition of world.international.euroQualifiers.editions) {
    recordHosts("EURO", edition.tournamentYear + 1, edition.hosts);
  }
  for (const edition of world.international.euro.editions) {
    recordHosts("EURO", edition.year + 1, edition.hosts);
  }
  for (const edition of world.international.copaAmerica.editions) {
    recordHosts("COPA", edition.year + 1, edition.hosts);
  }
  // Saves made before per-season caps were tracked have no `caps` on their progression rows.
  world.international.confedCup ??= createConfedCupState();
  world.international.u20WorldCup ??= createU20WorldCupState();
  const missingU20 = Object.values(world.international.nations).some(nation => nation.u20 === undefined);
  for (const nation of Object.values(world.international.nations)) {
    nation.u20 ??= createEmptySquadState();
    nation.goldenGeneration ??= null;
  }
  for (const player of world.players) {
    player.u20Caps ??= 0;
    player.secondPositions ??= [];
    if (player.seniorCapsByNation === undefined) {
      player.seniorCapsByNation = player.caps > 0 ? { [player.primaryNationality]: player.caps } : {};
    }
    if (player.youthCapsByNation === undefined) {
      player.youthCapsByNation = player.u20Caps > 0 ? { [player.primaryNationality]: player.u20Caps } : {};
    }
    player.recentGames ??= [];
    if (player.nationalityDecision === undefined) {
      player.nationalityDecision = createLegacyPrimaryDecision(
        player,
        world.year,
        world.international.windows.length
      );
    }
    if (file.version < 9) {
      const decision = player.nationalityDecision;
      const commitment = decision?.commitment;
      if (!decision || !commitment || commitment.year == null || commitment.age == null) continue;

      // Before v7 the primary nationality was never swapped. Later saves preserve original
      // nationality order in the persuasion records, even when the player fields are swapped.
      const originalNation = file.version < 7 ? player.primaryNationality : Object.keys(decision.persuasionAttempts)[0];
      if (!originalNation || originalNation === commitment.nationCode ||
          (originalNation !== player.primaryNationality && originalNation !== player.secondaryNationality)) continue;
      world.associationChanges.push({
        playerId: player.id,
        playerName: getPlayerName(player),
        age: commitment.age,
        overall: player.progression.find(season => season.year === commitment.year)?.overall ?? null,
        originalNation,
        newNation: commitment.nationCode,
        year: commitment.year
      });
    }
  }
  if (file.version < 7) {
    for (const player of world.players) {
      const commitment = player.nationalityDecision?.commitment;
      if (commitment && commitment.nationCode === player.secondaryNationality) {
        swapPrimaryAndSecondaryNationalities(player);
      }
    }
  }
  if (file.version < 10) restoreSeniorCapCommitments(world);
  if (missingU20 || file.version < 11) refreshAllNationSquads(world);
  if (file.version < 11) {
    const activeWindow = getActiveWindow(world.international.windows);
    if (activeWindow) activeWindow.callUps = getMatchdaySquads(world.international.nations);
  }
  for (const player of world.players) {
    for (const season of player.progression) {
      season.caps ??= 0;
      season.goals ??= 0;
      season.assists ??= 0;
      season.cleanSheets ??= 0;
      season.u20Caps ??= 0;
      world.yearlyAwards ??= createYearlyAwards();
      world.international.upsets ??= createUpsetHistory();
      season.trophies ??= [];
      world.international.u20Qualifying ??= createU20QualifyingState();
    }
  }
  initializeSavedTournamentInsights(world.international, getPlayersById(world.players));
  return { world, version: 0 };
}

/**
 * Proves a save is lossless: loads the file back through JSON and checks the result is identical
 * to the live game. Returns a description of the first difference, or null when the round trip is exact.
 */
export function verifySave(game: Game, file: SaveFile): string | null {
  try {
    const reloaded = gameFromSave(parseSaveText(JSON.stringify(file)));
    return compareGraphs({ world: game.world }, { world: reloaded.world });
  } catch (error) {
    return (error as Error).message;
  }
}

export function saveFileName(game: Game): string {
  const open = describeOpenWindow(game.world)?.split(" ")[0] ?? "done";
  return `international-save_${seasonDisplay(game.world.year)}_${open}.json`;
}
