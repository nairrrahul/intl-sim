export interface SquadRole {
  slots: number[];
  edges: { player: number; cost: number }[];
}

/** Scratch space shared by the independent groups and formations of one selection. */
export function createRoleWorkspace(slots: number, players: number) {
  return {
    capacityUsed: new Int32Array(slots),
    owner: new Int32Array(players),
    assignedCost: new Float64Array(players),
    potential: new Float64Array(slots + 1),
    distance: new Float64Array(slots + 1),
    visited: new Uint8Array(slots),
    previousRole: new Int32Array(slots + 1),
    previousPlayer: new Int32Array(slots + 1),
    previousCost: new Float64Array(slots + 1)
  };
}

/** Shortest augmenting paths on the residual graph, with interchangeable slots sharing a capacity.
 * The caller consumes the returned owners before reusing the workspace. */
export function solveSquadRoleFlow(roles: SquadRole[], playerCount: number,
  workspace = createRoleWorkspace(roles.length, playerCount)): Int32Array {
  const sink = roles.length;
  const { capacityUsed, owner, assignedCost, potential, distance, visited,
    previousRole, previousPlayer, previousCost } = workspace;
  capacityUsed.fill(0, 0, sink);
  owner.fill(-1, 0, playerCount);
  assignedCost.fill(0, 0, playerCount);
  potential.fill(0, 0, sink + 1);
  // Set the initial sink potential to make the first search's reduced costs nonnegative.
  for (const role of roles) {
    for (const edge of role.edges) potential[sink] = Math.min(potential[sink], edge.cost);
  }

  while (true) {
    const sinkPotential = potential[sink];
    distance[sink] = Infinity;
    visited.fill(0, 0, sink);
    previousRole.fill(-1, 0, sink + 1);
    for (let role = 0; role < sink; role += 1) {
      distance[role] = capacityUsed[role] < roles[role].slots.length ? -potential[role] : Infinity;
    }
    while (true) {
      let closest = sink;
      let bestDistance = distance[sink];
      for (let role = 0; role < sink; role += 1) {
        if (!visited[role] && distance[role] < bestDistance) {
          closest = role;
          bestDistance = distance[role];
        }
      }
      if (closest === sink) break;
      visited[closest] = 1;
      const startCost = bestDistance + potential[closest];
      for (const { player, cost } of roles[closest].edges) {
        const currentRole = owner[player];
        if (currentRole >= 0 && visited[currentRole]) continue;
        const target = currentRole === -1 ? sink : currentRole;
        // A player already assigned to a role leads back to that role via the reverse edge.
        const nextDistance = startCost + cost - assignedCost[player] - potential[target];
        if (nextDistance < distance[target]) {
          distance[target] = nextDistance;
          previousRole[target] = closest;
          previousPlayer[target] = player;
          previousCost[target] = cost;
        }
      }
    }

    const pathCost = distance[sink];
    if (pathCost === Infinity || pathCost + sinkPotential >= 0) break;
    // Distances update the potentials so the next search can also use Dijkstra's algorithm.
    for (let role = 0; role <= sink; role += 1) potential[role] += Math.min(distance[role], pathCost);
    let target = sink;
    while (previousRole[target] !== -1) {
      const player = previousPlayer[target];
      const source = previousRole[target];
      owner[player] = source;
      assignedCost[player] = previousCost[target];
      target = source;
    }
    capacityUsed[target] += 1;
  }
  return owner;
}
