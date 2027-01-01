import { POSITION_ORDER } from "../players/positions";
import { ENTRANT_SELECTORS, STANDING_CRITERIA } from "../save/competitionFile";
import type {
  CompetitionFile, CompetitionFileTeam, CompetitionFixture, EntrantSelector,
  GroupDraw, KnockoutRound, PathDraw, PathSlot, QualificationRules, SeriesTie, StageRules, StageSeeding
} from "../save/competitionFile";
import type { SquadFile, SquadFilePlayer, SquadFileRoster } from "../save/squadFile";
import type { ArenaCompetition, StageDefinition } from "./types";

type Fields = Record<string, unknown>;
type Guard = (value: unknown) => boolean;

function record(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function list<T>(value: unknown, valid: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(valid);
}

const string = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const count = (value: unknown): value is number => number(value) && Number.isSafeInteger(value) && value >= 0;
const positive = (value: unknown): value is number => count(value) && value > 0;
const boolean = (value: unknown): value is boolean => typeof value === "boolean";
const rating = (value: unknown): value is number => number(value) && value >= 0 && value <= 99;
const strings = (value: unknown): value is string[] => list(value, string);
const oneOf = <T>(choices: readonly T[]) => (value: unknown): value is T => choices.some(choice => choice === value);
const position = oneOf(POSITION_ORDER);
const optional = (value: unknown, valid: Guard) => value === undefined || valid(value);
const nullable = (value: unknown, valid: Guard) => value === null || valid(value);
const unique = (items: string[]) => new Set(items).size === items.length;
const sameTeams = (a: string[], b: string[]) => a.length === b.length && unique(b) && b.every(team => a.includes(team));
const selector = oneOf(ENTRANT_SELECTORS);
const criteria = (value: unknown) => list(value, oneOf(STANDING_CRITERIA));
const crossGroupCriteria = (value: unknown) => list(value, oneOf(["groupPlace", ...STANDING_CRITERIA]));
const rankMap = (value: unknown) => record(value) && Object.entries(value).every(([key, rank]) => string(key) && positive(rank));

function fields(value: unknown, guards: Record<string, Guard>): value is Fields {
  return record(value) && Object.entries(guards).every(([key, valid]) => optional(value[key], valid));
}

function player(value: unknown): value is SquadFilePlayer {
  return record(value) && string(value.id) && string(value.name) && position(value.position) &&
    count(value.age) && rating(value.overall) && value.overall > 0 && rating(value.potential) && value.potential > 0 &&
    Array.isArray(value.secondPositions) && value.secondPositions.every(option =>
      record(option) && position(option.position) && rating(option.overall));
}

function squad(value: unknown): value is SquadFileRoster {
  return record(value) && string(value.nationCode) && string(value.nationName) && string(value.formation) &&
    rating(value.overall) && Array.isArray(value.startingXI) && value.startingXI.every(slot => record(slot) &&
      nullable(slot.slot, position) && nullable(slot.player, player)) && list(value.substitutes, player);
}

export function readArenaSquads(value: unknown): SquadFile {
  if (!record(value) || !count(value.seasonYear) || !list(value.squads, squad) || !value.squads.length ||
    (value.olympicSquads !== undefined && !list(value.olympicSquads, squad)) ||
    (value.u20Squads !== undefined && !list(value.u20Squads, squad)) ||
    (value.window !== undefined && value.window !== null && !string(value.window))) {
    throw new Error("Choose a valid squad file exported from Settings.");
  }
  for (const squads of [value.squads, value.u20Squads ?? [], value.olympicSquads ?? []]) {
    if (!unique(squads.map(item => item.nationCode))) throw new Error("The squad file contains duplicate national teams.");
  }
  return { seasonYear: value.seasonYear, window: value.window, squads: value.squads, u20Squads: value.u20Squads, olympicSquads: value.olympicSquads };
}

function fixture(value: unknown): value is CompetitionFixture {
  return record(value) && string(value.home) && string(value.away) && value.home !== value.away && string(value.kind) &&
    optional(value.id, string) && optional(value.window, window => nullable(window, info =>
      record(info) && count(info.windowYear) && string(info.windowId))) &&
    optional(value.neutral, boolean) && optional(value.rankingImportance, importance => nullable(importance, number));
}

function group(value: unknown): value is GroupDraw {
  return record(value) && string(value.name) && strings(value.teams) && value.teams.length > 0 &&
    Array.isArray(value.matchdays) && value.matchdays.every(day => list(day, fixture));
}

function tie(value: unknown): value is SeriesTie {
  return record(value) && string(value.id) && strings(value.teams) && value.teams.length === 2 &&
    list(value.legs, fixture) && value.legs.length === 2;
}

function round(value: unknown): value is KnockoutRound {
  return record(value) && string(value.label) && list(value.fixtures, fixture);
}

function pathSlot(value: unknown): value is PathSlot {
  return record(value) && string(value.id) && strings(value.sources) &&
    [value.home, value.away].every(team => team == null || string(team));
}

function path(value: unknown): value is PathDraw {
  return record(value) && string(value.name) && strings(value.teams) && value.teams.length >= 2 &&
    Array.isArray(value.rounds) && value.rounds.length > 0 && value.rounds.every(slots => list(slots, pathSlot));
}

const qualificationFields = {
  perGroup: count, groupWinners: boolean, runnersUp: count, bestRunnersUp: count, bestThirds: count,
  bestFourthPlaces: count, autoQualified: strings, top: count, nextToIntercontinental: count,
  nextToRound: count, tieWinners: boolean, direct: count, intercontinental: count
} satisfies Record<keyof QualificationRules, Guard>;

const stageRuleFields = {
  groupCount: positive,
  groupCandidates: value => record(value) && Object.entries(value).every(([name, teams]) => string(name) && strings(teams)),
  points: value => record(value) && count(value.win) && count(value.draw) && count(value.loss),
  tieBreakers: criteria,
  advance: value => fields(value, { bestThirds: count, to: string }) && count(value.perGroup),
  qualifies: value => fields(value, qualificationFields),
  uefaLeagues: value => record(value) && strings(value.A) && strings(value.B) && count(value.direct) &&
    value.A.length === 3 && value.B.length === 3 && unique([...value.A, ...value.B]),
  entrantsFrom: value => Array.isArray(value) && value.every(source =>
    string(source) || (record(source) && string(source.stage) && selector(source.take))),
  fixedEntrants: strings,
  from: string,
  take: selector,
  fillRemainingEntrants: value => record(value) && value.ranking === "nationsLeague" &&
    strings(value.exclude) && value.bottomSeeds === true,
  entrants: positive,
  pathCount: positive,
  matchKind: string,
  firstRoundPairings: value => Array.isArray(value) && value.length > 0 &&
    value.every(pair => strings(pair) && pair.length === 2 && pair.every(slot => /^(?:T\d+|[1-9]\d*.+)$/.test(slot))),
  firstRoundSeeding: value => record(value) && value.by === "u20Overall" && Array.isArray(value.pairs) &&
    value.pairs.length > 0 && value.pairs.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(positive)),
  thirdPlaceAssignments: value => record(value) && Object.entries(value).every(([key, assignment]) => string(key) && string(assignment)),
  thirdPlaceTieBreakers: criteria,
  thirdPlaceMatch: boolean,
  winnersToIntercontinental: boolean,
  tieWinnersQualify: boolean,
  winnerQualifies: boolean,
  winnerPerPath: boolean,
  autoQualified: strings,
  runnerUpTo: string,
  winnerAdvancesTo: string,
  bestRunnerUpTo: string,
  promotion: count,
  relegation: count,
  legs: oneOf([1, 2]),
  legsPerPair: oneOf([1, 2]),
  tiebreak: oneOf(["aggregateThenPenalties", "penalties"]),
  byeAdvances: oneOf([true]),
  bracketSeeding: oneOf(["balanced"]),
  teamsPerGroup: positive,
  draw: string,
  neutral: boolean,
  laterPairings: oneOf(["adjacentWinners"]),
  assignmentKey: oneOf(["sortedThirdPlaceGroupLetters"]),
  assignmentIndexBase: oneOf([0]),
  nationsLeagueEditionId: string,
  playoff: value => record(value) && positive(value.perGroupPlace) && boolean(value.includeRemainingRunnerUp) && string(value.to),
  bestRunnersUp: value => record(value) && count(value.count) && string(value.to),
  runnersUpTo: string,
  crossGroupOrder: crossGroupCriteria,
  divisionOrder: crossGroupCriteria,
  confederationSeparation: oneOf(["when possible"]),
  pairings: oneOf(["highestAgainstLowest", "outerByStanding", "adjacentByStanding"])
} satisfies Record<keyof StageRules, Guard>;

