import { actionFailed, type ActionResult } from "../actionResult";
import type { World } from "../world/world";
import type { InternationalMatch, InternationalState } from "./types";
import { COMPETITIONS, type CompetitionKey, type CupEditionLike } from "./tournamentRules";
import { createTeamStrength, predictRanking } from "./editionInsights";
import type { WorldCupEdition } from "./competitions/worldcup/types";

interface Group {
  name: string;
  teams: string[];
  matches?: InternationalMatch[][];
}

interface Draw {
  id: string;
  year: number;
  groups: Group[];
  pots?: string[][];
  // Nations League fixtures live on the edition instead of each group.
  matches?: InternationalMatch[];
  finals?: { key: CompetitionKey; edition: CupEditionLike };
}

export interface DrawStage {
  key: string;
  name: string;
  latest: (state: InternationalState) => Draw | undefined;
}

function finals(key: CompetitionKey): DrawStage {
  const rules = COMPETITIONS[key];
  return {
    key, name: rules.name + " · Finals",
    latest(state) {
      const edition = rules.editions(state).at(-1);
      return edition && { id: edition.id, year: edition.year + 1, groups: edition.groups,
        pots: edition.pots, finals: { key, edition } };
    }
  };
}

function regional(key: "afcCup" | "afcon"): DrawStage {
  return {
    key: key + "Qualifying", name: COMPETITIONS[key].name + " · Main qualifying round",
    latest(state) {
      const edition = state[key].qualifyingEditions.at(-1);
      if (!edition?.mainGroups) return;
      return { id: edition.id, year: edition.tournamentYear, groups: edition.mainGroups };
    }
  };
}

function worldQualifier(region: keyof WorldCupEdition["regions"],
  phase: string, label: string, league?: "A" | "B"): DrawStage {
  return {
    key: league ? phase + "-" + league : phase, name: `World Cup · ${region} · ${label}`,
    latest(state) {
      const edition = state.worldCup.editions.at(-1);
      const round = edition?.regions[region].phases[phase];
      if (!edition || !round?.groups.length) return;
      const division = league && round.uefaLeagues?.[league];
      const groups = division ? round.groups.filter(g => division.groups.includes(g.name)) : round.groups;
      return { id: edition.id, year: edition.year + 1, groups, pots: division?.pots };
    }
  };
}

function youth(region: string): DrawStage {
  return {
    key: "u20-" + region, name: "U20 World Cup qualifying · " + region,
    latest(state) {
      const edition = state.u20Qualifying.editions.at(-1);
      const groups = edition?.confederations[region]?.groups;
      if (edition && groups?.length) return { id: edition.id, year: edition.year + 1, groups };
    }
  };
}

function nationsLeague(region: string, division: string): DrawStage {
  return {
    key: `nl-${region}-${division}`, name: `${region} Nations League · League ${division}`,
    latest(state) {
      const edition = state.nationsLeague.editions.findLast(e => e.confederation === region);
      const groups = edition?.divisions[division];
      if (!edition || !groups) return;
      return { id: edition.id, year: edition.year, groups, pots: edition.drawPots?.[division],
        matches: edition.matches.filter(m => m.nationsLeagueInfo?.leagueDivision === division) };
    }
  };
}

// The same stage definitions drive the page actions, the queue and the editor.
// Independent leagues and confederations each get their own decision.
export const DRAW_STAGES: DrawStage[] = [
  ...(Object.keys(COMPETITIONS) as CompetitionKey[]).map(finals),
  regional("afcon"), regional("afcCup"),
  { key: "ofcCupQualifying", name: "OFC Cup qualifying", latest(state) {
    const edition = state.ofcCup.qualifyingEditions.at(-1);
    return edition && { id: edition.id, year: edition.tournamentYear, groups: edition.groups, pots: edition.pots };
  } },
  { key: "euroQualifying", name: "EURO qualifying", latest(state) {
    const edition = state.euroQualifiers.editions.at(-1);
    return edition && { id: edition.id, year: edition.tournamentYear + 1, groups: edition.groups };
  } },
  worldQualifier("UEFA", "UEFAWCQM", "League A", "A"),
  worldQualifier("UEFA", "UEFAWCQM", "League B", "B"),
  worldQualifier("CAF", "CAFWCQ", "Main round"),
  worldQualifier("AFC", "AFCWCQ2", "Round 2"),
  worldQualifier("AFC", "AFCWCQ3", "Round 3"),
  worldQualifier("AFC", "AFCWCQ4", "Round 4 groups"),
  worldQualifier("CONCACAF", "CCWCQ2", "Round 2"),
  worldQualifier("CONCACAF", "CCWCQ3", "Round 3"),
  worldQualifier("OFC", "OFCWCQ2", "Round 2"),
  ...["UEFA", "CONCACAF", "AFC", "CAF"].map(youth),
  ...["UEFA", "CONCACAF"].flatMap(region => ["A", "B", "C"].map(division => nationsLeague(region, division)))
];

