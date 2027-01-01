import assert from "node:assert/strict";
import { playSquadMatch } from "../../src/engine/arena/matches";
import { SEASON_START_YEAR } from "../../src/engine/config";
import { clearMatchRig, createMatch, finalsCompetition, getMatchWinner, playoffCompetition, setMatchRig } from "../../src/engine/international/matchInfo";
import { playMatch } from "../../src/engine/international/matchResolution";
import { createInternationalState } from "../../src/engine/international/state";
import { getMatchInteractionTargets } from "../../src/ui/components/matchInteractions";
import { internationalTieSnapshot, penaltySnapshot } from "../../src/ui/competitionSnapshots";
import { parseKOMatchWinner, simulatePenaltyShootoutOnly } from "../../src/engine/match/matchEngine";
import { seededRandom, withRandomSource } from "../../src/engine/shared/random";

function checkShootoutEnd() {
  const chile = { code: "CHI", overall: 80 }, haiti = { code: "HAI", overall: 80 };
  function play(first: string, second: string) {
    const draws = [...first].flatMap((kick, i) => [kick, second[i]]);
    return withRandomSource(() => {
      const kick = draws.shift();
      assert.ok(kick, "Unexpected extra shootout round");
      return kick === "O" ? 0 : 0.99;
    }, () => simulatePenaltyShootoutOnly(chile, haiti));
  }
  const result = play("OXXOO", "OOOOO");
  assert.deepEqual(result.homeGoalInfo.penalties, [..."OXXO"]);
  assert.deepEqual(result.awayGoalInfo.penalties, [..."OOOO"]);
  assert.equal(parseKOMatchWinner(result), haiti);
  assert.deepEqual(penaltySnapshot([..."OXXOO"], [..."OOOO"]), { ph: 2, pa: 4 });
  assert.deepEqual(penaltySnapshot([..."OOO"], [..."XXXO"]), { ph: 3, pa: 0 });
  assert.deepEqual(penaltySnapshot([..."OOOOO"], [..."OOOX"]), { ph: 5, pa: 3 });

  // Every possible set of regulation kicks, followed by one tied sudden
  // death pair and a decisive pair if regulation ended level.
  for (let mask = 0; mask < 1024; mask++) {
    const kicks = Array.from({ length: 10 }, (_, i) => mask & (1 << i) ? "O" : "X");
    const side = (parity: number) => kicks.filter((_, i) => i % 2 === parity).join("");
    const match = play(side(0) + "OO", side(1) + "OX");
    const home = match.homeGoalInfo.penalties!, away = match.awayGoalInfo.penalties!;
    const taken = home.length + away.length;
    let lead = 0;
    for (let i = 0; i < Math.min(taken, 10); i++) {
      if (kicks[i] === "O") lead += i % 2 ? -1 : 1;
      const remaining = 5 - (lead > 0 ? Math.floor((i + 1) / 2) : Math.ceil((i + 1) / 2));
      assert.equal(Math.abs(lead) > remaining, i + 1 === taken, kicks.join(""));
    }
    if (lead === 0) {
      assert.deepEqual(home.slice(5), ["O", "O"]);
      assert.deepEqual(away.slice(5), ["O", "X"]);
    }
  }
}

