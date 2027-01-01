import { WINDOW_DEFS } from "../international/calendar/windows";
import { validateCompetitionInformation } from "../international/competitionStages";
import { isWorldCupPhaseName } from "../international/competitions/worldcup/phases";
import type { WorldCupPhase } from "../international/competitions/worldcup/types";
import { COMPETITIONS } from "../international/editionInsights";
import { DRAW_STAGES } from "../international/groupRigging";
import type { InternationalMatch, ScheduledRound, WindowRecord } from "../international/types";
import type { World } from "../world/world";
import { isValidNationKits } from "../nations/jerseys";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireSaveData(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error(`The save file has missing or invalid ${field}.`);
}

function isRecordList(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(isRecord);
}

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isRoundNumber = (value: unknown): boolean => typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const isFinalsStage = (value: unknown): boolean => value === "group" || value === "knockout";

function hasRoundMetadata(round: ScheduledRound): boolean {
  switch (round.kind) {
    case "friendly":
    case "nationsLeague":
      return true;
    case "goldCupPlayoff":
      return isId(round.playoffId) && (round.leg === 1 || round.leg === 2);
    case "afconQualifier":
      return isId(round.afconQualifierId) && (round.afconStage === "preliminary" || round.afconStage === "main");
    case "afcCupQualifier":
      return isId(round.afcCupQualifierId) && (round.afcCupStage === "preliminary" || round.afcCupStage === "main");
    case "ofcCupQualifier":
      return isId(round.ofcCupQualifierId) && round.ofcCupStage === "qualifying" && isRoundNumber(round.ofcCupRound);
    case "euroQualifier":
      return isId(round.euroQualifierId) && (round.euroStage === "qualifying" || round.euroStage === "playoff") &&
        isRoundNumber(round.euroRound) && Number.isSafeInteger(round.euroTournamentYear);
    case "u20Qualifier":
      return round.stage === "empty" ? round.confederation === "" && round.matches.length === 0 :
        isId(round.editionId) && isId(round.confederation) &&
        (round.stage === "group" || round.stage === "tie" || round.stage === "playoff");
    case "worldCupQualifier":
      return isId(round.worldCupEditionId) && isWorldCupPhaseName(round.worldCupPhase) && isRoundNumber(round.worldCupRound);
    case "worldCup":
      return isId(round.worldCupEditionId) && (round.worldCupStage === "knockout" ||
        (round.worldCupStage === "group" && isRoundNumber(round.worldCupRound)));
    case "goldCup":
    case "copaAmerica":
    case "confedCup":
    case "olympics":
    case "u20WorldCup":
    case "afcon":
    case "afcCup":
    case "ofcCup":
    case "euro":
      return isId(round.editionId) && isFinalsStage(round.stage);
    default:
      return false;
  }
}

function hasWorldCupDraw(phase: WorldCupPhase): boolean {
  if (!isRecord(phase) || !Array.isArray(phase.groups) || !Array.isArray(phase.ties) || !Array.isArray(phase.paths)) return false;
  return (phase.format === "groups" && phase.ties.length === 0 && phase.paths.length === 0) ||
    (phase.format === "ties" && phase.groups.length === 0 && phase.paths.length === 0) ||
    (phase.format === "paths" && phase.groups.length === 0 && phase.ties.length === 0) ||
    (phase.format === "bye" && phase.completed === true && phase.groups.length === 0 && phase.ties.length === 0 &&
      phase.paths.length === 0);
}

