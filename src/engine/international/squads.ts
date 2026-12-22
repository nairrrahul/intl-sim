import { FORMATIONS, canPlayPosition, getFormationRequirements } from "../players/formations";
import { POSITION_GROUP } from "../players/positions";
import { RATING_MAX, RATING_MIN } from "../players/config";
import { getSeniorNationCode } from "../players/nationality";
import type { Player, Position } from "../players/types";
import type { World } from "../world/world";
import type { NationTeam, SquadState } from "./types";

const BENCH_QUOTAS = {
  senior: { GK: 1, DEF: 3, MID: 3, FWD: 3 },
  u20: { GK: 1, DEF: 2, MID: 2, FWD: 2 }
} as const;
export const SENIOR_SUBSTITUTE_COUNT = Object.values(BENCH_QUOTAS.senior).reduce<number>((total, count) => total + count, 0);
export const U20_SUBSTITUTE_COUNT = Object.values(BENCH_QUOTAS.u20).reduce<number>((total, count) => total + count, 0);
const STARTERS = 11;
type RatedPlayer = Pick<Player, "overall" | "position">;

/** U20 team members must be this age or younger. */
export const U20_MAX_AGE = 20;

// ---------------------------------------------------------------------------
// Starting XI selection
// ---------------------------------------------------------------------------

/** Slot indices ordered most-restrictive-position first. */
const fillOrderCache = new WeakMap<Position[], number[]>();

function getFillOrder(requirements: Position[]): number[] {
  const cached = fillOrderCache.get(requirements);
  if (cached) return cached;
  const counts = new Map<Position, number>();
  for (const position of requirements) counts.set(position, (counts.get(position) ?? 0) + 1);
  const order = requirements
    .map((_, index) => index)
    .sort((a, b) => counts.get(requirements[a])! - counts.get(requirements[b])!);
  fillOrderCache.set(requirements, order);
  return order;
}

/** Players best-first. The sort is stable, so equal overalls keep their original order. */
export function rankByOverall<P extends Pick<Player, "overall">>(players: P[]): P[] {
  const buckets: P[][] = [];
  for (const player of players) {
    (buckets[player.overall] ??= []).push(player);
  }
  const ranked: P[] = [];
  for (let rating = RATING_MAX; rating >= 0; rating -= 1) {
    const bucket = buckets[rating];
    if (bucket) ranked.push(...bucket);
  }
  return ranked;
}

/**
 * Best starting XI for a formation, aligned with getFormationRequirements(formation) (result[i] is the
 * player for slot i). Returns null when the squad cannot fill every position. `ranked` is the squad sorted
 * best-first (pass it when trying several formations to avoid re-sorting).
 */
export function selectBestStartingXI<P extends RatedPlayer>(players: P[], formation: string, ranked = rankByOverall(players)): P[] | null {
  const requirements = getFormationRequirements(formation);
  const used = new Set<P>();
  const selected: P[] = new Array(requirements.length);

  for (const slotIndex of getFillOrder(requirements)) {
    const required = requirements[slotIndex];
    let best: P | undefined;
    for (const player of ranked) {
      if (!used.has(player) && canPlayPosition(player.position, required)) {
        best = player;
        break;
      }
    }
    if (!best) return null;
    selected[slotIndex] = best;
    used.add(best);
  }
  return selected;
}

/**
 * Emergency XI for squads that cannot fill a formation properly: each slot takes the best player of its
 * position, else of its position group, else the best player left (goalkeepers only in goal where possible).
 */
function selectFallbackXI<P extends RatedPlayer>(players: P[], formation: string): (P | null)[] {
  const requirements = getFormationRequirements(formation);
  const unused = new Set(players);
  const selected: (P | null)[] = new Array(requirements.length).fill(null);

  for (const slotIndex of getFillOrder(requirements)) {
    const required = requirements[slotIndex];
    const byOverall = [...unused].sort((a, b) => b.overall - a.overall);
    const pick =
      byOverall.find(player => canPlayPosition(player.position, required)) ??
      byOverall.find(player => POSITION_GROUP[player.position] === POSITION_GROUP[required]) ??
      byOverall.find(player => required === "GK" || player.position !== "GK") ??
      byOverall[0];
    if (!pick) continue;
    selected[slotIndex] = pick;
    unused.delete(pick);
  }
  return selected;
}

export function averageOverall(xi: (Pick<Player, "overall"> | null)[]): number {
  return Math.round(xi.reduce((sum, player) => sum + (player ? player.overall : RATING_MIN), 0) / STARTERS);
}

export interface FormationOption {
  formation: string;
  overall: number;
}

