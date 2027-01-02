import initialAllocationsRaw from "../data/nations_league.json";
import { getConfederation } from "../../nations/nations";
import { scheduleLeague } from "../../shared/scheduler";
import { shuffledCopy } from "../../shared/random";
import { createMatch, windowOptions } from "../matchInfo";
import type { InternationalMatch } from "../types";
import type { NationsLeaguePlayoffs } from "./nationsLeaguePlayoffs";
import { assertInternationalWindowCoverage, getInternationalWindowIndex, getInternationalWindowLocation, getInternationalWindowTypeAt, INTERNATIONAL_CYCLE_WINDOW_COUNT } from "../calendar/windowCalendar";
import { getCompetitivelyEligibleTeams, isInternationalTeamCompetitivelyEligible } from "./eligibility";
import { assignGroupDraw } from "./groupDraw";
import { isForbiddenUefaPairing } from "./uefaDrawRestrictions";
import {
  drawSwissNationsLeagueGroups, getSwissNationsLeagueMovement, scheduleSwissNationsLeagueGroup,
  UEFA_SWISS_DIVISIONS, UEFA_SWISS_POT_SIZE, UEFA_SWISS_GROUP_COUNT, UEFA_SWISS_GROUP_SIZE
} from "./nationsLeagueSwiss";

type NationsLeagueCompetition = "NL1" | "NL2";
interface InitialDivision {
  numUp: number;
  numDown: number;
  [pot: string]: number | string[];
}

interface NationsLeagueInitialAllocations {
  [confederation: string]: Record<string, InitialDivision>;
}

export interface NationsLeagueGroup {
  name: string;
  teams: string[];
}

export interface NationsLeagueStanding {
  code: string;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
}

export interface NationsLeagueDivisionHistoryRow {
  code: string;
  aggregateRank: number;
  divisions: Record<string, string>;
}

export interface NationsLeagueEdition {
  id: string;
  confederation: string;
  competition: NationsLeagueCompetition;
  cycle: number;
  startWindowIndex: number;
  year: number;
  /** Older UEFA editions and CONCACAF use the original home-and-away group format. */
  format?: "swiss";
  status: "scheduled" | "active" | "complete";
  divisions: Record<string, NationsLeagueGroup[]>;
  drawPots?: Record<string, string[][]>;
  playoffWindowId?: string;
  playoffs?: NationsLeaguePlayoffs;
  matches: InternationalMatch[];
  promoted: Record<string, string[]>;
  relegated: Record<string, string[]>;
}

export interface NationsLeagueState {
  divisions: Record<string, Record<string, string[]>>;
  pots: Record<string, Record<string, Record<string, string[]>>>;
  editions: NationsLeagueEdition[];
}

const initialAllocations = initialAllocationsRaw as NationsLeagueInitialAllocations;
const FIRST_UEFA_SWISS_SEASON = 2028;
const RUSSIA = "RUS";
assertInternationalWindowCoverage(Object.keys(initialAllocations));

export function getNationsLeagueMovement(edition: NationsLeagueEdition, division: string) {
  if (precedesUefaSwissFormat(edition)) {
    const groups = edition.divisions[division] ?? [];
    return {
      promotion: division === "A" ? 0 : division === "D" ? groups.flatMap(group => group.teams).length : groups.length,
      relegation: division === "A" ? 2 : 0
    };
  }
  if (edition.format === "swiss") {
    const { promotion, relegation } = getSwissNationsLeagueMovement(division);
    const groupCount = edition.divisions[division]?.length ?? 0;
    return { promotion: promotion * groupCount, relegation: relegation * groupCount };
  }
  const allocation = initialAllocations[edition.confederation]?.[division];
  return allocation ? { promotion: allocation.numUp, relegation: allocation.numDown } : undefined;
}

function usesSwissFormat(confederation: string, seasonYear: number): boolean {
  return confederation === "UEFA" && seasonYear >= FIRST_UEFA_SWISS_SEASON;
}

export function precedesUefaSwissFormat(edition: NationsLeagueEdition): boolean {
  return edition.confederation === "UEFA" && edition.year === FIRST_UEFA_SWISS_SEASON - 2;
}

