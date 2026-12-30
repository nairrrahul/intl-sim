import type { ActionResult, Game } from "./game";
import { actionFailed as fail } from "./actionResult";
import type { ActionFailure } from "./actionResult";
import { getNationName, isValidNationCode } from "./nations/nations";
import { getNationKits, isValidNationKits, storeNationKits } from "./nations/jerseys";
import type { NationKitsConfig } from "./nations/jerseys";
import {
  isCompetitionHostSelectionLocked, validateFixedCompetitionHosts
} from "./international/competitions/fixedHosts";
import { getU20Candidates, refreshNationSquad } from "./international/squads";
import { getOptimizedViableFormations } from "./international/squads/squadSelection";
import { commitPlayerToNation, initializeNationalityDecision, refreshNationalitySquads } from "./international/nationalityCommitment";
import { invalidateNationalityOpportunityCache } from "./international/nationalityOpportunity";
import { getActiveWindow, getWindowCalendarYear } from "./international/calendar/windows";
import type { InternationalMatch } from "./international/types";
import { clearMatchRig, setMatchRig } from "./international/matchInfo";
import { allocatePlayerId } from "./world/lifecycle";
import { withWorldRandom } from "./world/random";
import { MAX_PLAYER_RATING, MAX_SECONDARY_POSITIONS, MIN_PLAYER_RATING, PLAYER_AGE_MAX, PLAYER_AGE_MIN } from "./players/config";
import { POSITION_ORDER } from "./players/positions";
import { generateNameForNationalities } from "./players/names/nameGenerator";
import { getPlayerName } from "./players/display";
import { getSeniorNationCode } from "./players/nationality";
import { createSeasonRow, getSeasonRow } from "./players/progression";
import { capSecondPositionOveralls } from "./players/secondPositions";
import type { Player, Position, SecondPosition } from "./players/types";

function requireGodMode(game: Game): ActionFailure | null {
  return game.world.godMode ? null : fail("God Mode is not enabled.");
}

export function setGodMode(game: Game, enabled: boolean): ActionResult {
  if (game.world.godMode === enabled) return { ok: true, changed: false };
  game.world.godMode = enabled;
  if (!enabled) game.world.groupDrawRequests = [];
  return { ok: true, changed: true };
}

/** Updates hosts for an international tournament that has not entered its qualifying/draw phase. */
export function setCompetitionHosts(
  game: Game,
  competition: string,
  year: number,
  hosts: string[],
  mode: "add" | "edit"
): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  const international = game.world.international;
  if (isCompetitionHostSelectionLocked(international, competition, year)) {
    return fail(`${competition} ${year} hosts are locked because qualifying or the tournament draw has started.`);
  }
  const yearKey = String(year);
  const alreadyExists = Object.prototype.hasOwnProperty.call(international.fixedCompetitionHosts[competition] ?? {}, yearKey);
  if (mode === "add" && alreadyExists) {
    return fail(`Hosts for ${competition} ${year} already exist. Edit the existing row to change them.`);
  }
  if (mode === "edit" && !alreadyExists) {
    return fail(`Hosts for ${competition} ${year} do not exist. Add the year first.`);
  }
  const normalizedHosts = hosts.map(host => host.trim().toUpperCase()).filter(Boolean);
  const errors = validateFixedCompetitionHosts(
    competition, year, normalizedHosts, international.fixedCompetitionHosts
  );
  if (errors.length) return fail(errors.join(" "));

  const value = normalizedHosts.join("|");
  const changed = international.fixedCompetitionHosts[competition]?.[yearKey] !== value;
  international.fixedCompetitionHosts[competition] ??= {};
  international.fixedCompetitionHosts[competition][yearKey] = value;
  return { ok: true, changed, message: `Updated ${competition} ${year} hosts.` };
}

export const YOUTH_RATING_MIN = 0;
export const YOUTH_RATING_MAX = 200;

/** Changes a nation's youth rating (affects the quality of its future newgen intakes). */
export function setNationYouthRating(game: Game, code: string, rating: number): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  const nation = game.world.international.nations[code];
  if (!nation) return fail("Unknown nation.");
  if (!Number.isFinite(rating) || rating < YOUTH_RATING_MIN || rating > YOUTH_RATING_MAX) {
    return fail(`Youth rating must be from ${YOUTH_RATING_MIN} to ${YOUTH_RATING_MAX}.`);
  }
  const rounded = Math.round(rating);
  const changed = rounded !== nation.youthRating;
  nation.youthRating = rounded;
  return { ok: true, changed };
}