function parseRules(value: unknown, label: string): StageRules {
  if (value === undefined) return {};
  if (!record(value)) throw new Error(`${label} has invalid rules.`);
  for (const [key, valid] of Object.entries(stageRuleFields)) {
    if (!optional(value[key], valid)) throw new Error(`${label} has an invalid ${key} rule.`);
  }
  return value as StageRules;
}

function validSeeding(value: unknown): value is StageSeeding {
  return fields(value, {
    ranks: rankMap, standingsRanks: rankMap, nationsLeagueRanks: rankMap, pots: value => list(value, strings),
    bottomSeeds: value => strings(value) && unique(value), source: string,
    potRankRanges: value => Array.isArray(value) && value.every(range =>
      record(range) && positive(range.first) && positive(range.last) && range.first <= range.last)
  } satisfies Record<keyof StageSeeding, Guard>);
}

function normalizeStage(value: unknown, index: number): StageDefinition {
  if (!record(value) || !string(value.id) || !string(value.label) || !positive(value.number) ||
    !boolean(value.drawn) || !strings(value.teams) || (value.seeding !== undefined && !validSeeding(value.seeding))) {
    throw new Error(`Stage ${index + 1} has an invalid definition or seeding.`);
  }
  const { id, label, number, drawn, teams, seeding, format, groups, ties, rounds, paths } = value;
  const base = { id, label, number, drawn, teams, seeding, rules: parseRules(value.rules, label) };
  if ((format === "GROUP" || format === "GROUPHA" || (format === "SWISS" && drawn)) &&
    ties === undefined && rounds === undefined && paths === undefined &&
    (groups === undefined || list(groups, group))) {
    return { ...base, kind: "group", format, groups };
  }
  if (format === "HA" && groups === undefined && rounds === undefined && paths === undefined &&
    (ties === undefined || list(ties, tie))) {
    return { ...base, kind: "series", format, ties };
  }
  if (format === "PO" && groups === undefined && ties === undefined && rounds === undefined && list(paths, path)) {
    return { ...base, kind: "path", format, paths };
  }
  if ((format === "KO" || format === "PO") && groups === undefined && ties === undefined && paths === undefined &&
    (rounds === undefined || list(rounds, round))) {
    return { ...base, kind: "knockout", format, rounds };
  }
  throw new Error(`${label} has an invalid stage format or draw payload.`);
}

