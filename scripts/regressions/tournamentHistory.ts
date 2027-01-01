import assert from "node:assert/strict";
import { THIRD_PLACE_MATCH_ID } from "../../src/engine/international/competitions/competitionFixtures";
import { getNationsLeagueStandings } from "../../src/engine/international/competitions/nationsLeague";
import type { InternationalState } from "../../src/engine/international/types";
import { ordinal } from "../../src/ui/format";
import { getTournamentHistory } from "../../src/ui/pages/competitions/nations/tournamentHistory";

export function checkTournamentHistory(state: InternationalState) {
  const histories = new Map(Object.keys(state.nations).map(code => [code, getTournamentHistory(state, code)]));
  function finish(code: string, name: string, id: string) {
    const rows = histories.get(code)?.get(name)?.filter(row => row.id === id) ?? [];
    assert.equal(rows.length, 1, `Expected one ${name} result for ${code} in ${id}`);
    assert.notEqual(rows[0].finish, "In progress", `Unresolved ${name} result for ${code} in ${id}`);
    return rows[0].finish;
  }

  const edition = state.worldCup.editions.find(item => item.tournament?.completed);
  const cup = edition?.tournament;
  assert.ok(edition && cup?.winner && cup.runnerUp && cup.knockout);
  const worldCup = (code: string) => finish(code, "World Cup", cup.id);
  assert.equal(worldCup(cup.winner), "Champions");
  assert.equal(worldCup(cup.runnerUp), "Lost in Final");
  const third = cup.knockout.at(-1)?.matches.find(match => match.id === THIRD_PLACE_MATCH_ID);
  assert.ok(third?.winner);
  assert.equal(worldCup(third.winner), "Won in 3rd Place Match");
  assert.equal(worldCup(third.home === third.winner ? third.away : third.home), "Lost in 3rd Place Match");
  const results = cup.teams.map(worldCup);
  assert.equal(results.filter(label => label === "Knocked out in Quarter-Finals").length, 4);
  assert.equal(results.filter(label => /^(3rd|4th) in Group /.test(label)).length, 16);

  for (const region of Object.values(edition.regions)) {
    for (const code of region.teams) {
      const label = finish(code, `${region.confederation} World Cup Qualifiers`, edition.id);
      assert.equal(label.startsWith("Won in ") || label.endsWith(" - Qualified"), cup.teams.includes(code), `${code}: ${label}`);
      if (region.intercontinental.includes(code)) {
        assert.match(label, /Intercontinental Playoff (Round [12]|Final), Path [AB]$/);
      } else if (region.playoffQualifiers.includes(code)) {
        assert.match(label, /UEFA Playoff (Semi-Final|Final), Path [A-D]$/);
      }
    }
  }

  for (const league of state.nationsLeague.editions) {
    if (league.confederation !== "UEFA" || league.status !== "complete") continue;
    const playoffs = league.playoffs;
    assert.ok(playoffs?.finalRanking);
    const places = new Map<string, string>();
    for (const [division, groups] of Object.entries(league.divisions)) {
      for (const group of groups) {
        for (const row of getNationsLeagueStandings(league, division, group)) {
          places.set(row.code, `${ordinal(row.position)} in Group ${group.name}, Division ${division}`);
        }
      }
    }
    const checkFinish = (code: string, outcome: string) =>
      assert.equal(finish(code, "UEFA Nations League", league.id), `${places.get(code)} - ${outcome}`);
    playoffs.finalRanking.forEach((code, index) => {
      const outcome = index === 0 ? "Champions" : index === 1 ? "Lost in Final"
        : index < 4 ? "Knocked out in Semi-Finals" : "Knocked out in Quarter-Finals";
      checkFinish(code, outcome);
    });
    for (const [pair, ties] of Object.entries(playoffs.ties)) {
      for (const tie of ties) {
        const stage = `Division ${pair[0]}/${pair[1]} Playoff`;
        assert.ok(tie.winner);
        checkFinish(tie.winner, `Won in ${stage}`);
        checkFinish(tie.winner === tie.team1 ? tie.team2 : tie.team1, `Lost in ${stage}`);
      }
    }
  }

  const euro = state.euroQualifiers.editions.find(item => item.playoffComplete);
  assert.ok(euro);
  for (const path of euro.playoffPaths) {
    const winner = path.bracket.rounds.at(-1)?.[0].winner;
    assert.ok(winner);
    assert.equal(finish(winner, "EURO Qualifiers", euro.id), `Won in UEFA Playoff Final, Path ${path.name}`);
  }
  const afcon = state.afcon.qualifyingEditions.find(item => item.completed);
  assert.ok(afcon);
  for (const tie of afcon.preliminaryTies) {
    const loser = tie.winner === tie.team1 ? tie.team2 : tie.team1;
    assert.ok(tie.winner);
    assert.equal(finish(loser, "AFCON Qualifiers", afcon.id), "Lost in Preliminary Round");
    assert.match(finish(tie.winner, "AFCON Qualifiers", afcon.id), /Place in Group .* Main Round/);
  }

  const youth = state.u20Qualifying.editions.find(item => item.completed);
  assert.ok(youth);
  for (const region of Object.values(youth.confederations)) {
    for (const code of region.autoQualified) {
      assert.ok(!histories.get(code)?.get("U20 World Cup Qualifiers")?.some(row => row.id === youth.id));
    }
    if (region.playoffTeam) {
      assert.match(finish(region.playoffTeam, "U20 World Cup Qualifiers", youth.id), /Intercontinental Playoff/);
    }
  }
  const olympics = state.olympics.editions.find(item => item.completed);
  assert.ok(olympics?.winner);
  assert.equal(finish(olympics.winner, "Olympics", olympics.id), "Champions");
  for (const [code, history] of histories) {
    assert.equal(!!history.get("World Cup")?.some(row => row.id === cup.id), cup.teams.includes(code));
    for (const rows of history.values()) {
      assert.ok(rows.every((row, i) => i === 0 || row.year <= rows[i - 1].year));
    }
  }
}