function checkKnockoutRankings() {
  const state = createInternationalState();
  const worldCup = finalsCompetition("worldCup", SEASON_START_YEAR, { stage: "knockout", knockoutMatchId: "QF1" });
  const euro = finalsCompetition("euro", SEASON_START_YEAR, { stage: "knockout" });
  const group = finalsCompetition("euro", SEASON_START_YEAR, { stage: "group" });
  const playoff = playoffCompetition("euro", SEASON_START_YEAR, { stage: "playoff" });

  function play(kind: string, competitionInformation: typeof worldCup, homeGoals: number, awayGoals: number,
    enabled = true, awayPoints = 1500) {
    state.nations.FRA.points = 1500;
    state.nations.GER.points = awayPoints;
    const match = createMatch("FRA", "GER", kind, { competitionInformation });
    match.rigged = { homeGoals, awayGoals };
    // For a tied score, the home side converts every penalty and the away side misses.
    let kick = 0;
    withRandomSource(() => kick++ % 2 ? 0.99 : 0, () =>
      playMatch(state, match, { noRankingPointsOnKnockoutLoss: enabled }));
    const { homeChange, awayChange } = match.goalInfo!;
    assert.equal(state.nations.FRA.points, 1500 + homeChange);
    assert.equal(state.nations.GER.points, awayPoints + awayChange);
    return [homeChange, awayChange];
  }

  assert.deepEqual(play("worldCupKnockout", worldCup, 1, 0, false), [30, -30]);
  assert.deepEqual(play("worldCupKnockout", worldCup, 1, 0), [30, 0]);
  assert.deepEqual(play("euroKnockout", euro, 0, 1), [0, 20]);
  assert.deepEqual(play("euroGroup", group, 1, 0), [17.5, -17.5]);
  assert.deepEqual(play("euroQualifier", playoff, 1, 0), [12.5, -12.5]);
  const [winner, loser] = play("euroKnockout", euro, 1, 1, false, 1700);
  assert.ok(loser < 0);
  assert.deepEqual(play("euroKnockout", euro, 1, 1, true, 1700), [winner, 0]);
}

