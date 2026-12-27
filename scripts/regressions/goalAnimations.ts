import assert from "node:assert/strict";
import { createGoalInfo, createMatch } from "../../src/engine/international/matchInfo";
import type { GoalEvent } from "../../src/engine/international/types";
import { withRandomSource } from "../../src/engine/shared/random";
import { getGoalAnimation, sample } from "../../src/ui/goalAnimations/animation";

export function checkGoalAnimations() {
  const match = createMatch("ESP", "ENG", "friendly");
  const info = match.goalInfo = createGoalInfo(0, 1);
  info.startingXI = { home: ["keeper", "defender", "fullback", "sentOff"], away: ["gk", "winger", "starter", "mid"] };
  info.startingPositions = { home: ["GK", "CB", "LB", "CB"], away: ["GK", "RW", "ST", "CM"] };
  info.cards = [
    { side: "home", type: "secondYellow", minute: 60, playerId: "sentOff" },
    { side: "home", type: "red", minute: 65, playerId: "keeper" },
    { side: "away", type: "yellow", minute: 30, playerId: "winger" }
  ];
  info.substitutions = [
    { side: "home", minute: 65, offId: "defender", onId: "newKeeper", keeperReplacement: true },
    { side: "away", minute: 68, offId: "starter", onId: "sub" },
    { side: "away", minute: 88, offId: "mid", onId: "later" }
  ];
  const goal: GoalEvent = { side: "away", minute: 78, scorerId: "sub", assistId: "winger" };
  info.goals.push(goal);
  assert.equal(getGoalAnimation(match, goal), null);
  goal.details = { situation: "corner", finish: "header", xG: 0.2, shotLocation: { x: 92, y: 48 } };
  const saved = structuredClone(match);
  const animation = withRandomSource(() => assert.fail("Replay consumed simulation randomness"),
    () => getGoalAnimation(match, goal));
  assert.ok(animation);
  assert.equal(animation, getGoalAnimation(match, goal));
  assert.deepEqual(match, saved);
  assert.deepEqual(animation, getGoalAnimation(saved, saved.goalInfo!.goals[0]));
  assert.deepEqual(animation.players.map(p => p.id).sort(), ["fullback", "gk", "mid", "newKeeper", "sub", "winger"]);
  assert.equal(animation.players.find(p => p.id === "newKeeper")?.role, "GK");
  assert.equal(animation.players.find(p => p.id === "sub")?.role, "ST");
  const shot = sample(animation.ball, animation.shotTime);
  assert.equal(shot.x, 92 * 1.05);
  assert.ok(Math.abs(shot.y - 48 * 0.68) < 1e-6 && shot.z > 1.5);
  const finish = sample(animation.ball, animation.goalTime);
  assert.ok(finish.x === 105 && Math.abs(finish.y - 34) < 3.66);
  for (const path of [animation.ball, ...animation.players.map(p => p.path)]) {
    assert.ok(path.every((p, i) => Number.isFinite(p.x + p.y) && (!i || path[i - 1].t < p.t)));
  }
}
