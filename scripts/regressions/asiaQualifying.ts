import assert from "node:assert/strict";
import { createArena, playArenaCompetition } from "../../src/engine/arena/simulate";
import { readArenaCompetition } from "../../src/engine/arena/imports";
import { competitionExportPayload, exportWorldCupQualifiers } from "../../src/engine/save/competitionExport";
import { exportSeniorSquads } from "../../src/engine/save/squadExport";
import type { World } from "../../src/engine/world/world";
import {
  createAsiaQualifying, completeAsiaPreliminary, completeAsiaSecondRound,
  completeAsiaThirdRound, completeAsiaFourthRound, completeAsiaFifthRound
} from "../../src/engine/international/competitions/worldcup/asia";
import { getWorldCupWindowType } from "../../src/engine/international/competitions/worldcup/worldCup";
import { getStandings } from "../../src/engine/international/competitions/worldcup/utils";
import type { WorldCupEdition, WorldCupPhase } from "../../src/engine/international/competitions/worldcup/types";

function checkGroupSizes(phase: WorldCupPhase, groups: number, size: number, games: number) {
  assert.equal(phase.groups.length, groups);
  assert.equal(new Set(phase.groups.flatMap(group => group.teams)).size, groups * size);
  for (const group of phase.groups) {
    assert.equal(group.teams.length, size);
    const fixtures = group.matches.flat();
    assert.equal(fixtures.length, games);
    assert.equal(new Set(fixtures.map(match => match.home + match.away)).size, games);
    for (const team of group.teams) {
      assert.equal(fixtures.filter(match => match.home === team || match.away === team).length, games * 2 / size);
    }
  }
}

