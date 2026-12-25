export interface SquadRole {
  slots: number[];
  edges: { player: number; cost: number }[];
}

/** Shortest augmenting paths on the residual graph, with interchangeable slots sharing a capacity. */
export function solveSquadRoleFlow(roles: SquadRole[], playerCount: number): Int32Array {
  const sink = roles.length;
  const capacityUsed = new Int32Array(sink);
  const owner = new Int32Array(playerCount).fill(-1);
  const assignedCost = new Float64Array(playerCount);
  const potential = new Float64Array(sink + 1);
  const distance = new Float64Array(sink + 1);
  const visited = new Uint8Array(sink);
  const previousRole = new Int32Array(sink + 1);
  const previousPlayer = new Int32Array(sink + 1);
  const previousCost = new Float64Array(sink + 1);
  // Set the initial sink potential to make the first search's reduced costs nonnegative.
  for (const role of roles) {
    for (const edge of role.edges) potential[sink] = Math.min(potential[sink], edge.cost);
  }

  while (true) {
    const sinkPotential = potential[sink];
    distance[sink] = Infinity;
    visited.fill(0);
    previousRole.fill(-1);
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
