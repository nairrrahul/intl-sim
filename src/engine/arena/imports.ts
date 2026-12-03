import type { competitionExportPayload, CompetitionExportStage } from "../save/competitionExport";
import type { exportSeniorSquads } from "../save/squadExport";
import { POSITION_ORDER } from "../players/positions";

export type ArenaCompetition = ReturnType<typeof competitionExportPayload>;
export type ArenaSquad = ReturnType<typeof exportSeniorSquads>["squads"][number];
export type ArenaSquads = Omit<ReturnType<typeof exportSeniorSquads>, "u20Squads"> & { u20Squads?: ArenaSquad[] };
export type ArenaFixture = NonNullable<CompetitionExportStage["groups"]>[number]["matchdays"][number][number];

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function list<T>(value: unknown, valid: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(valid);
}

const string = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const rating = (value: unknown): value is number => number(value) && value > 0 && value <= 99;
const strings = (value: unknown): value is string[] => list(value, string);

function player(value: unknown): value is NonNullable<ArenaSquad["startingXI"][number]["player"]> {
  return record(value) && string(value.id) && string(value.name) && string(value.position) &&
    POSITION_ORDER.some(position => position === value.position) && number(value.age) && rating(value.overall) && rating(value.potential) &&
    Array.isArray(value.secondPositions);
}

function squad(value: unknown): value is ArenaSquad {
  return record(value) && string(value.nationCode) && string(value.nationName) && string(value.formation) &&
    number(value.overall) && value.overall >= 0 && value.overall <= 99 &&
    Array.isArray(value.startingXI) && value.startingXI.every(slot => record(slot) &&
      (slot.slot === null || string(slot.slot)) && (slot.player === null || player(slot.player))) &&
    list(value.substitutes, player);
}

export function readArenaSquads(value: unknown): ArenaSquads {
  if (!record(value) || !number(value.seasonYear) || !list(value.squads, squad) || !value.squads.length ||
    (value.u20Squads !== undefined && !list(value.u20Squads, squad))) {
    throw new Error("Choose a valid squad file exported from Settings.");
  }
  for (const squads of [value.squads, value.u20Squads ?? []]) {
    if (new Set(squads.map(item => item.nationCode)).size !== squads.length) {
      throw new Error("The squad file contains duplicate national teams.");
    }
  }
  return value as ArenaSquads;
}

function fixture(value: unknown): value is ArenaFixture {
  return record(value) && string(value.home) && string(value.away) && value.home !== value.away && string(value.kind);
}

function validStage(value: unknown): value is ArenaCompetition["stages"][number] {
  if (!record(value) || !string(value.id) || !string(value.label) || !number(value.number) ||
    typeof value.drawn !== "boolean" || !strings(value.teams) || !["GROUP", "GROUPHA", "HA", "KO", "PO"].includes(String(value.format)) ||
    (value.rules !== undefined && !record(value.rules)) || (value.seeding !== undefined && !record(value.seeding))) return false;
  if (value.groups !== undefined && (!Array.isArray(value.groups) || !value.groups.every(group =>
    record(group) && string(group.name) && strings(group.teams) && Array.isArray(group.matchdays) &&
    group.matchdays.every(day => list(day, fixture))))) return false;
  if (value.ties !== undefined && (!Array.isArray(value.ties) || !value.ties.every(tie =>
    record(tie) && string(tie.id) && strings(tie.teams) && tie.teams.length === 2 &&
    list(tie.legs, fixture) && tie.legs.length === 2))) return false;
  if (value.rounds !== undefined && (!Array.isArray(value.rounds) || !value.rounds.every(round =>
    record(round) && string(round.label) && list(round.fixtures, fixture)))) return false;
  if (value.paths !== undefined && (!Array.isArray(value.paths) || !value.paths.every(path =>
    record(path) && string(path.name) && strings(path.teams) && Array.isArray(path.rounds) && path.rounds.length > 0 &&
    path.rounds.every(round => Array.isArray(round) && round.every(match =>
      record(match) && string(match.id) && strings(match.sources) &&
      [match.home, match.away].every(team => team == null || string(team))))))) return false;
  return !value.drawn || (value.teams.length > 0 && [value.groups, value.ties, value.rounds, value.paths]
    .some(entries => Array.isArray(entries) && entries.length > 0));
}

export function readArenaCompetition(value: unknown): ArenaCompetition {
  if (!record(value) || value.format !== "international-soccer-simulator-competition" || value.version !== 1 ||
    (value.scope !== "competition" && value.scope !== "stage") || !string(value.code) || !string(value.editionId) ||
    (value.teamCategory !== "senior" && value.teamCategory !== "u20") || !number(value.tournamentYear) ||
    !number(value.seasonYear) || !strings(value.hosts) || !list(value.stages, validStage) || !value.stages[0]?.drawn ||
    (value.scope === "stage" && value.stages.length !== 1) || !Array.isArray(value.teams) || !value.teams.every(team =>
      record(team) && string(team.code) && string(team.name) && (team.overall === null || number(team.overall)))) {
    throw new Error("Choose a valid competition or stage file exported from a competition page.");
  }
  if (new Set(value.stages.map(stage => stage.id)).size !== value.stages.length ||
    new Set(value.teams.map(team => team.code)).size !== value.teams.length) {
    throw new Error("The competition file contains duplicate stages or teams.");
  }
  return value as ArenaCompetition;
}
