import assert from "node:assert/strict";
import type { Game } from "../../src/engine/game";
import { getKnockoutLosers, THIRD_PLACE_MATCH_ID } from "../../src/engine/international/competitions/competitionFixtures";
import type { KnockoutRound } from "../../src/engine/international/competitions/competitionFixtures";
import { advanceRegionalCupQualifier } from "../../src/engine/international/competitions/regionalCupQualifying";
import { getThirdRoundQualification } from "../../src/engine/international/competitions/worldcup/utils";
import { createConcacafQualifying, completeConcacafPreliminary, completeConcacafSecondRound } from "../../src/engine/international/competitions/worldcup/concacaf";
import { getWorldCupWindowType } from "../../src/engine/international/competitions/worldcup/worldCup";
import { checkAsiaQualifying } from "./asiaQualifying";
import type { WorldCupEdition } from "../../src/engine/international/competitions/worldcup/types";
import { COMPETITIONS, createTeamStrength, freezeCompletedEditions, predictRanking } from "../../src/engine/international/editionInsights";
import type { CompetitionKey } from "../../src/engine/international/editionInsights";
import { onRoundPlayed } from "../../src/engine/international/roundProgression";
import { completeWindow } from "../../src/engine/international/windowCompletion";
import { getPlayersById } from "../../src/engine/players/lookup";
import { compareGraphs } from "../../src/engine/save/graphSerializer";

const expectedKnockouts: Record<CompetitionKey, {
  firstRound: KnockoutRound["label"];
  firstId: string;
  thirdPlace: boolean;
}> = {
  worldCup: { firstRound: "Round of 32", firstId: "R32-1", thirdPlace: true },
  euro: { firstRound: "Round of 16", firstId: "R16-1", thirdPlace: false },
  copaAmerica: { firstRound: "Quarter-Finals", firstId: "QF1", thirdPlace: false },
  olympics: { firstRound: "Quarter-Finals", firstId: "QF1", thirdPlace: true },
  goldCup: { firstRound: "Quarter-Finals", firstId: "QF1", thirdPlace: true },
  afcon: { firstRound: "Round of 16", firstId: "R16-1", thirdPlace: true },
  afcCup: { firstRound: "Round of 16", firstId: "R16-1", thirdPlace: false },
  ofcCup: { firstRound: "Semi-Finals", firstId: "SF-1", thirdPlace: true },
  confedCup: { firstRound: "Semi-Finals", firstId: "SF1", thirdPlace: true },
  u20WorldCup: { firstRound: "Round of 16", firstId: "R16-1", thirdPlace: true }
};

function checkConcacafQualifying(original: WorldCupEdition): void {
  const played = original.regions.CONCACAF.phases;
  assert.equal(played.CCWCQ2.roundsPlayed, 6);
  assert.deepEqual(played.CCWCQ2.groups[0].matches.map(day => day[0].windowInfo?.windowId),
    ["IW3", "IW3", "IW5", "IW5", "IW1", "IW1"]);
  for (const count of [0, 1, 2, 3]) {
    const hosts = ["USA", "CAN", "MEX"].slice(0, count);
    const edition = { ...original, hosts, regions: { ...original.regions } };
    createConcacafQualifying(edition, 2027, "IW2");
    const { teams, phases } = edition.regions.CONCACAF;
    assert.ok(hosts.every(code => !teams.includes(code)));
    const first = phases.CCWCQ1;
    assert.equal(first.ties.length, teams.length - 24);
    const ranked = [...teams].sort((a, b) => edition.seedRanks[a] - edition.seedRanks[b]);
    assert.deepEqual(first.playoffTeams, ranked.slice(-2 * first.ties.length));
    for (const tie of first.ties) tie.winner = tie.team2;
    completeConcacafPreliminary(edition);
    const second = phases.CCWCQ2;
    assert.equal(second.groups.length, 6);
    const field = new Set(second.groups.flatMap(group => group.teams));
    assert.equal(field.size, 24);
    assert.ok(first.ties.every(tie => field.has(tie.team2) && !field.has(tie.team1)));
    for (const group of second.groups) {
      assert.equal(group.teams.length, 4);
      assert.equal(group.matches.length, 6);
      const fixtures = group.matches.flat();
      assert.equal(fixtures.length, 12);
      for (const home of group.teams) {
        assert.deepEqual(new Set(fixtures.filter(match => match.home === home).map(match => match.away)),
          new Set(group.teams.filter(code => code !== home)));
      }
    }
    completeConcacafSecondRound(edition);
    assert.equal(second.qualifiers.length, 12);
    assert.deepEqual(phases.CCWCQ3.groups.map(group => group.teams.length), [4, 4, 4]);
  }

  const legacy: WorldCupEdition = { ...original, concacafRound2GroupSize: 5, regions: { ...original.regions } };
  const state = { editions: [legacy] };
  assert.equal(getWorldCupWindowType("CONCACAF", 2027, "IW2", state), null);
  assert.equal(getWorldCupWindowType("CONCACAF", 2027, "IW3", state), "CCWCQ1");
  assert.equal(getWorldCupWindowType("CONCACAF", 2031, "IW2", state), "CCWCQ1");
  createConcacafQualifying(legacy, 2027, "IW3");
  const { phases } = legacy.regions.CONCACAF;
  for (const tie of phases.CCWCQ1.ties) tie.winner = tie.team1;
  completeConcacafPreliminary(legacy);
  assert.ok(phases.CCWCQ2.groups.every(group => group.teams.length === 5 && group.matches.flat().length === 10));
}