/** Movement shown for an edition, including the one-off UEFA realignment into three leagues. */
export function getNationsLeagueEditionMovement(
  edition: NationsLeagueEdition
): Pick<NationsLeagueEdition, "promoted" | "relegated"> {
  if (edition.playoffs || !precedesUefaSwissFormat(edition) || edition.status !== "complete") {
    return { promoted: edition.promoted, relegated: edition.relegated };
  }

  return transitionMovement(edition);
}

// Recompute from standings so older saves also seed the first Swiss draw correctly.
function transitionMovement(edition: NationsLeagueEdition) {
  const promoted: Record<string, string[]> = {};
  const relegated: Record<string, string[]> = {};
  for (const division of Object.keys(edition.divisions).sort()) {
    const ranked = rankDivisionTeams(edition, division).map(row => row.code);
    const { promotion, relegation } = getNationsLeagueMovement(edition, division)!;
    promoted[division] = ranked.slice(0, promotion);
    relegated[division] = relegation ? ranked.slice(-relegation) : [];
  }
  return { promoted, relegated };
}

function swissAllocations(previous: NationsLeagueEdition, seasonYear: number) {
  const teamsPerDivision = UEFA_SWISS_POT_SIZE * UEFA_SWISS_GROUP_COUNT;
  const baseTeamCount = UEFA_SWISS_DIVISIONS.length * teamsPerDivision;
  const rankedTeams = aggregateRankedTeams(previous);
  const russiaWasRanked = rankedTeams.includes(RUSSIA);
  if (rankedTeams.length !== baseTeamCount + Number(russiaWasRanked) ||
    new Set(rankedTeams).size !== rankedTeams.length) {
    throw new Error("The UEFA Nations League draw requires 54 ranked teams, plus Russia if already admitted.");
  }

  const divisions: Record<string, string[]> = { A: [], B: [], C: [] };
  const { promoted, relegated } = getNationsLeagueEditionMovement(previous);
  const destinations = new Map<string, string>();
  const previousDivisions = Object.keys(previous.divisions).sort();
  for (const [index, division] of previousDivisions.entries()) {
    for (const group of previous.divisions[division]) {
      for (const team of group.teams) destinations.set(team, division);
    }
    for (const team of promoted[division]) destinations.set(team, previousDivisions[index - 1]);
    for (const team of relegated[division]) destinations.set(team, previousDivisions[index + 1]);
  }
  for (const team of rankedTeams) divisions[destinations.get(team)!].push(team);

  const admitRussia = !russiaWasRanked && isInternationalTeamCompetitivelyEligible(RUSSIA, seasonYear);
  if (admitRussia) divisions.C.push(RUSSIA);

  const pots: Record<string, Record<string, string[]>> = {};
  for (const [division, teams] of Object.entries(divisions)) {
    const expanded = division === "C" && (russiaWasRanked || admitRussia);
    if (teams.length !== teamsPerDivision + Number(expanded)) {
      throw new Error(`Unexpected UEFA Nations League ${division} size: ${teams.length} teams.`);
    }
    pots[division] = {
      1: teams.slice(0, UEFA_SWISS_POT_SIZE),
      2: teams.slice(UEFA_SWISS_POT_SIZE, 2 * UEFA_SWISS_POT_SIZE),
      3: teams.slice(2 * UEFA_SWISS_POT_SIZE)
    };
  }
  return { divisions, pots };
}

export function getUefaNationsLeagueDivisionTeams(
  editions: NationsLeagueEdition[],
  seasonYear: number
): Record<string, string[]> | undefined {
  const ordered = [...editions]
    .filter(edition => edition.confederation === "UEFA")
    .sort((a, b) => a.startWindowIndex - b.startWindowIndex);
  const current = ordered.filter(edition => edition.year === seasonYear).at(-1);
  if (current) {
    return Object.fromEntries(Object.entries(current.divisions).map(([division, groups]) =>
      [division, groups.flatMap(group => group.teams)]
    ));
  }

  if (!usesSwissFormat("UEFA", seasonYear)) return undefined;
  const previous = ordered.filter(edition => edition.status === "complete" && edition.year < seasonYear).at(-1);
  return previous ? swissAllocations(previous, seasonYear).divisions : undefined;
}

