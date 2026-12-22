import { getSeniorNationCode } from "../players/nationality";
import { POSITION_GROUP } from "../players/positions";
import type { DualNationalPlayer, Player } from "../players/types";
import type { World } from "../world/world";
import { isPlayerSelectedInNationSquad, rankByOverall } from "./squads";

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
type PoolPlayerState = Pick<Player, "id" | "overall" | "position">;

interface NationOpportunityCache {
  players: PoolPlayerState[];
  playerIds: Set<string>;
  rankedPlayers: Player[] | null;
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
    const pool = pools.get(nationCode) ?? [];
    pool.push(player);
    pools.set(nationCode, pool);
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
        if (previous.id !== player.id || previous.overall !== player.overall ||
            previous.position !== player.position) {
          unchanged = false;
          break;
        }
      }
    }
    if (!unchanged) {
      const playersById = new Map(players.map(player => [player.id, player]));
      const callUpCutoffs: Record<string, number> = {};
      for (const id of [...nation.startingXI, ...nation.substitutes]) {
        if (!id) continue;
        const selected = playersById.get(id);
        if (!selected) continue;
        const group = POSITION_GROUP[selected.position];
        callUpCutoffs[group] = Math.min(callUpCutoffs[group] ?? Number.POSITIVE_INFINITY, selected.overall);
      }
      nationCaches.set(nation.code, {
        players: players.map(({ id, overall, position }) => ({ id, overall, position })),
        playerIds: new Set(players.map(player => player.id)),
        // Only incomplete squads use the exact fallback; defer its sort until that rare case.
        rankedPlayers: null,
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
  // A player considering their other nation is not in that nation's pool. For those candidates,
  // selection depends only on position and rating, so all equivalent dual-nationals can share one result.
  const cacheKey = cache?.playerIds.has(player.id)
    // Squad selection reads only id, position and overall. Removing and reinserting any member
    // with the same position/current rating produces the same selection outcome for that member.
    ? `member:${player.position}:${player.overall}:${overall}`
    : `external:${player.position}:${overall}`;
  const cached = cache?.fits.get(cacheKey);
  if (cached !== undefined) return cached;

  const nation = world.international.nations[nationCode];
  if (!nation) return false;
  // Squad selection only reads these fields. Avoid copying the player's growing progression,
  // cap history and nationality-decision objects for every hypothetical rating check.
  const candidate: PoolPlayerState = { id: player.id, overall, position: player.position };
  let players: PoolPlayerState[];
  let ranked: PoolPlayerState[];
  if (cache) {
    cache.rankedPlayers ??= rankByOverall(activeNationPlayers(pools, nationCode));
    ranked = [];
    let inserted = false;
    for (const member of cache.rankedPlayers) {
      if (member.id === player.id) continue;
      if (!inserted && member.overall < overall) {
        ranked.push(candidate);
        inserted = true;
      }
      ranked.push(member);
    }
    if (!inserted) ranked.push(candidate);
    players = ranked;
  } else {
    players = [...activeNationPlayers(pools, nationCode, new Set([player.id])), candidate];
    ranked = rankByOverall(players);
  }
  const selected = isPlayerSelectedInNationSquad(
    players,
    // Opportunity means fitting the national team's established system. Re-optimizing all six
    // formations around every hypothetical dual-national is both unrealistic and very expensive.
    nation.formation,
    player.id,
    ranked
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
  return opportunityCacheByWorld.get(world)?.get(nationCode)?.callUpCutoffs[POSITION_GROUP[player.position]];
}
