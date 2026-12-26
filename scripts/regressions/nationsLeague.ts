import assert from "node:assert/strict";
import type { Game } from "../../src/engine/game";
import {
  getNationsLeagueDivisionHistory, getNationsLeagueEditionMovement, getNationsLeagueRoundsForWindow, getNationsLeagueStandings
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
  const expanded = edition.year >= 2030;
  assert.equal(edition.matches.length, expanded ? 165 : 162);
  assert.deepEqual([...new Set(edition.matches.map(match => match.windowInfo?.windowId))].sort(), ["IW2", "IW3", "IW4", "IW5"]);
  assert.equal(new Set(Object.values(edition.divisions).flat().flatMap(group => group.teams)).size, expanded ? 55 : 54);

  const exported = exportNationsLeague(edition);
  for (const [index, division] of divisions.entries()) {
    const pots = edition.drawPots![division];
    const groups = edition.divisions[division];
    const expandedDivision = expanded && division === "C";
    assert.deepEqual(pots.map(pot => pot.length), [6, 6, expandedDivision ? 7 : 6]);
    assert.equal(groups.length, 3);
    assert.deepEqual(groups.map(group => group.teams.length).sort(), [6, 6, expandedDivision ? 7 : 6]);
    const promoted: string[] = [];
    const relegated: string[] = [];
    for (const group of groups) {
      const sevenTeams = group.teams.length === 7;
      const potOf = (team: string) => pots.findIndex(pot => pot.includes(team));
      for (const [index, pot] of pots.entries()) {
        assert.equal(group.teams.filter(team => pot.includes(team)).length, sevenTeams && index === 2 ? 3 : 2);
      }
      const matches = edition.matches.filter(match =>
        match.nationsLeagueInfo?.leagueDivision === division && match.nationsLeagueInfo.leagueGroup === group.name);
      assert.equal(matches.length, sevenTeams ? 21 : 18);
      const matchdays = Array.from({ length: group.teams.length }, (_, i) =>
        matches.filter(match => match.nationsLeagueInfo?.leagueRound === i + 1));
      for (const day of matchdays) {
        const teams = new Set(day.flatMap(match => [match.home, match.away]));
        assert.equal(day.length, 3);
        assert.equal(teams.size, 6);
        assert.ok([...teams].every(team => group.teams.includes(team)));
      }
      if (sevenTeams) {
        assert.deepEqual(matchdays.map(day => day[0].windowInfo?.windowId), ["IW2", "IW2", "IW3", "IW3", "IW4", "IW4", "IW5"]);
      }
      for (const team of group.teams) {
        const home = matches.filter(match => match.home === team);
        const away = matches.filter(match => match.away === team);
        assert.equal(home.length, 3);
        assert.equal(away.length, 3);
        const teamPot = potOf(team);
        const opponentsByPot: number[][] = [[], [], []];
        for (const opponent of group.teams.filter(code => code !== team)) {
          const hosted = home.some(match => match.away === opponent);
          const visited = away.some(match => match.home === opponent);
          opponentsByPot[potOf(opponent)].push(Number(hosted) + Number(visited));
        }
        for (const results of opponentsByPot) results.sort();
        if (!sevenTeams) {
          assert.deepEqual(opponentsByPot, pots.map((_, pot) => pot === teamPot ? [2] : [1, 1]));
        } else if (teamPot < 2) {
          assert.deepEqual(opponentsByPot[teamPot], [2]);
          assert.deepEqual(opponentsByPot[1 - teamPot], [0, 1]);
          assert.deepEqual(opponentsByPot[2], [0, 1, 2]);
        } else {
          assert.deepEqual(opponentsByPot[2], [1, 1]);
          assert.equal([...opponentsByPot[0], ...opponentsByPot[1]].reduce((sum, count) => sum + count, 0), 4);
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
    const rounds = world.international.windows
      .filter(window => window.year === edition.year)
      .flatMap(window => [...window.rounds].sort((a, b) => a.matchday - b.matchday));
    for (const [division, groups] of Object.entries(edition.divisions)) {
      for (const group of groups) {
        const playedRounds = rounds.flatMap(round => round.matches.find(({ nationsLeagueInfo: info }) =>
          info?.leagueId === edition.id && info.leagueDivision === division && info.leagueGroup === group.name
        )?.nationsLeagueInfo?.leagueRound ?? []);
        assert.deepEqual(playedRounds, Array.from({ length: group.teams.length }, (_, index) => index + 1));
      }
    }
  }

  const firstOrder = getNationsLeagueDivisionHistory([legacy]).rows.map(row => row.code);
  const movement = {
    promoted: { A: [], B: firstOrder.slice(16, 20), C: firstOrder.slice(32, 36), D: firstOrder.slice(48) },
    relegated: { A: firstOrder.slice(14, 16), B: [], C: [], D: [] }
  };
  assert.deepEqual(getNationsLeagueEditionMovement(legacy), movement);
  assert.deepEqual(legacy.promoted, movement.promoted);
  assert.deepEqual(legacy.relegated, movement.relegated);
  assert.deepEqual(exportNationsLeague(legacy).stages.map(stage =>
    [stage.rules?.promotion, stage.rules?.relegation]), [[0, 2], [4, 0], [4, 0], [6, 0]]);
  const firstPots = {
    A: [...firstOrder.slice(0, 14), ...movement.promoted.B],
    B: [...movement.relegated.A, ...firstOrder.slice(20, 36)],
    C: firstOrder.slice(36)
  };
  const nextOrder = getNationsLeagueDivisionHistory([firstSwiss]).rows.map(row => row.code);
  for (const [index, division] of divisions.entries()) {
    assert.deepEqual(firstSwiss.drawPots![division].flat(), firstPots[division]);
    const outgoing = new Set([...firstSwiss.promoted[division], ...firstSwiss.relegated[division]]);
    const nextTeams = new Set([
      ...firstSwiss.divisions[division].flatMap(group => group.teams).filter(team => !outgoing.has(team)),
      ...(index > 0 ? firstSwiss.relegated[divisions[index - 1]] : []),
      ...(index + 1 < divisions.length ? firstSwiss.promoted[divisions[index + 1]] : [])
    ]);
    const expected = nextOrder.filter(team => nextTeams.has(team));
    if (division === "C") expected.push("RUS");
    assert.deepEqual(secondSwiss.drawPots![division].flat(), expected);
  }

  const history = getNationsLeagueDivisionHistory(uefa);
  assert.deepEqual(history.rows.find(row => row.code === "RUS")?.divisions, { [secondSwiss.id]: "C" });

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

  const preAdmissionDraw: NationsLeagueEdition = {
    ...secondSwiss, status: "scheduled", divisions: firstSwiss.divisions,
    matches: secondSwiss.matches.filter(match => match.home !== "RUS" && match.away !== "RUS")
      .map(match => ({ ...match, goalInfo: null }))
  };
  beforeStart.editions = [legacy, firstSwiss, preAdmissionDraw];
  const expandedDraw = withRandomSource(seededRandom(42), () => getNationsLeagueRoundsForWindow(beforeStart, "UEFA", 2030, "IW2"));
  assert.equal(expandedDraw?.edition.drawPots?.C[2].at(-1), "RUS");
  assert.equal(beforeStart.editions.length, 3);

  beforeStart.editions = uefa.slice();
  const next = withRandomSource(seededRandom(42), () => getNationsLeagueRoundsForWindow(beforeStart, "UEFA", 2032, "IW2"));
  assert.ok(next);
  const nextField = Object.values(next.edition.drawPots!).flat(2);
  assert.equal(new Set(nextField).size, 55);
  assert.equal(nextField.filter(team => team === "RUS").length, 1);
}

export function checkSwissSave(game: Game): void {
  const { world } = gameFromSave(gameToSave(game));
  const uefa = world.international.nationsLeague.editions.filter(candidate => candidate.confederation === "UEFA");
  const edition = uefa.find(candidate => candidate.year === world.year);
  assert.ok(edition);
  assert.equal(edition.format, "swiss");
  const window = getActiveWindow(world.international.windows);
  const matches = window?.rounds.flatMap(round => round.matches).filter(match => match.nationsLeagueInfo?.leagueId === edition.id);
  assert.ok(matches?.length);
  assert.ok(matches.every(match => edition.matches.includes(match)), "Loaded window and Swiss edition share their fixtures");
  if (world.year === 2030) {
    const history = getNationsLeagueDivisionHistory(uefa, { includeCurrent: true });
    assert.deepEqual(history.rows.at(-1), { code: "RUS", aggregateRank: 55, divisions: { [edition.id]: "C" } });
    assert.ok(!getNationsLeagueDivisionHistory(uefa).rows.some(row => row.code === "RUS"));
  }
}