function competitionWindowCount(confederation: string, startWindowIndex: number, competition: NationsLeagueCompetition): number {
  let count = 0;
  while (count < INTERNATIONAL_CYCLE_WINDOW_COUNT &&
    getInternationalWindowTypeAt(confederation, startWindowIndex + count) === competition) count++;
  if (count === 0) throw new Error(`No international windows are assigned to ${competition} for ${confederation}.`);
  return count;
}

function initialPots(division: InitialDivision): Record<string, string[]> {
  return Object.fromEntries(Object.entries(division)
    .filter(([key, value]) => /^\d+$/.test(key) && Array.isArray(value))
    .map(([key, value]) => [key, [...value as string[]]]));
}

export function createNationsLeagueState(): NationsLeagueState {
  const divisions: NationsLeagueState["divisions"] = {};
  const pots: NationsLeagueState["pots"] = {};
  for (const [confederation, confederationDivisions] of Object.entries(initialAllocations)) {
    divisions[confederation] = {};
    pots[confederation] = {};
    for (const [division, allocation] of Object.entries(confederationDivisions)) {
      pots[confederation][division] = initialPots(allocation);
      divisions[confederation][division] = Object.values(pots[confederation][division]).flat();
    }
  }
  return { divisions, pots, editions: [] };
}

const uefa2026Groups: Record<string, string[][]> = {
  A: [
    ["FRA", "BEL", "ITA", "TUR"],
    ["GER", "NED", "GRE", "SRB"],
    ["ENG", "ESP", "CRO", "CZE"],
    ["POR", "NOR", "DEN", "WAL"]
  ],
  B: [
    ["SUI", "SVN", "SCO", "MKD"],
    ["NIR", "HUN", "UKR", "GEO"],
    ["AUT", "IRL", "KVX", "ISR"],
    ["SWE", "BIH", "POL", "ROU"]
  ],
  C: [
    ["ALB", "BLR", "FIN", "SMR"],
    ["MNE", "CYP", "ARM", "LVA"],
    ["SVK", "FRO", "MDA", "KAZ"],
    ["ISL", "EST", "BUL", "LUX"]
  ],
  D: [
    ["MLT", "AND", "GIB"],
    ["AZE", "LTU", "LIE"]
  ]
};

function groupPreset(confederation: string, year: number) {
  return confederation === "UEFA" && year === 2026 ? uefa2026Groups : undefined;
}

function buildGroups(pots: Record<string, string[]>, seasonYear: number, confederation: string, preset?: string[][]) {
  const potEntries = Object.entries(pots).sort(([a], [b]) => Number(a) - Number(b));
  const eligiblePots = potEntries.map(([pot, teams]) => [
    pot,
    getCompetitivelyEligibleTeams(teams, seasonYear)
  ] as const);
  if (preset) {
    const groups = preset.map((teams, index) => ({ name: String(index + 1), teams: [...teams] }));
    return { groups, pots: eligiblePots.map(([, teams]) => teams) };
  }
  const groupCount = Math.max(...eligiblePots.map(([, teams]) => teams.length));
  if (groupCount < 1) throw new Error("A Nations League division must contain at least one group.");
  const groups = Array.from({ length: groupCount }, (_, index) => ({
    name: String(index + 1),
    teams: [] as string[]
  }));
  assignGroupDraw(groups.map(group => group.teams), eligiblePots.map(([, pot]) => ({
    teams: shuffledCopy(pot), slots: pot.map((_, index) => index)
  })), confederation === "UEFA" ? isForbiddenUefaPairing : undefined);
  return { groups, pots: eligiblePots.map(([, teams]) => teams) };
}