export function checkTie() {
  checkShootoutEnd();
  checkKnockoutRankings();
  const state = createInternationalState();
  const team1 = "USA", team2 = "MEX";
  function leg(number: 1 | 2, home: string, away: string, homeGoals: number) {
    const match = createMatch(home, away, "goldCupPlayoff", {
      competitionInformation: playoffCompetition("goldCup", SEASON_START_YEAR, {
        stage: "playoff", playoffId: "test-playoff", tieId: "tie", leg: number
      })
    });
    match.rigged = { homeGoals, awayGoals: 0 };
    return match;
  }
  const firstLeg = leg(1, team1, team2, 3);
  const secondLeg = leg(2, team2, team1, 1);
  const tie = { id: "tie", team1, team2, firstLeg, secondLeg, winner: null, penalties: null };
  state.goldCup.playoffEditions.push({
    id: "test-playoff", year: SEASON_START_YEAR, windowId: "IW1", nationsLeagueEditionId: "",
    directQualifiers: [], entrants: [team1, team2], ties: [tie], completed: false, qualifiers: []
  });
  playMatch(state, firstLeg);
  assert.equal(tie.winner, null);
  playMatch(state, secondLeg);
  assert.equal(tie.winner, team1, "The first-leg home team wins 3–1 on aggregate");
  const result = secondLeg.goalInfo;
  assert.ok(result);
  assert.equal(result.homeGoals, 1);
  assert.equal(result.awayGoals, 0);
  assert.ok(result.homeChange > 0, "The second-leg winner still receives ranking points");
  assert.ok(result.awayChange < 0);

  const levelFirst = leg(1, team1, team2, 1);
  const levelSecond = leg(2, team2, team1, 1);
  const levelTie = { ...tie, firstLeg: levelFirst, secondLeg: levelSecond, winner: null, penalties: null };
  state.goldCup.playoffEditions[0].ties = [levelTie];
  playMatch(state, levelFirst);
  const legs = [levelFirst, levelSecond];
  const targets = getMatchInteractionTargets(legs, true);
  assert.deepEqual(targets.played, [levelFirst]);
  assert.strictEqual(targets.rigTarget, levelSecond);
  const pending = internationalTieSnapshot(levelTie);
  assert.strictEqual(pending.fixtures?.[1], levelSecond);
  assert.deepEqual(pending.legs, [{ matchday: 1, score: { h: 1, a: 0 } }]);
  assert.equal(pending.aggregate, null);
  assert.equal(getMatchInteractionTargets(legs, false).rigTarget, undefined);
  const rigPlayed = setMatchRig(levelFirst, 2, 0);
  const clearPlayed = clearMatchRig(levelFirst);
  assert.equal(rigPlayed.ok, false);
  assert.equal(clearPlayed.ok, false);
  assert.match(rigPlayed.error, /already been played/);
  assert.match(clearPlayed.error, /already been played/);
  assert.deepEqual(clearMatchRig(levelSecond), { ok: true, changed: true });
  assert.deepEqual(clearMatchRig(levelSecond), { ok: true, changed: false });
  assert.deepEqual(setMatchRig(levelSecond, 1, 0), { ok: true, changed: true });
  assert.deepEqual(setMatchRig(levelSecond, 1, 0), { ok: true, changed: false });

  const originalRandom = Math.random;
  try {
    Math.random = seededRandom(42);
    playMatch(state, levelSecond);
    const penalties = state.goldCup.playoffEditions[0].ties[0].penalties;
    assert.ok(penalties, "A level aggregate must go to penalties");
    assert.deepEqual(levelSecond.homePenalties, penalties.away);
    assert.deepEqual(levelSecond.awayPenalties, penalties.home);
    const decided = internationalTieSnapshot(levelTie);
    assert.deepEqual(decided.aggregate, { h: 1, a: 1 });
    assert.deepEqual(decided.legs[1], { matchday: 2, score: { h: 0, a: 1 } });
    assert.deepEqual(decided.tiebreak, {
      h: 0, a: 0, ph: penalties.home.filter(kick => kick === "O").length, pa: penalties.away.filter(kick => kick === "O").length
    });
    assert.deepEqual(internationalTieSnapshot({ ...levelTie, penalties: undefined }).tiebreak, decided.tiebreak);
    assert.deepEqual(internationalTieSnapshot({
      ...levelTie, secondLeg: { ...levelSecond, homePenalties: undefined, awayPenalties: undefined }
    }).tiebreak, decided.tiebreak, "A legacy tie may carry a shootout separately from its second leg");
    assert.equal(decided.winner?.countrycode, levelTie.winner);
    assert.ok((levelSecond.goalInfo?.homeChange ?? 0) > 0, "A decisive second leg still ranks as a win");
    assert.equal(getMatchInteractionTargets(legs, true).rigTarget, undefined);

    const home = { code: team1, overall: 80, name: "United States", confederation: "CONCACAF" };
    const away = { code: team2, overall: 80, name: "Mexico", confederation: "CONCACAF" };
    const arenaSecond = leg(2, team2, team1, 1);
    Math.random = seededRandom(42);
    const arenaWinner = playSquadMatch(arenaSecond, away, home, false, levelFirst.goalInfo);
    assert.equal(arenaWinner, levelTie.winner);
    assert.deepEqual(arenaSecond.homePenalties, levelSecond.homePenalties);
    assert.deepEqual(arenaSecond.awayPenalties, levelSecond.awayPenalties);

    const knockout = createMatch(team1, team2, "euroQualifier", {
      competitionInformation: playoffCompetition("euro", SEASON_START_YEAR, { stage: "playoff" })
    });
    const arenaKnockout = createMatch(team1, team2, "euroQualifier");
    for (const match of [knockout, arenaKnockout]) assert.ok(setMatchRig(match, 2, 2).ok);
    Math.random = seededRandom(99);
    playMatch(state, knockout);
    Math.random = seededRandom(99);
    assert.equal(playSquadMatch(arenaKnockout, home, away, true), getMatchWinner(knockout));
    assert.deepEqual(arenaKnockout.homePenalties, knockout.homePenalties);
    assert.deepEqual(arenaKnockout.awayPenalties, knockout.awayPenalties);
    assert.ok(knockout.homePenalties?.length);
    assert.deepEqual([knockout.goalInfo?.homeGoals, knockout.goalInfo?.awayGoals], [2, 2]);

    const standalone = createMatch(team1, team2, "friendly");
    assert.ok(setMatchRig(standalone, 1, 1).ok);
    assert.equal(playSquadMatch(standalone, home, away), undefined);
    assert.deepEqual([standalone.goalInfo?.homeGoals, standalone.goalInfo?.awayGoals], [1, 1]);
    assert.equal(standalone.homePenalties, undefined);
  } finally {
    Math.random = originalRandom;
  }
}
