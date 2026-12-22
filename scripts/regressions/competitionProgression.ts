import assert from "node:assert/strict";
import type { Game } from "../../src/engine/game";
import { getKnockoutLosers, THIRD_PLACE_MATCH_ID } from "../../src/engine/international/competitions/competitionFixtures";
import type { KnockoutRound } from "../../src/engine/international/competitions/competitionFixtures";
import { advanceRegionalCupQualifier } from "../../src/engine/international/competitions/regionalCupQualifying";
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
  goldCup: { firstRound: "Quarter-Finals", firstId: "QF1", thirdPlace: true },
  afcon: { firstRound: "Round of 16", firstId: "R16-1", thirdPlace: true },
  afcCup: { firstRound: "Round of 16", firstId: "R16-1", thirdPlace: false },
  ofcCup: { firstRound: "Semi-Finals", firstId: "SF-1", thirdPlace: true },
  confedCup: { firstRound: "Semi-Finals", firstId: "SF1", thirdPlace: true },
  u20WorldCup: { firstRound: "Round of 16", firstId: "R16-1", thirdPlace: true }
};

export function checkCompetitionProgression(game: Game): void {
  const { players, international } = game.world;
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
      const predictions = predictRanking(name, edition, createTeamStrength(international, rules.youth));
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