function createEdition(
  state: NationsLeagueState,
  confederation: string,
  competition: NationsLeagueCompetition,
  startWindowIndex: number,
  realLifeGroups: boolean
): NationsLeagueEdition {
  const divisionGroups: Record<string, NationsLeagueGroup[]> = {};
  const drawPots: Record<string, string[][]> = {};
  const matches: InternationalMatch[] = [];
  const seasonYear = getInternationalWindowLocation(startWindowIndex).year;
  const preset = realLifeGroups ? groupPreset(confederation, seasonYear) : undefined;
  const swiss = usesSwissFormat(confederation, seasonYear);
  const previous = swiss ? state.editions.findLast(edition =>
    edition.confederation === confederation && edition.status === "complete" && edition.startWindowIndex < startWindowIndex
  ) : undefined;
  if (swiss && !previous) throw new Error("The UEFA Nations League Swiss draw requires a completed prior edition.");
  const allocation = previous ? swissAllocations(previous, seasonYear) : undefined;
  const currentDivisions = allocation?.divisions ?? state.divisions[confederation];
  const currentPots = allocation?.pots ?? state.pots[confederation];
  const competitionWindowCountForEdition = competitionWindowCount(confederation, startWindowIndex, competition);
  if (!currentDivisions || !currentPots) {
    throw new Error(`Nations League divisions are not initialized for ${confederation}.`);
  }

  for (const division of Object.keys(currentDivisions).sort()) {
    const divisionPots = Object.values(currentPots[division]);
    const { groups, pots } = swiss
      ? { groups: drawSwissNationsLeagueGroups(divisionPots), pots: divisionPots }
      : buildGroups(currentPots[division], seasonYear, confederation, preset?.[division]);
    divisionGroups[division] = groups;
    drawPots[division] = pots;
    for (const group of groups) {
      const schedule = swiss ? scheduleSwissNationsLeagueGroup(group.teams) : scheduleLeague(group.teams);
      const rounds = Object.entries(schedule).sort(([a], [b]) => Number(a) - Number(b));
      rounds.forEach(([roundValue, fixtures]) => {
        const round = Number(roundValue);
        const windowSlot = Math.min(
          competitionWindowCountForEdition - 1,
          // Keep the six shared Swiss rounds aligned. The seven-team group finishes in the last group window.
          Math.floor((round - 1) * competitionWindowCountForEdition / (swiss ? UEFA_SWISS_GROUP_SIZE : rounds.length))
        );
        const location = getInternationalWindowLocation(startWindowIndex + windowSlot);
        for (const fixture of fixtures) {
          matches.push(createMatch(fixture.homeTeam, fixture.awayTeam, "nationsLeague", {
            windowInfo: windowOptions(location.year, location.windowId),
            nationsLeagueInfo: {
              leagueId: `${confederation}-${competition}-${Math.floor(startWindowIndex / INTERNATIONAL_CYCLE_WINDOW_COUNT)}`,
              leagueConfederation: confederation,
              leagueDivision: division,
              leagueGroup: group.name,
              leagueRound: round
            }
          }));
        }
      });
    }
  }

  const cycle = Math.floor(startWindowIndex / INTERNATIONAL_CYCLE_WINDOW_COUNT);
  if (allocation) {
    state.divisions[confederation] = allocation.divisions;
    state.pots[confederation] = allocation.pots;
  }
  return {
    id: `${confederation}-${competition}-${cycle}`,
    confederation,
    competition,
    cycle,
    startWindowIndex,
    year: seasonYear,
    ...(swiss ? { format: "swiss" as const } : {}),
    ...(confederation === "UEFA" ? {
      playoffWindowId: getInternationalWindowLocation(startWindowIndex + competitionWindowCountForEdition).windowId
    } : {}),
    status: "scheduled",
    divisions: divisionGroups,
    drawPots,
    matches,
    promoted: {},
    relegated: {}
  };
}

function isFirstCompetitionWindow(confederation: string, index: number): boolean {
  const type = getInternationalWindowTypeAt(confederation, index);
  return (type === "NL1" || type === "NL2") && getInternationalWindowTypeAt(confederation, index - 1) !== type;
}

/** Draws the groups in the international window immediately before a new edition starts. */
export function prepareNationsLeagueDraws(state: NationsLeagueState, year: number, windowId: string, realLifeGroups = true): void {
  const drawWindowIndex = getInternationalWindowIndex(year, windowId);
  const startWindowIndex = drawWindowIndex + 1;
  for (const confederation of Object.keys(initialAllocations)) {
    if (!isFirstCompetitionWindow(confederation, startWindowIndex)) continue;
    const competition = getInternationalWindowTypeAt(confederation, startWindowIndex);
    if (competition !== "NL1" && competition !== "NL2") continue;
    const cycle = Math.floor(startWindowIndex / INTERNATIONAL_CYCLE_WINDOW_COUNT);
    const id = `${confederation}-${competition}-${cycle}`;
    if (state.editions.some(edition => edition.id === id)) continue;
    state.editions.push(createEdition(state, confederation, competition, startWindowIndex, realLifeGroups));
  }
}

