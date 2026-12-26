import type { InternationalMatch } from "../engine/international/types";
import type { KnockoutRound, TwoLeggedTie, TwoLeggedTieWithPenalties } from "../engine/international/competitions/competitionFixtures";
import type { Shootout } from "../engine/match/types";
import type { CupSnap, EuroTieSnap, ScoreSnap, TeamRef } from "./bracketTypes";

interface KnockoutView {
  teams: string[];
  knockout: KnockoutRound[] | null;
  completed: boolean;
  winner: string | null;
  runnerUp: string | null;
}

function toTeamRef(code: string, edition: KnockoutView): TeamRef {
  return { id: edition.teams.indexOf(code) + 1, name: code, countrycode: code };
}

export function knockoutSnapshot(edition: KnockoutView, firstMatchday: number): CupSnap {
  return {
    rounds: (edition.knockout ?? []).map((round, roundIndex) => ({
      round: roundIndex + 1,
      label: round.label,
      matchday: roundIndex + firstMatchday,
      matches: round.matches.map(match => ({
        id: match.id,
        home: toTeamRef(match.home, edition),
        away: toTeamRef(match.away, edition),
        score: scoreSnapshot(match.fixture),
        winner: match.winner ? toTeamRef(match.winner, edition) : null,
        bye: false,
        fixture: match.fixture
      }))
    })),
    complete: edition.completed,
    winner: edition.winner ? toTeamRef(edition.winner, edition) : null,
    runnerUp: edition.runnerUp ? toTeamRef(edition.runnerUp, edition) : null
  };
}

export function scoreSnapshot(match: InternationalMatch): ScoreSnap | null {
  const score = match.goalInfo;
  if (!score) return null;
  return {
    h: score.homeGoals, a: score.awayGoals,
    ...(match.homePenalties && match.awayPenalties ? {
      ph: match.homePenalties.filter(kick => kick === "O").length,
      pa: match.awayPenalties.filter(kick => kick === "O").length
    } : {})
  };
}

/** Both leg scores are displayed in the first leg's home/away order. */
export function twoLeggedTieSnapshot(
  id: string, firstLeg: InternationalMatch, secondLeg: InternationalMatch, home: TeamRef, away: TeamRef,
  winner?: string | null, penalties?: Shootout | null
): EuroTieSnap {
  const first = scoreSnapshot(firstLeg);
  const second = scoreSnapshot(secondLeg);
  // Some historical editions store the shootout on the tie, already in first-leg order.
  const tiebreak = penalties === undefined
    ? second?.ph !== undefined ? { h: 0, a: 0, ph: second.pa, pa: second.ph } : null
    : penalties ? {
      h: 0, a: 0,
      ph: penalties.home.filter(kick => kick === "O").length,
      pa: penalties.away.filter(kick => kick === "O").length
    } : null;
  return {
    id, home, away, bye: false, fixtures: [firstLeg, secondLeg],
    legs: [
      ...(first ? [{ matchday: 1, score: first }] : []),
      ...(second ? [{ matchday: 2, score: { h: second.a, a: second.h } }] : [])
    ],
    aggregate: first && second ? { h: first.h + second.a, a: first.a + second.h } : null,
    tiebreak,
    winner: winner ? winner === (home.countrycode ?? firstLeg.home) ? home : away : null
  };
}

export function internationalTieSnapshot(tie: TwoLeggedTie & Partial<Pick<TwoLeggedTieWithPenalties, "penalties">>): EuroTieSnap {
  const home = { id: 1, name: tie.team1, countrycode: tie.team1 };
  const away = { id: 2, name: tie.team2, countrycode: tie.team2 };
  return twoLeggedTieSnapshot(tie.id, tie.firstLeg, tie.secondLeg, home, away, tie.winner, tie.penalties);
}
