import type { InternationalMatch } from "../international/types";
import type { CompetitionExportStage, CompetitionFile, GroupStageFormat, StageRules } from "../save/competitionFile";
import type { SquadFileRoster } from "../save/squadFile";

type DrawKey = "groups" | "ties" | "rounds" | "paths";
type StageDraw<Key extends DrawKey> = Pick<CompetitionExportStage, Key> &
  { [Other in Exclude<DrawKey, Key>]?: never };
type StageBase = Omit<CompetitionExportStage, DrawKey | "rules" | "format"> & { number: number; rules: StageRules };
export type StageDefinition = StageBase & (
  | ({ kind: "group"; format: GroupStageFormat } & StageDraw<"groups">)
  | ({ kind: "series"; format: "HA" } & StageDraw<"ties">)
  | ({ kind: "knockout"; format: "KO" | "PO" } & StageDraw<"rounds">)
  | ({ kind: "path"; format: "PO" } & StageDraw<"paths">)
);
export type ArenaCompetition = Omit<CompetitionFile, "stages"> & { stages: StageDefinition[] };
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
  status: "waiting" | "active" | "completed";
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
  squad?: SquadFileRoster;
  importedSquad?: { squad: SquadFileRoster; overall: number };
};
export type ArenaProgress =
  | { kind: "active"; index: number }
  | { kind: "completed" }
  | { kind: "preparation-failed"; index: number; error: string };
export type Arena = {
  discipline?: import("../international/types").InternationalState["discipline"];
  competition: ArenaCompetition;
  teams: Map<string, ArenaTeam>;
  playableTeams: Set<string>;
  stages: ArenaStage[];
  progress: ArenaProgress;
};