export function getNationsLeagueRoundsForWindow(
  state: NationsLeagueState,
  confederation: string,
  year: number,
  windowId: string,
  realLifeGroups = true
): { edition: NationsLeagueEdition; rounds: { number: number; label: string; matches: InternationalMatch[] }[] } | null {
  const index = getInternationalWindowIndex(year, windowId);
  const slot = getInternationalWindowTypeAt(confederation, index);
  // Older saves may still have group fixtures in the newly reserved playoff window.
  const competition = slot === "NL1P" ? "NL1" : slot === "NL2P" ? "NL2" : slot;
  if (competition !== "NL1" && competition !== "NL2") return null;
  let edition = [...state.editions].reverse().find(candidate =>
    candidate.confederation === confederation &&
    candidate.competition === competition &&
    candidate.matches.some(match => match.windowInfo?.windowYear === year && match.windowInfo?.windowId === windowId)
  );
  if (slot !== competition && !edition) return null;
  // Replace unplayed draws from older saves when the first competition window opens.
  if (edition?.status === "scheduled" && usesSwissFormat(confederation, year) && edition.startWindowIndex === index &&
    (edition.format !== "swiss" || (isInternationalTeamCompetitivelyEligible(RUSSIA, year) &&
      !edition.matches.some(match => match.home === RUSSIA || match.away === RUSSIA)))) {
    const editionIndex = state.editions.indexOf(edition);
    edition = createEdition(state, confederation, competition, index, realLifeGroups);
    state.editions[editionIndex] = edition;
  }
  const currentEdition = edition ?? (
    isFirstCompetitionWindow(confederation, index)
      ? createEdition(state, confederation, competition, index, realLifeGroups)
      : null
  );
  if (!currentEdition) {
    throw new Error(`The ${confederation} Nations League draw was not prepared before ${windowId} ${year}.`);
  }
  if (!edition) state.editions.push(currentEdition);
  currentEdition.status = "active";
  const matches = currentEdition.matches.filter(match => match.windowInfo?.windowYear === year && match.windowInfo?.windowId === windowId);
  const roundNumbers = [...new Set(matches.map(match => match.nationsLeagueInfo?.leagueRound ?? 0))].sort((a, b) => a - b);
  return {
    edition: currentEdition,
    rounds: roundNumbers.map(round => ({
      number: round,
      label: `Nations League · Matchday ${round}`,
      matches: matches.filter(match => match.nationsLeagueInfo?.leagueRound === round)
    }))
  };
}

function calculateGroupStandings(edition: NationsLeagueEdition, division: string, group: NationsLeagueGroup): NationsLeagueStanding[] {
  const byCode = new Map(group.teams.map(code => [code, {
    code, position: 0, played: 0, won: 0, drawn: 0, lost: 0,
    goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0
  } satisfies NationsLeagueStanding]));

  for (const match of edition.matches) {
    if (
      match.nationsLeagueInfo?.leagueDivision !== division ||
      match.nationsLeagueInfo?.leagueGroup !== group.name ||
      match.goalInfo === null
    ) continue;
    const { homeGoals, awayGoals } = match.goalInfo;
    const home = byCode.get(match.home);
    const away = byCode.get(match.away);
    if (!home || !away) throw new Error(`Invalid ${edition.confederation} Nations League fixture in ${division} group ${group.name}.`);
    home.played++;
    away.played++;
    home.goalsFor += homeGoals;
    home.goalsAgainst += awayGoals;
    away.goalsFor += awayGoals;
    away.goalsAgainst += homeGoals;
    if (homeGoals > awayGoals) {
      home.won++;
      away.lost++;
      home.points += 3;
    } else if (homeGoals < awayGoals) {
      away.won++;
      home.lost++;
      away.points += 3;
    } else {
      home.drawn++;
      away.drawn++;
      home.points++;
      away.points++;
    }
  }
  const rows = [...byCode.values()].map(row => ({
    ...row,
    goalDifference: row.goalsFor - row.goalsAgainst
  })).sort((a, b) =>
    b.points - a.points ||
    b.goalDifference - a.goalDifference ||
    b.goalsFor - a.goalsFor ||
    a.code.localeCompare(b.code)
  );
  rows.forEach((row, index) => { row.position = index + 1; });
  return rows;
}

