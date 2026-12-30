import assert from "node:assert/strict";
import { createGoalInfo, createMatch, type PlayedMatch } from "../../src/engine/international/matchInfo";
import { withRandomSource } from "../../src/engine/shared/random";
import { getMatchMomentum } from "../../src/ui/matchMomentum";

export function checkMatchMomentum() {
  const match: PlayedMatch = { ...createMatch("ENG", "CRO", "friendly"), goalInfo: createGoalInfo(1, 1) };
  match.goalInfo.goals = [
    { side: "home", minute: 36, scorerId: "a", assistId: "b", details: {
      situation: "openPlay", buildup: "counterattack", finish: "shot", xG: 0.42, shotLocation: { x: 90, y: 50 }
    } },
    { side: "away", minute: 46, scorerId: "c", assistId: null, penalty: true }
  ];
  const original = structuredClone(match);
  const flow = withRandomSource(() => assert.fail("Consumed simulation RNG"), () => getMatchMomentum(match, false));
  assert.equal(flow.length, 90);
  assert.ok(flow.every(value => Math.abs(value) <= 1));
  assert.ok(flow[34] < 0 && flow[35] > 0 && flow[45] < 0);
  assert.equal(getMatchMomentum(match, false), flow);
  assert.deepEqual(match, original);
  assert.deepEqual(getMatchMomentum(original, false), flow);

  const slow = structuredClone(match);
  slow.goalInfo.goals[0].details!.buildup = "slowBuildup";
  assert.ok(getMatchMomentum(slow, false)[34] > 0);
  const extra = structuredClone(match);
  extra.goalInfo.duration = 120;
  extra.goalInfo.homeGoals++;
  extra.goalInfo.goals.push({ side: "home", minute: 120, scorerId: "d", assistId: null });
  const extended = getMatchMomentum(extra, true);
  assert.equal(extended.length, 120);
  assert.ok(extended[119] > 0);

  const draw = { ...match, goalInfo: createGoalInfo(0, 0) };
  const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);
  const even = getMatchMomentum(draw, false);
  assert.ok(even.some(p => p > 0) && even.some(p => p < 0));
  const favourite = { ...structuredClone(draw), matchChangeInfo: {
    homeRankBefore: 1, awayRankBefore: 140, homeOverallBefore: 85, awayOverallBefore: 55
  } };
  assert.ok(total(getMatchMomentum(favourite, false)) > total(even));
  const dismissed = structuredClone(draw);
  dismissed.goalInfo.cards = [{ type: "secondYellow", side: "home", minute: 45, playerId: "a" }];
  const short = getMatchMomentum(dismissed, false);
  assert.deepEqual(short.slice(0, 45), even.slice(0, 45));
  assert.ok(total(short) < total(even));
}