/** Every formation the squad can fill, best first. */
export function getViableFormations<P extends RatedPlayer>(players: P[], ranked = rankByOverall(players)): FormationOption[] {
  const options: FormationOption[] = [];
  for (const formation of Object.keys(FORMATIONS)) {
    const xi = selectBestStartingXI(players, formation, ranked);
    if (xi) options.push({ formation, overall: averageOverall(xi) });
  }
  return options.sort((a, b) => b.overall - a.overall);
}

/** Selects the bench by position-group quotas, then orders it by overall. */
export function selectSubstitutes<P extends RatedPlayer>(
  players: P[],
  startingXI: (P | null)[],
  ranked = rankByOverall(players),
  team: keyof typeof BENCH_QUOTAS = "senior"
): P[] {
  const starters = new Set(startingXI);
  const quotas = BENCH_QUOTAS[team];
  const selected: P[] = [];

  for (const [group, quota] of Object.entries(quotas) as [keyof typeof quotas, number][]) {
    let count = 0;
    for (const player of ranked) {
      if (starters.has(player) || POSITION_GROUP[player.position] !== group) continue;
      selected.push(player);
      count += 1;
      if (count === quota) break;
    }
  }
  return selected.sort((a, b) => b.overall - a.overall);
}

// ---------------------------------------------------------------------------
// Nation squads
// ---------------------------------------------------------------------------

export interface NationSquad {
  formation: string;
  startingXI: (Player | null)[];
  substitutes: Player[];
  overall: number;
  viableFormations: FormationOption[];
}

/**
 * Builds a nation's squad from its active players. The formation is `preferredFormation` when it is
 * viable, otherwise the viable formation with the highest XI overall.
 */
export function buildNationSquad(players: Player[], preferredFormation: string | null): NationSquad {
  const ranked = rankByOverall(players);
  const viableFormations = getViableFormations(players, ranked);
  const chosen = preferredFormation && viableFormations.some(option => option.formation === preferredFormation)
    ? preferredFormation
    : viableFormations[0]?.formation ?? "4-4-2";

  const startingXI: (Player | null)[] = selectBestStartingXI(players, chosen, ranked) ??
    selectFallbackXI(players, chosen);
  return {
    formation: chosen,
    startingXI,
    substitutes: selectSubstitutes(players, startingXI, ranked),
    overall: averageOverall(startingXI),
    viableFormations
  };
}

/** Whether a player makes a hypothetical call-up without constructing all formation options. */
export function isPlayerSelectedInNationSquad<P extends RatedPlayer & Pick<Player, "id">>(
  players: P[],
  preferredFormation: string | null,
  playerId: string,
  ranked = rankByOverall(players)
): boolean {
  let startingXI: (P | null)[] | null = preferredFormation
    ? selectBestStartingXI(players, preferredFormation, ranked)
    : null;

  if (!startingXI) {
    let bestStartingXI: P[] | null = null;
    let bestOverall = Number.NEGATIVE_INFINITY;
    for (const formation of Object.keys(FORMATIONS)) {
      if (formation === preferredFormation) continue;
      const candidateXI = selectBestStartingXI(players, formation, ranked);
      if (!candidateXI) continue;
      const overall = averageOverall(candidateXI);
      if (overall > bestOverall) {
        bestStartingXI = candidateXI;
        bestOverall = overall;
      }
    }
    startingXI = bestStartingXI ?? selectFallbackXI(players, "4-4-2");
  }

  const selectedStartingXI = startingXI ?? selectFallbackXI(players, "4-4-2");
  if (selectedStartingXI.some(player => player?.id === playerId)) return true;
  return selectSubstitutes(players, selectedStartingXI, ranked).some(player => player.id === playerId);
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
export function buildU20SquadState(candidates: Player[], previous: SquadState): SquadState {
  const ranked = rankByOverall(candidates);
  const viableFormations = getViableFormations(candidates, ranked);
  if (candidates.length < STARTERS + U20_SUBSTITUTE_COUNT || viableFormations.length === 0) {
    return { ...createEmptySquadState(), formation: previous.formation };
  }
  const keepLocked = previous.formationLocked && viableFormations.some(option => option.formation === previous.formation);
  const formation = keepLocked ? previous.formation : viableFormations[0].formation;
  const startingXI = selectBestStartingXI(candidates, formation, ranked) as Player[];
  const substitutes = selectSubstitutes(candidates, startingXI, ranked, "u20");
  if (substitutes.length < U20_SUBSTITUTE_COUNT) {
    return { ...createEmptySquadState(), formation: previous.formation };
  }
  return {
    formed: true,
    formation,
    formationLocked: keepLocked,
    startingXI: startingXI.map(player => player.id),
    substitutes: substitutes.map(player => player.id),
    overall: averageOverall(startingXI)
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

/** The senior starting XI and substitutes in window call-up order. */
export function getMatchdayCallUp(nation: NationTeam): string[] {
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

export const STARTING_XI_SIZE = STARTERS;
