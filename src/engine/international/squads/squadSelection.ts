import { FORMATIONS, canPlayPosition, getFormationRequirements } from "../../players/formations";
import { POSITION_GROUP, POSITION_ORDER } from "../../players/positions";
import { RATING_MAX, RATING_MIN } from "../../players/config";
import type { Player, Position, PositionGroup, SecondPosition } from "../../players/types";
import { createRoleWorkspace, solveSquadRoleFlow, type SquadRole } from "./squadRoleFlow";

export const BENCH_QUOTAS = {
  senior: { GK: 1, DEF: 3, MID: 3, FWD: 3 },
  u20: { GK: 1, DEF: 2, MID: 2, FWD: 2 },
  xi: { GK: 0, DEF: 0, MID: 0, FWD: 0 }
} as const;
export const SENIOR_SUBSTITUTE_COUNT = Object.values(BENCH_QUOTAS.senior).reduce<number>((total, count) => total + count, 0);
export const U20_SUBSTITUTE_COUNT = Object.values(BENCH_QUOTAS.u20).reduce<number>((total, count) => total + count, 0);
export const STARTING_XI_SIZE = 11;
export type RatedPlayer = Pick<Player, "overall" | "position">;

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

export function averageOverall(xi: (Pick<Player, "overall"> | null)[]): number {
  return Math.round(xi.reduce((sum, player) => sum + (player ? player.overall : RATING_MIN), 0) / STARTING_XI_SIZE);
}

export interface FormationOption {
  formation: string;
  overall: number;
}

export type VersatilePlayer = RatedPlayer & Partial<Pick<Player, "secondPositions">>;

interface SquadAssignment<P> extends SecondPosition {
  player: P;
}

export interface OptimizedSquad<P> {
  formation: string;
  startingXI: (SquadAssignment<P> | null)[];
  substitutes: (SquadAssignment<P> & { group: PositionGroup })[];
  overall: number;
}

export type SquadAssignmentSolver = "hungarian" | "role-flow";
const DEFAULT_SQUAD_ASSIGNMENT_SOLVER: SquadAssignmentSolver = "role-flow";
type SquadSelectionTeam = keyof typeof BENCH_QUOTAS;

function createAssignmentWorkspace(slotCount: number, columnLimit: number) {
  return {
    rowPotential: new Float64Array(slotCount + 1),
    columnPotential: new Float64Array(columnLimit + 1),
    rowAtColumn: new Int32Array(columnLimit + 1),
    previousColumn: new Int32Array(columnLimit + 1),
    slack: new Float64Array(columnLimit + 1),
    visited: new Uint8Array(columnLimit + 1)
  };
}

/** Rectangular Hungarian algorithm. Rows are slots and columns are players or vacancies. */
function minimizeAssignmentCost(costs: number[][], workspace: ReturnType<typeof createAssignmentWorkspace>): number[] {
  const rowCount = costs.length;
  const columnCount = costs[0].length;
  const { rowPotential, columnPotential, rowAtColumn, previousColumn, slack, visited } = workspace;
  rowPotential.fill(0, 0, rowCount + 1);
  columnPotential.fill(0, 0, columnCount + 1);
  rowAtColumn.fill(0, 0, columnCount + 1);

  for (let row = 1; row <= rowCount; row += 1) {
    slack.fill(Infinity, 0, columnCount + 1);
    visited.fill(0, 0, columnCount + 1);
    // Column zero starts the augmenting path at the new, as-yet unassigned row.
    rowAtColumn[0] = row;
    let column = 0;
    do {
      visited[column] = 1;
      const currentRow = rowAtColumn[column];
      const rowCosts = costs[currentRow - 1];
      const potential = rowPotential[currentRow];
      let nextColumn = 0;
      let delta = Infinity;
      for (let candidate = 1; candidate <= columnCount; candidate += 1) {
        if (visited[candidate]) continue;
        const reducedCost = rowCosts[candidate - 1] - potential - columnPotential[candidate];
        if (reducedCost < slack[candidate]) {
          slack[candidate] = reducedCost;
          previousColumn[candidate] = column;
        }
        if (slack[candidate] < delta) {
          delta = slack[candidate];
          nextColumn = candidate;
        }
      }
      for (let candidate = 0; candidate <= columnCount; candidate += 1) {
        if (visited[candidate]) {
          rowPotential[rowAtColumn[candidate]] += delta;
          columnPotential[candidate] -= delta;
        } else {
          slack[candidate] -= delta;
        }
      }
      column = nextColumn;
    } while (rowAtColumn[column] !== 0);

    // Reassign along the path back to the new row.
    while (column !== 0) {
      const previous = previousColumn[column];
      rowAtColumn[column] = rowAtColumn[previous];
      column = previous;
    }
  }

  const columnAtRow = new Array<number>(rowCount);
  for (let column = 1; column <= columnCount; column += 1) {
    const row = rowAtColumn[column];
    if (row !== 0) columnAtRow[row - 1] = column - 1;
  }
  return columnAtRow;
}

