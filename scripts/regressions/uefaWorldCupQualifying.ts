import assert from "node:assert/strict";
import { createEuropeQualifying, rankUefaLeague, selectUefaQualifiers } from "../../src/engine/international/competitions/worldcup/europe";
import { getStandings } from "../../src/engine/international/competitions/worldcup/utils";
import type { WorldCupEdition } from "../../src/engine/international/competitions/worldcup/types";
import { isForbiddenUefaPairing } from "../../src/engine/international/competitions/uefaDrawRestrictions";
import { seededRandom, withRandomSource } from "../../src/engine/shared/random";
import type { World } from "../../src/engine/world/world";

function checkSchedule(edition: WorldCupEdition, russianEntry: boolean): void {
  const phase = edition.regions.UEFA.phases.UEFAWCQM;
  assert.ok(phase?.uefaLeagues);
  const entries = phase.groups.flatMap(group => group.teams);
  assert.equal(entries.length, russianEntry ? 55 : 54);
  assert.equal(new Set(entries).size, entries.length);
  assert.equal(entries.includes("RUS"), russianEntry);
  for (const [league, draw] of Object.entries(phase.uefaLeagues)) {
    const isA = league === "A";
    const groups = phase.groups.filter(group => draw.groups.includes(group.name));
    assert.equal(groups.length, 3);
    assert.deepEqual(draw.pots.map(pot => pot.length), isA ? [12, 12, 12] : [6, 6, russianEntry ? 7 : 6]);
    assert.deepEqual(groups.map(group => group.teams.length), isA ? [12, 12, 12] : [6, 6, russianEntry ? 7 : 6]);
    for (const group of groups) {
      assert.equal(group.matches.length, group.teams.length === 7 ? 7 : 6);
      assert.ok(group.teams.filter(team => edition.hosts.includes(team)).length <= 1,
        `${league} Group ${group.name} contains multiple World Cup hosts`);
      for (const [index, pot] of draw.pots.entries()) {
        assert.equal(group.teams.filter(team => pot.includes(team)).length, isA ? 4 : group.teams.length === 7 && index === 2 ? 3 : 2);
      }
      for (const day of group.matches) {
        const playing = day.flatMap(match => [match.home, match.away]);
        assert.equal(playing.length, isA ? 12 : 6);
        assert.equal(new Set(playing).size, playing.length);
      }
      for (const team of group.teams) {
        const fixtures = group.matches.flat();
        const home = fixtures.filter(match => match.home === team);
        const away = fixtures.filter(match => match.away === team);
        assert.equal(home.length, 3);
        assert.equal(away.length, 3);
        assert.ok(group.teams.every(other => !isForbiddenUefaPairing(team, other)));
        if (isA) {
          const opponents = [...home.map(match => match.away), ...away.map(match => match.home)];
          assert.equal(new Set(opponents).size, 6);
          assert.deepEqual(draw.pots.map(pot => opponents.filter(other => pot.includes(other)).length), [2, 2, 2]);
        }
      }
    }
  }
}

export function checkUefaWorldCupQualifying(world: World): void {
  const state = world.international;
  const edition = state.worldCup.editions.find(item => item.year === 2029);
  assert.ok(edition);
  checkSchedule(edition, false);
  const { UEFAWCQM: main, UEFAWCQP: playoff } = edition.regions.UEFA.phases;
  assert.ok(main.uefaLeagues && main.completed && playoff.completed);
  const league = (name: "A" | "B") => rankUefaLeague(main.groups.filter(group => main.uefaLeagues?.[name].groups.includes(group.name))
    .map(group => ({ name: group.name, rows: getStandings(group, edition.seedRanks) })), edition.seedRanks)
    .map(row => row.code);
  const directCount = 12 - edition.hosts.filter(host => [...league("A"), ...league("B")].includes(host)).length;
  const a = league("A").filter(team => !edition.hosts.includes(team));
  const b = league("B").filter(team => !edition.hosts.includes(team));
  assert.deepEqual(main.qualifiers, a.slice(0, directCount));
  assert.deepEqual(main.playoffTeams, [...a.slice(directCount, directCount + 12), ...b.slice(0, 4)]);
  assert.deepEqual(playoff.bottomSeeds, b.slice(0, 4));
  assert.deepEqual(playoff.paths.map(path => path.teams[3]).sort(), [...playoff.bottomSeeds].sort());
  const rankedPlayoffA = [...a.slice(directCount, directCount + 12)].sort((first, second) =>
    playoff.seedRanks![first] - playoff.seedRanks![second]);
  for (let pot = 0; pot < 3; pot++) {
    assert.deepEqual(playoff.paths.map(path => path.teams[pot]).sort(), rankedPlayoffA.slice(4 * pot, 4 * pot + 4).sort());
  }

  // Later draws admit Russia and also include hosts who fall in either league.
  const next: WorldCupEdition = { ...edition, year: 2033, hosts: ["ESP", "SMR"], regions: { ...edition.regions } };
  withRandomSource(seededRandom(42), () => createEuropeQualifying(next, state.nationsLeague.editions));
  checkSchedule(next, true);
  for (const host of next.hosts) assert.ok(next.regions.UEFA.teams.includes(host));
  const picks = selectUefaQualifiers(
    ["ESP", "POR", ...Array.from({ length: 12 }, (_, index) => `A${index}`)],
    ["SMR", "GIB", "MLT", "AND", "LIE"], next.hosts, 1
  );
  assert.deepEqual(picks.direct, ["POR"]);
  assert.equal(picks.playoffA.length, 12);
  assert.deepEqual(picks.playoffB, ["GIB", "MLT", "AND", "LIE"]);

  const cohosted: WorldCupEdition = {
    ...edition, year: 2033, hosts: ["ESP", "POR", "SMR"], regions: { ...edition.regions }
  };
  withRandomSource(seededRandom(42), () => createEuropeQualifying(cohosted, state.nationsLeague.editions));
  checkSchedule(cohosted, true);
}
