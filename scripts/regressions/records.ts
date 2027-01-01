import assert from "node:assert/strict";
import type { World } from "../../src/engine/world/world";
import { allTimeSquads } from "../../src/engine/international/history/allTimeXI";
import { matchRecords, rankingRecords, tournamentRecords } from "../../src/engine/international/history/nationRecords";
import { playerRecords } from "../../src/engine/international/history/playerRecords";
import { compareTeams, isTitleMatch, playedMatches } from "../../src/engine/international/history/matches";
import { createGoalInfo, createMatch } from "../../src/engine/international/matchInfo";
import { getNationMatches } from "../../src/engine/international/nationViews";

export function checkRecords(world: World) {
  const state = world.international;
  const fixtures = [...playedMatches(state)];
  const finals = fixtures.filter(row => isTitleMatch(row.match));
  const cup = state.worldCup.editions.find(e => e.tournament?.completed)?.tournament;
  assert.ok(cup?.winner && cup.runnerUp);
  const final = finals.find(r => r.match.kind === "worldCupKnockout");
  assert.ok(final && final.winner === cup.winner);
  const meetings = [...playedMatches(state, "senior", cup.winner, cup.runnerUp)];
  const first = compareTeams(meetings, cup.winner);
  const second = compareTeams(meetings, cup.runnerUp);
  assert.ok(first.finals > 0);
  assert.equal(first.wins + second.wins + first.draws, meetings.length);
  assert.equal(first.losses, second.wins);
  const played = getNationMatches(state, cup.winner, world.year).filter(m => !m.scheduled).filter(m => m.opponent === cup.runnerUp);
  assert.equal(first.wins, played.filter(m => m.outcome === "win").length);
  assert.deepEqual(meetings.map(m => m.match), played.map(m => m.match));

  const { Streaks, Scorelines, Shootouts } = matchRecords(state);
  const maximum = (rows: { value: number }[]) => Math.max(...rows.map(row => row.value));
  const total = (rows: { value: number }[]) => rows.reduce((sum, row) => sum + row.value, 0);
  assert.equal(total(Shootouts["Most wins"]), total(Shootouts["Most losses"]));
  assert.equal(maximum(Scorelines["Highest-scoring match"]), Math.max(...fixtures.map(({match}) =>
    match.goalInfo.homeGoals + match.goalInfo.awayGoals)));
  assert.ok(maximum(Streaks.Unbeaten) >= maximum(Streaks.Winning));
  assert.equal(maximum(rankingRecords(state)["Lowest rank"]), Object.keys(state.nations).length);
  assert.equal(total(tournamentRecords(state)["Most trophies"]), finals.length);

  const caps = playerRecords(world, "Careers")["Most caps"];
  assert.equal(total(caps), world.players.reduce((sum,p) => sum + p.caps, 0));
  assert.equal(total(playerRecords(world, "Tournaments")["Most World Cup goals"]), fixtures.filter(r => r.match.kind === "worldCupGroup" ||
    r.match.kind === "worldCupKnockout").reduce((sum,r) => sum + r.match.goalInfo.goals.length, 0));
  assert.equal(playerRecords(world, "Ages")["Youngest debutant"].length, caps.length);
  const before = [...state.nations[cup.winner].startingXI];
  const squads = allTimeSquads(world, cup.winner);
  assert.equal(squads[0].count, 11);
  for (const squad of squads) {
    assert.equal(new Set(squad.slots.flatMap(s => s ? [s.player.id] : [])).size, squad.count);
    for (const slot of squad.slots) if (slot) {
      assert.equal(slot.caps, slot.player.seniorCapsByNation[cup.winner]);
      assert.ok(slot.peak >= slot.player.overall);
    }
  }
  assert.deepEqual(state.nations[cup.winner].startingXI, before);

  // A decisive second leg and its aggregate shootout can have opposite winners.
  const fixture = { ...createMatch("ARG", "BRA", "friendly"), goalInfo: createGoalInfo(2, 1),
    homePenalties: ["O","X","X","X"], awayPenalties: ["O","O","O","X"] };
  const sample = { ...state, windows: [{ ...state.windows[0], rounds: [
    { ...state.windows[0].rounds[0], matches: [fixture, createMatch("ARG","BRA","friendly")] }
  ] }] };
  const rows = [...playedMatches(sample)];
  assert.equal(rows.length, 1);
  assert.equal(compareTeams(rows, "ARG").wins, 1);
  assert.equal(compareTeams(rows, "BRA").shootouts, 1);
  fixture.goalInfo.awayGoals = 2;
  assert.equal(compareTeams([...playedMatches(sample)], "BRA").wins, 1);
  assert.equal(matchRecords(sample, "BRA").Scorelines["Highest-scoring match"][0].nation, "BRA");
  assert.equal(matchRecords(sample, "BRA").Streaks.Winning[0].value, 1);

  const results = [[2, 0], [1, 0], [1, 1], [0, 1], [3, 0], [4, 0]].map(([home, away]) =>
    ({ ...createMatch("ARG", "BRA", "friendly"), goalInfo: createGoalInfo(home, away) }));
  const streaksForResults = () => matchRecords({ ...state, windows: [{ ...state.windows[0],
    rounds: [...results, createMatch("ARG", "BRA", "friendly")].map((match, i) =>
      ({ ...state.windows[0].rounds[0], matchday: i + 1, matches: [match] }))
  }] }, "ARG").Streaks;
  const runs = streaksForResults();
  // A later run of equal length must leave the original record and its breaker intact.
  for (const metric of ["Winning", "Clean sheets"]) {
    const run = runs[metric][0].streak;
    assert.equal(run?.first.match, results[0]);
    assert.equal(run?.last.match, results[1]);
    assert.equal(run?.brokenBy?.match, results[2]);
  }
  assert.equal(runs.Unbeaten[0].streak?.last.match, results[2]);
  assert.equal(runs.Unbeaten[0].streak?.brokenBy?.match, results[3]);
  assert.equal(runs.Losing[0].streak?.first.match, results[3]);
  assert.equal(runs.Losing[0].streak?.last.match, results[3]);
  assert.equal(runs.Losing[0].streak?.brokenBy?.match, results[4]);
  results.push({ ...createMatch("BRA", "ARG", "friendly"), goalInfo: createGoalInfo(0, 1) });
  const ongoing = streaksForResults().Winning[0].streak;
  assert.equal(ongoing?.first.match, results[4]);
  assert.equal(ongoing?.last.match, results[6]);
  assert.equal(ongoing?.brokenBy, undefined);

  const retired = world.players.find(p => p.isRetired && p.caps > 0);
  assert.ok(retired);
  const onlyPlayer = { ...retired, caps: 4, seniorCapsByNation: { ARG: 1, BRA: 3 } };
  fixture.goalInfo.homeGoals = 4;
  fixture.goalInfo.goals = Array.from({ length: 4 }, (_, i) =>
    ({ side: "home", minute: i + 1, scorerId: onlyPlayer.id, assistId: null }));
  const isolated = { ...world, players: [onlyPlayer], international: sample };
  const filtered = playerRecords(isolated, "Careers", "ARG");
  assert.equal(filtered["Most caps"][0].value, 1);
  assert.equal(filtered["Most hat-tricks"][0].value, 1);
  assert.equal(playerRecords(isolated, "Careers", "BRA")["Most goals"].length, 0);
  assert.equal(allTimeSquads(isolated, "ARG")[0].count, 1);
  assert.equal(allTimeSquads(isolated, "ENG")[0].count, 0);
}
