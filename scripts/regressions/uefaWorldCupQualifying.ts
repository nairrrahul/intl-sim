import assert from "node:assert/strict";
import {
  completeEuropeQualifying, createEuropeQualifying, rankUefaLeague, selectUefaQualifiers
} from "../../src/engine/international/competitions/worldcup/europe";
import { getUefaNationsLeagueDivisionTeams } from "../../src/engine/international/competitions/nationsLeague";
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
  const expectedPlayoffA = a.slice(directCount, directCount + 12);
  const uefaHostCount = edition.hosts.filter(host => [...league("A"), ...league("B")].includes(host)).length;
  const icpoEntrants = edition.regions.UEFA.intercontinental;
  assert.equal(icpoEntrants.length, uefaHostCount > 0 ? 1 : 0);
  if (uefaHostCount > 0) {
    const icpoTeam = icpoEntrants[0];
    assert.ok(expectedPlayoffA.slice(0, 3).includes(icpoTeam));
    const replacement = a[directCount + 12];
    assert.ok(replacement);
    expectedPlayoffA.splice(expectedPlayoffA.indexOf(icpoTeam), 1, replacement);
  }
  assert.deepEqual(main.playoffTeams, [...expectedPlayoffA, ...b.slice(0, 4)]);
  assert.deepEqual(playoff.bottomSeeds, b.slice(0, 4));
  assert.deepEqual(playoff.paths.map(path => path.teams[3]).sort(), [...playoff.bottomSeeds].sort());
  const rankedPlayoffA = [...expectedPlayoffA].sort((first, second) =>
    playoff.seedRanks![first] - playoff.seedRanks![second]);
  for (let pot = 0; pot < 3; pot++) {
    assert.deepEqual(playoff.paths.map(path => path.teams[pot]).sort(), rankedPlayoffA.slice(4 * pot, 4 * pot + 4).sort());
  }

  const priorNationsLeague = state.nationsLeague.editions.find(item =>
    item.confederation === "UEFA" && item.year === 2028
  );
  assert.ok(priorNationsLeague);
  const nextDivisions = getUefaNationsLeagueDivisionTeams([priorNationsLeague], 2030);
  assert.ok(nextDivisions?.A && nextDivisions.B && nextDivisions.C);
  const promotedEdition: WorldCupEdition = { ...structuredClone(edition), hosts: ["ESP", "POR"] };
  withRandomSource(seededRandom(42), () => createEuropeQualifying(promotedEdition, [priorNationsLeague]));
  checkSchedule(promotedEdition, false);
  const promotedPhase = promotedEdition.regions.UEFA.phases.UEFAWCQM;
  assert.ok(promotedPhase.uefaLeagues);
  const teamsInLeague = (division: "A" | "B") => promotedPhase.groups
    .filter(group => promotedPhase.uefaLeagues?.[division].groups.includes(group.name))
    .flatMap(group => group.teams);
  const eligibleTeams = new Set(promotedEdition.regions.UEFA.teams);
  assert.deepEqual(new Set(teamsInLeague("A")), new Set([...nextDivisions.A, ...nextDivisions.B].filter(team => eligibleTeams.has(team))));
  assert.deepEqual(new Set(teamsInLeague("B")), new Set(nextDivisions.C.filter(team => eligibleTeams.has(team))));
  assert.ok(nextDivisions.C.includes("RUS"));
  assert.ok(!eligibleTeams.has("RUS"));

  const hosts = ["ESP", "POR"];
  const leagueA = rankUefaLeague(
    main.groups.filter(group => main.uefaLeagues?.A.groups.includes(group.name))
      .map(group => ({ name: group.name, rows: getStandings(group, edition.seedRanks) })),
    edition.seedRanks
  ).map(row => row.code).filter(team => !hosts.includes(team));
  const leagueB = rankUefaLeague(
    main.groups.filter(group => main.uefaLeagues?.B.groups.includes(group.name))
      .map(group => ({ name: group.name, rows: getStandings(group, edition.seedRanks) })),
    edition.seedRanks
  ).map(row => row.code);
  const { playoffA, nextBestA } = selectUefaQualifiers(leagueA, leagueB, [], 10);
  assert.ok(nextBestA);
  const icpoCandidates = playoffA.slice(0, 3);
  for (const [draw, expected] of [[0, icpoCandidates[0]], [0.99, icpoCandidates[2]]] as const) {
    const hostedEdition: WorldCupEdition = { ...structuredClone(edition), hosts };
    withRandomSource(() => draw, () =>
      completeEuropeQualifying(hostedEdition, state.nationsLeague.editions, hostedEdition.seedRanks)
    );
    assert.deepEqual(hostedEdition.regions.UEFA.intercontinental, [expected]);
    assert.equal(hostedEdition.regions.UEFA.playoffQualifiers.length, 16);
    assert.ok(!hostedEdition.regions.UEFA.playoffQualifiers.includes(expected));
    assert.ok(hostedEdition.regions.UEFA.playoffQualifiers.includes(nextBestA));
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