/** Slots belong to the same assignment problem when they compete for any of the same players. */
function getIndependentSlotGroups(matches: Map<number, SecondPosition>[], firstSlotByPlayer: Int32Array): number[][] {
  const parent = matches.map((_, slot) => slot);
  function root(slot: number): number {
    while (parent[slot] !== slot) {
      parent[slot] = parent[parent[slot]];
      slot = parent[slot];
    }
    return slot;
  }

  firstSlotByPlayer.fill(-1);
  for (const [slot, options] of matches.entries()) {
    for (const player of options.keys()) {
      const firstSlot = firstSlotByPlayer[player];
      if (firstSlot === -1) firstSlotByPlayer[player] = slot;
      else parent[root(firstSlot)] = root(slot);
    }
  }

  const groups = new Map<number, number[]>();
  for (const [slot, options] of matches.entries()) {
    if (options.size === 0) continue;
    const leader = root(slot);
    const group = groups.get(leader);
    if (group) group.push(slot);
    else groups.set(leader, [slot]);
  }
  return [...groups.values()];
}

function assignRoleFlowColumns(
  group: number[],
  matches: Map<number, SecondPosition>[],
  playerColumns: Int32Array,
  playerCount: number,
  costFor: (slot: number, overall: number) => number,
  workspace: ReturnType<typeof createRoleWorkspace>
): number[] {
  const byOptions = new Map<Map<number, SecondPosition>, SquadRole>();
  for (const [row, slot] of group.entries()) {
    const options = matches[slot];
    const existing = byOptions.get(options);
    if (existing) {
      existing.slots.push(row);
      continue;
    }
    const edges: SquadRole["edges"] = [];
    for (const [playerIndex, option] of options) {
      edges.push({ player: playerColumns[playerIndex], cost: costFor(slot, option.overall) });
    }
    byOptions.set(options, { slots: [row], edges });
  }
  const roles = [...byOptions.values()];
  const owners = solveSquadRoleFlow(roles, playerCount, workspace);
  const nextSlot = new Int32Array(roles.length);
  const columns = new Array<number>(group.length).fill(-1);
  for (let column = 0; column < playerCount; column += 1) {
    const owner = owners[column];
    if (owner === -1) continue;
    const row = roles[owner].slots[nextSlot[owner]];
    columns[row] = column;
    nextSlot[owner] += 1;
  }
  return columns;
}

const eligibleStarterSlots = new Map(POSITION_ORDER.map(position => [
  position, POSITION_ORDER.filter(required => canPlayPosition(position, required))
]));