export function getNationsLeagueStandings(
  edition: NationsLeagueEdition,
  division: string,
  group: NationsLeagueGroup
): NationsLeagueStanding[] {
  return calculateGroupStandings(edition, division, group);
}

export function rankDivisionTeams(edition: NationsLeagueEdition, division: string): { code: string; groupPosition: number; standing: NationsLeagueStanding }[] {
  const groups = edition.divisions[division] ?? [];
  const rankedByPosition = groups.flatMap(group =>
    calculateGroupStandings(edition, division, group).map(standing => ({
      code: standing.code,
      groupPosition: standing.position,
      standing
    }))
  );
  return rankedByPosition.sort((a, b) =>
    a.groupPosition - b.groupPosition ||
    b.standing.points - a.standing.points ||
    b.standing.goalDifference - a.standing.goalDifference ||
    b.standing.goalsFor - a.standing.goalsFor ||
    a.code.localeCompare(b.code)
  );
}

function aggregateRankedTeams(edition: NationsLeagueEdition): string[] {
  const ranked = Object.keys(edition.divisions).sort()
    .flatMap(division => rankDivisionTeams(edition, division).map(row => row.code));
  const top = edition.playoffs?.finalRanking;
  return top ? [...top, ...ranked.slice(top.length)] : ranked;
}

export function getNationsLeagueDivisionHistory(
  editions: NationsLeagueEdition[],
  options: { includeCurrent?: boolean } = {}
): { editions: NationsLeagueEdition[]; rows: NationsLeagueDivisionHistoryRow[] } {
  const ordered = [...editions].sort((a, b) => a.startWindowIndex - b.startWindowIndex);
  const completed = ordered.filter(edition => edition.status === "complete");
  const latest = completed.at(-1);
  if (!latest) return { editions: completed, rows: [] };

  const lastDraw = ordered.at(-1);
  const current = options.includeCurrent && lastDraw !== latest ? lastDraw : undefined;
  const shownEditions = current ? [...completed, current] : completed;
  const rankedTeams = new Set(aggregateRankedTeams(latest));
  if (current) {
    for (const group of Object.values(current.divisions).flat()) {
      for (const code of group.teams) rankedTeams.add(code);
    }
  }
  const rows = [...rankedTeams].map((code, index) => ({
    code,
    aggregateRank: index + 1,
    divisions: Object.fromEntries(shownEditions.flatMap(edition =>
      Object.entries(edition.divisions)
        .filter(([, groups]) => groups.some(group => group.teams.includes(code)))
        .map(([editionDivision]) => [edition.id, editionDivision])
    ))
  }));
  return { editions: shownEditions, rows };
}

