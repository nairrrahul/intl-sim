import { getSeniorNationCode } from "../players/nationality";
import { POSITION_GROUP } from "../players/positions";
import type { DualNationalPlayer, Player } from "../players/types";
import type { World } from "../world/world";
import { isPlayerSelectedInNationSquad } from "./squads";

export interface Opportunity {
  currentFit: boolean;
  potentialFit: boolean;
  score: number;
}

export interface OpportunityComparison {
  primary: Opportunity;
  secondary: Opportunity;
  delta: number;
}

export type NationPools = Map<string, Player[]>;
type PoolPlayerState = Pick<Player, "id" | "overall" | "position" | "secondPositions">;

interface NationOpportunityCache {
  players: PoolPlayerState[];
  playerIds: Set<string>;
  formation: string | null;
  fits: Map<string, boolean>;
  callUpCutoffs: Record<string, number>;
}

const opportunityCacheByWorld = new WeakMap<World, Map<string, NationOpportunityCache>>();
const activePoolsByWorld = new WeakMap<World, { year: number; playerCount: number; pools: NationPools }>();

export function buildActiveNationPools(world: World): NationPools {
  const cachedPools = activePoolsByWorld.get(world);
  if (cachedPools?.year === world.year && cachedPools.playerCount === world.players.length) {
    return cachedPools.pools;
  }
  const pools: NationPools = new Map();
  for (const player of world.players) {
    if (player.isRetired) continue;
    const nationCode = getSeniorNationCode(player);
    const pool = pools.get(nationCode);
    if (pool) pool.push(player);
    else pools.set(nationCode, [player]);
  }

  let nationCaches = opportunityCacheByWorld.get(world);
  if (!nationCaches) {
    nationCaches = new Map();
    opportunityCacheByWorld.set(world, nationCaches);
  }
  for (const nation of Object.values(world.international.nations)) {
    const players = pools.get(nation.code) ?? [];
    const formation = nation.formation;
    const existing = nationCaches.get(nation.code);
    let unchanged = existing?.formation === formation && existing.players.length === players.length;
    if (unchanged && existing) {
      for (let index = 0; index < players.length; index += 1) {
        const player = players[index];
        const previous = existing.players[index];
        if (previous.id !== player.id || previous.overall !== player.overall || previous.position !== player.position ||
            previous.secondPositions.length !== player.secondPositions.length ||
            previous.secondPositions.some((option, index) => option.position !== player.secondPositions[index].position ||
              option.overall !== player.secondPositions[index].overall)) {
          unchanged = false;
          break;
        }
      }
    }
    if (!unchanged) {
      const calledUp = new Set([...nation.startingXI, ...nation.substitutes]);
      const callUpCutoffs: Record<string, number> = {};
      const playerIds = new Set<string>();
      const playerStates: PoolPlayerState[] = [];
      for (const { id, overall, position, secondPositions } of players) {
        playerIds.add(id);
        playerStates.push({ id, overall, position, secondPositions: secondPositions.map(option => ({ ...option })) });
        if (calledUp.has(id)) {
          const group = POSITION_GROUP[position];
          callUpCutoffs[group] = Math.min(callUpCutoffs[group] ?? Number.POSITIVE_INFINITY, overall);
        }
      }
      nationCaches.set(nation.code, {
        players: playerStates,
        playerIds,
        formation,
        fits: new Map(),
        callUpCutoffs
      });
    }
  }
  activePoolsByWorld.set(world, { year: world.year, playerCount: world.players.length, pools });
  return pools;
}

/** Clears derived opportunity data after squads or their eligible player pools change. */
export function invalidateNationalityOpportunityCache(world: World): void {
  activePoolsByWorld.delete(world);
  opportunityCacheByWorld.delete(world);
}

export function activeNationPlayers(
  pools: NationPools,
  nationCode: string,
  excludedIds: ReadonlySet<string> = new Set()
): Player[] {
  return (pools.get(nationCode) ?? []).filter(player => !excludedIds.has(player.id));
}

function selectedInCallup(
  world: World,
  pools: NationPools,
  nationCode: string,
  player: Player,
  overall: number
): boolean {
  const cache = opportunityCacheByWorld.get(world)?.get(nationCode);
  const candidate: PoolPlayerState = {
    id: player.id,
    overall,
    position: player.position,
    secondPositions: player.secondPositions.map(option => ({
      position: option.position, overall: option.overall + (overall - player.overall)
    }))
  };
  const member = cache?.playerIds.has(player.id) ?? false;
  const positions = candidate.secondPositions.map(option => `${option.position}:${option.overall}`).join(",");
  // Existing players keep their position in the pool because it can break rating ties.
  const cacheKey = member ? `member:${player.id}:${overall}:${positions}` : `external:${player.position}:${overall}:${positions}`;
  const cached = cache?.fits.get(cacheKey);
  if (cached !== undefined) return cached;

  const nation = world.international.nations[nationCode];
  if (!nation) return false;
  const pool = pools.get(nationCode) ?? [];
  const players = member || (!cache && pool.some(player => player.id === candidate.id))
    ? pool.map(player => player.id === candidate.id ? candidate : player)
    : [...pool, candidate];
  const selected = isPlayerSelectedInNationSquad(
    players,
    // Opportunity means fitting the national team's established system. Re-optimizing all six
    // formations around every hypothetical dual-national is both unrealistic and very expensive.
    nation.formation,
    player.id
  );
  cache?.fits.set(cacheKey, selected);
  return selected;
}

function getOpportunity(world: World, pools: NationPools, player: Player, nationCode: string): Opportunity {
  const cutoff = getCallUpCutoff(world, player, nationCode);
  // A formed senior squad provides a stable, real call-up bar for each position group. This avoids
  // rebuilding a hypothetical squad for every dual-national while still reflecting squad quality.
  const currentFit = cutoff === undefined
    ? selectedInCallup(world, pools, nationCode, player, player.overall)
    : player.overall >= cutoff;
  const potentialFit = cutoff === undefined
    ? selectedInCallup(world, pools, nationCode, player, player.potential)
    : player.potential >= cutoff;
  const currentWeight = 0.2 + 0.6 * Math.max(0, Math.min(1, (player.age - 15) / 15));
  return {
    currentFit,
    potentialFit,
    score: currentWeight * Number(currentFit) + (1 - currentWeight) * Number(potentialFit)
  };
}

export function getOpportunityComparison(
  world: World,
  pools: NationPools,
  player: DualNationalPlayer
): OpportunityComparison {
  const primary = getOpportunity(world, pools, player, player.primaryNationality);
  const secondary = getOpportunity(world, pools, player, player.secondaryNationality);
  return { primary, secondary, delta: primary.score - secondary.score };
}

export function getCallUpCutoff(world: World, player: Player, nationCode: string): number | undefined {
  const cutoffs = opportunityCacheByWorld.get(world)?.get(nationCode)?.callUpCutoffs;
  if (!cutoffs) return undefined;
  let cutoff = cutoffs[POSITION_GROUP[player.position]] ?? Infinity;
  for (const option of player.secondPositions) {
    const positionCutoff = cutoffs[POSITION_GROUP[option.position]];
    if (positionCutoff !== undefined) cutoff = Math.min(cutoff, positionCutoff + player.overall - option.overall);
  }
  return Number.isFinite(cutoff) ? cutoff : undefined;
}
