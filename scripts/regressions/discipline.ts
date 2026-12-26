import assert from "node:assert/strict";
import { eligibleSquad, recordDiscipline, warningsFor } from "../../src/engine/international/discipline";
import { generateMatchDetails, planMatch } from "../../src/engine/international/matchEvents";
import { createMatch, finalsCompetition } from "../../src/engine/international/matchInfo";
import type { CardEvent, InternationalState } from "../../src/engine/international/types";
import { getFormationRequirements } from "../../src/engine/players/formations";
import { seededRandom, withRandomSource } from "../../src/engine/shared/random";

export function checkDiscipline() {
  const squad = (prefix: string) => {
    const players = getFormationRequirements("4-4-2").map((position, i) => ({
      position, id: prefix + i, secondPositions: [], overall: 80
    }));
    return { starters: players, bench: players.map(p => ({ ...p, id: p.id + "b", overall: 69 })) };
  };
  const home = squad("h");
  const away = squad("a");
  // A winger assigned to the right midfield slot must be reported as RM.
  const winger = home.starters.find(p => p.position === "RM")!;
  winger.position = "RW";
  const regular = eligibleSquad(home, "4-4-2", 80);
  assert.equal(regular.positions[regular.starters.indexOf(winger)], "RM");
  const state: Pick<InternationalState, "discipline"> = {};
  const finals = (year: number, id?: string) => createMatch("AAA", "BBB", id ? "worldCupKnockout" : "worldCupGroup", {
    competitionInformation: finalsCompetition("worldCup", year, { stage: id ? "knockout" : "group", knockoutMatchId: id })
  });
  const yellow: CardEvent = { type: "yellow", playerId: "h0", side: "home", minute: 10 };
  recordDiscipline(state, finals(2030), "home", false, [{ ...yellow }]);
  const team = state.discipline!.AAA;
  assert.ok(warningsFor(team, finals(2030))?.h0);
  assert.equal(warningsFor(team, finals(2034)), undefined);
  recordDiscipline(state, finals(2030, "QF1"), "home", false, [{ ...yellow }, { ...yellow, playerId: "h1" }]);
  assert.equal(warningsFor(team, finals(2030)), undefined);
  assert.equal(team.bans.h0.remaining, 1);
  recordDiscipline(state, createMatch("AAA", "BBB", "friendly"), "home", false, []);
  recordDiscipline(state, finals(2030), "home", true, []);
  assert.equal(team.bans.h0.remaining, 1);
  const replacement = eligibleSquad(home, "4-4-2", 80, team);
  assert.equal(replacement.starters[0].id, "h0b");
  assert.equal(replacement.overall, 79);
  assert.equal(replacement.positions[replacement.starters.indexOf(winger)], "RM");
  assert.equal(replacement.bench.length, 10);
  assert.equal(home.starters[0].id, "h0");
  recordDiscipline(state, finals(2030), "home", false, [
    { ...yellow, playerId: "h1" }, { ...yellow, playerId: "h1", type: "secondYellow", minute: 40 },
    { ...yellow, playerId: "h2", type: "red" }
  ]);
  assert.equal(team.bans.h0, undefined);
  assert.equal(team.bans.h1.remaining, 1);
  assert.equal(team.bans.h2.remaining, 2);
  assert.equal(warningsFor(team, finals(2030))?.h1, undefined);
  recordDiscipline(state, finals(2034), "home", false, []);
  assert.equal(team.bans.h2.remaining, 1);

  withRandomSource(seededRandom(123), () => {
    let penaltyBookings = 0, dismissals = 0, secondYellows = 0;
    for (let i = 0; i < 2000; i++) {
      const plan = planMatch(home, away, false, false);
      const details = generateMatchDetails(2, 1, home, away, false, plan);
      assert.equal(details.substitutions.length, plan.sides.home.plan.length + plan.sides.away.plan.length);
      for (const card of details.cards) {
        const { side, minute, playerId } = card;
        const subs = plan.sides[side].plan;
        const index = details.appearances[side].findIndex(p => p.id === playerId);
        assert.ok(index >= 0);
        const entered = subs.find(s => s.on.id === playerId)?.minute ?? 0;
        assert.ok(entered < minute);
        assert.ok(!subs.some(s => s.off.id === playerId && s.minute <= minute));
        if (card.penalty) {
          penaltyBookings++;
          assert.ok(details.goals.some(g => g.side !== side && g.minute === minute && g.penalty));
        }
        if (card.type === "yellow") continue;
        dismissals++;
        if (card.type === "secondYellow") secondYellows++;
        assert.equal(details.minutesPlayed[side][index], minute - entered);
        assert.ok(!subs.some(s => s.off.id === playerId));
        assert.ok(!details.goals.some(g => g.minute >= minute && (g.scorerId === playerId || g.assistId === playerId)));
      }
    }
    assert.ok(penaltyBookings && dismissals && secondYellows);
  });
}