function checkThirdRoundQualification(edition: WorldCupEdition): void {
  for (const { confederation, phaseName, hosts, groupCount, runnersUpDirect, thirdPlacePlayoff } of [
    { confederation: "AFC", phaseName: "AFCWCQ3", hosts: ["JPN", "KOR", "KSA"], groupCount: 4,
      runnersUpDirect: [4, 3, 2, 1], thirdPlacePlayoff: [1, 1, 0, 0] },
    { confederation: "CONCACAF", phaseName: "CCWCQ3", hosts: ["USA", "CAN", "MEX"], groupCount: 3,
      runnersUpDirect: [3, 2, 1, 0], thirdPlacePlayoff: [1, 1, 0, 0] }
  ] as const) {
    const groups = Array.from({ length: groupCount }, (_, group) => ({
      name: String(group),
      teams: [1, 2, 3, 4].map(place => `${group}-${place}`),
      matches: []
    }));
    const codesAt = (place: number) => groups.map(group => group.teams[place - 1]);
    const [winners, runnersUp, thirds] = [1, 2, 3].map(codesAt);
    const seedRanks = Object.fromEntries(groups.flatMap(group => group.teams).map((code, index) => [code, index + 1]));
    for (const [count, directlyQualified] of runnersUpDirect.entries()) {
      const picks = getThirdRoundQualification({ ...edition, seedRanks, hosts: [...hosts.slice(0, count), "FRA"] }, confederation, groups);
      const thirdCount = thirdPlacePlayoff[count];
      const runnerCount = (count === 0 ? 1 : 2) - thirdCount;
      assert.deepEqual(picks.direct, [...winners, ...runnersUp.slice(0, directlyQualified)]);
      assert.deepEqual(picks.intercontinental, [
        ...runnersUp.slice(directlyQualified, directlyQualified + runnerCount), ...thirds.slice(0, thirdCount)
      ]);
    }
    const phase = edition.regions[confederation].phases[phaseName];
    assert.ok(phase?.completed);
    if (confederation === "AFC" && edition.afcFormat === "fiveRounds") continue;
    assert.deepEqual(getThirdRoundQualification(edition, confederation, phase.groups), {
      direct: phase.qualifiers, intercontinental: phase.playoffTeams
    });
  }
}

