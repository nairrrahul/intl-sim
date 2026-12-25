import { FORMATIONS, canPlayPosition, getFormationRequirements } from "../../players/formations";
import { POSITION_GROUP } from "../../players/positions";
import type { Position } from "../../players/types";
import { averageOverall, BENCH_QUOTAS, rankByOverall, type FormationOption, type RatedPlayer } from "./squadSelection";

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
export function selectFallbackXI<P extends RatedPlayer>(players: P[], formation: string): (P | null)[] {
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
  team: "senior" | "u20" = "senior"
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
