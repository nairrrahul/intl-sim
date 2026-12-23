import { getActiveWindow } from "./calendar/windows";
import { isYouthMatch } from "./matchResolution";
import { compareNationMatchDates, getUpcomingNationFixtures } from "./nationFixtureProjections";
import type { NationMatchLocation, NationMatchOptions, UpcomingNationFixture } from "./nationFixtureProjections";
import type { MatchOutcome } from "./rankings";
import type { InternationalState } from "./types";

interface PlayedNationMatch extends NationMatchLocation {
  scheduled: false;
  goalsFor: number;
  goalsAgainst: number;
  outcome: MatchOutcome;
  pointsChange: number | null;
  penaltyShootout?: { goalsFor: number; goalsAgainst: number };
}

export type NationMatchRow = PlayedNationMatch | UpcomingNationFixture;

const countScored = (kicks: string[]): number => kicks.filter(kick => kick === "O").length;

function playedRows(state: InternationalState, code: string, youth: boolean): PlayedNationMatch[] {
  const rows: PlayedNationMatch[] = [];
  for (const window of state.windows) {
    for (const round of window.rounds) {
      for (const match of round.matches) {
        if (match.home !== code && match.away !== code) continue;
        if (isYouthMatch(match) !== youth) continue;
        if (match.goalInfo === null) continue;

        const isHome = match.home === code;
        const goalsFor = isHome ? match.goalInfo.homeGoals : match.goalInfo.awayGoals;
        const goalsAgainst = isHome ? match.goalInfo.awayGoals : match.goalInfo.homeGoals;
        const shootoutFor = isHome ? match.homePenalties : match.awayPenalties;
        const shootoutAgainst = isHome ? match.awayPenalties : match.homePenalties;

        let outcome: MatchOutcome;
        if (goalsFor === goalsAgainst && shootoutFor && shootoutAgainst) {
          outcome = countScored(shootoutFor) > countScored(shootoutAgainst) ? "win" : "loss";
        }
        else outcome = goalsFor > goalsAgainst ? "win" : goalsFor < goalsAgainst ? "loss" : "draw";

        rows.push({
          year: window.year,
          windowId: window.windowId,
          opponent: isHome ? match.away : match.home,
          home: isHome,
          goalsFor,
          goalsAgainst,
          outcome,
          // Youth matches do not move the world rankings.
          pointsChange: youth ? null : (isHome ? match.goalInfo.homeChange : match.goalInfo.awayChange),
          scheduled: false,
          penaltyShootout: shootoutFor && shootoutAgainst
            ? { goalsFor: countScored(shootoutFor), goalsAgainst: countScored(shootoutAgainst) }
            : undefined,
          match
        });
      }
    }
  }
  return rows;
}

/** Played results and future fixtures ordered by season and window, with results first in each window. */
export function getNationMatches(
  state: InternationalState, code: string, currentYear: number, options: NationMatchOptions = {}
): NationMatchRow[] {
  const rows = [...playedRows(state, code, options.team === "u20"), ...getUpcomingNationFixtures(state, code, currentYear, options)];
  return rows.sort((a, b) => compareNationMatchDates(a, b) || Number(a.scheduled) - Number(b.scheduled));
}

/** The nation a player is called up with for the open window, if any. */
export function getCallUpNation(state: InternationalState, playerID: string): string | null {
  const window = getActiveWindow(state.windows);
  if (!window) return null;
  for (const [code, ids] of Object.entries(window.callUps)) {
    if (ids.includes(playerID)) return code;
  }
  return null;
}