export function setNationKits(game: Game, code: string, kits: NationKitsConfig): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  const { international, nationKitOverrides } = game.world;
  if (!Object.hasOwn(international.nations, code) || !getNationKits(nationKitOverrides, code)) {
    return fail("No kits available for this nation.");
  }
  if (!isValidNationKits(kits)) {
    return fail("Choose a valid design and colors for every kit.");
  }
  const changed = storeNationKits(nationKitOverrides, code, kits);
  return { ok: true, changed, message: `Updated kits for ${getNationName(code)}.` };
}

export interface AddPlayerInput {
  firstName?: string;
  lastName?: string;
  commonName?: string;
  position: Position;
  age: number;
  overall: number;
  potential: number;
  primaryNationality: string;
  secondaryNationality: string | null;
  commitToPrimary?: boolean;
  secondPositions?: SecondPosition[];
}

/** Adds a custom player to the pool and refreshes the nation's squad. */
export function addPlayer(game: Game, input: AddPlayerInput): ActionResult<{ playerID: string }> {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  if (!Number.isInteger(input.age) || input.age < PLAYER_AGE_MIN || input.age > PLAYER_AGE_MAX) {
    return fail(`Age must be an integer from ${PLAYER_AGE_MIN} to ${PLAYER_AGE_MAX}.`);
  }
  if (!POSITION_ORDER.includes(input.position)) return fail("Choose a valid player position.");
  for (const [label, value] of [["Overall", input.overall], ["Potential", input.potential]] as const) {
    if (!Number.isInteger(value) || value < MIN_PLAYER_RATING || value > MAX_PLAYER_RATING) {
      return fail(`${label} must be an integer from ${MIN_PLAYER_RATING} to ${MAX_PLAYER_RATING}.`);
    }
  }
  if (input.potential < input.overall) return fail("Potential must be greater than or equal to overall.");
  const secondPositions = input.secondPositions ?? [];
  if (secondPositions.length > MAX_SECONDARY_POSITIONS) {
    return fail(`Choose up to ${MAX_SECONDARY_POSITIONS} secondary positions.`);
  }
  const usedPositions = new Set([input.position]);
  for (const { position, overall } of secondPositions) {
    if (!POSITION_ORDER.includes(position)) return fail("Choose a valid secondary position.");
    if (usedPositions.has(position)) return fail("Each position must be different.");
    if (!Number.isInteger(overall) || overall < MIN_PLAYER_RATING || overall > input.overall) {
      return fail(`Secondary overalls must be whole numbers from ${MIN_PLAYER_RATING} to the primary overall.`);
    }
    usedPositions.add(position);
  }

  const primaryNationality = input.primaryNationality?.toUpperCase();
  if (!primaryNationality || !isValidNationCode(primaryNationality)) return fail("Choose a valid primary nationality.");
  const secondaryNationality = input.secondaryNationality?.toUpperCase() ?? null;
  if (secondaryNationality && !isValidNationCode(secondaryNationality)) return fail("Choose a valid secondary nationality.");
  if (secondaryNationality === primaryNationality) return fail("The second nationality must differ from the primary nationality.");
  if (input.commitToPrimary && !secondaryNationality) return fail("Choose a second nationality to set a commitment.");

  const firstName = input.firstName?.trim() ?? "";
  const lastName = input.lastName?.trim() ?? "";
  const generated = !firstName || !lastName
    ? withWorldRandom(game.world, () => generateNameForNationalities(primaryNationality, secondaryNationality))
    : { firstName, lastName };

  const { world } = game;
  const player: Player = {
    id: allocatePlayerId(world),
    firstName: firstName || generated.firstName,
    lastName: lastName || generated.lastName,
    commonName: input.commonName?.trim() || null,
    primaryNationality,
    secondaryNationality,
    nationalityDecision: null,
    seniorCapsByNation: {},
    youthCapsByNation: {},
    recentGames: [],
    age: input.age,
    overall: input.overall,
    potential: input.potential,
    position: input.position,
    secondPositions: secondPositions.map(secondary => ({ ...secondary })),
    playerType: null,
    peakRange: null,
    progression: [createSeasonRow(world.year, input.age, input.overall, input.potential)],
    caps: 0,
    u20Caps: 0,
    isShortlisted: false,
    retirementYear: null,
    isRetired: false
  };
  world.players.push(player);
  initializeNationalityDecision(world, player);
  if (input.commitToPrimary) commitPlayerToNation(world, player, primaryNationality, "manual", world.year);
  refreshNationalitySquads(world, [primaryNationality]);
  return {
    ok: true,
    changed: true,
    message: `Added ${getPlayerName(player)}.`,
    link: { to: `/player/${player.id}`, label: "View Player" },
    playerID: player.id
  };
}

export type SquadTeam = "senior" | "u20";

/** Formations a nation's senior or U20 squad can currently field, best first. */
export function getEligibleFormations(game: Game, code: string, team: SquadTeam = "senior") {
  const nation = game.world.international.nations[code];
  const players = game.world.players.filter(player => !player.isRetired && getSeniorNationCode(player) === code);
  return getOptimizedViableFormations(team === "senior" ? players : getU20Candidates(players, nation), team);
}

