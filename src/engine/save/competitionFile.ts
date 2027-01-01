import type { WindowOptions } from "../international/types";

export type GroupStageFormat = "GROUP" | "GROUPHA" | "SWISS";
export type StageFormat = GroupStageFormat | "HA" | "PO" | "KO";
export type Seeds = Record<string, number>;

export interface CompetitionFixture {
  id?: string;
  home: string;
  away: string;
  kind: string;
  window?: WindowOptions | null;
  neutral?: boolean;
  rankingImportance?: number | null;
}

export type GroupDraw = { name: string; teams: string[]; matchdays: CompetitionFixture[][] };
export type SeriesTie = { id: string; teams: string[]; legs: [CompetitionFixture, CompetitionFixture] };
export type KnockoutRound = { label: string; fixtures: CompetitionFixture[] };
export type PathSlot = { id: string; sources: string[]; home?: string | null; away?: string | null };
export type PathDraw = { name: string; teams: string[]; rounds: PathSlot[][] };

export const ENTRANT_SELECTORS = ["tieWinners", "pathWinner", "topTwoPerGroup", "bestRunnersUp", "runnersUp", "uefaPlayoffTeams"] as const;
export type EntrantSelector = typeof ENTRANT_SELECTORS[number];
export type EntrantSource = string | { stage: string; take: EntrantSelector };
export const STANDING_CRITERIA = ["points", "goalDifference", "goalsFor", "seedRank", "countryCode", "drawOrder"] as const;
export type StandingCriterion = typeof STANDING_CRITERIA[number];

export interface QualificationRules {
  perGroup?: number;
  groupWinners?: boolean;
  runnersUp?: number;
  bestRunnersUp?: number;
  bestThirds?: number;
  bestFourthPlaces?: number;
  autoQualified?: string[];
  top?: number;
  nextToIntercontinental?: number;
  nextToRound?: number;
  tieWinners?: boolean;
  direct?: number;
  intercontinental?: number;
}

export interface StageRules {
  groupCount?: number;
  groupCandidates?: Record<string, string[]>;
  points?: { win: number; draw: number; loss: number };
  tieBreakers?: StandingCriterion[];
  advance?: { perGroup: number; bestThirds?: number; to?: string };
  qualifies?: QualificationRules;
  uefaLeagues?: { A: string[]; B: string[]; direct: number };
  entrantsFrom?: EntrantSource[];
  fixedEntrants?: string[];
  from?: string;
  take?: EntrantSelector;
  fillRemainingEntrants?: { ranking: "nationsLeague"; exclude: string[]; bottomSeeds: true };
  entrants?: number;
  pathCount?: number;
  matchKind?: string;
  firstRoundPairings?: string[][];
  firstRoundSeeding?: { by: "u20Overall"; pairs: [number, number][] };
  thirdPlaceAssignments?: Record<string, string>;
  thirdPlaceTieBreakers?: StandingCriterion[];
  thirdPlaceMatch?: boolean;
  winnersToIntercontinental?: boolean;
  tieWinnersQualify?: boolean;
  winnerQualifies?: boolean;
  winnerPerPath?: boolean;
  autoQualified?: string[];
  runnerUpTo?: string;
  winnerAdvancesTo?: string;
  bestRunnerUpTo?: string;
  promotion?: number;
  relegation?: number;
  // These fields describe the original competition draw in version 1 exports.
  legs?: 1 | 2;
  legsPerPair?: 1 | 2;
  tiebreak?: "aggregateThenPenalties" | "penalties";
  byeAdvances?: true;
  bracketSeeding?: "balanced";
  teamsPerGroup?: number;
  draw?: string;
  neutral?: boolean;
  laterPairings?: "adjacentWinners";
  assignmentKey?: "sortedThirdPlaceGroupLetters";
  assignmentIndexBase?: 0;
  nationsLeagueEditionId?: string;
  playoff?: { perGroupPlace: number; includeRemainingRunnerUp: boolean; to: string };
  bestRunnersUp?: { count: number; to: string };
  runnersUpTo?: string;
  crossGroupOrder?: ("groupPlace" | StandingCriterion)[];
  divisionOrder?: ("groupPlace" | StandingCriterion)[];
  confederationSeparation?: "when possible";
  pairings?: "highestAgainstLowest" | "outerByStanding" | "adjacentByStanding";
}

export interface StageSeeding {
  ranks?: Seeds;
  standingsRanks?: Seeds;
  pots?: string[][];
  nationsLeagueRanks?: Seeds;
  bottomSeeds?: string[];
  source?: string;
  /** Rank bands for a future draw whose complete field is not known yet. */
  potRankRanges?: { first: number; last: number }[];
}

export interface CompetitionExportStage {
  id: string;
  label: string;
  format: StageFormat;
  drawn: boolean;
  teams: string[];
  groups?: GroupDraw[];
  ties?: SeriesTie[];
  rounds?: KnockoutRound[];
  paths?: PathDraw[];
  seeding?: StageSeeding;
  rules?: StageRules;
}

export interface CompetitionFileTeam {
  code: string;
  name: string;
  confederation?: string | null;
  overall: number | null;
}

export interface CompetitionFile {
  format: "international-soccer-simulator-competition";
  version: 1;
  scope: "competition" | "stage";
  code: string;
  editionId: string;
  seasonYear: number;
  tournamentYear: number;
  hosts: string[];
  teamCategory: import("../players/types").TeamCategory;
  ratingsAsOf?: "export";
  teams: CompetitionFileTeam[];
  stages: (CompetitionExportStage & { number: number })[];
}
