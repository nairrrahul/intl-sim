import assert from "node:assert/strict";
import { getNationsLeagueHighlights } from "../../src/ui/pages/competitions/nationsLeagueHighlights";
import { ROW_HIGHLIGHT } from "../../src/ui/styles";
import type { Game } from "../../src/engine/game";
import { createGame, simulateNextMatchday, simulateRestOfWindow, simulateWindows } from "../../src/engine/game";
import {
  rankDivisionTeams, getNationsLeagueDivisionHistory, getNationsLeagueEditionMovement, getNationsLeagueRoundsForWindow, getNationsLeagueStandings
} from "../../src/engine/international/competitions/nationsLeague";
import type { NationsLeagueEdition, NationsLeagueState } from "../../src/engine/international/competitions/nationsLeague";
import { playoffOpponents } from "../../src/engine/international/competitions/nationsLeaguePlayoffs";
import { isForbiddenUefaPairing } from "../../src/engine/international/competitions/uefaDrawRestrictions";
import { getNationTrophies } from "../../src/engine/international/trophies";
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
  assert.deepEqual([...new Set(edition.matches.map(match => match.windowInfo?.windowId))].sort(), ["IW2", "IW3", "IW4"]);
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
        assert.deepEqual(matchdays.map(day => day[0].windowInfo?.windowId), ["IW2", "IW2", "IW3", "IW3", "IW4", "IW4", "IW4"]);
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
      if (division !== "A") promoted.push(...standings.slice(0, 1).map(row => row.code));
      if (division !== "C") relegated.push(...standings.slice(-1).map(row => row.code));
    }
    assert.equal(exported.stages[index].format, "SWISS");
    assert.equal(exported.stages[index].rules?.promotion, promoted.length);
    assert.equal(exported.stages[index].rules?.relegation, relegated.length);
    addPlayoffMovement(edition, division, promoted, relegated);
    assert.deepEqual([...edition.promoted[division]].sort(), promoted.sort());
    assert.deepEqual([...edition.relegated[division]].sort(), relegated.sort());
  }
}

function addPlayoffMovement(edition: NationsLeagueEdition, division: string, up: string[], down: string[]) {
  for (const [key, ties] of Object.entries(edition.playoffs!.ties)) {
    for (const tie of ties.filter(item => item.winner === item.team1)) {
      if (division === key[0]) down.push(tie.team2);
      if (division === key[1]) up.push(tie.team1);
    }
  }
}

function checkPlayoffs(edition: NationsLeagueEdition, world: World) {
  const playoffs = edition.playoffs!;
  const ranked = (division: string) => rankDivisionTeams(edition, division).map(row => row.code);
  assert.deepEqual(playoffs.seeds, ranked("A").slice(0, 8));
  assert.deepEqual(playoffs.knockout.map(round => round.matches.length), [4, 2, 1]);
  const quarters = playoffs.knockout[0].matches;
  const hosts = [1, 4, 2, 3].map(seed => playoffs.seeds[seed - 1]);
  assert.deepEqual(quarters.map(match => match.home), hosts);
  checkOpponents(hosts, [8, 5, 7, 6].map(seed => playoffs.seeds[seed - 1]), quarters.map(match => match.away));
  const final = playoffs.knockout[2].matches[0];
  const order = getNationsLeagueDivisionHistory([edition]).rows.map(row => row.code);
  assert.equal(order[0], final.winner);
  assert.ok(getNationTrophies(world.international, order[0]).some(trophy =>
    trophy.year === edition.year + 1 && trophy.name === "UEFA Nations League Winners"));
  assert.deepEqual(order.slice(0, 8), playoffs.finalRanking);
  for (const round of playoffs.knockout) {
    const losers = round.matches.map(match => match.home === match.winner ? match.away : match.home);
    assert.deepEqual(order.slice(losers.length, 2 * losers.length), playoffs.seeds.filter(code => losers.includes(code)));
  }
  for (const [key, ties] of Object.entries(playoffs.ties)) {
    const count = edition.format ? 3 : key === "AB" ? 2 : 4;
    const start = edition.format ? 3 : 4;
    assert.deepEqual(ties.map(tie => tie.team2), ranked(key[0]).slice(12, 12 + count));
    checkOpponents(ties.map(tie => tie.team2), ranked(key[1]).slice(start, start + count).reverse(),
      ties.map(tie => tie.team1));
    for (const tie of ties) {
      assert.ok(tie.winner);
      const first = tie.firstLeg.goalInfo!, second = tie.secondLeg.goalInfo!;
      const diff = first.homeGoals + second.awayGoals - first.awayGoals - second.homeGoals;
      if (diff) assert.equal(tie.winner, diff > 0 ? tie.team1 : tie.team2);
      else assert.ok(tie.secondLeg.homePenalties?.length);
    }
  }
}