export function checkAsiaQualifying(world: World, original: WorldCupEdition) {
  const squads = exportSeniorSquads(world);
  const configs = [1, 2, 3, 4, 5].map(n => ({ id: `AFCWCQ${n}`, label: `Round ${n}` }));
  const played = original.regions.AFC;
  assert.equal(played.phases.AFCWCQ3.roundsPlayed, 10);
  assert.equal(played.phases.AFCWCQ4.roundsPlayed, 3);
  assert.equal(played.phases.AFCWCQ5.ties[0].winner, played.intercontinental[0]);
  assert.ok(played.qualified.every(code => original.tournament?.teams.includes(code)));

  for (const count of [0, 1, 2, 3]) {
    const hosts = ["JPN", "KOR", "KSA"].slice(0, count);
    const edition = { ...original, hosts: [...hosts, "FRA"], regions: { ...original.regions } };
    createAsiaQualifying(edition, 2027, "IW2");
    const region = edition.regions.AFC;
    const phases = region.phases;
    const preliminary = phases.AFCWCQ1;
    assert.ok(hosts.every(code => !region.teams.includes(code)));
    assert.equal(preliminary.ties.length, region.teams.length - 36);
    const ranked = [...region.teams].sort((a, b) => edition.seedRanks[a] - edition.seedRanks[b]);
    assert.deepEqual(preliminary.playoffTeams, ranked.slice(-2 * preliminary.ties.length));
    for (const tie of preliminary.ties) tie.winner = tie.team2;
    completeAsiaPreliminary(edition);
    checkGroupSizes(phases.AFCWCQ2, 9, 4, 12);
    completeAsiaSecondRound(edition);
    const third = phases.AFCWCQ3;
    checkGroupSizes(third, 3, 6, 30);
    // With level records the draw ranks decide each cross-group comparison.
    const at = (phase: WorldCupPhase, place: number) => phase.groups
      .map(group => getStandings(group, edition.seedRanks)[place - 1].code)
      .sort((a, b) => edition.seedRanks[a] - edition.seedRanks[b]);
    completeAsiaThirdRound(edition, 2029, "IW2");
    const fourth = phases.AFCWCQ4;
    const runners = at(third, 2);
    const thirds = at(third, 3);
    assert.deepEqual(third.qualifiers, [...at(third, 1), ...runners.slice(0, count === 3 ? 2 : 3)]);
    if (count === 3) {
      assert.deepEqual(fourth.ties.map(tie => [tie.team1, tie.team2]), [[runners[2], thirds[2]], [thirds[0], thirds[1]]]);
      for (const tie of fourth.ties) tie.winner = tie.team2;
    } else {
      checkGroupSizes(fourth, 2, 3, 3);
      assert.deepEqual(third.playoffTeams, [...thirds, ...at(third, 4)]);
    }
    completeAsiaFourthRound(edition, 2029, "IW3");
    const fifth = phases.AFCWCQ5;
    if (count < 2) {
      assert.deepEqual(fifth.ties.map(tie => [tie.team1, tie.team2]),
        count ? [at(fourth, 1), at(fourth, 2)] : [at(fourth, 2)]);
      for (const tie of fifth.ties) tie.winner = tie.team2;
      completeAsiaFifthRound(edition);
      if (count) assert.deepEqual(fifth.qualifiers, [fifth.ties[0].team2]);
      else assert.deepEqual(fourth.qualifiers, at(fourth, 1));
      assert.deepEqual(region.intercontinental, count ? [fifth.ties[0].team1, fifth.ties[1].team2] : [fifth.ties[0].team2]);
    } else {
      assert.equal(fifth, undefined);
      assert.deepEqual(region.intercontinental, count === 2 ? at(fourth, 1) : [thirds[2], thirds[1]]);
    }
    assert.equal(region.qualified.length, 8 - count);
    assert.equal(new Set([...hosts, ...region.qualified, ...region.intercontinental]).size, count ? 10 : 9);

    const exported = exportWorldCupQualifiers(edition, "AFC", configs, world.international);
    const file = competitionExportPayload(exported, world.international);
    const arena = createArena(readArenaCompetition(JSON.parse(JSON.stringify(file))), squads);
    playArenaCompetition(arena);
    assert.equal(arena.progress.kind, "completed");
    assert.equal(arena.stages.length, count < 2 ? 5 : 4);
    assert.equal(arena.stages.slice(2).flatMap(stage => stage.qualified).length, 8 - count);
    assert.equal(arena.stages.at(-1)?.playoffs.length, count ? 2 : 1);
  }

  const realLifeEdition: WorldCupEdition = {
    ...original, hosts: ["USA"], regions: { ...original.regions }
  };
  createAsiaQualifying(realLifeEdition, 2027, "IW2", true);
  const realLifeRegion = realLifeEdition.regions.AFC;
  const realLifePreliminary = realLifeRegion.phases.AFCWCQ1;
  const seeded = new Set(["TKM", "YEM", "SIN", "HKG", "MYA", "AFG", "MDV", "CAM", "TPE", "NEP"]);
  const unseeded = new Set(["BAN", "SRI", "LAO", "MNG", "BHU", "MAC", "BRU", "PAK", "TLS", "GUM"]);
  assert.equal(realLifePreliminary.realLifeDraw, true);
  assert.deepEqual(new Set(realLifePreliminary.playoffTeams), new Set([...seeded, ...unseeded]));
  assert.ok(realLifePreliminary.ties.every(tie => seeded.has(tie.team1) && unseeded.has(tie.team2)));
  for (const tie of realLifePreliminary.ties) tie.winner = tie.team1;
  completeAsiaPreliminary(realLifeEdition);

  const realLifeWinners = realLifePreliminary.ties.map(tie => tie.winner!);
  const highestWinner = [...realLifeWinners].sort((a, b) =>
    realLifeEdition.seedRanks[a] - realLifeEdition.seedRanks[b]
  )[0];
  const direct = realLifeRegion.teams.filter(team => !realLifePreliminary.playoffTeams.includes(team))
    .sort((a, b) => realLifeEdition.seedRanks[a] - realLifeEdition.seedRanks[b]);
  const topTwoPots = new Set(direct.slice(0, 18));
  const secondLowestPot = new Set([...direct.slice(18), highestWinner]);
  const lowestPot = new Set(realLifeWinners.filter(team => team !== highestWinner));
  const roundTwoGroups = realLifeRegion.phases.AFCWCQ2.groups;
  assert.equal(roundTwoGroups.length, 9);
  for (const group of roundTwoGroups) {
    assert.equal(group.teams.filter(team => topTwoPots.has(team)).length, 2);
    assert.equal(group.teams.filter(team => secondLowestPot.has(team)).length, 1);
    assert.equal(group.teams.filter(team => lowestPot.has(team)).length, 1);
  }

  const legacy: WorldCupEdition = { ...original, afcFormat: "threeRounds", regions: { ...original.regions } };
  const state = { editions: [legacy] };
  assert.equal(getWorldCupWindowType("AFC", 2027, "IW2", state), null);
  assert.equal(getWorldCupWindowType("AFC", 2027, "IW6", state), "AFCWCQ1");
  assert.equal(getWorldCupWindowType("AFC", 2029, "IW4", state), "AFCWCQ3");
  assert.equal(getWorldCupWindowType("AFC", 2031, "IW2", state), "AFCWCQ1");
  createAsiaQualifying(legacy, 2027, "IW6");
  const region = legacy.regions.AFC;
  for (const tie of region.phases.AFCWCQ1.ties) tie.winner = tie.team1;
  completeAsiaPreliminary(legacy);
  checkGroupSizes(region.phases.AFCWCQ2, 10, 4, 12);
  completeAsiaSecondRound(legacy);
  checkGroupSizes(region.phases.AFCWCQ3, 4, 5, 20);
  completeAsiaThirdRound(legacy, 2029, "IW4");
  assert.equal(region.phases.AFCWCQ4, undefined);
  assert.equal(region.qualified.length, 8);
  assert.equal(region.intercontinental.length, 1);
}
