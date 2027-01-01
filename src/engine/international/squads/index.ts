import { getSeniorNationCode } from "../../players/nationality";
import type { Player } from "../../players/types";
import type { World } from "../../world/world";
import { selectBestOptimizedSquad, type VersatilePlayer } from "./squadSelection";
import type { NationTeam, SquadState } from "../types";

export { SENIOR_SUBSTITUTE_COUNT, STARTING_XI_SIZE, U20_SUBSTITUTE_COUNT } from "./squadSelection";

/** U20 team members must be this age or younger. */
export const U20_MAX_AGE = 20;

export interface NationSquad<P = Player> {
  formation: string;
  startingXI: (P | null)[];
  substitutes: P[];
  overall: number;
}

/**
 * Builds a nation's squad from its active players. The formation is `preferredFormation` when it is
 * viable, otherwise the viable formation with the highest XI overall.
 */
export function buildNationSquad<P extends VersatilePlayer>(players: P[], preferredFormation: string | null): NationSquad<P> {
  const squad = selectBestOptimizedSquad(players, "senior", "role-flow", preferredFormation)!;
  return {
    formation: squad.formation,
    startingXI: squad.startingXI.map(pick => pick?.player ?? null),
    substitutes: squad.substitutes.map(pick => pick.player),
    overall: squad.overall
  };
}

/** Whether a player makes a hypothetical call-up without constructing all formation options. */
export function isPlayerSelectedInNationSquad<P extends VersatilePlayer & Pick<Player, "id">>(
  players: P[],
  preferredFormation: string | null,
  playerId: string
): boolean {
  const squad = selectBestOptimizedSquad(players, "senior", "role-flow", preferredFormation)!;
  return squad.startingXI.some(pick => pick?.player.id === playerId) ||
    squad.substitutes.some(pick => pick.player.id === playerId);
}

function activePlayersOf(world: World, code: string): Player[] {
  return world.players.filter(player => !player.isRetired && getSeniorNationCode(player) === code);
}

/** A squad that has not been formed. */
export function createEmptySquadState(): SquadState {
  return { formed: false, formation: "4-4-2", formationLocked: false, startingXI: [], substitutes: [], overall: 0 };
}

/**
 * The U20 squad from the nation's players aged 20 or under who are not in the senior squad, using the same
 * formation selection as the senior team. It cannot be formed without a viable formation and a full bench.
 */
export function buildU20SquadState(candidates: (VersatilePlayer & Pick<Player, "id">)[], previous: SquadState): SquadState {
  const preferred = previous.formationLocked ? previous.formation : null;
  const squad = selectBestOptimizedSquad(candidates, "u20", "role-flow", preferred);
  if (!squad) return { ...createEmptySquadState(), formation: previous.formation };
  return {
    formed: true,
    formation: squad.formation,
    formationLocked: preferred === squad.formation,
    startingXI: squad.startingXI.map(pick => pick?.player.id ?? null),
    substitutes: squad.substitutes.map(pick => pick.player.id),
    overall: squad.overall
  };
}

/** Players available to a nation's U20 team: aged 20 or under and not in its senior XI or substitutes. */
export function getU20Candidates(players: Player[], nation: NationTeam): Player[] {
  const seniorIds = new Set([...nation.startingXI, ...nation.substitutes]);
  return players.filter(player => !player.isRetired && player.age <= U20_MAX_AGE && !seniorIds.has(player.id));
}

/** Recalculates one nation's senior and U20 formations, XIs, substitutes and overalls. */
export function refreshNationSquad(world: World, nation: NationTeam, players = activePlayersOf(world, nation.code)): NationSquad {
  const squad = buildNationSquad(players, nation.formationLocked ? nation.formation : null);
  if (nation.formationLocked && squad.formation !== nation.formation) nation.formationLocked = false;
  nation.formation = squad.formation;
  nation.startingXI = squad.startingXI.map(player => player?.id ?? null);
  nation.substitutes = squad.substitutes.map(player => player.id);
  nation.overall = squad.overall;

  // Players who are good enough for the senior squad are not available to the U20 team.
  nation.u20 = buildU20SquadState(getU20Candidates(players, nation), nation.u20);
  return squad;
}

/** Recalculates every nation's squad and overall. */
export function refreshAllNationSquads(world: World): void {
  const playersByNation = new Map<string, Player[]>();
  for (const player of world.players) {
    if (player.isRetired) continue;
    const nationCode = getSeniorNationCode(player);
    const list = playersByNation.get(nationCode) ?? [];
    list.push(player);
    playersByNation.set(nationCode, list);
  }
  for (const nation of Object.values(world.international.nations)) {
    refreshNationSquad(world, nation, playersByNation.get(nation.code) ?? []);
  }
}

/** The starting XI and substitutes in window call-up order. */
export function getMatchdayCallUp(nation: Pick<SquadState, "startingXI" | "substitutes">): string[] {
  return [...nation.startingXI.filter((id): id is string => id !== null), ...nation.substitutes];
}

/** Each nation's matchday squad for a window: the starting XI followed by the substitutes. */
export function getMatchdaySquads(nations: Record<string, NationTeam>): Record<string, string[]> {
  const squads: Record<string, string[]> = {};
  for (const nation of Object.values(nations)) {
    const ids = getMatchdayCallUp(nation);
    if (ids.length > 0) squads[nation.code] = ids;
  }
  return squads;
}
