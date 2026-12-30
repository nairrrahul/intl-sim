import assert from "node:assert/strict";
import { createGame, finishSeason, simulateNextMatchday, simulateWindows } from "../../src/engine/game";
import { setGodMode } from "../../src/engine/godMode";
import { DRAW_STAGES, drawLayout, pendingGroupDraws, requestGroupDraw, resolveGroupDraw } from "../../src/engine/international/groupRigging";
import { gameFromSave, gameToSave } from "../../src/engine/save/saveFile";
import { seededRandom } from "../../src/engine/shared/random";

export function checkGroupRigging() {
  const game = createGame(seededRandom(42), { realAfconQualifying: true });
  const { world } = game;
  assert.ok(!requestGroupDraw(world, "afcon", true).ok);
  setGodMode(game, true);
  assert.ok(!requestGroupDraw(world, "AFCWCQ1", true).ok);
  requestGroupDraw(world, "afcon", true);
  setGodMode(game, false);
  assert.equal(world.groupDrawRequests.length, 0);
  setGodMode(game, true);
  for (const { key } of DRAW_STAGES) assert.ok(requestGroupDraw(world, key, true).changed);
  assert.ok(!requestGroupDraw(world, "afcon", true).changed);
  assert.equal(pendingGroupDraws(world).length, 0, "Already published groups are not editable");
  assert.ok(simulateWindows(game, 12).ok);
  const first = pendingGroupDraws(world);
  assert.deepEqual(first.map(p => p.stage.key).sort(), ["afcCupQualifying", "afconQualifying"]);
  assert.ok(!simulateNextMatchday(game).ok);
  const loaded = gameFromSave(gameToSave(game)).world;
  const [skip, other] = pendingGroupDraws(loaded);
  const original = structuredClone(skip.draw.groups);
  assert.ok(resolveGroupDraw(loaded, skip.stage.key, skip.draw.id, null).ok);
  assert.deepEqual(skip.draw.groups, original);
  assert.deepEqual(pendingGroupDraws(loaded).map(item => item.stage.key), [other.stage.key]);
  assert.ok(!resolveGroupDraw(loaded, skip.stage.key, skip.draw.id, null).ok);

  const seen = new Set<string>();
  while (world.year <= 2030) {
    for (const { stage, draw } of pendingGroupDraws(world)) {
      assert.ok(!seen.has(stage.key), "A request must be consumed after one draw");
      seen.add(stage.key);
      const { pots, slots } = drawLayout(draw);
      const field = draw.groups.flatMap(g => g.teams);
      assert.deepEqual(pots.flat().sort(), field.sort(), stage.name);
      for (const [i, pot] of pots.entries()) assert.equal(slots.flat().filter(s => s === i).length, pot.length, stage.name);
      const proposed = draw.groups.map(g => [...g.teams]);
      proposed[0][0] = proposed[1][0];
      assert.ok(!resolveGroupDraw(world, stage.key, draw.id, proposed).ok);
      const teams = draw.groups.flatMap(g => g.teams).reverse();
      if (stage.key === "afconQualifying") {
        // Exercise unrestricted review swaps, even all three co-hosts in one group.
        const hosts = world.international.afcon.qualifyingEditions[0].hosts;
        teams.sort((a, b) => Number(hosts.includes(b)) - Number(hosts.includes(a)));
      }
      if (stage.key === "euroQualifying") {
        const forbidden = ["ARM", "AZE"];
        teams.sort((a, b) => Number(forbidden.includes(b)) - Number(forbidden.includes(a)));
        assert.deepEqual(teams.slice(0, 2).sort(), forbidden);
      }
      const allocation = draw.groups.map(g => teams.splice(0, g.teams.length));
      assert.ok(resolveGroupDraw(world, stage.key, draw.id, allocation).ok);
      assert.deepEqual(draw.groups.map(g => g.teams), allocation);
      for (const group of draw.groups) {
        const fixtures = group.matches?.flat() ?? draw.matches!.filter(m => m.nationsLeagueInfo?.leagueGroup === group.name);
        assert.ok(fixtures.length && fixtures.every(m => !m.goalInfo && m.home !== m.away &&
          group.teams.includes(m.home) && group.teams.includes(m.away)), stage.name);
      }
    }
    const result = finishSeason(game);
    if (!result.ok) assert.fail(result.error);
  }
  assert.deepEqual(world.groupDrawRequests, []);
  assert.equal(seen.size, DRAW_STAGES.length);
  console.log("One-time group draws, simultaneous requests and progression through all competitions passed.");
}
