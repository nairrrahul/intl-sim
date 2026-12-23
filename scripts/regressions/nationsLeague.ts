import assert from "node:assert/strict";
import type { Game } from "../../src/engine/game";
import {
  getNationsLeagueDivisionHistory, getNationsLeagueRoundsForWindow, getNationsLeagueStandings
} from "../../src/engine/international/competitions/nationsLeague";
import type { NationsLeagueEdition, NationsLeagueState } from "../../src/engine/international/competitions/nationsLeague";
import { exportNationsLeague } from "../../src/engine/save/competitionExport";
import { gameFromSave, gameToSave } from "../../src/engine/save/saveFile";
import { seededRandom, withRandomSource } from "../../src/engine/shared/random";
import { getActiveWindow } from "../../src/engine/international/calendar/windows";
import type { World } from "../../src/engine/world/world";

const divisions = ["A", "B", "C"] as const;

function checkSwissEdition(edition: NationsLeagueEdition): void {
  assert.equal(edition.format, "swiss");
  assert.equal(edition.status, "complete");
  assert.deepEqual(Object.keys(edition.divisions), divisions);
  assert.equal(edition.matches.length, 162);
  assert.deepEqual([...new Set(edition.matches.map(match => match.windowInfo?.windowId))].sort(), ["IW2", "IW3", "IW4", "IW5"]);
  assert.equal(new Set(Object.values(edition.divisions).flat().flatMap(group => group.teams)).size, 54);

  const exported = exportNationsLeague(edition);
  for (const [index, division] of divisions.entries()) {
    const pots = edition.drawPots![division];
    const groups = edition.divisions[division];
    assert.deepEqual(pots.map(pot => pot.length), [6, 6, 6]);
    assert.equal(groups.length, 3);
    const promoted: string[] = [];
    const relegated: string[] = [];
    for (const group of groups) {
      assert.equal(group.teams.length, 6);
      const potOf = (team: string) => pots.findIndex(pot => pot.includes(team));
      for (const pot of pots) assert.equal(group.teams.filter(team => pot.includes(team)).length, 2);
      const matches = edition.matches.filter(match =>
        match.nationsLeagueInfo?.leagueDivision === division && match.nationsLeagueInfo.leagueGroup === group.name);
      assert.equal(matches.length, 18);
      const matchdays = Array.from({ length: 6 }, (_, i) =>
        matches.filter(match => match.nationsLeagueInfo?.leagueRound === i + 1));
      for (const day of matchdays) {
        assert.deepEqual(day.flatMap(match => [match.home, match.away]).sort(), [...group.teams].sort());
      }
      for (const team of group.teams) {
        const home = matches.filter(match => match.home === team);
        const away = matches.filter(match => match.away === team);
        assert.equal(home.length, 3);
        assert.equal(away.length, 3);
        for (const opponent of group.teams.filter(code => code !== team)) {
          const hosted = home.some(match => match.away === opponent);
          const visited = away.some(match => match.home === opponent);
          if (potOf(team) === potOf(opponent)) assert.ok(hosted && visited, "Both legs against the same-pot opponent");
          else assert.notEqual(hosted, visited, "Exactly one match against each other-pot opponent");
        }
      }
      const standings = getNationsLeagueStandings(edition, division, group);
      if (division !== "A") promoted.push(...standings.slice(0, 2).map(row => row.code));
      if (division !== "C") relegated.push(...standings.slice(-2).map(row => row.code));
    }
    assert.deepEqual([...edition.promoted[division]].sort(), promoted.sort());
    assert.deepEqual([...edition.relegated[division]].sort(), relegated.sort());
    assert.equal(exported.stages[index].format, "SWISS");
    assert.equal(exported.stages[index].rules?.promotion, promoted.length);
    assert.equal(exported.stages[index].rules?.relegation, relegated.length);
  }
}

export function checkNationsLeague(world: World): void {
  const state = world.international.nationsLeague;
  const uefa = state.editions.filter(edition => edition.confederation === "UEFA");
  const [legacy, firstSwiss, secondSwiss] = uefa;
  assert.deepEqual(uefa.map(edition => edition.year), [2026, 2028, 2030]);
  assert.deepEqual(Object.keys(legacy.divisions), ["A", "B", "C", "D"]);
  assert.equal(legacy.format, undefined);
  assert.ok(state.editions.filter(edition => edition.confederation === "CONCACAF").every(edition => edition.format === undefined));
  for (const edition of [firstSwiss, secondSwiss]) {
    checkSwissEdition(edition);
    const playedRounds = world.international.windows
      .filter(window => window.year === edition.year)
      .flatMap(window => [...window.rounds].sort((a, b) => a.matchday - b.matchday))
      .flatMap(round => round.matches.find(match => match.nationsLeagueInfo?.leagueId === edition.id)?.nationsLeagueInfo?.leagueRound ?? []);
    assert.deepEqual(playedRounds, [1, 2, 3, 4, 5, 6]);
  }

  const firstOrder = getNationsLeagueDivisionHistory([legacy]).rows.map(row => row.code);
  const nextOrder = getNationsLeagueDivisionHistory([firstSwiss]).rows.map(row => row.code);
  for (const [index, division] of divisions.entries()) {
    assert.deepEqual(firstSwiss.drawPots![division].flat(), firstOrder.slice(index * 18, (index + 1) * 18));
    const outgoing = new Set([...firstSwiss.promoted[division], ...firstSwiss.relegated[division]]);
    const nextTeams = new Set([
      ...firstSwiss.divisions[division].flatMap(group => group.teams).filter(team => !outgoing.has(team)),
      ...(index > 0 ? firstSwiss.relegated[divisions[index - 1]] : []),
      ...(index + 1 < divisions.length ? firstSwiss.promoted[divisions[index + 1]] : [])
    ]);
    assert.deepEqual(secondSwiss.drawPots![division].flat(), nextOrder.filter(team => nextTeams.has(team)));
  }

  const oldDraw: NationsLeagueEdition = {
    ...firstSwiss, format: undefined, status: "scheduled", divisions: legacy.divisions,
    matches: firstSwiss.matches.map(match => ({ ...match, goalInfo: null }))
  };
  const beforeStart: NationsLeagueState = { divisions: { ...state.divisions }, pots: { ...state.pots }, editions: [legacy, oldDraw] };
  const replacement = withRandomSource(seededRandom(42), () => getNationsLeagueRoundsForWindow(beforeStart, "UEFA", 2028, "IW2"));
  assert.ok(replacement);
  assert.equal(replacement.edition.format, "swiss");
  assert.equal(beforeStart.editions.length, 2);
  assert.equal(beforeStart.editions[0], legacy);
  assert.equal(beforeStart.editions[1], replacement.edition);
}

export function checkSwissSave(game: Game): void {
  const { world } = gameFromSave(gameToSave(game));
  const edition = world.international.nationsLeague.editions.find(candidate =>
    candidate.confederation === "UEFA" && candidate.year === 2028);
  assert.ok(edition);
  assert.equal(edition.format, "swiss");
  const window = getActiveWindow(world.international.windows);
  const matches = window?.rounds.flatMap(round => round.matches).filter(match => match.nationsLeagueInfo?.leagueId === edition.id);
  assert.ok(matches?.length);
  assert.ok(matches.every(match => edition.matches.includes(match)), "Loaded window and Swiss edition share their fixtures");
}