/** Checks the containers migrations read. Fields supplied by a migration may still be absent. */
export function readWorldForMigration(root: unknown): World {
  requireSaveData(isRecord(root) && isRecord(root.world), "world data");
  const { world } = root;
  requireSaveData(Number.isSafeInteger(world.year) && Number.isSafeInteger(world.nextPlayerSeq) &&
    typeof world.godMode === "boolean", "world settings");
  requireSaveData(isRecordList(world.players) && world.players.every(player => isRecordList(player.progression)),
    "players or player progression");
  requireSaveData(world.associationChanges == null || isRecordList(world.associationChanges), "association history");
  requireSaveData(isRecord(world.international), "international data");

  const state = world.international;
  requireSaveData(isRecord(state.nations) && Object.values(state.nations).every(isRecord), "nations");
  requireSaveData(isRecordList(state.windows) && Array.isArray(state.rankingHistory), "window or ranking history");
  requireSaveData(isRecord(state.nationsLeague) && isRecord(state.nationsLeague.divisions) && isRecord(state.nationsLeague.pots),
    "Nations League divisions or pots");
  for (const key of ["nationsLeague", "goldCup", "copaAmerica", "afcon", "afcCup", "ofcCup", "euroQualifiers", "euro", "worldCup"]) {
    const competition = state[key];
    requireSaveData(isRecord(competition) && isRecordList(competition.editions), `${key} editions`);
  }
  for (const key of ["confedCup", "olympics", "u20WorldCup", "u20Qualifying"]) {
    const competition = state[key];
    requireSaveData(competition == null || (isRecord(competition) && isRecordList(competition.editions)), `${key} editions`);
  }
  for (const key of ["afcon", "afcCup", "ofcCup"]) {
    const competition = state[key];
    requireSaveData(isRecord(competition) && isRecordList(competition.qualifyingEditions), `${key} qualifying editions`);
  }
  requireSaveData(isRecord(state.goldCup) && isRecordList(state.goldCup.playoffEditions), "Gold Cup playoff editions");

  // Domain checks run after migrations have filled the older representations.
  return world as unknown as World;
}

function validateOpenWindow(world: World, open: WindowRecord): void {
  requireSaveData(isRecord(open.callUps) && Object.values(open.callUps).every(
    ids => Array.isArray(ids) && ids.every(id => typeof id === "string")), "open-window call-ups");
  const { matchdaysPlayed } = open;
  requireSaveData(Number.isSafeInteger(matchdaysPlayed) && matchdaysPlayed >= 0, "open-window matchday cursor");

  const upcomingDays = new Set<number>();
  const upcomingFixtures = new Set<InternationalMatch>();
  let lastDay = 0;
  for (const round of open.rounds) {
    requireSaveData(isRecord(round) && typeof round.lane === "string" && Number.isSafeInteger(round.matchday) &&
      round.matchday >= 1 && Array.isArray(round.matches), "open-window rounds");
    lastDay = Math.max(lastDay, round.matchday);
    if (round.matchday <= matchdaysPlayed) continue;
    requireSaveData(hasRoundMetadata(round), "progression metadata in an upcoming round");
    upcomingDays.add(round.matchday);
    for (const match of round.matches) {
      requireSaveData(isRecord(match) && typeof match.home === "string" && typeof match.away === "string" &&
        Object.hasOwn(world.international.nations, match.home) && Object.hasOwn(world.international.nations, match.away) &&
        typeof match.kind === "string" && match.goalInfo === null && !upcomingFixtures.has(match),
      "upcoming fixtures in the open window");
      if (match.competitionInformation != null) {
        requireSaveData(isRecord(match.competitionInformation) &&
          validateCompetitionInformation(match.competitionInformation).length === 0, "competition stages in upcoming fixtures");
      }
      upcomingFixtures.add(match);
    }
  }
  requireSaveData(upcomingDays.size === lastDay - matchdaysPlayed && (lastDay === 0 || upcomingDays.size > 0),
    "open-window matchday schedule");
}

