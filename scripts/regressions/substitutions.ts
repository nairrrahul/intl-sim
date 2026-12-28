import assert from "node:assert/strict";
import { planMatch } from "../../src/engine/international/matchEvents";
import { createGoalInfo, createMatch } from "../../src/engine/international/matchInfo";
import { getFormationRequirements } from "../../src/engine/players/formations";
import type { Position } from "../../src/engine/players/types";
import { seededRandom, withRandomSource } from "../../src/engine/shared/random";
import { buildTimeline } from "../../src/ui/matchTimeline";

function player(id: string, position: Position, secondary?: Position) {
  return { id, position, overall: 80, secondPositions: secondary ? [{ position: secondary, overall: 75 }] : [] };
}

export function checkSubstitutions() {
  const positions = getFormationRequirements("4-3-3");
  const squad = {
    starters: positions.map((position, index) => player("s" + index, position)),
    bench: positions.map((position, index) => player("b" + index, position))
  };
  withRandomSource(seededRandom(42), () => {
    let extraWindow = false;
    for (let i = 0; i < 100; i++) {
      const { plan } = planMatch(squad, squad, false, false).sides.home;
      if (plan.length > 5) extraWindow = true;
      assert.equal(new Set(plan.map(sub => sub.off)).size, plan.length);
      assert.equal(new Set(plan.map(sub => sub.on)).size, plan.length);
      for (const { off, on } of plan) {
        if (on.position !== "GK") assert.equal(on.position, off.position);
      }
    }
    assert.ok(extraWindow);

    // Use the assigned role even when the starter normally plays somewhere else.
    const thin = {
      starters: [player("forward", "ST"), player("holding", "CB", "CDM"), player("wide", "RM")],
      positions: ["ST", "CDM", "RM"] as const,
      bench: [player("defender", "CB"), player("cover", "RB", "CDM"), player("winger", "RW")]
    };
    const { plan } = planMatch(thin, squad, false, false).sides.home;
    assert.deepEqual(plan.map(({ on, off }) => [on.id, off.id]).sort(), [["cover", "holding"], ["winger", "wide"]]);
  });

  const match = createMatch("USA", "SUR", "friendly");
  const info = match.goalInfo = createGoalInfo(1, 0);
  info.substitutions = [
    { minute: 77, side: "home", onId: "scorer", offId: "h1" },
    { minute: 77, side: "home", onId: "other", offId: "h2" },
    { minute: 81, side: "home", onId: "assist", offId: "h3" },
    { minute: 77, side: "away", onId: "booked", offId: "a1" }
  ];
  info.cards = [
    { minute: 77, side: "away", type: "red", playerId: "a2" },
    { minute: 83, side: "away", type: "yellow", playerId: "booked" }
  ];
  info.goals = [{ minute: 86, side: "home", scorerId: "scorer", assistId: "assist" }];
  const full = buildTimeline(match, { viewAllSubstitutions: true, viewYellowCards: true });
  assert.deepEqual(full.secondHalf.map(e => [e.minute, e.type]), [
    [77, "substitution"], [77, "card"], [81, "substitution"], [83, "card"], [86, "goal"]
  ]);
  const [scorer, other, assist, booked] = info.substitutions;
  assert.deepEqual(full.secondHalf[0], { minute: 77, type: "substitution", home: [scorer, other], away: [booked] });
  const short = buildTimeline(match, { viewAllSubstitutions: false, viewYellowCards: false });
  assert.deepEqual(short.secondHalf[0], { minute: 77, type: "substitution", home: [scorer], away: [] });
  assert.deepEqual(short.secondHalf[2], { minute: 81, type: "substitution", home: [assist], away: [] });
}
