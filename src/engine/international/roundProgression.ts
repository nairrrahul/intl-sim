import { COMPETITIONS } from "./tournamentRules";
import type { CupEditionLike, TournamentRules } from "./tournamentRules";
import { advanceRegionalCupQualifier } from "./competitions/regionalCupQualifying";
import { findUpcomingWindow } from "./calendar/windows";
import { getNextCompetitionWindow } from "./calendar/windowCalendar";
import type { InternationalCompetitionEdition } from "./competitions/cupCommon";
import { completeAfconMainQualifiers, completeAfconPreliminary, getAfconQualifier } from "./competitions/afcon";
import { completeAfcCupMainQualifiers, completeAfcCupPreliminary, getAfcCupQualifier } from "./competitions/afcCup";
import { completeOfcCupQualifiers, getOfcCupQualifier } from "./competitions/ofcCup";
import {
  completeEuroMainQualifying, getEuroPlayoffFinalRound, getEuroQualifyingEdition, getEuroWindowType,
  recordEuroPlayoffRound
} from "./competitions/euroQualifiers";
import { createEuroEdition } from "./competitions/euros";
import {
  completeGoldCupPlayoff, createGoldCupEdition, getGoldCupPlayoff, getGoldCupWindowType
} from "./competitions/goldCup";
import {
  completeAfricaPlayoff, completeAfricaPreliminary, completeAfricaQualifying
} from "./competitions/worldcup/africa";
import {
  completeAsiaPreliminary, completeAsiaSecondRound, completeAsiaThirdRound, completeAsiaFourthRound, completeAsiaFifthRound
} from "./competitions/worldcup/asia";
import {
  completeConcacafPreliminary, completeConcacafSecondRound, completeConcacafThirdRound
} from "./competitions/worldcup/concacaf";
import { completeEuropePlayoff, completeEuropeQualifying } from "./competitions/worldcup/europe";
import {
  getIntercontinentalPlayoffRounds, recordIntercontinentalPlayoffRound
} from "./competitions/worldcup/intercontinental";
import {
  completeOceaniaPreliminary, completeOceaniaSecondRound, completeOceaniaThirdRound
} from "./competitions/worldcup/oceania";
import { completeSouthAmericaQualifying } from "./competitions/worldcup/southAmerica";
import type { WorldCupPhaseName } from "./competitions/worldcup/phases";
import { getWorldCupEdition } from "./competitions/worldcup/worldCup";
import { getWorldCupPathRound, recordWorldCupPathRound } from "./competitions/worldcup/utils";
import { addRoundToWindow } from "./lanes";
import { advanceNationsLeagueKnockout } from "./competitions/nationsLeaguePlayoffs";
import { getWorldRanks } from "./rankings";
import type { CupRoundKind, InternationalRound, InternationalState, RoundKind, ScheduledRound, WindowRecord } from "./types";

import { advanceU20Playoff, advanceU20ConmebolKnockout, settleU20Qualifying } from "./competitions/u20Qualifying";

/**
 * What happens once a round has been played: standings are completed, qualifying phases are
 * closed, and the next round of a knockout is drawn into the same lane of the window.
 */
export function onRoundPlayed<K extends RoundKind>(
  state: InternationalState,
  window: WindowRecord,
  round: ScheduledRound<K>,
  awardTrophy: TrophyAwarder
): void {
  const handler = HANDLERS[round.kind];
  handler?.(state, window, round, awardTrophy);
}

/** Which of a nation's teams won a trophy: its senior matchday squad or its U20 squad. */
export type TrophyTeam = "senior" | "u20";

/** Award the winning squad, including unused substitutes. */
export type TrophyAwarder = (nationCode: string, trophy: string, team: TrophyTeam) => void;

type Handler<K extends RoundKind> = (state: InternationalState, window: WindowRecord, round: ScheduledRound<K>, awardTrophy: TrophyAwarder) => void;

const addNext = (window: WindowRecord, next: InternationalRound | null): void => {
  if (next) addRoundToWindow(window, next);
};