/** Applies group placement, promotion and relegation after all group fixtures are complete. */
export function finalizeNationsLeagueEdition(state: NationsLeagueState, edition: NationsLeagueEdition): void {
  if (precedesUefaSwissFormat(edition)) {
    Object.assign(edition, transitionMovement(edition));
  } else if (edition.format === "swiss") {
    for (const division of UEFA_SWISS_DIVISIONS) {
      const { promotion, relegation } = getSwissNationsLeagueMovement(division);
      const rankings = rankDivisionTeams(edition, division);
      edition.promoted[division] = rankings.filter(row => row.groupPosition <= promotion).map(row => row.code);
      edition.relegated[division] = relegation > 0
        ? rankings.filter(row => row.groupPosition > UEFA_SWISS_GROUP_SIZE - relegation).map(row => row.code)
        : [];
    }
  }
  if (precedesUefaSwissFormat(edition) || edition.format === "swiss") {
    for (const [key, ties] of Object.entries(edition.playoffs?.ties ?? {})) {
      const [upper, lower] = key;
      for (const tie of ties) {
        if (!tie.winner) throw new Error("Unresolved Nations League playoff tie.");
        // Challengers host the first leg. Only a challenger win changes divisions.
        if (tie.winner === tie.team1) {
          edition.promoted[lower].push(tie.team1);
          edition.relegated[upper].push(tie.team2);
        }
      }
    }
    const next = swissAllocations(edition, Math.max(edition.year, FIRST_UEFA_SWISS_SEASON));
    state.divisions[edition.confederation] = next.divisions;
    state.pots[edition.confederation] = next.pots;
    edition.status = "complete";
    return;
  }
  const divisionOrder = Object.keys(initialAllocations[edition.confederation]).sort();
  const rankings: Record<string, ReturnType<typeof rankDivisionTeams>> = {};
  const configs = initialAllocations[edition.confederation];
  for (const division of divisionOrder) {
    rankings[division] = rankDivisionTeams(edition, division);
    const config = configs[division];
    edition.promoted[division] = rankings[division].slice(0, config.numUp).map(row => row.code);
    edition.relegated[division] = config.numDown > 0
      ? rankings[division].slice(-config.numDown).map(row => row.code)
      : [];
  }

  const nextDivisions: Record<string, string[]> = {};
  const nextPots: Record<string, Record<string, string[]>> = {};
  for (let divisionIndex = 0; divisionIndex < divisionOrder.length; divisionIndex++) {
    const division = divisionOrder[divisionIndex];
    const currentTeams = state.divisions[edition.confederation][division];
    const outgoing = new Set([...edition.promoted[division], ...edition.relegated[division]]);
    const promotedFromBelow = divisionIndex < divisionOrder.length - 1
      ? edition.promoted[divisionOrder[divisionIndex + 1]]
      : [];
    const relegatedFromAbove = divisionIndex > 0
      ? edition.relegated[divisionOrder[divisionIndex - 1]]
      : [];
    const promoted = new Set(promotedFromBelow);
    const teams = [
      ...currentTeams.filter(code => !outgoing.has(code)),
      ...promotedFromBelow,
      ...relegatedFromAbove
    ];
    nextDivisions[division] = teams;

    const potCount = Math.max(...Object.keys(initialPots(configs[division])).map(Number));
    const targetGroupCount = Math.max(...Object.values(initialPots(configs[division])).map(teams => teams.length));
    const potMembers = Array.from({ length: potCount }, () => [] as string[]);
    const demotedFromAbove = new Set(relegatedFromAbove);
    const relegatedFromAboveRanked = divisionIndex > 0
      ? rankings[divisionOrder[divisionIndex - 1]]
          .filter(row => demotedFromAbove.has(row.code))
          .map(row => row.code)
      : [];
    const placement = new Map(rankings[division].map(row => [row.code, row.groupPosition]));
    for (const code of teams) {
      let potNumber: number;
      if (demotedFromAbove.has(code)) {
        const incomingPosition = relegatedFromAboveRanked.indexOf(code);
        potNumber = Math.min(potCount, Math.floor(incomingPosition / targetGroupCount) + 1);
      }
      else if (promoted.has(code)) potNumber = potCount;
      else if (
        divisionIndex === divisionOrder.length - 1 &&
        relegatedFromAboveRanked.length > targetGroupCount
      ) potNumber = potCount;
      else {
        const priorPot = Object.entries(state.pots[edition.confederation][division])
          .find(([, members]) => members.includes(code))?.[0];
        potNumber = Math.min(potCount, placement.get(code) ?? Number(priorPot ?? potCount));
      }
      potMembers[potNumber - 1].push(code);
    }
    nextPots[division] = Object.fromEntries(potMembers.map((members, index) => [
      String(index + 1), shuffledCopy(members)
    ]));
  }
  state.divisions[edition.confederation] = nextDivisions;
  state.pots[edition.confederation] = nextPots;
  edition.status = "complete";
}

/** Completes any edition whose group fixtures have all been played. */
export function completeNationsLeagueEditions(state: NationsLeagueState): void {
  for (const edition of state.editions) {
    if (edition.status === "complete") continue;
    if (edition.playoffWindowId && !edition.playoffs?.finalRanking) continue;
    if (edition.matches.length > 0 && edition.matches.every(match => match.goalInfo !== null)) {
      finalizeNationsLeagueEdition(state, edition);
    }
  }
}

export function getNationsLeagueConfederations(): string[] {
  return Object.keys(initialAllocations);
}

export function isNationsLeagueConfederation(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(initialAllocations, code);
}

export function getNationConfederation(code: string): string {
  const confederation = getConfederation(code);
  if (!confederation) throw new Error(`No confederation is configured for nation ${code}.`);
  return confederation;
}
