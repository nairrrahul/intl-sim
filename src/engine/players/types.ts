export type Position =
  | "GK" | "RB" | "CB" | "LB" | "CDM" | "CM" | "CAM"
  | "RM" | "LM" | "RW" | "LW" | "ST";

export type PositionGroup = "GK" | "DEF" | "MID" | "FWD";

export type PlayerType = "NORMAL" | "LATE BLOOMER" | "PRODIGY" | "BURNOUT";

export interface PeakRange {
  start: number;
  end: number;
}

export interface SecondPosition {
  position: Position;
  overall: number;
}

/** One row of a player's season-by-season history (state at the start of a season, plus the caps won in it). */
export interface ProgressionEntry {
  year: number;
  age: number;
  overall: number;
  potential: number;
  /** Caps won during the season. Rows are only added while the player is active. */
  caps: number;
  u20Caps: number; 
  goals: number;
  assists: number;
  /** Clean sheets kept (goalkeepers only). */
  cleanSheets: number;
  yellowCards?: number;
  redCards?: number;
  /** Trophies won with the national team during the season (competition names). */
  trophies: string[];
}

export type CommitmentRule =
  | "legacy"
  | "manual"
  | "senior-cap"
  | "clear-path"
  | "high-performer"
  | "high-performer-deadline"
  | "voluntary"
  | "expedited"
  | "age-24-eligibility"
  | "age-24-fringe"
  | "late-review"
  | "age-27-fallback"
  | "age-28-deadline"
  | "age-28-roster-safety";

export type LiveCommitmentRule = Exclude<CommitmentRule, "legacy">;
export type AutomaticCommitmentRule = Exclude<LiveCommitmentRule, "manual" | "senior-cap">;

export interface InternationalCommitment {
  nationCode: string;
  year: number | null;
  age: number | null;
  rule: CommitmentRule;
}

export type TeamCategory = "senior" | "u20" | "olympics";

export interface PlayerRecentGame {
  card?: "yellow" | "secondYellow" | "red";
  opponentNationCode: string;
  /** The match window's month and calendar year. Older saves may lack this. */
  windowLabel?: string;
  minutesPlayed: number;
  category: TeamCategory;
  competitionKind: string;
}

/** Persistent state for a dual-national player's senior-team choice. */
export interface NationalityDecision {
  generationYear: number;
  /** Zero-based index of the first international window after generation. */
  generationWindowOrdinal: number;
  generationOverall: number;
  generationPotential: number;
  initialPrimaryPreference: number;
  /** Base share while undecided, then the final adjusted share once committed. */
  primaryPreference: number;
  initialOpportunityDelta: number;
  persuasionNetLogOdds: number;
  persuasionAttempts: Record<string, number>;
  eligibilityObservations: Record<string, number>;
  /** The nation that met the 78% preference threshold in each of the last 12 windows, or null. */
  preferenceHistory: (string | null)[];
  /** Consecutive windows above 90% for the same nation. Absent in older saves. */
  strongPreferenceStreak?: { nationCode: string; windows: number };
  annualPreferenceLeader: string | null;
  annualPreferenceLeaderYears: number;
  primaryYouthCapsCounted: number;
  commitment: InternationalCommitment | null;
}

export interface Player {
  id: string;
  firstName: string;
  lastName: string;
  /** Name the player is known by (e.g. "Neymar"); shown instead of first + last name when set. */
  commonName: string | null;
  primaryNationality: string;
  secondaryNationality: string | null;
  /** Null for single-nation players; new dual-national newgens begin undecided. */
  nationalityDecision: NationalityDecision | null;
  /** Lifetime senior appearances attributed to the nation represented. */
  seniorCapsByNation: Record<string, number>;
  /** Lifetime U20 appearances attributed to the nation represented. */
  youthCapsByNation: Record<string, number>;
  /** The five most recent international matches in which the player appeared. */
  recentGames: PlayerRecentGame[];
  age: number;
  overall: number;
  potential: number;
  position: Position;
  secondPositions: SecondPosition[];
  playerType: PlayerType | null;
  peakRange: PeakRange | null;
  progression: ProgressionEntry[];
  /** Total senior caps across every national team represented. */
  caps: number;
  /** Total U20 appearances across every youth national team represented. */
  u20Caps: number;
  isShortlisted: boolean;
  /** Season year at the end of which the player retires (null = not retiring). */
  retirementYear: number | null;
  isRetired: boolean;
}

export type DualNationalPlayer = Player & { secondaryNationality: string };