// ---------------------------------------------------------------------------
// Tournaments (group stage + knockout rounds)
// ---------------------------------------------------------------------------

function findKnockoutRoundIndex(edition: CupEditionLike, round: ScheduledRound): number {
  return edition.knockout?.findIndex(knockoutRound =>
    knockoutRound.matches.some(match => round.matches.includes(match.fixture))
  ) ?? -1;
}

function awardTournamentTrophy(
  edition: CupEditionLike, rules: { name: string; youth: boolean }, awardTrophy: TrophyAwarder
): void {
  if (!edition.completed || !edition.winner || edition.trophyAwarded) return;
  edition.trophyAwarded = true;
  awardTrophy(edition.winner, rules.name, rules.youth ? "u20" : "senior");
}

function tournamentHandler(rules: TournamentRules<InternationalCompetitionEdition>): Handler<CupRoundKind> {
  return (state, window, round, awardTrophy) => {
    const { editionId, stage } = round;
    const edition = rules.editions(state).find(candidate => candidate.id === editionId);
    if (!edition) throw new Error(`Unknown ${rules.name} edition "${editionId}".`);

    if (stage === "group") addNext(window, rules.afterGroup(edition));
    else if (stage === "knockout") addNext(window, rules.afterKnockout(edition, findKnockoutRoundIndex(edition, round)));

    awardTournamentTrophy(edition, rules, awardTrophy);
  };
}

// ---------------------------------------------------------------------------
// Gold Cup playoff, AFCON / Asian Cup / OFC / EURO qualifying
// ---------------------------------------------------------------------------

function drawGoldCupAfterPlayoff(state: InternationalState, playoffId: string, year: number, windowId: string): void {
  const playoff = getGoldCupPlayoff(state.goldCup, playoffId);
  const tournamentWindow = findUpcomingWindow(year, windowId, (candidateYear, candidateDef) =>
    getGoldCupWindowType(candidateYear, candidateDef.id) === "GC"
  );
  if (!tournamentWindow) throw new Error(`No Gold Cup tournament window follows playoff "${playoffId}".`);
  createGoldCupEdition(
    state.goldCup, playoffId, playoff.directQualifiers,
    tournamentWindow.year, tournamentWindow.def.id, getWorldRanks(state), state.fixedCompetitionHosts
  );
}

const goldCupPlayoff: Handler<"goldCupPlayoff"> = (state, window, round) => {
  if (round.leg !== 2) return;
  const { playoffId } = round;
  if (getGoldCupPlayoff(state.goldCup, playoffId).completed) return;
  completeGoldCupPlayoff(state.goldCup, playoffId);
  drawGoldCupAfterPlayoff(state, playoffId, window.year, window.windowId);
};

const afconQualifier: Handler<"afconQualifier"> = (state, window, round) => {
  const qualifier = getAfconQualifier(state.afcon, round.afconQualifierId);
  advanceRegionalCupQualifier(qualifier, round.afconStage, round.afconRound,
    () => completeAfconPreliminary(state.afcon, qualifier.id, window.year, window.windowId, getWorldRanks(state)),
    () => completeAfconMainQualifiers(state.afcon, qualifier.id, window.year, window.windowId, getWorldRanks(state)));
};

const afcCupQualifier: Handler<"afcCupQualifier"> = (state, window, round) => {
  const qualifier = getAfcCupQualifier(state.afcCup, round.afcCupQualifierId);
  advanceRegionalCupQualifier(qualifier, round.afcCupStage, round.afcCupRound,
    () => completeAfcCupPreliminary(state.afcCup, qualifier.id, window.year, window.windowId, getWorldRanks(state)),
    () => completeAfcCupMainQualifiers(state.afcCup, qualifier.id, window.year, window.windowId, getWorldRanks(state)));
};

const ofcCupQualifier: Handler<"ofcCupQualifier"> = (state, window, round) => {
  const qualifier = getOfcCupQualifier(state.ofcCup, round.ofcCupQualifierId);
  qualifier.roundsPlayed++;
  if (qualifier.roundsPlayed === 10) {
    completeOfcCupQualifiers(state.ofcCup, qualifier.id, window.year, window.windowId, getWorldRanks(state));
  }
};

