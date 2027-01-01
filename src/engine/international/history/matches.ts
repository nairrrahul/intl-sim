import { recordedShootout } from "../../match/shootout";
import type { TeamCategory } from "../../players/types";
import { getWindowCalendarYear } from "../calendar/windows";
import { getFinals, getPlayoff, getQualifying, isPlayed, type PlayedMatch } from "../matchInfo";
import { matchTeamCategory } from "../matchResolution";
import type { InternationalState } from "../types";

export interface HistoryMatch {
  match: PlayedMatch;
  season: number;
  year: number;
  windowId: string;
  matchday: number;
  penalties?: ReturnType<typeof recordedShootout>;
  winner: string | null;
}

// Older preliminary and Gold Cup ties can store penalties only in first-leg order.
function tieShootouts(state: InternationalState) {
  const scores = new Map<object, ReturnType<typeof recordedShootout>>();
  const ties = [
    ...state.goldCup.playoffEditions.flatMap(e => e.ties),
    ...state.afcon.qualifyingEditions.flatMap(e => e.preliminaryTies),
    ...state.afcCup.qualifyingEditions.flatMap(e => e.preliminaryTies)
  ];
  for (const { secondLeg, penalties } of ties) {
    if (penalties && !secondLeg.homePenalties) scores.set(secondLeg, recordedShootout(penalties.away, penalties.home));
  }
  return scores;
}

/** Read only the scheduled originals. The same fixtures also occur inside competition editions. */
export function* playedMatches(state: InternationalState, category: TeamCategory = "senior", nation?: string, opponent?: string) {
  const legacy = tieShootouts(state);
  for (const window of state.windows) {
    const season = window.year;
    const { windowId } = window;
    const year = getWindowCalendarYear(season, windowId);
    // Progression appends knockout rounds after the original draw.
    for (const { matches, matchday } of [...window.rounds].sort((a, b) => a.matchday - b.matchday)) {
      for (const match of matches) {
        const { home, away } = match;
        if (nation && nation !== home && nation !== away) continue;
        if (opponent && opponent !== home && opponent !== away) continue;
        if (!isPlayed(match) || matchTeamCategory(match) !== category) continue;
        const penalties = match.homePenalties && match.awayPenalties
          ? recordedShootout(match.homePenalties, match.awayPenalties) : legacy.get(match);
        // A shootout can settle an aggregate tie even when the second leg itself wasn't drawn.
        const difference = match.goalInfo.homeGoals - match.goalInfo.awayGoals ||
          (penalties ? penalties.homeGoals - penalties.awayGoals : 0);
        yield { match, season, year, windowId, matchday, penalties,
          winner: difference > 0 ? home : difference < 0 ? away : null } satisfies HistoryMatch;
      }
    }
  }
}

export function isTitleMatch(match: PlayedMatch) {
  return getFinals(match)?.knockoutMatchId === "F" ||
    (match.nationsLeagueInfo?.playoff === "knockout" && match.nationsLeagueInfo.leagueGroup === "Final");
}

export function isElimination(match: PlayedMatch) {
  const qualifier = getQualifying(match);
  return !!(match.nationsLeagueInfo?.playoff || getFinals(match)?.stage === "knockout" ||
    getPlayoff(match) || qualifier?.tieId || qualifier?.knockoutMatchId);
}

export function compareTeams(rows: HistoryMatch[], code: string) {
  let wins = 0, draws = 0, goals = 0, finals = 0, shootouts = 0, margin = 0;
  let biggest: HistoryMatch | undefined;
  for (const row of rows) {
    const { match, winner, penalties } = row;
    const home = match.home === code;
    const { homeGoals, awayGoals } = match.goalInfo;
    const diff = home ? homeGoals - awayGoals : awayGoals - homeGoals;
    goals += home ? homeGoals : awayGoals;
    if (diff > margin) { biggest = row; margin = diff; }
    if (winner === code) {
      wins++;
      if (isTitleMatch(match)) finals++;
    } else if (!winner) draws++;
    if (penalties && (home ? penalties.homeGoals > penalties.awayGoals : penalties.awayGoals > penalties.homeGoals)) shootouts++;
  }
  return { wins, draws, losses: rows.length - wins - draws, goals, biggest, finals, shootouts };
}
