import assert from "node:assert/strict";
import { clearMatchRig, getStage, setMatchRig } from "../../src/engine/international/matchInfo";
import { compareNationMatchDates, getUpcomingNationFixtures } from "../../src/engine/international/nationFixtureProjections";
import { getNationMatches } from "../../src/engine/international/nationViews";
import type { World } from "../../src/engine/world/world";
import { getMatchInteractionTargets } from "../../src/ui/components/matchInteractions";
import { getLinkFromKind } from "../../src/ui/competitions";
import { getMatchStage } from "../../src/ui/matchStageLabels";

export function checkNationFixtures(world: World) {
  const state = world.international;
  const groupFixtures = state.worldCup.editions.flatMap(edition =>
    Object.values(edition.regions).flatMap(region =>
      Object.values(region.phases).flatMap(phase => phase.groups.flatMap(group => group.matches.flat()))
    )
  ).filter(match => match.windowInfo === null && match.goalInfo === null);
  const sources = new Set(groupFixtures);
  for (const code of new Set(groupFixtures.flatMap(match => [match.home, match.away]))) {
    const upcoming = getUpcomingNationFixtures(state, code, world.year);
    const projected = upcoming.find(row => sources.has(row.match) && row.projection.kind === "worldCupQualifier");
    if (!projected) continue;

    const rows = getNationMatches(state, code, world.year);
    assert.deepEqual(rows.filter(row => row.scheduled), upcoming);
    assert.ok(rows.every((row, index) => index === 0 || compareNationMatchDates(rows[index - 1], row) <= 0));
    assert.notEqual(projected.projection, projected.match);
    assert.deepEqual(projected.projection.windowInfo, { windowYear: projected.year, windowId: projected.windowId });
    const stage = getStage(projected.projection, "worldCup");
    assert.ok(stage);
    assert.match(getMatchStage(projected.projection, true) ?? "", /World Cup.*Matchday/);
    assert.match(getLinkFromKind(projected.projection.kind, code, stage) ?? "", /^\/world-cup-qualifiers\//);

    const { rigTarget } = getMatchInteractionTargets(projected.match, true);
    assert.equal(rigTarget, projected.match);
    assert.ok(rigTarget);
    assert.ok(setMatchRig(rigTarget, 2, 0).ok);
    assert.deepEqual(projected.match.rigged, { homeGoals: 2, awayGoals: 0 });
    assert.equal(projected.projection.rigged, undefined);
    assert.ok(clearMatchRig(rigTarget).ok);
    return true;
  }
  return false;
}