const stages = new Map(DRAW_STAGES.map(stage => [stage.key, stage]));

/** A request skips the edition already drawn when the user clicked Rig Draw.
 * Only IDs go into the save, never a copy of a fixture or an editor draft. */
export interface DrawRequest {
  stage: string;
  after: string | null;
}

export function requestGroupDraw(world: World, key: string, enabled: boolean): ActionResult {
  if (!world.godMode) return actionFailed("God Mode is not enabled.");
  const stage = stages.get(key);
  if (!stage) return actionFailed("This stage has no group draw.");
  const exists = world.groupDrawRequests.some(r => r.stage === key);
  if (enabled === exists) return { ok: true, changed: false };
  if (enabled) {
    world.groupDrawRequests.push({ stage: key, after: stage.latest(world.international)?.id ?? null });
  } else {
    world.groupDrawRequests = world.groupDrawRequests.filter(r => r.stage !== key);
  }
  return { ok: true, changed: true };
}

export function pendingGroupDraws(world: World) {
  if (!world.godMode) return [];
  return world.groupDrawRequests.flatMap(request => {
    const stage = stages.get(request.stage);
    const draw = stage?.latest(world.international);
    return stage && draw && draw.id !== request.after ? [{ stage, draw }] : [];
  });
}

/** Ordinary qualifiers store their pots implicitly in each group's seed order.
 * Swiss leagues can allocate several teams from one pot to a group. */
export function drawLayout(draw: Draw) {
  const largest = Math.max(...draw.groups.map(g => g.teams.length));
  const pots = draw.pots ?? Array.from({ length: largest }, (_, i) =>
    draw.groups.flatMap(g => g.teams[i] ? [g.teams[i]] : []).sort());
  const indices = new Map(pots.flatMap((teams, i) => teams.map(code => [code, i] as const)));
  const slots = draw.groups.map(group => group.teams.map(code => indices.get(code)!));
  return { pots, slots };
}

export function resolveGroupDraw(world: World, key: string, id: string, allocation: string[][] | null): ActionResult {
  if (!world.godMode) return actionFailed("God Mode is not enabled.");
  const pending = pendingGroupDraws(world).find(item => item.stage.key === key && item.draw.id === id);
  if (!pending) return actionFailed("This draw is no longer pending.");
  const { draw } = pending;
  if (allocation) {
    const { groups } = draw;
    const fixtures = draw.matches ?? groups.flatMap(group => group.matches!.flat());
    if (fixtures.some(match => match.goalInfo)) return actionFailed("This stage has already started.");
    // Review allows swaps across pots. Only the field and the scheduled
    // group sizes are fixed, including short groups and Swiss byes.
    const teams = new Set(groups.flatMap(group => group.teams));
    if (allocation.length !== groups.length || groups.some((group, i) => allocation[i]?.length !== group.teams.length) ||
        allocation.flat().some(code => !teams.delete(code)) || teams.size) {
      return actionFailed("Fill every group with each entrant exactly once.");
    }
    // Relabel each scheduled slot in place. The window and competition share
    // fixture objects, so this preserves matchdays, byes and home/away order.
    const replacements = new Map<string, string>();
    groups.forEach((group, i) => group.teams.forEach((code, j) => replacements.set(code, allocation[i][j])));
    for (const match of fixtures) {
      match.home = replacements.get(match.home)!;
      match.away = replacements.get(match.away)!;
    }
    groups.forEach((group, i) => { group.teams = [...allocation[i]]; });
    if (draw.finals) {
      const { edition, key } = draw.finals;
      edition.predictedRanking = predictRanking(key, edition, createTeamStrength(world.international, COMPETITIONS[key].team, edition));
    }
  }
  return requestGroupDraw(world, key, false);
}