function validPathDraw(path: PathDraw): boolean {
  const [first] = path.rounds;
  const ids = path.rounds.flatMap(slots => slots.map(slot => slot.id));
  return unique(ids) && sameTeams(path.teams, first.flatMap(slot => [slot.home, slot.away].filter(string))) &&
    first.every(slot => !slot.sources.length) && path.rounds.at(-1)?.length === 1 &&
    path.rounds.slice(1).every((slots, index) => {
      const sources = slots.flatMap(slot => slot.sources);
      return slots.every(slot => slot.sources.length === 2 && slot.home == null && slot.away == null) &&
        sameTeams(path.rounds[index].map(slot => slot.id), sources);
    });
}

function bracketSize(matches: number) {
  return matches > 0 && Number.isInteger(Math.log2(matches));
}

function validDraw(stage: StageDefinition): boolean {
  switch (stage.kind) {
    case "group": {
      const groups = stage.groups ?? [];
      const fixtures = groups.flatMap(group => group.matchdays.flat());
      return unique(groups.map(group => group.name)) && sameTeams(stage.teams, groups.flatMap(group => group.teams)) &&
        fixtures.length > 0 && groups.every(group => group.matchdays.flat().every(match =>
          group.teams.includes(match.home) && group.teams.includes(match.away)));
    }
    case "series": {
      const ties = stage.ties ?? [];
      return ties.length > 0 && unique(ties.map(tie => tie.id)) && sameTeams(stage.teams, ties.flatMap(tie => tie.teams)) &&
        ties.every(({ teams, legs: [first, second] }) => sameTeams(teams, [first.home, first.away]) &&
          first.home === second.away && first.away === second.home);
    }
    case "path": {
      const paths = stage.paths ?? [];
      return paths.length > 0 && unique(paths.map(path => path.name)) && paths.every(validPathDraw) &&
        sameTeams(stage.teams, paths.flatMap(path => path.teams)) &&
        (stage.seeding?.bottomSeeds ?? []).every(code => stage.teams.includes(code));
    }
    case "knockout": {
      const [first, ...later] = stage.rounds ?? [];
      return !!first && bracketSize(first.fixtures.length) &&
        sameTeams(stage.teams, first.fixtures.flatMap(match => [match.home, match.away])) &&
        later.every(round => round.fixtures.every(match => stage.teams.includes(match.home) && stage.teams.includes(match.away)));
    }
  }
}