function shortlistSquadCandidates<P extends VersatilePlayer>(players: P[], slotCount: number) {
  const starters = new Map(POSITION_ORDER.map(position => [position, new Map<number, SecondPosition>()]));
  const bench = new Map<PositionGroup, Map<number, SecondPosition>>();
  for (const group of Object.keys(BENCH_QUOTAS.senior) as PositionGroup[]) bench.set(group, new Map());

  // Preserve stable rating order without building a flat list and sorting it again.
  type Candidate = SecondPosition & { playerIndex: number };
  const buckets: Candidate[][] = [];
  for (let playerIndex = 0; playerIndex < players.length; playerIndex++) {
    const { position, overall, secondPositions } = players[playerIndex];
    (buckets[overall] ??= []).push({ position, overall, playerIndex });
    if (secondPositions) for (const other of secondPositions) {
      (buckets[other.overall] ??= []).push({ position: other.position, overall: other.overall, playerIndex });
    }
  }
  function offer(candidates: Map<number, SecondPosition>, option: Candidate) {
    // At most slotCount - 1 other slots can take the players ahead of a discarded candidate.
    if (candidates.size < slotCount && !candidates.has(option.playerIndex)) {
      candidates.set(option.playerIndex, option);
    }
  }
  for (let rating = RATING_MAX; rating >= 0; rating--) {
    const bucket = buckets[rating];
    if (!bucket) continue;
    for (const option of bucket) {
      for (const required of eligibleStarterSlots.get(option.position)!) offer(starters.get(required)!, option);
      if (slotCount > STARTING_XI_SIZE) offer(bench.get(POSITION_GROUP[option.position])!, option);
    }
  }
  return { starters, bench };
}

/**
 * Selects the XI and bench jointly for a formation, using primary and secondary position ratings.
 * In order, maximizes filled XI slots, filled bench slots, total XI rating, and total bench rating.
 * Vacant XI slots are null and vacant bench slots are omitted. Unknown formations return null.
 */
export function selectOptimizedSquad<P extends VersatilePlayer>(
  players: P[],
  formation: string,
  team: keyof typeof BENCH_QUOTAS = "senior",
  solver: SquadAssignmentSolver = DEFAULT_SQUAD_ASSIGNMENT_SOLVER
): OptimizedSquad<P> | null {
  return createOptimizedSquadSelector(players, team, solver)(formation);
}

/** Reuses the shortlists when comparing formations from the same snapshot of a player pool. */
export function createOptimizedSquadSelector<P extends VersatilePlayer>(
  players: P[],
  team: keyof typeof BENCH_QUOTAS = "senior",
  solver: SquadAssignmentSolver = DEFAULT_SQUAD_ASSIGNMENT_SOLVER
): (formation: string) => OptimizedSquad<P> | null {
  return prepareOptimizedSquadSelector(players, team, solver).select;
}

