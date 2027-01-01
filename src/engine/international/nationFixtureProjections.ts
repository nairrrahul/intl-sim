import { WINDOW_DEFS } from "./calendar/windows";
import {
  getDistributedInternationalRoundSchedule, getInternationalWindowIndex, getInternationalWindowLocation, getInternationalWindowType,
  INTERNATIONAL_CYCLE_WINDOW_COUNT
} from "./calendar/windowCalendar";
import type { WorldCupPhaseName } from "./competitions/worldcup/phases";
import type { WorldCupEdition } from "./competitions/worldcup/types";
import { worldCupQualifyingCompetition } from "./competitions/worldcup/utils";
import { getWorldCupWindowType, usesLegacyQualifyingCalendar } from "./competitions/worldcup/worldCup";
import { getFinals, getPhaseDetails, getQualifying, windowOptions } from "./matchInfo";
import { matchTeamCategory } from "./matchResolution";
import type { InternationalMatch, InternationalState, WindowRecord } from "./types";

export interface NationMatchLocation {
  year: number;
  windowId: string;
  opponent: string;
  home: boolean;
  /** The original fixture shared with the schedule or competition. */
  match: InternationalMatch;
}

export interface UpcomingNationFixture extends NationMatchLocation {
  scheduled: true;
  /** Fixture metadata with the projected window and stage filled in for display. */
  projection: InternationalMatch;
}

export interface NationMatchOptions {
  team?: "senior" | "u20";
  revision?: number;
}

interface FixtureProjection {
  match: InternationalMatch;
  fixture: InternationalMatch;
}

function projectFixture(match: InternationalMatch, overrides: Partial<InternationalMatch>): FixtureProjection {
  return { match, fixture: { ...match, ...overrides } };
}

function isUnplayedMatch(value: unknown): value is InternationalMatch {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<InternationalMatch>;
  return typeof candidate.home === "string" &&
    typeof candidate.away === "string" &&
    typeof candidate.kind === "string" &&
    candidate.goalInfo === null;
}

/**
 * Walks every competition's state and collects the unplayed fixtures it holds. Matches inherit the
 * year and window of the window record that contains them when they carry none themselves.
 */
function collectUnplayedMatches(state: InternationalState, revision?: number): Map<string, FixtureProjection> {
  if (revision !== undefined && unplayedCache?.state === state && unplayedCache.revision === revision) return unplayedCache.value;
  const value = findUnplayedMatches(state);
  if (revision !== undefined) unplayedCache = { state, revision, value };
  return value;
}

/** The last result, reused while the game has not changed (the walk below touches every competition). */
let unplayedCache: { state: InternationalState; revision: number; value: Map<string, FixtureProjection> } | null = null;

function findUnplayedMatches(state: InternationalState): Map<string, FixtureProjection> {
  const roots: unknown[] = [
    state.windows, state.nationsLeague, state.goldCup, state.copaAmerica, state.confedCup, state.u20WorldCup, state.afcon, state.afcCup,
    state.ofcCup, state.euroQualifiers, state.euro, state.worldCup, state.u20Qualifying
  ];
  const seen = new WeakSet<object>();
  const candidates = new Map<string, FixtureProjection>();

  const visit = (value: unknown, parentWindow?: WindowRecord): void => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(item => visit(item, parentWindow));
      return;
    }

    const record = value as Record<string, unknown>;
    // Finished things hold no unplayed fixtures, so skip them (this keeps the walk fast late in a long game).
    if (record.status === "played" || record.status === "complete") return;
    if (record.completed === true && "groups" in record && "knockout" in record) return;
    const windowContext = Array.isArray(record.rounds) && typeof record.year === "number" && typeof record.windowId === "string"
      ? value as WindowRecord
      : parentWindow;
    if (isUnplayedMatch(value)) {
      const projection = projectFixture(value, {
        windowInfo: value.windowInfo ?? (windowContext ? windowOptions(windowContext.year, windowContext.windowId) : null)
      });
      const { fixture: match } = projection;
      const details = getPhaseDetails(match);
      // Two copies of a fixture are the same fixture when everything that identifies it (not its window) agrees.
      const identity = JSON.stringify([
        match.kind, match.home, match.away,
        [match.nationsLeagueInfo?.leagueId, match.nationsLeagueInfo?.leagueGroup, match.nationsLeagueInfo?.leagueRound],
        [details.ownerId, details.stage, details.phase, details.group, details.round, details.leg, details.tieId,
          details.knockoutMatchId, details.path, details.pathRound, details.pathMatch, details.matchIndex],
        match.kind === "friendly" ? [match.windowInfo?.windowYear, match.windowInfo?.windowId] : []
      ]);
      if (!candidates.has(identity)) candidates.set(identity, projection);
    }
    Object.values(value).forEach(item => visit(item, windowContext));
  };
  roots.forEach(root => visit(root));
  return candidates;
}

