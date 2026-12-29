export type GroupPairRestriction = (first: string, second: string) => boolean;

/** Resolve a preassigned draw using the actual winners of the previous round. */
export function resolveGroupCandidates(candidates: Record<string, string[]>, entrants: string[], size: number) {
  const field = new Set(entrants);
  const groups = Object.entries(candidates).map(([name, codes]) => {
    const teams = codes.filter(code => field.has(code));
    if (teams.length !== size) throw new Error(`Group ${name} requires ${size} entrants.`);
    return { name, teams };
  });
  const assigned = groups.flatMap(group => group.teams);
  if (assigned.length !== field.size || new Set(assigned).size !== field.size) {
    throw new Error("The preset draw must assign every entrant to exactly one group.");
  }
  return groups;
}

interface DrawPot {
  /** Teams in seeded draw order, with one group index per available slot. */
  teams: string[];
  slots: number[];
}

/** Assigns shuffled pots to their group slots, keeping any preassigned teams in place. */
export function assignGroupDraw(groups: string[][], pots: DrawPot[], restricted?: GroupPairRestriction): void {
  if (!restricted) {
    for (const { teams, slots } of pots) slots.forEach((group, index) => groups[group].push(teams[index]));
    return;
  }
  const cannotMeet = restricted;
  const field = groups.flat().concat(pots.flatMap(pot => pot.teams));
  const assignments = pots.map(pot => new Array<string | undefined>(pot.slots.length));
  const constrained = pots.flatMap((pot, potIndex) => pot.teams.flatMap((team, index) =>
    field.some(other => cannotMeet(team, other)) ? [{ team, potIndex, index }] : []
  ));

  // Only teams with an incompatible opponent in the field need to be considered during backtracking.
  function placeTeam(position: number): boolean {
    if (position === constrained.length) return true;
    const { team, potIndex, index } = constrained[position];
    const { slots } = pots[potIndex];
    const assigned = assignments[potIndex];
    const tried = new Set<number>();
    for (let offset = 0; offset < slots.length; offset++) {
      const slot = (index + offset) % slots.length;
      const groupIndex = slots[slot];
      if (assigned[slot] || tried.has(groupIndex)) continue;
      tried.add(groupIndex);
      const group = groups[groupIndex];
      if (group.some(other => cannotMeet(team, other))) continue;
      assigned[slot] = team;
      group.push(team);
      const success = placeTeam(position + 1);
      group.pop();
      if (success) return true;
      assigned[slot] = undefined;
    }
    return false;
  }

  if (!placeTeam(0)) throw new Error("The group draw cannot satisfy the forbidden pairings with these pots and fixed teams.");
  for (const [potIndex, { teams, slots }] of pots.entries()) {
    const assigned = assignments[potIndex];
    const placed = new Set(assigned);
    const remaining = teams.filter(team => !placed.has(team));
    let next = 0;
    for (const [slot, groupIndex] of slots.entries()) {
      groups[groupIndex].push(assigned[slot] ?? remaining[next++]);
    }
  }
}
