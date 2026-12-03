import { createMatch, getPlayoff, playoffCompetition, windowOptions } from "../../matchInfo";
import { createKnockoutBracket } from "../../../shared/scheduler";
import { createInternationalPlayoffPaths } from "../playoffPaths";
import { emptyWorldCupPhase, worldCupTournamentYear } from "./utils";
import type { WorldCupEdition, WorldCupPath, WorldCupRegionalQualifying } from "./types";
import type { InternationalMatch, InternationalRound } from "../../types";

/** Try every seeded draw before allowing a confederation clash. */
function drawIntercontinentalPaths(
  entrants: string[], ranks: Record<string, number>, confederations: Map<string, string>
): WorldCupPath[] {
  const draw = createInternationalPlayoffPaths(entrants, 2, ranks);
  const ranked = draw.pots.flat();
  const paths = draw.paths.map(() => [] as string[]);
  const usedConfederations = draw.paths.map(() => new Set<string>());

  function assignTeam(index: number): boolean {
    if (index === ranked.length) return true;

    const team = ranked[index];
    const confederation = confederations.get(team)!;
    const preferredPath = draw.paths[0].teams.includes(team) ? 0 : 1;
    for (const pathIndex of [preferredPath, 1 - preferredPath]) {
      const path = paths[pathIndex];
      const groups = usedConfederations[pathIndex];
      if (path.length === draw.paths[pathIndex].teams.length || groups.has(confederation)) continue;
      const sharesPot = index % 2 === 1 && path.at(-1) === ranked[index - 1];
      if (sharesPot) continue;

      path.push(team);
      groups.add(confederation);
      if (assignTeam(index + 1)) return true;
      groups.delete(confederation);
      path.pop();
    }
    return false;
  }

  const selectedPaths = assignTeam(0)
    ? paths.map(teams => ({ teams, bracket: createKnockoutBracket(teams) }))
    : draw.paths;
  return selectedPaths.map((path, index) => ({
    ...path,
    name: String.fromCharCode(65 + index),
    results: {}
  }));
}

export function createIntercontinentalPlayoff(
  edition: WorldCupEdition,
  year: number,
  windowId: string): void {
  const entrants = Object.values(edition.regions).flatMap(region => region.intercontinental);
  if (entrants.length < 5) {
    throw new Error(`Intercontinental playoff requires at least five teams; received ${entrants.length}.`);
  }
  const phase = emptyWorldCupPhase([], edition.seedRanks);
  phase.playoffTeams = entrants;
  const confederations = new Map(Object.values(edition.regions).flatMap(region =>
    region.intercontinental.map(team => [team, region.confederation] as const)
  ));
  phase.paths = drawIntercontinentalPaths(entrants, edition.seedRanks, confederations);
  phase.completed = false;
  edition.intercontinental = {
    confederation: "ICPO", teams: entrants, phases: { ICPO: phase },
    qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: []
  };
  void year;
  void windowId;
}

function settleByes(paths: WorldCupPath[], roundIndex: number): void {
  for (const path of paths) {
    const round = path.bracket.rounds[roundIndex];
    if (!round) continue;
    for (const match of round) {
      if (match.winner) continue;
      const team1 = match.player1?.team ?? null;
      const team2 = match.player2?.team ?? null;
      if (team1 && !team2) match.winner = team1;
      else if (team2 && !team1) match.winner = team2;
    }
  }
}

export function getIntercontinentalPlayoffRounds(
  edition: WorldCupEdition,
  year: number,
  windowId: string): InternationalRound[] {
  const phase = edition.intercontinental.phases.ICPO;
  if (!phase) return [];
  settleByes(phase.paths, phase.playoffRoundsPlayed);
  const matches = phase.paths.flatMap(path =>
    (path.bracket.rounds[phase.playoffRoundsPlayed] ?? []).flatMap((bracketMatch, index) => {
      const home = bracketMatch.player1?.team;
      const away = bracketMatch.player2?.team;
      if (!home || !away) return [];
      return [createMatch(home, away, "worldCupQualifier", {
        windowInfo: windowOptions(year, windowId),
        competitionInformation: playoffCompetition("worldCup", worldCupTournamentYear(edition.id), {
          playoffId: edition.id, stage: "ICPO", path: path.name,
          pathRound: phase.playoffRoundsPlayed + 1, pathMatch: index
        })
      })];
    })
  );
  return matches.length === 0 ? [] : [{
    kind: "worldCupQualifier",
    label: `Intercontinental Play-offs · Round ${phase.playoffRoundsPlayed + 1}`,
    leftOut: null,
    worldCupEditionId: edition.id,
    worldCupStage: "ICPO",
    worldCupPhase: "ICPO",
    worldCupRound: phase.playoffRoundsPlayed + 1,
    matches
  }];
}

export function recordIntercontinentalPlayoffRound(
  edition: WorldCupEdition,
  matches: InternationalMatch[]
): boolean {
  const phase = edition.intercontinental.phases.ICPO;
  if (!phase) throw new Error("Intercontinental playoff was not initialized.");
  for (const match of matches) {
    const playoff = getPlayoff(match, "worldCup");
    const path = phase.paths.find(item => item.name === playoff?.path);
    const bracketMatch = playoff?.pathMatch === undefined
      ? undefined
      : path?.bracket.rounds[phase.playoffRoundsPlayed]?.[playoff.pathMatch];
    if (!path || !bracketMatch || !playoff?.winner) throw new Error("Invalid intercontinental playoff match result.");
    if (match.goalInfo === null) {
      throw new Error("Intercontinental playoff result is missing its score.");
    }
    path.results[bracketMatch.id] = {
      homeGoals: match.goalInfo.homeGoals,
      awayGoals: match.goalInfo.awayGoals,
      ...(match.homePenalties ? { homePenalties: [...match.homePenalties] } : {}),
      ...(match.awayPenalties ? { awayPenalties: [...match.awayPenalties] } : {}),
      fixture: match
    };
    bracketMatch.winner = playoff.winner;
  }
  settleByes(phase.paths, phase.playoffRoundsPlayed);
  if (!phase.paths.every(path =>
    path.bracket.rounds[phase.playoffRoundsPlayed] === undefined ||
    path.bracket.rounds[phase.playoffRoundsPlayed].every(match => match.winner)
  )) {
    return false;
  }
  phase.playoffRoundsPlayed++;
  for (const path of phase.paths) {
    const previous = path.bracket.rounds[phase.playoffRoundsPlayed - 1];
    const next = path.bracket.rounds[phase.playoffRoundsPlayed];
    next?.forEach((match, index) => {
      match.player1 = { team: previous[index * 2]?.winner ?? null };
      match.player2 = { team: previous[index * 2 + 1]?.winner ?? null };
    });
  }
  if (phase.paths.every(path => phase.playoffRoundsPlayed >= path.bracket.rounds.length)) {
    phase.playoffComplete = true;
    phase.completed = true;
    phase.qualifiers = phase.paths.map(path => path.bracket.rounds.at(-1)?.[0]?.winner)
      .filter((team): team is string => Boolean(team));
    edition.intercontinental.qualified = phase.qualifiers;
    return true;
  }
  phase.completed = false;
  return false;
}

export function createIntercontinentalRegion(): WorldCupRegionalQualifying {
  return { confederation: "ICPO", teams: [], phases: {}, qualified: [], intercontinental: [], playoffQualifiers: [], playoffBottomSeeds: [] };
}