const euroQualifier: Handler<"euroQualifier"> = (state, window, round) => {
  const qualifier = getEuroQualifyingEdition(state.euroQualifiers, round.euroQualifierId);

  if (round.euroStage === "qualifying") {
    qualifier.roundsPlayed++;
    if (qualifier.roundsPlayed === 10) {
      completeEuroMainQualifying(qualifier, state.nationsLeague.editions, getWorldRanks(state));
    }
  } else if (round.euroStage === "playoff") {
    const playoffsComplete = recordEuroPlayoffRound(qualifier, round.matches);
    if (!playoffsComplete && qualifier.playoffRoundsPlayed === 1) {
      addRoundToWindow(window, getEuroPlayoffFinalRound(qualifier, window.year, window.windowId));
    } else if (playoffsComplete) {
      const tournamentWindow = getNextCompetitionWindow(window.year, window.windowId, (year, id) =>
        getEuroWindowType(year, id) === "EURO"
      );
      createEuroEdition(
        state.euro,
        qualifier,
        qualifier.playoffPaths.map(path => {
          const final = path.bracket.rounds[1]?.[0];
          if (!final?.winner) throw new Error(`EURO playoff Path ${path.name} has no winner.`);
          return final.winner;
        }),
        tournamentWindow,
        getWorldRanks(state)
      );
    }
  }
};

// ---------------------------------------------------------------------------
// World Cup
// ---------------------------------------------------------------------------

const worldCupQualifier: Handler<"worldCupQualifier"> = (state, window, round) => {
  const edition = getWorldCupEdition(state.worldCup, round.worldCupEditionId);
  const phaseName = round.worldCupPhase;
  const region = phaseName === "ICPO"
    ? edition.intercontinental
    : Object.values(edition.regions).find(item => item.phases[phaseName]);
  const phase = region?.phases[phaseName];
  if (!phase) throw new Error(`Unknown World Cup qualifying phase "${phaseName}".`);
  if (phase.completed) return;
  edition.seedRanks = getWorldRanks(state);

  if (phase.format === "groups") {
    phase.roundsPlayed++;
    const totalRounds = Math.max(...phase.groups.map(group => group.matches.length));
    if (phase.roundsPlayed < totalRounds) return;
    phase.completed = true;
    const completeGroupPhase: Partial<Record<WorldCupPhaseName, () => void>> = {
      SAWCQ: () => completeSouthAmericaQualifying(edition),
      CAFWCQ: () => completeAfricaQualifying(edition, window.year, window.windowId),
      CCWCQ2: () => completeConcacafSecondRound(edition),
      CCWCQ3: () => completeConcacafThirdRound(edition),
      AFCWCQ2: () => completeAsiaSecondRound(edition),
      AFCWCQ3: () => completeAsiaThirdRound(edition, window.year, window.windowId),
      AFCWCQ4: () => completeAsiaFourthRound(edition, window.year, window.windowId),
      OFCWCQ2: () => completeOceaniaSecondRound(edition, window.year, window.windowId),
      UEFAWCQM: () => completeEuropeQualifying(edition, state.nationsLeague.editions, getWorldRanks(state))
    };
    completeGroupPhase[phaseName]?.();
  } else if (phase.format === "ties" && round.worldCupRound === 2) {
    if (phase.ties.some(tie => tie.winner === null)) {
      throw new Error(`World Cup qualifying ties in ${phaseName} have not all completed.`);
    }
    phase.completed = true;
    const completeTiePhase: Partial<Record<WorldCupPhaseName, () => void>> = {
      CCWCQ1: () => completeConcacafPreliminary(edition),
      AFCWCQ1: () => completeAsiaPreliminary(edition),
      AFCWCQ4: () => completeAsiaFourthRound(edition, window.year, window.windowId),
      AFCWCQ5: () => completeAsiaFifthRound(edition),
      CAFWCQ1: () => completeAfricaPreliminary(edition),
      CAFWCQP: () => completeAfricaPlayoff(edition),
      OFCWCQ3: () => completeOceaniaThirdRound(edition)
    };
    completeTiePhase[phaseName]?.();
  } else if (phase.format === "paths") {
    const pathsComplete = phaseName === "ICPO"
      ? recordIntercontinentalPlayoffRound(edition, round.matches)
      : recordWorldCupPathRound(phase, round.matches);
    if (pathsComplete) {
      const completePathPhase: Partial<Record<WorldCupPhaseName, () => void>> = {
        OFCWCQ1: () => completeOceaniaPreliminary(edition),
        OFCWCQ3: () => completeOceaniaThirdRound(edition),
        CAFWCQP: () => completeAfricaPlayoff(edition),
        UEFAWCQP: () => completeEuropePlayoff(edition)
      };
      completePathPhase[phaseName]?.();
    } else {
      const next = phaseName === "ICPO"
        ? getIntercontinentalPlayoffRounds(edition, window.year, window.windowId)[0] ?? null
        : getWorldCupPathRound(phase, edition.id, phaseName, window.year, window.windowId);
      addNext(window, next);
    }
  }
};