function checkOpponents(teams: string[], preferred: string[], actual: string[]) {
  assert.deepEqual([...actual].sort(), [...preferred].sort());
  if (!teams.some((team, i) => isForbiddenUefaPairing(team, preferred[i]))) {
    assert.deepEqual(actual, preferred);
  }
  for (const [i, team] of teams.entries()) {
    if (isForbiddenUefaPairing(team, actual[i])) {
      assert.ok(preferred.every(code => isForbiddenUefaPairing(team, code))
        || teams.every(code => isForbiddenUefaPairing(code, actual[i])));
    }
  }
}

export function checkNationsLeague(world: World): void {
  const state = world.international.nationsLeague;
  const uefa = state.editions.filter(edition => edition.confederation === "UEFA");
  const [legacy, firstSwiss, secondSwiss] = uefa;
  for (const edition of uefa) checkPlayoffs(edition, world);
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
  const movement: Pick<NationsLeagueEdition, "promoted" | "relegated"> = {
    promoted: { A: [], B: firstOrder.slice(16, 20), C: firstOrder.slice(32, 36), D: firstOrder.slice(48) },
    relegated: { A: firstOrder.slice(14, 16), B: [], C: [], D: [] }
  };
  for (const division of divisions) addPlayoffMovement(legacy, division, movement.promoted[division], movement.relegated[division]);
  assert.deepEqual(getNationsLeagueEditionMovement(legacy), movement);
  assert.deepEqual(legacy.promoted, movement.promoted);
  assert.deepEqual(legacy.relegated, movement.relegated);
  assert.deepEqual(exportNationsLeague(legacy).stages.map(stage =>
    [stage.rules?.promotion, stage.rules?.relegation]), [[0, 2], [4, 0], [4, 0], [6, 0]]);
  const firstPots = {
    A: firstOrder.filter((code, i) => i < 16 ? !movement.relegated.A.includes(code) : movement.promoted.B.includes(code)),
    B: firstOrder.filter((code, i) => i < 16 ? movement.relegated.A.includes(code) : i < 32
      ? !movement.promoted.B.includes(code) && !movement.relegated.B.includes(code) : movement.promoted.C.includes(code)),
    C: firstOrder.filter((code, i) => movement.relegated.B.includes(code) || (i >= 32 && !movement.promoted.C.includes(code)))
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

export function checkPlayoffSave() {
  assert.deepEqual(playoffOpponents(["BEL", "SRB"], ["SUI", "KVX"]), ["KVX", "SUI"]);
  assert.deepEqual(playoffOpponents(["BEL", "SRB", "BIH"], ["SUI", "KVX", "ITA"]), ["KVX", "SUI", "ITA"]);
  // Kosovo cannot face either opponent. Still avoid the other forbidden tie.
  assert.deepEqual(playoffOpponents(["KVX", "UKR"], ["SRB", "RUS"]), ["RUS", "SRB"]);
  assert.deepEqual(playoffOpponents(["ARM"], ["AZE"]), ["AZE"]);
  const game = createGame(seededRandom(42));
  assert.ok(simulateWindows(game, 1).ok);
  const edition = game.world.international.nationsLeague.editions.find(item => item.confederation === "UEFA")!;
  const { GREEN, RED, YELLOW } = ROW_HIGHLIGHT;
  const snapshots = new Set<string>();
  for (let day = 0; day < 6; day++) {
    assert.ok(simulateNextMatchday(game).ok);
    const colors = getNationsLeagueHighlights(edition)!;
    const rankedColors = (division: string) => rankDivisionTeams(edition, division).map(row => colors.get(row.code));
    assert.deepEqual(rankedColors("A"), [
      ...Array(8).fill(GREEN), ...Array(4).fill(undefined), YELLOW, YELLOW, RED, RED
    ]);
    assert.deepEqual(rankedColors("B"), [
      ...Array(4).fill(GREEN), YELLOW, YELLOW, ...Array(6).fill(undefined), ...Array(4).fill(YELLOW)
    ]);
    assert.deepEqual(rankedColors("C"), [...Array(4).fill(GREEN), ...Array(4).fill(YELLOW), ...Array(8).fill(undefined)]);
    assert.deepEqual(rankedColors("D"), Array(6).fill(GREEN));
    snapshots.add([...colors].filter(([, color]) => color === RED).map(([code]) => code).sort().join());
  }
  assert.ok(snapshots.size > 1, "The projected relegation places change during the group stage");
  assert.equal(edition.status, "active");
  const playoffs = edition.playoffs!;
  const draw = { homeGoals: 1, awayGoals: 1 };
  for (const tie of [...playoffs.ties.AB, ...playoffs.ties.BC]) {
    tie.firstLeg.rigged = draw;
    tie.secondLeg.rigged = draw;
  }
  for (const match of playoffs.knockout[0].matches) match.fixture.rigged = draw;
  assert.ok(simulateNextMatchday(game).ok);
  const loaded = gameFromSave(gameToSave(game), seededRandom(42));
  const restored = loaded.world.international.nationsLeague.editions.find(item => item.id === edition.id)!;
  const bracket = restored.playoffs!;
  assert.equal(bracket.knockout.length, 2);
  const squads = getActiveWindow(loaded.world.international.windows)!.callUps;
  assert.ok(simulateNextMatchday(loaded).ok);
  const afterTies = getNationsLeagueHighlights(restored)!;
  assert.ok(simulateRestOfWindow(loaded).ok);
  assert.equal(restored.status, "complete");
  const finalColors = getNationsLeagueHighlights(restored)!;
  assert.deepEqual([...finalColors].filter(([, color]) => color === YELLOW), []);
  for (const code of Object.values(restored.promoted).flat()) assert.equal(finalColors.get(code), GREEN);
  for (const code of Object.values(restored.relegated).flat()) assert.equal(finalColors.get(code), RED);
  for (const tie of [...bracket.ties.AB, ...bracket.ties.BC]) {
    assert.equal(afterTies.get(tie.team1), finalColors.get(tie.team1));
    assert.equal(afterTies.get(tie.team2), finalColors.get(tie.team2));
  }
  for (const tie of [...bracket.ties.AB, ...bracket.ties.BC]) {
    assert.ok(tie.secondLeg.homePenalties?.length);
    assert.ok(tie.winner);
  }
  const champion = bracket.finalRanking![0];
  const appeared = new Set<string>();
  for (const { fixture } of bracket.knockout.flatMap(round => round.matches)) {
    if (fixture.home === champion || fixture.away === champion) {
      const side = fixture.home === champion ? "home" : "away";
      for (const id of fixture.goalInfo!.appearances[side]) appeared.add(id);
    }
  }
  assert.ok(appeared.size >= 11);
  assert.ok(squads[champion].some(id => !appeared.has(id)), "The winning squad includes an unused substitute");
  const awarded = loaded.world.players.flatMap(player => player.progression
    .flatMap(row => row.trophies.filter(name => name === "UEFA Nations League").map(() => player.id)));
  assert.deepEqual(awarded.sort(), [...squads[champion]].sort());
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