function validSelector(stage: StageDefinition, take: EntrantSelector) {
  switch (take) {
    case "tieWinners": return stage.kind === "series";
    case "pathWinner": return stage.kind === "path";
    default: return stage.kind === "group";
  }
}

function validateReplayRules(stage: StageDefinition, previous: Map<string, StageDefinition>) {
  const { rules, label } = stage;
  const source = rules.from ? previous.get(rules.from) : undefined;
  if (rules.from && !source) throw new Error(`${label} depends on missing or later stage ${rules.from}.`);
  for (const entry of rules.entrantsFrom ?? []) {
    const id = typeof entry === "string" ? entry : entry.stage;
    const dependency = previous.get(id);
    if (!dependency) throw new Error(`${label} depends on missing or later stage ${id}.`);
    if (typeof entry !== "string" && !validSelector(dependency, entry.take)) {
      throw new Error(`${label} cannot select ${entry.take} from ${id}.`);
    }
  }
  if (rules.take && (!source || !validSelector(source, rules.take))) {
    throw new Error(`${label} cannot select ${rules.take} from its source stage.`);
  }
  if (rules.take === "uefaPlayoffTeams" && !source?.rules.uefaLeagues) {
    throw new Error(`${label} requires UEFA qualifying league standings.`);
  }
  if (rules.uefaLeagues && (stage.kind !== "group" || !stage.drawn ||
    !sameTeams([...rules.uefaLeagues.A, ...rules.uefaLeagues.B], stage.groups?.map(group => group.name) ?? []))) {
    throw new Error(`${label} has invalid UEFA qualifying leagues.`);
  }
  if (rules.fillRemainingEntrants && (source?.kind !== "group" || !rules.entrants)) {
    throw new Error(`${label} needs a group stage and entrant count to fill its playoff field.`);
  }
  if (rules.firstRoundPairings) {
    const slots = rules.firstRoundPairings.flat();
    if (stage.kind !== "knockout" || source?.kind !== "group" || !bracketSize(rules.firstRoundPairings.length) ||
      !unique(slots) || (slots.some(slot => slot.startsWith("T")) && !rules.thirdPlaceAssignments)) {
      throw new Error(`${label} has invalid knockout group pairings.`);
    }
    if (source.groups?.length) {
      const groupSlots = source.groups.flatMap(group => group.teams.map((_, index) => `${index + 1}${group.name}`));
      if (slots.some(slot => !slot.startsWith("T") && !groupSlots.includes(slot))) {
        throw new Error(`${label} has a knockout pairing for an unknown group place.`);
      }
    }
  }
  if (rules.firstRoundSeeding) {
    const { pairs } = rules.firstRoundSeeding;
    const seeds = pairs.flat();
    if (stage.kind !== "knockout" || !bracketSize(pairs.length) || new Set(seeds).size !== seeds.length ||
      seeds.some(seed => seed > seeds.length)) throw new Error(`${label} has invalid knockout seed pairings.`);
  }
  const dynamicField = rules.entrantsFrom?.length || rules.take || rules.fillRemainingEntrants;
  if (stage.kind === "group" && dynamicField && !rules.groupCount) {
    throw new Error(`${label} needs a group count to draw advancing teams.`);
  }
  if (!stage.drawn && !(stage.kind === "knockout" ? rules.firstRoundPairings || (rules.firstRoundSeeding && dynamicField) :
    dynamicField || (stage.kind === "group" && rules.groupCount && stage.teams.length > rules.groupCount) ||
    (stage.kind === "series" && stage.teams.length > 0 && stage.teams.length % 2 === 0) ||
    (stage.kind === "path" && stage.teams.length >= 2 * (rules.pathCount ?? 1)))) {
    throw new Error(`${label} has no draw or rules to prepare its fixtures.`);
  }
}

