import { assignPenaltyTakers } from "./matchEvents";
import type { planMatch } from "./matchEvents";
import { getPlayerName } from "../players/display";
import { getOlympicsEdition } from "./competitions/olympics";
import type { Player, TeamCategory } from "../players/types";
import { matchKits } from "../nations/matchKits";
import type { NationKitOverrides } from "../nations/jerseys";
import { resolveTwoLeggedTie, secondLegShootout, simulateFixtureResult } from "../match/fixtureResult";
import type { MatchDecider, MatchTeam, Scoreline } from "../match/types";
import { resolveAfcCupPreliminaryTie } from "./competitions/afcCup";
import { resolveAfconPreliminaryTie } from "./competitions/afcon";
import { resolveGoldCupPlayoffTie } from "./competitions/goldCup";
import { findWorldCupTie } from "./competitions/worldcup/utils";
import { setInternationalCupKnockoutWinner } from "./competitions/cupCommon";
import { getWorldCupEdition } from "./competitions/worldcup/worldCup";
import { recordWorldCupKnockoutWinner } from "./competitions/worldcup/tournament";
import { getGoldCupPlayoff } from "./competitions/goldCup";
import { getAfconQualifier } from "./competitions/afcon";
import { getAfcCupQualifier } from "./competitions/afcCup";
import { MATCH_IMPORTANCE, rankingPointChange } from "./rankings";
import type { MatchOutcome } from "./rankings";
import { createGoalInfo, getFinals, getPlayoff, getQualifying, isPlayed, setMatchWinner } from "./matchInfo";
import type { CompetitionName, InternationalMatch, InternationalState, SquadState } from "./types";
import type { InternationalCompetitionEdition } from "./competitions/cupCommon";
import type { TwoLeggedTie } from "./competitions/competitionFixtures";

const round2 = (value: number): number => Math.round(value * 100) / 100;

export function matchTeamCategory(match: InternationalMatch): TeamCategory {
  if (match.kind.startsWith("olympics")) return "olympics";
  return match.kind.startsWith("u20") ? "u20" : "senior";
}

export const isYouthMatch = (match: InternationalMatch): boolean => matchTeamCategory(match) !== "senior";

/** Senior teams use the window's call-ups. Youth teams have separate rosters. */
export function getYouthSquad(
  state: InternationalState, category: TeamCategory, season: number | undefined, code: string
): SquadState | null {
  if (category === "olympics") {
    if (season === undefined) throw new Error("Olympic fixtures require a tournament season.");
    return getOlympicsEdition(state, season).squads[code];
  }
  return category === "u20" ? state.nations[code].u20 : null;
}

const toMatchTeam = (state: InternationalState, code: string, youth = false): MatchTeam => ({
  code, overall: youth ? state.nations[code].u20.overall : state.nations[code].overall
});

export function isKnockoutMatch(match: InternationalMatch): boolean {
  if (match.nationsLeagueInfo?.playoff === "knockout") return true;
  const competition = match.competitionInformation;
  if (!competition) return false;
  switch (competition.competitionName) {
    case "worldCup":
      return competition.playoffOptions?.pathMatch !== undefined || competition.finalsInfo?.knockoutMatchId !== undefined;
    case "u20Qualifier":
      return competition.playoffOptions?.stage === "playoff";
    case "euro":
      return competition.playoffOptions?.stage === "playoff" || competition.finalsInfo?.stage === "knockout";
    default:
      return competition.finalsInfo?.stage === "knockout";
  }
}

// ---------------------------------------------------------------------------
// Two-legged ties
// ---------------------------------------------------------------------------

interface TieResolution extends MatchDecider {
  /** Records the winner in the competition that owns the tie. */
  commit: () => void;
}

type TieRef = Pick<TwoLeggedTie, "team1" | "team2" | "firstLeg">;

/** Winner by aggregate over two legs, or by a penalty shootout when level. */
function decideTie(state: InternationalState, tie: TieRef, secondLegScore: Scoreline, youth = false) {
  return resolveTwoLeggedTie(toMatchTeam(state, tie.team1, youth), toMatchTeam(state, tie.team2, youth),
    tie.firstLeg.goalInfo!, secondLegScore);
}