function prepareOptimizedSquadSelector<P extends VersatilePlayer>(
  players: P[], team: keyof typeof BENCH_QUOTAS, solver: SquadAssignmentSolver
) {
  const benchGroups = (Object.entries(BENCH_QUOTAS[team]) as [PositionGroup, number][])
    .flatMap(([group, count]) => new Array<PositionGroup>(count).fill(group));
  const slotCount = STARTING_XI_SIZE + benchGroups.length;
  let shortlists: ReturnType<typeof shortlistSquadCandidates<P>> | undefined;
  let workspace: ReturnType<typeof createAssignmentWorkspace> | undefined;
  let roleWorkspace: ReturnType<typeof createRoleWorkspace> | undefined;
  let firstSlotByPlayer: Int32Array | undefined;
  let columnByPlayer: Int32Array | undefined;

  function getShortlists() {
    return shortlists ??= shortlistSquadCandidates(players, slotCount);
  }

  // Each weight exceeds the maximum contribution of all lower priorities combined.
  const benchRatingLimit = benchGroups.length * RATING_MAX;
  const starterRatingWeight = benchRatingLimit + 1;
  const ratingLimit = STARTING_XI_SIZE * RATING_MAX * starterRatingWeight + benchRatingLimit;
  const benchSlotWeight = ratingLimit + 1;
  const starterSlotWeight = benchGroups.length * benchSlotWeight + ratingLimit + 1;

  function select(formation: string): OptimizedSquad<P> | null {
    const requirements = getFormationRequirements(formation);
    if (requirements.length === 0) return null;

    const { starters, bench } = getShortlists();
    const matches = [
      ...requirements.map(position => starters.get(position)!),
      ...benchGroups.map(group => bench.get(group)!)
    ];
    const groups = getIndependentSlotGroups(matches, firstSlotByPlayer ??= new Int32Array(players.length));
    const playerColumns = columnByPlayer ??= new Int32Array(players.length);
    playerColumns.fill(-1);
    const assignments = new Array<SquadAssignment<P> | null>(matches.length).fill(null);
    function costFor(slot: number, overall: number): number {
      return slot < requirements.length
        ? -(starterSlotWeight + overall * starterRatingWeight)
        : -(benchSlotWeight + overall);
    }

    for (const group of groups) {
      // A single role with interchangeable slots has no competing assignments.
      // The shortlist is already in the solver's tie-breaking order.
      const only = matches[group[0]];
      if (solver === "role-flow" && group.every(slot => matches[slot] === only)) {
        let row = 0;
        for (const [index, option] of only) {
          assignments[group[row++]] = { player: players[index], position: option.position, overall: option.overall };
          if (row === group.length) break;
        }
        continue;
      }
      const playerAtColumn: number[] = [];
      let previous: Map<number, SecondPosition> | undefined;
      for (const slot of group) {
        if (matches[slot] === previous) continue;
        previous = matches[slot];
        for (const playerIndex of matches[slot].keys()) {
          if (playerColumns[playerIndex] !== -1) continue;
          playerColumns[playerIndex] = playerAtColumn.length;
          playerAtColumn.push(playerIndex);
        }
      }
      const playerCount = playerAtColumn.length;
      let columns: number[];
      if (solver === "role-flow") {
        roleWorkspace ??= createRoleWorkspace(slotCount, Math.min(players.length, slotCount * slotCount));
        columns = assignRoleFlowColumns(group, matches, playerColumns, playerCount, costFor, roleWorkspace);
      } else {
        const assignmentWorkspace = workspace ??= createAssignmentWorkspace(
          slotCount, Math.min(players.length, slotCount * slotCount) + slotCount
        );
        const costs = group.map((slot, rowIndex) => {
          const row = new Array<number>(playerCount + group.length).fill(Infinity);
          row[playerCount + rowIndex] = 0;
          for (const [playerIndex, option] of matches[slot]) {
            row[playerColumns[playerIndex]] = costFor(slot, option.overall);
          }
          return row;
        });
        columns = minimizeAssignmentCost(costs, assignmentWorkspace);
      }
      for (const [rowIndex, column] of columns.entries()) {
        if (column < 0 || column >= playerCount) continue;
        const slot = group[rowIndex];
        const playerIndex = playerAtColumn[column];
        const { position, overall } = matches[slot].get(playerIndex)!;
        assignments[slot] = { player: players[playerIndex], position, overall };
      }
    }
    const startingXI = assignments.slice(0, requirements.length);
    const substitutes = assignments.slice(requirements.length).flatMap((assignment, index) =>
      assignment ? [{ ...assignment, group: benchGroups[index] }] : []
    ).sort((a, b) => b.overall - a.overall);
    return { formation, startingXI, substitutes, overall: averageOverall(startingXI) };
  }
  return { select, getShortlists };
}

const formationRoleCounts = Object.entries(FORMATIONS).map(([formation, positions], order) => ({
  formation,
  order,
  roles: Object.entries(positions) as [Position, number][]
}));
const maxRoleCounts = new Map(POSITION_ORDER.map(position => [
  position, Math.max(...Object.values(FORMATIONS).map(formation => formation[position] ?? 0))
]));

function canFieldSquad<P>(squad: OptimizedSquad<P>, team: SquadSelectionTeam): boolean {
  return squad.startingXI.every(Boolean) &&
    (team !== "u20" || squad.substitutes.length === U20_SUBSTITUTE_COUNT);
}

