import type { InternationalState } from "../international/types";
import type { DrawRequest } from "../international/groupRigging";
import type { Player } from "../players/types";
import type { YearlyAwards } from "../players/awards";
import type { NationKitOverrides } from "../nations/jerseys";

export interface AssociationChange {
  playerId: string;
  playerName: string;
  age: number;
  overall: number | null;
  originalNation: string;
  newNation: string;
  year: number;
}

export interface MatchModalOptions {
  viewYellowCards: boolean;
  viewAllSubstitutions: boolean;
  generateMatchMomentumGraph: boolean;
}

export function createMatchModalOptions(): MatchModalOptions {
  return { viewYellowCards: false, viewAllSubstitutions: false, generateMatchMomentumGraph: false };
}

interface ExtraRegensSettings {
  enabled: boolean;
  nationCodes: string[];
}

export function createExtraRegensSettings(): ExtraRegensSettings {
  return {
    enabled: false,
    nationCodes: ["FRA", "GER", "USA", "CAN", "POR", "ESP", "ITA", "ENG", "SWE", "NED", "BEL"]
  };
}

/** The whole simulated world: the current season year, national teams and competitions, and the player pool. */
export interface World {
  /** Start year of the current season (2026 = the 2026-27 season). */
  year: number;
  international: InternationalState;
  players: Player[];
  /** Counter used to allocate unique player IDs. */
  nextPlayerSeq: number;
  /** God Mode: unlocks editing (youth ratings, players, formations) and rigging matches. */
  godMode: boolean;
  groupDrawRequests: DrawRequest[];
  realLifeGroups: boolean;
  realAfconQualifying: boolean;
  noRankingPointsOnKnockoutLoss: boolean;
  /** Whether future newgen intakes receive randomly selected superstar boosts. */
  superstarRegens: boolean;
  extraRegens: ExtraRegensSettings;
  matchModalOptions: MatchModalOptions;
  yearlyAwards: YearlyAwards;
  /** Switches are retained even if the retired player is later pruned. */
  associationChanges: AssociationChange[];
  /** Custom kits by nation code. Unedited nations use the bundled kits. */
  nationKitOverrides: NationKitOverrides;
}