function assertFirstLegPlayed(tie: TieRef | undefined | null, description: string): asserts tie is TieRef {
  if (!tie || !isPlayed(tie.firstLeg)) {
    throw new Error(`${description} has no completed first leg.`);
  }
}

/** If this match is the second leg of a tracked two-legged tie, settles the tie (aggregate or shootout). */
function resolveSecondLeg(
  state: InternationalState,
  match: InternationalMatch,
  score: Scoreline
): TieResolution | null {
  const info = match.nationsLeagueInfo;
  if (info?.playoff && info.playoff !== "knockout" && info.leagueRound === 2) {
    const edition = state.nationsLeague.editions.find(item => item.id === info.leagueId);
    const tie = edition?.playoffs?.ties[info.playoff].find(item => item.secondLeg === match);
    assertFirstLegPlayed(tie, "Nations League playoff");
    const { winner, shootout } = decideTie(state, tie, score);
    return { winner, shootout, commit: () => { tie.winner = winner; } };
  }
  const goldCup = getPlayoff(match, "goldCup");
  if (goldCup?.playoffId && goldCup.tieId && goldCup.leg === 2) {
    const { playoffId, tieId } = goldCup;
    const tie = getGoldCupPlayoff(state.goldCup, playoffId).ties.find(candidate => candidate.id === tieId);
    assertFirstLegPlayed(tie, `Gold Cup playoff tie "${tieId}"`);
    const { winner, shootout } = decideTie(state, tie, score);
    return {
      winner, shootout,
      commit: () => resolveGoldCupPlayoffTie(state.goldCup, playoffId, tie.id, winner, shootout)
    };
  }
  const afcon = getQualifying(match, "afcon");
  if (afcon?.qualifierId && afcon.tieId && afcon.leg === 2) {
    const { qualifierId, tieId } = afcon;
    const tie = getAfconQualifier(state.afcon, qualifierId).preliminaryTies.find(candidate => candidate.id === tieId);
    assertFirstLegPlayed(tie, `AFCON preliminary tie "${tieId}"`);
    const { winner, shootout } = decideTie(state, tie, score);
    return {
      winner, shootout,
      commit: () => resolveAfconPreliminaryTie(state.afcon, qualifierId, tie.id, winner, shootout)
    };
  }
  const afcCup = getQualifying(match, "afcCup");
  if (afcCup?.qualifierId && afcCup.tieId && afcCup.leg === 2) {
    const { qualifierId, tieId } = afcCup;
    const tie = getAfcCupQualifier(state.afcCup, qualifierId).preliminaryTies.find(candidate => candidate.id === tieId);
    assertFirstLegPlayed(tie, `Asian Cup preliminary tie "${tieId}"`);
    const { winner, shootout } = decideTie(state, tie, score);
    return {
      winner, shootout,
      commit: () => resolveAfcCupPreliminaryTie(state.afcCup, qualifierId, tie.id, winner, shootout)
    };
  }
  const worldCupQualifying = getQualifying(match, "worldCup");
  const worldCupPlayoff = getPlayoff(match, "worldCup");
  const worldCup = worldCupQualifying ?? worldCupPlayoff;
  const worldCupEditionId = worldCupQualifying ? worldCupQualifying.qualifierId : worldCupPlayoff?.playoffId;
  if (worldCup && worldCupEditionId && worldCup.tieId && worldCup.leg === 2) {
    const edition = state.worldCup.editions.find(item => item.id === worldCupEditionId);
    const tie = edition ? findWorldCupTie(edition, worldCup.tieId) : null;
    assertFirstLegPlayed(tie, `World Cup qualifying tie "${worldCup.tieId}"`);
    const { winner, shootout } = decideTie(state, tie, score);
    return { winner, shootout, commit: () => { tie.winner = winner; } };
  }
  const u20 = getQualifying(match, "u20Qualifier");
  if (u20?.qualifierId && u20.tieId && u20.leg === 2) {
    const edition = state.u20Qualifying.editions.find(item => item.id === u20.qualifierId);
    const tie = edition?.confederations[u20.confederation ?? ""]?.ties.find(item => item.id === u20.tieId);
    assertFirstLegPlayed(tie, `U20 qualifying tie "${u20.tieId}"`);
    const { winner, shootout } = decideTie(state, tie, score, true);
    return { winner, shootout, commit: () => { tie.winner = winner; } };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Knockout winners
// ---------------------------------------------------------------------------

/** Cups whose knockout fixtures register their winner on the edition. */
const KNOCKOUT_CUPS: readonly {
  name: CompetitionName; label: string; editions: (s: InternationalState) => InternationalCompetitionEdition[]
}[] = [
  { name: "goldCup", label: "Gold Cup", editions: (s: InternationalState) => s.goldCup.editions },
  { name: "copaAmerica", label: "Copa América", editions: (s: InternationalState) => s.copaAmerica.editions },
  { name: "confedCup", label: "Confederations Cup", editions: (s: InternationalState) => s.confedCup.editions },
  { name: "olympics", label: "Olympics", editions: (s: InternationalState) => s.olympics.editions },
  { name: "u20WorldCup", label: "U20 World Cup", editions: (s: InternationalState) => s.u20WorldCup.editions },
  { name: "afcon", label: "AFCON", editions: (s: InternationalState) => s.afcon.editions },
  { name: "afcCup", label: "Asian Cup", editions: (s: InternationalState) => s.afcCup.editions },
  { name: "ofcCup", label: "OFC Cup", editions: (s: InternationalState) => s.ofcCup.editions }
];

function recordKnockoutWinner(state: InternationalState, match: InternationalMatch, winner: string): void {
  const info = match.nationsLeagueInfo;
  if (info?.playoff === "knockout") {
    const edition = state.nationsLeague.editions.find(item => item.id === info.leagueId);
    const entry = edition?.playoffs?.knockout[info.leagueRound - 1].matches.find(item => item.fixture === match);
    if (!entry) throw new Error("Unknown Nations League knockout fixture.");
    entry.winner = winner;
    return;
  }
  for (const cup of KNOCKOUT_CUPS) {
    const cupFinals = getFinals(match, cup.name);
    if (!cupFinals?.editionId || !cupFinals.knockoutMatchId) continue;
    const edition = cup.editions(state).find(candidate => candidate.id === cupFinals.editionId);
    if (!edition) throw new Error(`Unknown ${cup.label} edition "${cupFinals.editionId}".`);
    cupFinals.winner = winner;
    setInternationalCupKnockoutWinner(edition, cupFinals.knockoutMatchId, winner);
  }

  const u20 = getPlayoff(match, "u20Qualifier");
  if (u20?.stage === "playoff") {
    const edition = state.u20Qualifying.editions.find(
      item => item.id === u20.playoffId
    );

    if (u20.confederation === "CONMEBOL") {
      const knockoutMatch = edition?.confederations.CONMEBOL.knockout
        .flatMap(round => round.matches)
        .find(item => item.id === u20.knockoutMatchId);

      if (knockoutMatch) knockoutMatch.winner = winner;
    } else if (u20.confederation === "ICPO") {
      const playoffMatch = edition?.playoff
        ?.flatMap(round => round.matches)
        .find(item => item.id === u20.knockoutMatchId);

      if (playoffMatch) playoffMatch.winner = winner;
    }
  }

  const euroPlayoff = getPlayoff(match, "euro");
  const euroFinals = getFinals(match, "euro");
  if (euroPlayoff?.stage === "playoff" || euroFinals?.stage === "knockout") {
    setMatchWinner(match, winner);
    if (euroFinals?.editionId && euroFinals.knockoutMatchId) {
      const edition = state.euro.editions.find(candidate => candidate.id === euroFinals.editionId);
      if (!edition) throw new Error(`Unknown EURO edition "${euroFinals.editionId}".`);
      setInternationalCupKnockoutWinner(edition, euroFinals.knockoutMatchId, winner);
    }
  }
  const worldCupFinals = getFinals(match, "worldCup");
  if (worldCupFinals?.stage === "knockout" && worldCupFinals.editionId && worldCupFinals.knockoutMatchId) {
    const edition = getWorldCupEdition(state.worldCup, worldCupFinals.editionId);
    worldCupFinals.winner = winner;
    if (edition.tournament) recordWorldCupKnockoutWinner(edition.tournament, worldCupFinals.knockoutMatchId, winner);
  } else if (getPlayoff(match, "worldCup")?.pathMatch !== undefined) {
    setMatchWinner(match, winner);
  }
}

// ---------------------------------------------------------------------------
// Playing a match
// ---------------------------------------------------------------------------

interface PlayMatchOptions {
  homeOverall?: number;
  awayOverall?: number;
  overrides?: NationKitOverrides;
  prepared?: ReturnType<typeof planMatch<Player>>;
  noRankingPointsOnKnockoutLoss?: boolean;
}

/** Plays one fixture: simulates it, updates both nations' ranking points and records its result. */
export function playMatch(state: InternationalState, match: InternationalMatch, options: PlayMatchOptions = {}): void {
  const { homeOverall, awayOverall, overrides, prepared } = options;
  const home = state.nations[match.home];
  const away = state.nations[match.away];
  const category = matchTeamCategory(match);
  const youth = category !== "senior";
  const season = match.windowInfo?.windowYear ?? match.competitionInformation?.tournamentYear;
  const team = (code: string, overall?: number): MatchTeam => ({
    code,
    overall: overall !== undefined ? Math.max(1, overall)
      : getYouthSquad(state, category, season, code)?.overall ?? state.nations[code].overall
  });
  const homeTeam = team(match.home, homeOverall);
  const awayTeam = team(match.away, awayOverall);
  const { score, decider } = simulateFixtureResult(homeTeam, awayTeam, match.kind, isKnockoutMatch(match), match.rigged);
  const { homeGoals, awayGoals } = score;
  const tie = resolveSecondLeg(state, match, score);

  // A shootout on aggregate does not change the ranking result of a decisive second leg.
  const shootoutDecidesMatch = Boolean(decider?.shootout || (tie?.shootout && homeGoals === awayGoals));
  const homeWon = (tie?.shootout ? tie.winner : decider?.winner) === match.home;
  const homeOutcome: MatchOutcome = shootoutDecidesMatch
    ? (homeWon ? "win" : "loss")
    : homeGoals > awayGoals ? "win" : homeGoals < awayGoals ? "loss" : "draw";
  const awayOutcome: MatchOutcome = homeOutcome === "win" ? "loss" : homeOutcome === "loss" ? "win" : "draw";

  const goalInfo = createGoalInfo(homeGoals, awayGoals);
  goalInfo.kits = matchKits(match.home, match.away, overrides);
  match.goalInfo = goalInfo;
  // Youth matches do not affect the senior world rankings (their changes stay 0).
  if (!youth) {
    const importance = MATCH_IMPORTANCE[match.kind];
    const protectLoser = options.noRankingPointsOnKnockoutLoss && getFinals(match)?.stage === "knockout";
    const homeChange = rankingPointChange(home.points, away.points, importance, homeOutcome, {
      shootout: shootoutDecidesMatch, noPointLoss: protectLoser && homeOutcome === "loss"
    });
    const awayChange = rankingPointChange(away.points, home.points, importance, awayOutcome, {
      shootout: shootoutDecidesMatch, noPointLoss: protectLoser && awayOutcome === "loss"
    });
    home.points = round2(home.points + homeChange);
    away.points = round2(away.points + awayChange);
    goalInfo.homeChange = round2(homeChange);
    goalInfo.awayChange = round2(awayChange);
  }
  if (prepared && decider?.shootout) {
    assignPenaltyTakers(decider.shootout, prepared.sides, getPlayerName);
  } else if (prepared && tie?.shootout) {
    // The tie stores kicks in first-leg order. The report below reverses both kicks and takers.
    assignPenaltyTakers(tie.shootout, { home: prepared.sides.away, away: prepared.sides.home }, getPlayerName);
  }
  const penalties = decider?.shootout ?? secondLegShootout(tie?.shootout ?? null);
  match.homePenalties = penalties?.home;
  match.awayPenalties = penalties?.away;
  if (penalties?.takers) match.penaltyTakers = penalties.takers;

  tie?.commit();

  const winner = tie?.winner ?? decider?.winner;
  if (winner) recordKnockoutWinner(state, match, winner);
}