/** EURO qualifying fixtures are drawn in advance but only assigned to windows by the schedule. */
function projectEuroQualifyingFixtures(
  candidates: FixtureProjection[],
  currentYear: number
): FixtureProjection[] {
  const fixtures = candidates.filter(({ fixture: match }) =>
    match.kind === "euroQualifier" && getQualifying(match, "euro")?.stage === "qualifying" &&
    match.goalInfo === null &&
    match.windowInfo !== null
  );

  const byQualifier = new Map<string, FixtureProjection[]>();
  for (const projection of fixtures) {
    const { fixture: match } = projection;
    const key = getQualifying(match, "euro")?.qualifierId ?? String(match.competitionInformation?.tournamentYear ?? match.windowInfo!.windowYear);
    byQualifier.set(key, [...(byQualifier.get(key) ?? []), projection]);
  }

  const projected: FixtureProjection[] = [];
  for (const group of byQualifier.values()) {
    const anchorIndex = getInternationalWindowIndex(group[0].fixture.windowInfo!.windowYear, group[0].fixture.windowInfo!.windowId);
    const cycleStart = Math.floor(anchorIndex / INTERNATIONAL_CYCLE_WINDOW_COUNT) * INTERNATIONAL_CYCLE_WINDOW_COUNT;
    const slots = Array.from({ length: INTERNATIONAL_CYCLE_WINDOW_COUNT }, (_, offset) => cycleStart + offset)
      .map(getInternationalWindowLocation)
      .filter(location => getInternationalWindowType("UEFA", location.year, location.windowId) === "EUROQ");
    const totalRounds = Math.max(...group.map(({ fixture: match }) => getQualifying(match, "euro")?.round ?? 1));

    for (const { fixture: match, match: source } of group) {
      const roundIndex = (getQualifying(match, "euro")?.round ?? 1) - 1;
      const slot = slots.find(location => {
        const { start, count } = getDistributedInternationalRoundSchedule("UEFA", "EUROQ", location.year, location.windowId, totalRounds);
        return roundIndex >= start && roundIndex < start + count;
      });
      if (!slot || slot.year < currentYear) continue;
      projected.push({ match: source, fixture: { ...match, windowInfo: windowOptions(slot.year, slot.windowId) } });
    }
  }
  return projected;
}

const WORLD_CUP_GROUP_PHASES: [WorldCupPhaseName, keyof WorldCupEdition["regions"]][] = [
  ["SAWCQ", "CONMEBOL"], ["CAFWCQ", "CAF"],
  ["CCWCQ1", "CONCACAF"], ["CCWCQ2", "CONCACAF"], ["CCWCQ3", "CONCACAF"],
  ["AFCWCQ1", "AFC"], ["AFCWCQ2", "AFC"], ["AFCWCQ3", "AFC"], ["AFCWCQ4", "AFC"],
  ["OFCWCQ1", "OFC"], ["OFCWCQ2", "OFC"], ["OFCWCQ3", "OFC"],
  ["UEFAWCQM", "UEFA"]
];

