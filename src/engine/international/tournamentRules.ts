import { advanceConfedCupRound } from "./competitions/confedCup";
import { advanceInternationalCupRound } from "./competitions/cupCommon";
import type { InternationalCompetitionEdition } from "./competitions/cupCommon";
import { advanceAfconKnockoutRound, startAfconRoundOf16 } from "./competitions/afcon";
import { advanceAfcCupKnockoutRound, startAfcCupRoundOf16 } from "./competitions/afcCup";
import { advanceOfcCupKnockoutRound, startOfcCupSemiFinals } from "./competitions/ofcCup";
import { advanceEuroKnockoutRound, startEuroRoundOf16 } from "./competitions/euros";
import { advanceTwentyFourTeamKnockout, startTwentyFourTeamRoundOf16 } from "./competitions/twentyFourTeamKnockout";
import { advanceWorldCupKnockout, startWorldCupRoundOf32 } from "./competitions/worldcup/tournament";
import type { WorldCupTournament } from "./competitions/worldcup/types";
import type { CupRoundKind, InternationalRound, InternationalState } from "./types";

export type CompetitionKey = CupRoundKind | "worldCup";
export type CupEditionLike = InternationalCompetitionEdition | WorldCupTournament;

export interface TournamentRules<Edition extends CupEditionLike> {
  name: string;
  youth: boolean;
  editions: (state: InternationalState) => Edition[];
  afterGroup: (edition: Edition) => InternationalRound | null;
  afterKnockout: (edition: Edition, roundIndex: number) => InternationalRound | null;
}

/** Used both by live progression and by predictions on a copy of an edition. */
export const COMPETITIONS: {
  [Key in CompetitionKey]: TournamentRules<Key extends "worldCup" ? WorldCupTournament : InternationalCompetitionEdition>;
} = {
  worldCup: {
    name: "World Cup",
    youth: false,
    editions: s => s.worldCup.editions.flatMap(edition => edition.tournament ? [edition.tournament] : []),
    afterGroup: startWorldCupRoundOf32,
    afterKnockout: advanceWorldCupKnockout
  },
  euro: {
    name: "EURO",
    youth: false,
    editions: s => s.euro.editions,
    afterGroup: startEuroRoundOf16,
    afterKnockout: advanceEuroKnockoutRound
  },
  copaAmerica: {
    name: "Copa América",
    youth: false,
    editions: s => s.copaAmerica.editions,
    afterGroup: edition => advanceInternationalCupRound(edition, -1, "copaAmerica"),
    afterKnockout: (edition, index) => advanceInternationalCupRound(edition, index, "copaAmerica")
  },
  goldCup: {
    name: "Gold Cup",
    youth: false,
    editions: s => s.goldCup.editions,
    afterGroup: edition => advanceInternationalCupRound(edition, -1),
    afterKnockout: (edition, index) => advanceInternationalCupRound(edition, index)
  },
  afcon: {
    name: "AFCON",
    youth: false,
    editions: s => s.afcon.editions,
    afterGroup: startAfconRoundOf16,
    afterKnockout: advanceAfconKnockoutRound
  },
  afcCup: {
    name: "Asian Cup",
    youth: false,
    editions: s => s.afcCup.editions,
    afterGroup: startAfcCupRoundOf16,
    afterKnockout: advanceAfcCupKnockoutRound
  },
  ofcCup: {
    name: "OFC Cup",
    youth: false,
    editions: s => s.ofcCup.editions,
    afterGroup: startOfcCupSemiFinals,
    afterKnockout: advanceOfcCupKnockoutRound
  },
  confedCup: {
    name: "Confederations Cup",
    youth: false,
    editions: s => s.confedCup.editions,
    afterGroup: edition => advanceConfedCupRound(edition, -1),
    afterKnockout: (edition, index) => advanceConfedCupRound(edition, index)
  },
  u20WorldCup: {
    name: "U20 World Cup",
    youth: true,
    editions: s => s.u20WorldCup.editions,
    afterGroup: edition => startTwentyFourTeamRoundOf16(edition, "u20WorldCup", "U20 World Cup"),
    afterKnockout: (edition, index) => advanceTwentyFourTeamKnockout(edition, index, "u20WorldCup", "U20 World Cup")
  }
};
