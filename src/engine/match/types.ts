/** The only things the match engine needs to know about a side. */
export interface MatchTeam {
  /** Three-letter nation code. */
  code: string;
  overall: number;
}

export interface Scoreline {
  homeGoals: number;
  awayGoals: number;
}

export interface Shootout {
  home: string[];
  away: string[];
}

export interface MatchDecider {
  winner: string;
  shootout: Shootout | null;
}

export interface FixtureResult {
  score: Scoreline;
  decider: MatchDecider | null;
}

export interface MatchResult {
  homeGoalInfo: {
    homeTeam: MatchTeam;
    homeGoals: number;
    penalties: string[] | null;
  };
  awayGoalInfo: {
    awayTeam: MatchTeam;
    awayGoals: number;
    penalties: string[] | null;
  };
}
