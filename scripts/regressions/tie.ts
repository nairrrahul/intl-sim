import assert from "node:assert/strict";
import { SEASON_START_YEAR } from "../../src/engine/config";
import { createMatch, playoffCompetition } from "../../src/engine/international/matchInfo";
import { playMatch } from "../../src/engine/international/matchResolution";
import { createInternationalState } from "../../src/engine/international/state";

export function checkTie() {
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
}