/** Forces a nation's senior or U20 team to use a formation (it must be one the squad can fill). */
export function setNationFormation(game: Game, code: string, formation: string, team: SquadTeam = "senior"): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  const nation = game.world.international.nations[code];
  if (!nation) return fail("Unknown nation.");
  if (!getEligibleFormations(game, code, team).some(option => option.formation === formation)) {
    return fail(`${code} cannot field a ${formation}.`);
  }
  const squad = team === "senior" ? nation : nation.u20;
  if (squad.formationLocked && squad.formation === formation) return { ok: true, changed: false };
  squad.formation = formation;
  squad.formationLocked = true;
  refreshNationSquad(game.world, nation);
  invalidateNationalityOpportunityCache(game.world);
  return { ok: true, changed: true };
}

/** Returns a nation's senior or U20 team to automatically using its best formation. */
export function resetNationFormation(game: Game, code: string, team: SquadTeam = "senior"): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  const nation = game.world.international.nations[code];
  if (!nation) return fail("Unknown nation.");
  const squad = team === "senior" ? nation : nation.u20;
  if (!squad.formationLocked) return { ok: true, changed: false };
  squad.formationLocked = false;
  refreshNationSquad(game.world, nation);
  invalidateNationalityOpportunityCache(game.world);
  return { ok: true, changed: true };
}

/**
 * Sets a player's current overall and potential. Their growth continues from the new values, and their
 * nation's squads are rebuilt (so they may move in or out of the senior or U20 team).
 */
export function setPlayerRatings(game: Game, playerId: string, overall: number, potential: number): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  const player = game.world.players.find(candidate => candidate.id === playerId);
  if (!player) return fail("Player not found.");
  for (const [label, value] of [["Overall", overall], ["Potential", potential]] as const) {
    if (!Number.isInteger(value) || value < MIN_PLAYER_RATING || value > MAX_PLAYER_RATING) {
      return fail(`${label} must be an integer from ${MIN_PLAYER_RATING} to ${MAX_PLAYER_RATING}.`);
    }
  }
  if (potential < overall) return fail("Potential must be greater than or equal to overall.");

  const season = getSeasonRow(player.progression, game.world.year);
  const changed = player.overall !== overall || player.potential !== potential ||
    player.secondPositions.some(position => position.overall > overall) ||
    !!season && (season.overall !== overall || season.potential !== potential);
  const message = `Updated ${getPlayerName(player)}.`;
  if (!changed) return { ok: true, changed: false, message };
  player.overall = overall;
  player.potential = potential;
  capSecondPositionOveralls(player);
  if (season) {
    season.overall = overall;
    season.potential = potential;
  }
  const nation = game.world.international.nations[getSeniorNationCode(player)];
  if (nation && !player.isRetired) refreshNationSquad(game.world, nation);
  invalidateNationalityOpportunityCache(game.world);
  return { ok: true, changed: true, message };
}

/** Permanently commits an active, uncommitted dual-national to either eligible nation. */
export function forcePlayerCommitment(game: Game, playerId: string, nationCode: string): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  const { world } = game;
  const player = world.players.find(candidate => candidate.id === playerId);
  if (!player) return fail("Player not found.");
  if (player.caps > 0) return fail("A senior cap permanently locks a player's nationality.");
  if (player.isRetired || !player.secondaryNationality || player.nationalityDecision?.commitment) {
    return fail("Only active, uncommitted dual-national players can be committed.");
  }
  if ((nationCode !== player.primaryNationality && nationCode !== player.secondaryNationality) ||
      !world.international.nations[nationCode]) {
    return fail("This player is not eligible for that nation.");
  }

  if (!player.nationalityDecision) initializeNationalityDecision(world, player);
  const activeWindow = getActiveWindow(world.international.windows);
  const calendarYear = activeWindow ? getWindowCalendarYear(activeWindow.year, activeWindow.windowId) : world.year;
  const result = commitPlayerToNation(world, player, nationCode, "manual", calendarYear);
  refreshNationalitySquads(world, result.affectedSquads, { window: activeWindow ?? undefined });
  return { ok: true, changed: true, message: `${getPlayerName(player)} committed to ${getNationName(result.nationCode)}.` };
}

/** Forces the result of an unplayed match (a drawn knockout match goes to a randomized shootout). */
export function rigMatch(game: Game, match: InternationalMatch, homeGoals: number, awayGoals: number): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  return setMatchRig(match, homeGoals, awayGoals);
}

export function clearRiggedMatch(game: Game, match: InternationalMatch): ActionResult {
  const blocked = requireGodMode(game);
  if (blocked) return blocked;
  return clearMatchRig(match);
}
