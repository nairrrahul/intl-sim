import assert from "node:assert/strict";
import { simulateRestOfWindow, simulateWindows, type Game } from "../../src/engine/game";
import { getConfederation } from "../../src/engine/nations/nations";
import { getYouthNationCode } from "../../src/engine/players/nationality";
import { getPlayersById } from "../../src/engine/players/lookup";
import { isOlympicsWindow, selectOlympicTeams } from "../../src/engine/international/competitions/olympics";
import { getMatchdayCallUp } from "../../src/engine/international/squads";
import { competitionExportPayload, exportFinals } from "../../src/engine/save/competitionExport";
import { exportSeniorSquads } from "../../src/engine/save/squadExport";
import { createArena } from "../../src/engine/arena/simulate";
import { readArenaCompetition, readArenaSquads } from "../../src/engine/arena/imports";

const quotas = { UEFA: 4, CAF: 3, CONCACAF: 3, OFC: 1, CONMEBOL: 2, AFC: 3 };

export function checkOlympics(game: Game) {
  const state = game.world.international;
  const [first] = state.olympics.editions;
  assert.deepEqual(state.olympics.editions.map(edition => [edition.year, edition.windowId]), [[2027, "IW6"]]);
  assert.deepEqual(first.hosts, ["USA"]);
  const pools: Record<string, string[]> = {
    UEFA: ["ESP", "FRA", "GER", "NOR", "POR", "GRE", "CZE", "ITA"],
    CAF: ["MAR", "EGY", "MLI", "COD", "GHA", "NGA"],
    CONCACAF: ["USA", "MEX", "CAN"], OFC: ["NZL"], CONMEBOL: ["ARG", "BRA", "COL"],
    AFC: ["JPN", "KOR", "AUS", "UZB", "IRQ"]
  };
  for (const [region, count] of Object.entries(quotas)) {
    assert.equal(first.teams.filter(code => pools[region].includes(code)).length, count);
  }
  assert.ok(isOlympicsWindow(2035, "IW6"));
  assert.ok(!isOlympicsWindow(2035, "IW5"));
  assert.ok(!isOlympicsWindow(2023, "IW6"));

  // Continue from the end of the standard cycle into June 2032.
  assert.equal(game.world.year, 2031);
  assert.ok(simulateWindows(game, 5).ok);
  const edition = state.olympics.editions.at(-1)!;
  assert.equal(edition.year, 2031);
  assert.deepEqual(edition.hosts, ["AUS"]);
  const u20 = state.u20WorldCup.editions.at(-1)!;
  assert.equal(u20.year, 2030);
  const ranking = u20.actualRanking!.flatMap(tier => tier.teams);
  for (const host of ["AUS", "NZL", ranking[0]]) {
    const teams = host === "AUS" ? edition.teams : selectOlympicTeams(state, 2031, host);
    assert.equal(new Set(teams).size, 16);
    for (const [region, count] of Object.entries(quotas)) {
      const inRegion = (code: string) => getConfederation(code) === region;
      const nonHosts = ranking.filter(code => inRegion(code) && code !== host);
      assert.deepEqual(teams.filter(inRegion), [host].filter(inRegion).concat(nonHosts).slice(0, count));
    }
  }
  const sorted = edition.teams.filter(code => code !== "AUS").sort((a, b) =>
    edition.squads[b].overall - edition.squads[a].overall || a.localeCompare(b));
  assert.deepEqual(edition.pots.flat(), ["AUS", ...sorted]);
  assert.equal(edition.groups.length, 4);
  for (const group of edition.groups) {
    assert.equal(group.teams.length, 4);
    assert.ok(group.teams.every((code, index) => edition.pots[index].includes(code)));
  }

  const senior = new Set(Object.values(state.windows.at(-1)!.callUps).flat());
  const players = getPlayersById(game.world.players);
  const caps = new Map<string, [number, number]>();
  for (const code of edition.teams) {
    const squad = edition.squads[code];
    const roster = getMatchdayCallUp(squad);
    assert.equal(squad.startingXI.filter(Boolean).length, 11);
    assert.equal(new Set(roster).size, roster.length);
    const overage = game.world.players.filter(player => !player.isRetired && getYouthNationCode(player) === code &&
      !senior.has(player.id) && player.age >= 23).sort((a, b) => b.overall - a.overall).slice(0, 3);
    for (const id of roster) {
      const player = players.get(id)!;
      assert.equal(getYouthNationCode(player), code);
      assert.ok(!senior.has(id) && !player.isRetired);
      assert.ok(player.age < 23 || overage.includes(player));
      caps.set(id, [player.caps, player.u20Caps]);
    }
  }
  const arena = createArena(readArenaCompetition(competitionExportPayload(exportFinals("olympics", edition), state)),
    readArenaSquads(exportSeniorSquads(game.world)));
  assert.equal(arena.teams.get("AUS")?.squad?.overall, edition.squads.AUS.overall);

  assert.ok(simulateRestOfWindow(game).ok);
  assert.ok(edition.completed && edition.winner && edition.thirdPlace && edition.statLeaders?.goals.length);
  const fixtures = edition.groups.flatMap(group => group.matches.flat())
    .concat(edition.knockout!.flatMap(round => round.matches.map(match => match.fixture)));
  assert.equal(fixtures.length, 32);
  for (const match of fixtures) {
    assert.equal(match.matchChangeInfo, null);
    assert.equal(match.goalInfo!.homeChange, 0);
    assert.equal(match.goalInfo!.awayChange, 0);
    for (const side of ["home", "away"] as const) {
      const ids = getMatchdayCallUp(edition.squads[match[side]]);
      const appeared = match.goalInfo!.appearances[side];
      assert.ok(appeared.length >= 11 && appeared.every(id => ids.includes(id)));
    }
  }
  for (const [id, before] of caps) {
    const player = players.get(id)!;
    assert.deepEqual([player.caps, player.u20Caps], before);
  }
  const winners = new Set(getMatchdayCallUp(edition.squads[edition.winner]));
  const awarded = game.world.players.filter(player =>
    player.progression.find(row => row.year === edition.year)?.trophies.includes("Olympics"));
  assert.deepEqual(new Set(awarded.map(player => player.id)), winners);
}