function team(value: unknown): value is CompetitionFileTeam {
  return record(value) && string(value.code) && string(value.name) && nullable(value.overall, rating) &&
    optional(value.confederation, code => nullable(code, string));
}

export function readArenaCompetition(value: unknown): ArenaCompetition {
  if (!record(value) || value.format !== "international-soccer-simulator-competition" || value.version !== 1 ||
    (value.scope !== "competition" && value.scope !== "stage") || !string(value.code) || !string(value.editionId) ||
    (value.teamCategory !== "senior" && value.teamCategory !== "u20" && value.teamCategory !== "olympics") || !count(value.tournamentYear) ||
    !count(value.seasonYear) || !strings(value.hosts) || !Array.isArray(value.stages) || !value.stages.length ||
    (value.scope === "stage" && value.stages.length !== 1) || !list(value.teams, team) ||
    (value.ratingsAsOf !== undefined && value.ratingsAsOf !== "export")) {
    throw new Error("Choose a valid competition or stage file exported from a competition page.");
  }
  const stages = value.stages.map(normalizeStage);
  if (!stages[0].drawn) throw new Error("The first stage must be drawn before it can be played.");
  const teams = new Set(value.teams.map(team => team.code));
  if (!unique(stages.map(stage => stage.id)) || teams.size !== value.teams.length) {
    throw new Error("The competition file contains duplicate stages or teams.");
  }
  if (value.scope === "competition") {
    const unknownHost = value.hosts.find(code => !teams.has(code));
    if (unknownHost) throw new Error(`The competition file references unknown host ${unknownHost}.`);
  }
  const previous = new Map<string, StageDefinition>();
  for (const stage of stages) {
    const { label, rules } = stage;
    const referenced = value.scope === "stage" ? stage.teams :
      [...stage.teams, ...(rules.fixedEntrants ?? []), ...(rules.autoQualified ?? []), ...(rules.qualifies?.autoQualified ?? [])];
    const unknown = referenced.find(code => !teams.has(code));
    if (unknown) throw new Error(`${label} references unknown team ${unknown}.`);
    if (!unique(stage.teams) || (stage.drawn && !validDraw(stage))) {
      throw new Error(`${label} has an incomplete or inconsistent ${stage.kind} draw.`);
    }
    if (value.scope === "competition") validateReplayRules(stage, previous);
    previous.set(stage.id, stage);
  }
  const file = value as Omit<CompetitionFile, "stages">;
  return { ...file, stages };
}
