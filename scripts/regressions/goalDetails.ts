import assert from "node:assert/strict";
import { generateGoalDetails } from "../../src/engine/international/goalDetails";
import type { GoalEvent } from "../../src/engine/international/types";
import { seededRandom, withRandomSource } from "../../src/engine/shared/random";
import { serializeGraph, deserializeGraph } from "../../src/engine/save/graphSerializer";

function checkRunFinishes() {
  const runs = {
    throughBall: { total: 0, outside: 0, target: 0.11 },
    counterattack: { total: 0, outside: 0, target: 0.135 },
    individualPlay: { total: 0, outside: 0, target: 0.2 }
  };
  for (let i = 0; i < 10000; i++) {
    const goal: GoalEvent = { minute: 30, side: "home", scorerId: String(i), assistId: "midfielder" };
    for (const position of ["ST", "LW"] as const) {
      const { buildup, shotLocation } = generateGoalDetails(goal, position, "CM");
      if (buildup !== "throughBall" && buildup !== "counterattack" && buildup !== "individualPlay") continue;
      const run = runs[buildup];
      run.total++;
      if (shotLocation.x * 1.05 < 88.5 || Math.abs(shotLocation.y * 0.68 - 34) > 20.16) run.outside++;
    }
  }
  for (const [type, { total, outside, target }] of Object.entries(runs)) {
    assert.ok(Math.abs(outside / total - target) < 0.02, `${type} finished outside the box ${outside}/${total} times`);
  }
}

export function checkGoalDetails() {
  checkRunFinishes();
  const goal: GoalEvent = { minute: 30, side: "home", scorerId: "striker", assistId: "winger" };
  const rng = seededRandom(42), control = seededRandom(42);
  const details = withRandomSource(rng, () => generateGoalDetails(goal, "ST"));
  assert.equal(rng(), control(), "Descriptive metadata must not advance simulation randomness");
  assert.deepEqual(details, generateGoalDetails(goal, "ST"));
  const before = JSON.stringify(goal);
  const situations = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const assisted = { ...goal, scorerId: String(i) };
    const result = generateGoalDetails(assisted, "CB");
    situations.add(result.situation);
    assert.notEqual(result.situation, "directFreeKick");
    assert.ok(result.xG >= 0.01 && result.xG <= 0.95);
    assert.ok(result.shotLocation.x >= 0 && result.shotLocation.x <= 100);
    assert.ok(result.shotLocation.y >= 0 && result.shotLocation.y <= 100);
    const solo = generateGoalDetails({ ...assisted, assistId: null }, "ST");
    situations.add(solo.situation);
    assert.equal(solo.situation, "directFreeKick");
    const metres = Math.hypot((100 - solo.shotLocation.x) * 1.05, (50 - solo.shotLocation.y) * 0.68);
    assert.ok(metres >= 18 && metres <= 30);
    assert.ok((100 - solo.shotLocation.x) * 1.05 > 16.5);
    assert.equal(solo.finish, "shot");
    assert.equal(generateGoalDetails(assisted, "ST", "GK").variant, "longBall");
    if (result.variant === "longShot") {
      const range = Math.hypot((100 - result.shotLocation.x) * 1.05, (50 - result.shotLocation.y) * 0.68);
      assert.ok(range >= 20 && range <= 30);
    }
  }
  assert.ok(situations.has("corner") && situations.has("indirectFreeKick") &&
    situations.has("directFreeKick") && situations.has("openPlay"));
  const penalty = generateGoalDetails({ ...goal, assistId: null, penalty: true }, "ST");
  assert.deepEqual(penalty, { situation: "penalty", finish: "shot", xG: 0.76, shotLocation: { x: 89.52, y: 50 } });
  assert.equal(JSON.stringify(goal), before);
  const { root, nodes } = JSON.parse(JSON.stringify(serializeGraph({ ...goal, details })));
  assert.deepEqual(deserializeGraph(root, nodes), { ...goal, details });
}