export function checkCompetitionProgression(game: Game): void {
  const { players, international } = game.world;
  const qualifyingEdition = international.worldCup.editions.find(edition => edition.regions.AFC.phases.AFCWCQ3?.completed);
  assert.ok(qualifyingEdition);
  checkThirdRoundQualification(qualifyingEdition);
  checkConcacafQualifying(qualifyingEdition);
  checkAsiaQualifying(game.world, qualifyingEdition);
  const effects = () => ({
    ranks: international.rankingHistory.length,
    ratings: Object.values(international.nations).map(nation => nation.youthRating),
    awards: players.flatMap(player => player.progression.flatMap(row => row.trophies.length ? [[player.id, row.year, [...row.trophies]]] : []))
  });
  const beforeEffects = effects();

  for (const name of Object.keys(expectedKnockouts) as CompetitionKey[]) {
    const rules = COMPETITIONS[name];
    const edition = rules.editions(international).find(edition => edition.completed);
    assert.ok(edition?.knockout, `${name} should finish within the seeded cycle`);
    const { firstRound, firstId, thirdPlace } = expectedKnockouts[name];
    const [first] = edition.knockout;
    const final = edition.knockout.at(-1)!;
    assert.equal(first.label, firstRound, name);
    assert.equal(first.matches[0].id, firstId, name);
    assert.equal(final.label, "Final", name);
    assert.equal(final.matches[0].winner, edition.winner, name);
    assert.equal(Boolean(final.matches.find(match => match.id === THIRD_PLACE_MATCH_ID)), thirdPlace, name);
    if (thirdPlace) assert.equal(final.matches[1].winner, edition.thirdPlace, name);
    else assert.equal(edition.thirdPlace, name === "copaAmerica" ? null : undefined, name);

    const semifinals = edition.knockout.find(round => round.label === "Semi-Finals")!;
    assert.deepEqual(edition.semifinalists, name === "confedCup"
      ? semifinals.matches.flatMap(match => [match.home, match.away])
      : getKnockoutLosers(semifinals.matches), name);
    assert.equal(edition.trophyAwarded, true, name);

    const before = structuredClone(edition);
    const originalRandom = Math.random;
    try {
      Math.random = () => { throw new Error(`Prediction or re-entry consumed randomness for ${name}`); };
      const predictions = predictRanking(name, edition, createTeamStrength(international, rules.team, edition));
      assert.deepEqual(new Set(predictions.flatMap(tier => tier.teams)), new Set(edition.teams), name);

      const window = international.windows.find(window =>
        window.rounds.some(round => round.matches.includes(final.matches[0].fixture)));
      const scheduled = window?.rounds.find(round => round.matches.includes(final.matches[0].fixture));
      assert.ok(window && scheduled, `${name} final shares its fixture with the window`);
      onRoundPlayed(international, window, scheduled, () => assert.fail(`Duplicate trophy for ${name}`));
      completeWindow(international, window);
    } finally {
      Math.random = originalRandom;
    }
    assert.equal(compareGraphs(before, edition), null, `${name} result or fixture graph changed`);
  }

  freezeCompletedEditions(international, getPlayersById(players));
  assert.deepEqual(effects(), beforeEffects, "Revisiting completed tournaments must not repeat awards, rankings or rating effects");

  const goldCup = structuredClone(international.goldCup.editions.find(edition => edition.completed)!);
  const semiIndex = goldCup.knockout!.findIndex(round => round.label === "Semi-Finals");
  goldCup.completed = false;
  goldCup.knockout!.splice(semiIndex + 1);
  assert.ok(COMPETITIONS.goldCup.afterKnockout(goldCup, semiIndex));
  assert.equal(COMPETITIONS.goldCup.afterKnockout(goldCup, semiIndex), null, "The same semifinal cannot draw two finals");
  assert.equal(goldCup.knockout!.length, semiIndex + 2);

  for (const cup of [international.afcon, international.afcCup]) {
    const completed = cup.qualifyingEditions.find(edition => edition.completed);
    assert.ok(completed);
    const finals = cup.editions.find(edition => edition.year + 1 === completed.tournamentYear);
    assert.ok(finals, "Main qualifiers publish a future finals edition");
    assert.deepEqual(finals.teams, [...completed.hosts, ...completed.mainQualifiers]);

    const qualifier = { ...completed, completed: false, mainRoundsPlayed: completed.mainRoundsPlayed - 1 };
    let publications = 0;
    const mainDone = () => { publications++; qualifier.completed = true; };
    const prelimDone = () => assert.fail("Main qualifiers cannot repeat preliminary qualification");
    advanceRegionalCupQualifier(qualifier, "main", completed.mainRoundsPlayed, prelimDone, mainDone);
    advanceRegionalCupQualifier(qualifier, "main", completed.mainRoundsPlayed, prelimDone, mainDone);
    assert.equal(publications, 1);
    assert.equal(qualifier.mainRoundsPlayed, completed.mainRoundsPlayed);
  }
}