/** Checks the normalized data needed to install a game and advance its open window. */
export function validateResumableWorld(world: World): void {
  const state = world.international;
  const requests = world.groupDrawRequests;
  requireSaveData(Array.isArray(requests) && (world.godMode || !requests.length) &&
    requests.every(r => isRecord(r) && DRAW_STAGES.some(stage => stage.key === r.stage) &&
      (r.after === null || typeof r.after === "string")) &&
    new Set(requests.map(r => r.stage)).size === requests.length, "group draw requests");
  requireSaveData(typeof world.realAfconQualifying === "boolean" &&
    state.afcon.qualifyingEditions.every(edition => typeof edition.hostsInGroups === "boolean"), "AFCON qualifying format");
  requireSaveData(typeof world.noRankingPointsOnKnockoutLoss === "boolean", "knockout ranking points setting");
  requireSaveData(isRecord(world.nationKitOverrides) &&
    Object.values(world.nationKitOverrides).every(isValidNationKits), "national team kits");
  const options = world.matchModalOptions;
  requireSaveData(isRecord(options) && typeof options.viewYellowCards === "boolean" &&
    typeof options.viewAllSubstitutions === "boolean" &&
    typeof options.generateMatchMomentumGraph === "boolean", "match modal options");
  const extraRegens = world.extraRegens;
  requireSaveData(isRecord(extraRegens) && typeof extraRegens.enabled === "boolean" && Array.isArray(extraRegens.nationCodes) &&
    extraRegens.nationCodes.every(code => typeof code === "string" && Object.hasOwn(state.nations, code)) &&
    new Set(extraRegens.nationCodes).size === extraRegens.nationCodes.length, "extra regen settings");
  const open = state.windows.filter(window => window.status === "scheduled");
  requireSaveData(open.length === 1 && open[0] === state.windows.at(-1) && open[0].year === world.year &&
    WINDOW_DEFS.some(def => def.id === open[0].windowId), "open international window");
  for (const window of state.windows) {
    requireSaveData((window.status === "played" || window.status === "scheduled") && typeof window.label === "string" &&
      Array.isArray(window.rounds), "window history");
  }
  validateOpenWindow(world, open[0]);

  requireSaveData(isRecord(world.yearlyAwards) && isRecord(state.upsets) && isRecord(state.fixedCompetitionHosts),
    "awards, upsets, or fixed competition hosts");
  for (const edition of state.nationsLeague.editions) {
    requireSaveData(isRecord(edition.divisions) && Array.isArray(edition.matches), "Nations League edition data");
  }
  for (const edition of state.worldCup.editions) {
    requireSaveData(edition.afcFormat === "threeRounds" || edition.afcFormat === "fiveRounds", "AFC qualifying format");
    requireSaveData(edition.concacafRound2GroupSize === 4 || edition.concacafRound2GroupSize === 5, "CONCACAF qualifying format");
    const regions = ["UEFA", "CONCACAF", "CONMEBOL", "OFC", "AFC", "CAF"] as const;
    requireSaveData(isRecord(edition.regions) && isRecord(edition.intercontinental) &&
      regions.every(key => isRecord(edition.regions[key]?.phases)) &&
      isRecord(edition.intercontinental.phases), "World Cup qualifying regions");
    for (const region of [...Object.values(edition.regions), edition.intercontinental]) {
      requireSaveData(Object.entries(region.phases).every(([name, phase]) =>
        isWorldCupPhaseName(name) && hasWorldCupDraw(phase)), "World Cup qualifying phase format");
    }
  }
  for (const edition of state.u20Qualifying.editions) {
    requireSaveData(isRecord(edition.confederations), "U20 qualifying confederations");
  }
  for (const edition of state.olympics.editions) {
    requireSaveData(isRecord(edition.squads) && Array.isArray(edition.teams) && edition.teams.length === 16 &&
      edition.teams.every(code => Array.isArray(edition.squads[code]?.startingXI) &&
        Array.isArray(edition.squads[code]?.substitutes)), "Olympic squads");
  }
  for (const [key, info] of Object.entries(COMPETITIONS)) {
    for (const edition of info.editions(state)) {
      requireSaveData(Array.isArray(edition.teams) && isRecord(edition.seedRanks) && isRecordList(edition.groups) &&
        edition.groups.every(group => Array.isArray(group.teams) && Array.isArray(group.matches)) &&
        (edition.knockout == null || isRecordList(edition.knockout)), `${key} tournament draw`);
    }
  }
}