export function getOptimizedViableFormations<P extends VersatilePlayer>(
  players: P[], team: SquadSelectionTeam = "senior"
): FormationOption[] {
  if (team === "u20" && players.length < STARTING_XI_SIZE + U20_SUBSTITUTE_COUNT) return [];
  const select = createOptimizedSquadSelector(players, team);
  return formationRoleCounts.flatMap(({ formation }) => {
    const squad = select(formation);
    return squad && canFieldSquad(squad, team) ? [{ formation, overall: squad.overall }] : [];
  }).sort((a, b) => b.overall - a.overall);
}

/** Picks the highest-rated complete XI in formation order, with a senior fallback or a full U20 bench. */
export function selectBestOptimizedSquad<P extends VersatilePlayer>(
  players: P[],
  team: SquadSelectionTeam = "senior",
  solver: SquadAssignmentSolver = DEFAULT_SQUAD_ASSIGNMENT_SOLVER,
  preferredFormation: string | null = null
): OptimizedSquad<P> | null {
  if (team === "u20" && players.length < STARTING_XI_SIZE + U20_SUBSTITUTE_COUNT) return null;
  const { select, getShortlists } = prepareOptimizedSquadSelector(players, team, solver);
  const preferred = preferredFormation ? select(preferredFormation) : null;
  if (preferred && canFieldSquad(preferred, team)) return preferred;
  const { starters } = getShortlists();
  const ratingTotals = new Map<Position, number[]>();
  for (const [position, maxCount] of maxRoleCounts) {
    const totals = [0];
    for (const { overall } of starters.get(position)!.values()) {
      if (totals.length > maxCount) break;
      totals.push(totals[totals.length - 1] + overall);
    }
    ratingTotals.set(position, totals);
  }
  // Each role uses its best distinct players. A player can still contribute to several different roles.
  const options = formationRoleCounts.map(({ formation, order, roles }) => ({
    formation,
    order,
    ceiling: Math.round(roles.reduce((sum, [position, count]) =>
      sum + (ratingTotals.get(position)![count] ?? -Infinity), 0) / STARTING_XI_SIZE)
  })).sort((a, b) => b.ceiling - a.ceiling || a.order - b.order);

  let best: OptimizedSquad<P> | null = null;
  let bestOrder = Infinity;
  let fallback = preferredFormation === "4-4-2" ? preferred : null;
  for (const { formation, order, ceiling } of options) {
    if (ceiling === -Infinity || (best && ceiling < best.overall)) break;
    if (formation === preferredFormation) continue;
    if (best && ceiling === best.overall && order >= bestOrder) continue;
    const squad = select(formation)!;
    if (formation === "4-4-2") fallback = squad;
    if (canFieldSquad(squad, team) && (!best || squad.overall > best.overall ||
      (squad.overall === best.overall && order < bestOrder))) {
      best = squad;
      bestOrder = order;
    }
  }
  if (team !== "senior") return best;
  return best ?? fallback ?? select("4-4-2");
}

/** Fill gaps in a depleted squad with players from the same line where possible. */
export function selectAvailableXI<P extends VersatilePlayer>(pool: P[], formation: string) {
  const selection = selectOptimizedSquad(pool, formation, "xi");
  const slots = getFormationRequirements(formation);
  const picks = selection?.startingXI ?? slots.map(() => null);
  const remaining = pool.filter(player => !picks.some(pick => pick?.player === player));
  // A small squad may lack a specialist. Prefer an outfielder from the same line.
  for (let i = 0; i < slots.length; i++) {
    if (picks[i]) continue;
    let best = -1;
    let score = -Infinity;
    for (const [index, player] of remaining.entries()) {
      const value = player.overall + (POSITION_GROUP[player.position] === POSITION_GROUP[slots[i]] ? 100 : 0)
        - (player.position === "GK" ? 200 : 0);
      if (value > score) { best = index; score = value; }
    }
    if (best < 0) break;
    const [player] = remaining.splice(best, 1);
    picks[i] = { player, position: slots[i], overall: Math.max(1, player.overall - 10) };
  }
  return {
    starters: picks.flatMap(pick => pick ? [pick.player] : []),
    positions: picks.every(Boolean) ? slots : slots.filter((_, index) => picks[index]),
    bench: remaining, overall: averageOverall(picks)
  };
}
