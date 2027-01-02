import type { Bracket } from "../../../shared/bracketTypes";
import type { InternationalCompetitionGroup } from "../cupCommon";
import type { TwoLeggedTie } from "../competitionFixtures";
import type { KnockoutProgress } from "../knockoutProgression";
import type { InternationalMatch, PredictedTier, StatLeaders } from "../../types";

export type WorldCupConfederation = "UEFA" | "CONCACAF" | "CONMEBOL" | "OFC" | "AFC" | "CAF" | "ICPO";

export type WorldCupTie = TwoLeggedTie;

export interface WorldCupPath {
  name: string;
  teams: string[];
  bracket: Bracket<string>;
  results: Record<string, { homeGoals: number; awayGoals: number; homePenalties?: string[]; awayPenalties?: string[]; /** The played match (for its match report). */ fixture?: InternationalMatch }>;
}

interface WorldCupPhaseResults {
  /** Rank snapshot used for this stage's draw, when recorded. */
  seedRanks?: Record<string, number>;
  realLifeDraw?: boolean;
  nationsLeagueRanks?: Record<string, number>;
  /** UEFA Swiss group assignments and original draw pots, by qualifying league. */
  uefaLeagues?: Record<"A" | "B", { groups: string[]; pots: string[][] }>;
  roundsPlayed: number;
  completed: boolean;
  qualifiers: string[];
  playoffTeams: string[];
  bottomSeeds: string[];
  playoffRoundsPlayed: number;
  playoffComplete: boolean;
}

export type WorldCupPhase = WorldCupPhaseResults & (
  | { format: "groups"; groups: InternationalCompetitionGroup[]; ties: []; paths: [] }
  | { format: "ties"; groups: []; ties: WorldCupTie[]; paths: [] }
  | { format: "paths"; groups: []; ties: []; paths: WorldCupPath[] }
  | { format: "bye"; groups: []; ties: []; paths: []; completed: true }
);

export interface WorldCupRegionalQualifying {
  confederation: WorldCupConfederation;
  teams: string[];
  phases: Record<string, WorldCupPhase>;
  qualified: string[];
  intercontinental: string[];
  playoffQualifiers: string[];
  playoffBottomSeeds: string[];
}

export interface WorldCupTournament extends KnockoutProgress {
  id: string;
  year: number;
  hosts: string[];
  teams: string[];
  pots: string[][];
  seedRanks: Record<string, number>;
  groups: InternationalCompetitionGroup[];
  trophyAwarded?: boolean;
  predictedRanking?: PredictedTier[];
  actualRanking?: PredictedTier[];
  statLeaders?: StatLeaders;
  youthRatingImpactApplied?: boolean;
  playoffTeams: string[];
}

export interface WorldCupEdition {
  afcFormat: "threeRounds" | "fiveRounds";
  /** Round 2 uses four-team home-and-away groups, or five-team groups in older editions. */
  concacafRound2GroupSize: 4 | 5;
  id: string;
  year: number;
  hosts: string[];
  blockedConfederations: WorldCupConfederation[];
  seedRanks: Record<string, number>;
  regions: Record<Exclude<WorldCupConfederation, "ICPO">, WorldCupRegionalQualifying>;
  intercontinental: WorldCupRegionalQualifying;
  tournament: WorldCupTournament | null;
}

export interface WorldCupState {
  editions: WorldCupEdition[];
}
