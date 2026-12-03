import type { InternationalMatch } from "../international/types";
import type { ArenaCompetition, ArenaSquad } from "./imports";

export type StageDefinition = ArenaCompetition["stages"][number];
export type ArenaMatch = InternationalMatch & {
  id: string;
  group?: string;
  path?: string;
  tie?: string;
  decider?: boolean;
  thirdPlace?: boolean;
  winner?: string;
};
export type ArenaDay = { label: string; matches: ArenaMatch[] };
export type ArenaStage = {
  definition: StageDefinition;
  days: ArenaDay[];
  groups: { name: string; teams: string[] }[];
  teams: string[];
  day: number;
  finished: boolean;
  winners: string[];
  runnersUp: string[];
  qualified: string[];
  playoffs: string[];
  promoted: string[];
  relegated: string[];
  paths?: StageDefinition["paths"];
  pathBottomSeeds?: string[];
  pathRound: number;
  pathWinners: Map<string, string>;
};
export type ArenaTeam = ArenaCompetition["teams"][number] & {
  overall: number;
  squad?: ArenaSquad;
  importedSquad?: { squad: ArenaSquad; overall: number };
};
export type Arena = {
  competition: ArenaCompetition;
  teams: Map<string, ArenaTeam>;
  stages: ArenaStage[];
  active: number;
};
