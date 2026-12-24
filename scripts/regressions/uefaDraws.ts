import assert from "node:assert/strict";
import { assignGroupDraw } from "../../src/engine/international/competitions/groupDraw";
import { isForbiddenUefaPairing } from "../../src/engine/international/competitions/uefaDrawRestrictions";
import { createBalancedGroups } from "../../src/engine/international/competitions/worldcup/utils";
import { withRandomSource } from "../../src/engine/shared/random";
import type { World } from "../../src/engine/world/world";

const forbidden = [
  ["ESP", "GIB"], ["ARM", "AZE"], ["KVX", "SRB"], ["KVX", "BIH"],
  ["KVX", "RUS"], ["RUS", "UKR"], ["UKR", "BLR"]
] as const;

export function checkUefaDraws(world: World): void {
  for (const [first, second] of forbidden) {
    assert.ok(isForbiddenUefaPairing(first, second));
    assert.ok(isForbiddenUefaPairing(second, first));
    const groups: string[][] = [[first], []];
    assignGroupDraw(groups, [{ teams: [second, "GER"], slots: [0, 1] }], isForbiddenUefaPairing);
    assert.deepEqual(groups, [[first, "GER"], [second]]);
  }

  const groups: string[][] = [[], []];
  assignGroupDraw(groups, [
    { teams: ["UKR", "GER"], slots: [0, 1] },
    { teams: ["BLR"], slots: [0] }
  ], isForbiddenUefaPairing);
  assert.deepEqual(groups, [["GER", "BLR"], ["UKR"]], "Move an earlier pot assignment when a later pot needs its slot");
  assert.throws(() => assignGroupDraw(
    [["ESP"]], [{ teams: ["GIB"], slots: [0] }], isForbiddenUefaPairing
  ), /cannot satisfy the forbidden pairings/);

  const unrestricted = withRandomSource(() => 0.9, () => createBalancedGroups(["ESP", "GIB"], 1, {}));
  assert.ok(unrestricted[0].matches.flat().some(match => match.home === "ESP" && match.away === "GIB"));

  const state = world.international;
  const fields = [
    state.nationsLeague.editions.filter(edition => edition.confederation === "UEFA").flatMap(edition => Object.values(edition.divisions).flat()),
    state.euroQualifiers.editions.flatMap(edition => edition.groups),
    state.euro.editions.flatMap(edition => edition.groups),
    state.worldCup.editions.flatMap(edition => edition.regions.UEFA.phases.UEFAWCQM?.groups ?? []),
    state.u20Qualifying.editions.flatMap(edition => edition.confederations.UEFA?.groups ?? [])
  ];
  for (const drawnGroups of fields) {
    assert.ok(drawnGroups.length > 0);
    for (const { name, teams } of drawnGroups) {
      for (const [first, second] of forbidden) {
        assert.ok(!(teams.includes(first) && teams.includes(second)), `${first} and ${second} were drawn together in Group ${name}`);
      }
    }
  }
}