const worldCupFinals: Handler<"worldCup"> = (state, window, round, awardTrophy) => {
  const edition = getWorldCupEdition(state.worldCup, round.worldCupEditionId);
  const tournament = edition.tournament;
  if (!tournament) return;

  const rules = COMPETITIONS.worldCup;
  if (round.worldCupStage === "group" && round.worldCupRound === 3) {
    addNext(window, rules.afterGroup(tournament));
  } else if (round.worldCupStage === "knockout") {
    addNext(window, rules.afterKnockout(tournament, findKnockoutRoundIndex(tournament, round)));
  }

  awardTournamentTrophy(tournament, rules, awardTrophy);
};

/** After a U20 qualifying round: work out who has qualified, and run the intercontinental playoff. */
const u20Qualifier: Handler<"u20Qualifier"> = (state, window, round) => {
  if (round.stage === "empty") return;
  const edition = state.u20Qualifying.editions.find(item => item.id === round.editionId);
  if (!edition) return;

  if (round.stage === "playoff") {
    if (round.confederation === "CONMEBOL") {
      addNext(window, advanceU20ConmebolKnockout(edition));
    } else if (round.confederation === "ICPO") {
      addNext(window, advanceU20Playoff(edition, window.windowId));
    }
  }

  settleU20Qualifying(edition);
};

const HANDLERS: { [Kind in RoundKind]: Handler<Kind> | undefined } = {
  friendly: undefined,
  nationsLeague: (state, window, round, awardTrophy) => {
    if (round.playoff !== "knockout") return;
    const id = round.matches[0].nationsLeagueInfo!.leagueId;
    const edition = state.nationsLeague.editions.find(item => item.id === id)!;
    const playoffs = edition.playoffs!;
    if (playoffs.finalRanking) return;
    const next = advanceNationsLeagueKnockout(edition);
    if (next) return addNext(window, next);
    const winner = edition.playoffs!.finalRanking![0];
    awardTrophy(winner, "UEFA Nations League", "senior");
  },
  u20Qualifier,
  goldCupPlayoff,
  goldCup: tournamentHandler(COMPETITIONS.goldCup),
  copaAmerica: tournamentHandler(COMPETITIONS.copaAmerica),
  confedCup: tournamentHandler(COMPETITIONS.confedCup),
  u20WorldCup: tournamentHandler(COMPETITIONS.u20WorldCup),
  afconQualifier,
  afcon: tournamentHandler(COMPETITIONS.afcon),
  afcCupQualifier,
  afcCup: tournamentHandler(COMPETITIONS.afcCup),
  ofcCupQualifier,
  ofcCup: tournamentHandler(COMPETITIONS.ofcCup),
  euroQualifier,
  euro: tournamentHandler(COMPETITIONS.euro),
  worldCupQualifier,
  worldCup: worldCupFinals
};
