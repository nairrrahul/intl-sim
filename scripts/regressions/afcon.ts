import assert from "node:assert/strict";
import { readArenaCompetition } from "../../src/engine/arena/imports";
import { createArena, playArenaCompetition } from "../../src/engine/arena/simulate";
import { simulateWindows } from "../../src/engine/game";
import {
  createAfconQualifierEdition, createAfconState, getAfconQualifierStandings
} from "../../src/engine/international/competitions/afcon";
import { createFixedCompetitionHosts } from "../../src/engine/international/competitions/fixedHosts";
import { competitionExportPayload, exportTwoRoundQualifiers } from "../../src/engine/save/competitionExport";
import { gameFromSave, gameToSave } from "../../src/engine/save/saveFile";
import { exportSeniorSquads } from "../../src/engine/save/squadExport";
import { seededRandom } from "../../src/engine/shared/random";
import { useGameStore } from "../../src/store/gameStore";
import { afconQualifyingHighlights } from "../../src/ui/afconQualifyingHighlights";
import { ROW_HIGHLIGHT } from "../../src/ui/styles";
import { BASELINE_SEED } from "./season-snapshot";

function checkGroups(groups: { name: string; teams: string[] }[], winners: (string | null)[]) {
  const [djibouti, chad, somalia, seychelles, eritrea, saoTome] = winners;
  assert.deepEqual(groups.map(group => [group.name, ...group.teams].join(" ")), [
    `A MAR GAB NIG ${seychelles}`, `B ANG EGY MWI ${djibouti}`, `C CIV GAM GHA ${somalia}`,
    `D KEN RSA GUI ${eritrea}`, "E COD EQG ZIM SLE", "F BFA BEN MTN CTA",
    "G CMR COM CGO NAM", "H UGA TUN LBY BOT", `I ALG ZAM TOG ${chad}`,
    `J SEN MOZ SUD ${saoTome}`, "K MLI CPV RWA LBR", "L TAN NGA GNB MAD"
  ]);
}

export function checkAfconQualifying() {
  for (const [format, groups] of [[false, true], [true, false], [false, false]]) {
    const edition = createAfconQualifierEdition(createAfconState(), 2026, "1", "IW2", {}, createFixedCompetitionHosts(), format, groups);
    assert.equal(edition.groupCandidates, undefined);
    assert.equal(edition.preliminaryTies.length, format ? 6 : 3);
  }
  const later = createAfconQualifierEdition(createAfconState(), 2028, "2", "IW2", {}, createFixedCompetitionHosts(), true, true);
  assert.equal(later.groupCandidates, undefined);

  const rows = ["A", "B", "C", "D"].map(code => ({ code }));
  const green = ROW_HIGHLIGHT.GREEN;
  for (const host of ["A", "B", "X"]) {
    assert.deepEqual(afconQualifyingHighlights(rows, [host]), { 1: green, 2: green });
  }
  assert.deepEqual(afconQualifyingHighlights(rows, ["C"]), { 1: green, 3: green });
  assert.deepEqual(afconQualifyingHighlights(rows, ["D"]), { 1: green, 4: green });

  const store = useGameStore.getState();
  store.startGame(true, true);
  assert.ok(store.playWindow().ok);
  const started = useGameStore.getState().game!;
  assert.equal(started.world.international.afcon.qualifyingEditions[0].hostsInGroups, true);
  assert.equal(store.setRealLifeGroups(false).changed, true);
  assert.equal(store.setRealAfconQualifying(false).changed, true);
  assert.equal(store.setRealAfconQualifying(false).changed, false);
  const game = gameFromSave(gameToSave(started), seededRandom(BASELINE_SEED));
  const { international, realAfconQualifying } = game.world;
  assert.equal(realAfconQualifying, false);
  const { qualifyingEditions, editions } = international.afcon;
  const [first] = qualifyingEditions;
  assert.equal(first.tournamentYear, 2027);
  assert.equal(first.hostsInGroups, true);
  assert.equal(first.preliminaryTies.length, 6);
  assert.deepEqual(first.preliminaryTies.map(({ firstLeg, secondLeg }) =>
    [firstLeg.home, firstLeg.away, secondLeg.home, secondLeg.away].join(" ")), [
    "DJI SSD SSD DJI", "CHA BDI BDI CHA", "SOM MRI MRI SOM",
    "SEY LES LES SEY", "ERI SWZ SWZ ERI", "STP ETH ETH STP"
  ]);
  assert.ok(first.hosts.every(host => first.mainByes.includes(host) && !first.preliminaryTeams.includes(host)));

  // The Arena must fill the same slots using its own preliminary winners.
  const exported = exportTwoRoundQualifiers("AFCONQ", first, {});
  const file = competitionExportPayload(exported, international);
  const arena = createArena(readArenaCompetition(JSON.parse(JSON.stringify(file))), exportSeniorSquads(game.world));
  playArenaCompetition(arena);
  assert.equal(arena.progress.kind, "completed");
  const main = arena.stages[1];
  checkGroups(main.groups, arena.stages[0].winners);
  assert.equal(new Set(main.qualified).size, 24);
  assert.equal(main.qualified.length, 24);
  assert.ok(first.hosts.every(host => main.qualified.includes(host) && main.groups.some(group => group.teams[0] === host)));

  assert.ok(simulateWindows(game, 4).ok);
  assert.ok(first.completed && first.mainGroups);
  checkGroups(first.mainGroups, first.preliminaryTies.map(tie => tie.winner));
  assert.equal(first.mainGroups.length, 12);
  assert.equal(new Set(first.mainGroups.flatMap(group => group.teams)).size, 48);
  assert.ok(first.hosts.every(host => first.mainGroups!.some(group => group.teams[0] === host)));
  const finals = editions[0].teams;
  assert.equal(finals.length, 24);
  assert.equal(new Set(finals).size, 24);
  for (const group of first.mainGroups) {
    const table = getAfconQualifierStandings(first, group);
    assert.equal(table.length, 4);
    assert.ok(table.every(row => row.played === 6));
    const host = group.teams.find(code => first.hosts.includes(code));
    const expected = host ? [host, table.find(row => row.code !== host)!.code] : table.slice(0, 2).map(row => row.code);
    assert.deepEqual(new Set(group.teams.filter(code => finals.includes(code))), new Set(expected));
  }

  assert.ok(simulateWindows(game, 8).ok);
  const second = qualifyingEditions[1];
  assert.equal(second.tournamentYear, 2029);
  assert.equal(second.hostsInGroups, false);
  assert.ok(second.hosts.every(host => !second.mainByes.includes(host) && !second.preliminaryTeams.includes(host)));
}
