import assert from "node:assert/strict";
import { FORMATIONS, getFormationRequirements } from "../../src/engine/players/formations";
import type { Position, SecondPosition } from "../../src/engine/players/types";
import {
  createOptimizedSquadSelector, getOptimizedViableFormations, selectBestOptimizedSquad, selectOptimizedSquad, type OptimizedSquad
} from "../../src/engine/international/squads/squadSelection";
import { buildNationSquad, buildU20SquadState, createEmptySquadState, isPlayerSelectedInNationSquad } from "../../src/engine/international/squads";

function player(position: Position, overall = 80, secondPositions: SecondPosition[] = []) {
  return { position, overall, secondPositions };
}

function score(squad: OptimizedSquad<ReturnType<typeof player>> | null) {
  if (!squad) return null;
  const starters = squad.startingXI.flatMap(pick => pick ? [pick] : []);
  const selected = [...starters, ...squad.substitutes];
  assert.equal(new Set(selected.map(pick => pick.player)).size, selected.length);
  return [squad.formation, starters.length, squad.substitutes.length,
    starters.reduce((sum, pick) => sum + pick.overall, 0),
    squad.substitutes.reduce((sum, pick) => sum + pick.overall, 0)];
}

export function checkOptimizedSquadSelection() {
  const formation = "4-4-2";
  const requirements = getFormationRequirements(formation);
  const rbSlot = requirements.indexOf("RB");
  const fixedStarters = requirements.filter(position => position !== "RB")
    .map(position => player(position === "CM" ? "CDM" : position));
  const rightBack = player("RB", 90, [{ position: "CM", overall: 65 }]);
  const forward = player("ST", 95, [{ position: "RB", overall: 73 }]);
  const pool = [...fixedStarters, rightBack, forward, player("ST", 70), player("ST", 70), player("ST", 70),
    player("CB", 70), player("CB", 70), player("LB", 70)];
  const squad = selectOptimizedSquad(pool, formation);
  assert.ok(squad);
  assert.ok(squad.startingXI.every(Boolean));
  assert.deepEqual(squad.startingXI[rbSlot], { player: forward, position: "RB", overall: 73 });
  assert.equal(squad.startingXI[requirements.indexOf("CM")]?.position, "CDM");
  assert.equal(squad.substitutes.length, 7);
  assert.deepEqual(squad.substitutes.find(pick => pick.group === "MID"),
    { player: rightBack, position: "CM", overall: 65, group: "MID" });
  assert.equal(squad.overall, 79);
  const callUpPool = pool.map((candidate, index) => ({ ...candidate, id: String(index) }));
  const forwardId = String(pool.indexOf(forward));
  const liveSenior = buildNationSquad(callUpPool, formation);
  assert.equal(liveSenior.startingXI[rbSlot]?.id, forwardId);
  assert.equal(liveSenior.overall, squad.overall);
  assert.ok(isPlayerSelectedInNationSquad(callUpPool, formation, forwardId));

  const deepPool = [...pool, player("GK"), player("CM"), player("CM"), player("CM")];
  const youthPool = deepPool.map((candidate, index) => ({ ...candidate, id: String(index) }));
  const youth = buildU20SquadState(youthPool, { ...createEmptySquadState(), formation, formationLocked: true });
  assert.equal(youth.formed, true);
  assert.equal(youth.formationLocked, true);
  assert.equal(youth.overall, getOptimizedViableFormations(youthPool, "u20").find(option => option.formation === formation)?.overall);
  for (const [team, benchSize] of [["senior", 10], ["u20", 7]] as const) {
    const selection = selectOptimizedSquad(deepPool, formation, team);
    assert.ok(selection);
    assert.equal(selection.startingXI[rbSlot]?.player, rightBack);
    assert.equal(selection.substitutes.length, benchSize);
    assert.equal(new Set([...selection.startingXI, ...selection.substitutes].map(pick => pick?.player)).size, 11 + benchSize);
  }

  const incomplete = selectOptimizedSquad([rightBack], formation);
  assert.ok(incomplete);
  assert.equal(incomplete.startingXI[rbSlot]?.player, rightBack);
  assert.equal(incomplete.startingXI.filter(Boolean).length, 1);
  assert.deepEqual(incomplete.substitutes, []);
  assert.equal(selectOptimizedSquad(pool, "unknown"), null);
  assert.deepEqual(selectBestOptimizedSquad([rightBack]), incomplete);
  assert.equal(selectBestOptimizedSquad([rightBack], "u20"), null);

  // Keep the low-rated secondary right back available even in a pool dominated by forwards.
  const forwardHeavyPool = [...pool, ...Array.from({ length: 40 }, () => player("ST", 99))];
  const select = createOptimizedSquadSelector(forwardHeavyPool);
  const pruned = select(formation);
  assert.ok(pruned);
  assert.equal(pruned.startingXI[rbSlot]?.player, forward);
  assert.deepEqual(pruned.substitutes.find(pick => pick.group === "MID"),
    { player: rightBack, position: "CM", overall: 65, group: "MID" });
  assert.deepEqual(select("4-2-3-1"), selectOptimizedSquad(forwardHeavyPool, "4-2-3-1"));

  // A secondary keeper can connect the goalkeeper slots to the outfield slots.
  const emergencyKeeper = player("RB", 89, [{ position: "GK", overall: 75 }]);
  const sharedPool = [...deepPool.filter(candidate => candidate.position !== "GK"), emergencyKeeper];
  const withEmergencyKeeper = selectOptimizedSquad(sharedPool, formation);
  assert.ok(withEmergencyKeeper);
  assert.equal(withEmergencyKeeper.startingXI[requirements.indexOf("GK")]?.player, emergencyKeeper);
  assert.ok(withEmergencyKeeper.startingXI.every(Boolean));

  for (const candidates of [pool, deepPool, forwardHeavyPool, sharedPool]) {
    const complete = Object.keys(FORMATIONS).map(formation => selectOptimizedSquad(candidates, formation)!)
      .filter(squad => squad.startingXI.every(Boolean))
      .sort((a, b) => b.overall - a.overall);
    assert.deepEqual(selectBestOptimizedSquad(candidates), complete[0]);
  }

  // One highly rated striker cannot fill both forward slots in a 4-4-2.
  const singleStrikerPool = getFormationRequirements("4-3-3")
    .map(position => player(position, position === "ST" ? 99 : 80));
  assert.ok(selectOptimizedSquad(singleStrikerPool, formation)?.startingXI.includes(null));
  assert.deepEqual(selectBestOptimizedSquad(singleStrikerPool), selectOptimizedSquad(singleStrikerPool, "4-3-3"));

  for (const candidates of [[], pool, deepPool, forwardHeavyPool, sharedPool, singleStrikerPool]) {
    for (const team of ["senior", "u20"] as const) {
      const selectFlow = createOptimizedSquadSelector(candidates, team, "role-flow");
      const selectDefault = createOptimizedSquadSelector(candidates, team);
      for (const formation of Object.keys(FORMATIONS)) {
        const result = selectFlow(formation);
        assert.deepEqual(score(result), score(selectOptimizedSquad(candidates, formation, team, "hungarian")));
        assert.deepEqual(selectDefault(formation), result);
        assert.deepEqual(selectOptimizedSquad(candidates, formation, team), result);
      }
      const best = selectBestOptimizedSquad(candidates, team);
      assert.deepEqual(best, selectBestOptimizedSquad(candidates, team, "role-flow"));
      assert.deepEqual(score(best), score(selectBestOptimizedSquad(candidates, team, "hungarian")));
    }
  }
}