/** World Cup group fixtures and finals fixtures that have not been placed in a window yet. */
function projectWorldCupFixtures(state: InternationalState, code: string, currentYear: number): FixtureProjection[] {
  const projected: FixtureProjection[] = [];
  for (const edition of state.worldCup.editions) {
    const campaignEnd = getInternationalWindowIndex(edition.year, "IW6");
    const campaignStart = campaignEnd - INTERNATIONAL_CYCLE_WINDOW_COUNT + 1;

    for (const [phaseName, confederation] of WORLD_CUP_GROUP_PHASES) {
      const phase = edition.regions[confederation].phases[phaseName];
      if (!phase?.groups.length) continue;
      const totalRounds = Math.max(...phase.groups.map(group => group.matches.length));
      for (let index = campaignStart; index <= campaignEnd; index++) {
        const location = getInternationalWindowLocation(index);
        if (getWorldCupWindowType(confederation, location.year, location.windowId, state.worldCup) !== phaseName) continue;
        const { start, count } = getDistributedInternationalRoundSchedule(confederation, phaseName, location.year, location.windowId,
          totalRounds, usesLegacyQualifyingCalendar(edition, confederation));
        for (let roundIndex = start; roundIndex < start + count; roundIndex++) {
          for (const group of phase.groups) {
            for (const [matchIndex, fixture] of (group.matches[roundIndex] ?? []).entries()) {
              if (fixture.home !== code && fixture.away !== code) continue;
              if (fixture.goalInfo !== null) continue;
              if (fixture.windowInfo !== null) continue;
              if (location.year < currentYear) continue;
              projected.push(projectFixture(fixture, {
                kind: "worldCupQualifier",
                windowInfo: windowOptions(location.year, location.windowId),
                competitionInformation: worldCupQualifyingCompetition(edition.id, phaseName, {
                  round: roundIndex + 1,
                  group: group.name,
                  matchIndex
                })
              }));
            }
          }
        }
      }
    }

    if (!edition.tournament) continue;
    const tournamentWindow = WINDOW_DEFS.map(def => def.id).find(windowId =>
      WORLD_CUP_GROUP_PHASES.some(([, confederation]) => getWorldCupWindowType(confederation, edition.year, windowId) === "WC")
    );
    if (!tournamentWindow) throw new Error(`No World Cup window is configured for ${edition.year}.`);
    const tournamentMatches = [
      ...edition.tournament.groups.flatMap(group => group.matches.flat()),
      ...(edition.tournament.knockout?.flatMap(round => round.matches.map(match => match.fixture)) ?? [])
    ];
    for (const fixture of tournamentMatches) {
      if ((fixture.home !== code && fixture.away !== code) || fixture.goalInfo !== null) continue;
      if (fixture.windowInfo !== null) continue;
      projected.push(projectFixture(fixture, {
        kind: getFinals(fixture, "worldCup")?.knockoutMatchId ? "worldCupKnockout" : "worldCupGroup",
        windowInfo: windowOptions(edition.year, tournamentWindow)
      }));
    }
  }
  return projected;
}

/** Upcoming fixtures for one nation, with the original match retained for rigging. */
export function getUpcomingNationFixtures(
  state: InternationalState, code: string, currentYear: number, options: NationMatchOptions = {}
): UpcomingNationFixture[] {
  const youth = options.team === "u20";
  const candidates = collectUnplayedMatches(state, options.revision);
  const ownCandidates = [...candidates.values()].filter(({ fixture }) =>
    (fixture.home === code || fixture.away === code) && matchTeamCategory(fixture) === (options.team ?? "senior")
  );
  const scheduled = ownCandidates.filter(({ fixture }) =>
    !(fixture.kind === "euroQualifier" && getQualifying(fixture, "euro")?.stage === "qualifying") &&
    fixture.windowInfo !== null
  );
  scheduled.push(...projectEuroQualifyingFixtures(ownCandidates, currentYear));
  if (!youth) scheduled.push(...projectWorldCupFixtures(state, code, currentYear));

  const unique = new Map<string, FixtureProjection>();
  for (const projection of scheduled) {
    const { fixture } = projection;
    const details = getPhaseDetails(fixture);
    const identity = JSON.stringify([
      fixture.kind, fixture.home, fixture.away, fixture.windowInfo?.windowYear, fixture.windowInfo?.windowId,
      details.ownerId, details.stage, details.round,
      fixture.nationsLeagueInfo?.leagueId, fixture.nationsLeagueInfo?.leagueRound
    ]);
    unique.set(identity, projection);
  }

  const rows: UpcomingNationFixture[] = [];
  for (const { match, fixture } of unique.values()) {
    if (!fixture.windowInfo || fixture.windowInfo.windowYear < currentYear) continue;
    const { windowYear, windowId } = fixture.windowInfo;
    const home = fixture.home === code;
    rows.push({
      year: windowYear, windowId, opponent: home ? fixture.away : fixture.home, home,
      scheduled: true, projection: fixture, match
    });
  }
  return rows.sort(compareNationMatchDates);
}

export function compareNationMatchDates(a: NationMatchLocation, b: NationMatchLocation): number {
  return a.year - b.year || a.windowId.localeCompare(b.windowId);
}
