import { WORLD_CUP_OPEN_QUALIFYING_STAGES, WORLD_CUP_PHASE_NAMES } from "./competitions/worldcup/phases";
import type { CompetitionOptions } from "./types";

export type CompetitionPhase = "qualifying" | "playoff" | "finals";

const FINALS_STAGES = ["group", "knockout"] as const;
const PRELIMINARY_AND_MAIN = ["preliminary", "main"] as const;

const COMPETITION_STAGES = {
  goldCup: { playoff: ["playoff"], finals: FINALS_STAGES },
  copaAmerica: { finals: FINALS_STAGES },
  confedCup: { finals: FINALS_STAGES },
  olympics: { finals: FINALS_STAGES },
  u20WorldCup: { finals: FINALS_STAGES },
  u20Qualifier: { qualifying: ["group", "tie"], playoff: ["playoff"] },
  afcon: { qualifying: PRELIMINARY_AND_MAIN, finals: FINALS_STAGES },
  afcCup: { qualifying: PRELIMINARY_AND_MAIN, finals: FINALS_STAGES },
  ofcCup: { qualifying: ["qualifying"], finals: FINALS_STAGES },
  euro: { qualifying: ["qualifying"], playoff: ["playoff"], finals: FINALS_STAGES },
  worldCup: { qualifying: WORLD_CUP_OPEN_QUALIFYING_STAGES, playoff: WORLD_CUP_PHASE_NAMES, finals: FINALS_STAGES }
} as const satisfies Record<string, Partial<Record<CompetitionPhase, readonly string[]>>>;

export type CompetitionName = keyof typeof COMPETITION_STAGES;

type StageTable = {
  [Name in CompetitionName]: {
    [Phase in CompetitionPhase]: typeof COMPETITION_STAGES[Name] extends Record<Phase, readonly (infer Stage extends string)[]>
      ? Stage : never
  };
};

export type CompetitionStage<Phase extends CompetitionPhase, Name extends CompetitionName = CompetitionName> = StageTable[Name][Phase];

/** The single phase a competition record is in, or null if it is in none or several (invalid). */
export function getCompetitionPhase(info: CompetitionOptions): CompetitionPhase | null {
  const phases: CompetitionPhase[] = [];
  if (info.qualifyingInfo) phases.push("qualifying");
  if (info.playoffOptions) phases.push("playoff");
  if (info.finalsInfo) phases.push("finals");
  return phases.length === 1 ? phases[0] : null;
}

/** Every problem found with a match's competition metadata (empty when it is valid). */
export function validateCompetitionInformation(info: CompetitionOptions): string[] {
  const problems: string[] = [];
  const phase = getCompetitionPhase(info);
  if (!Object.hasOwn(COMPETITION_STAGES, info.competitionName)) return [`unknown competition "${info.competitionName}"`];
  const stages: Partial<Record<CompetitionPhase, readonly string[]>> = COMPETITION_STAGES[info.competitionName];
  if (!Number.isInteger(info.tournamentYear)) problems.push(`tournament year "${info.tournamentYear}" is not a year`);
  if (phase === null) {
    problems.push("a match must belong to exactly one of qualifying, playoff or finals");
    return problems;
  }

  const details = info.qualifyingInfo ?? info.playoffOptions ?? info.finalsInfo!;
  const allowed = stages[phase];
  if (!allowed) problems.push(`${info.competitionName} has no ${phase} matches`);
  else if (!allowed.includes(details.stage)) problems.push(`"${details.stage}" is not a ${info.competitionName} ${phase} stage`);

  if (phase === "finals" && "leg" in details) problems.push("finals matches are single-legged and cannot carry a leg");
  if (phase !== "finals") {
    const tied = details as { tieId?: string; leg?: number };
    if (tied.leg !== undefined && tied.leg !== 1 && tied.leg !== 2) problems.push(`leg "${tied.leg}" must be 1 or 2`);
    if (tied.leg !== undefined && tied.tieId === undefined) problems.push("a leg needs the tie it belongs to");
  }
  return problems;
}

/** Throws when a match's competition metadata is invalid. */
export function assertValidCompetitionInformation(info: CompetitionOptions): void {
  const problems = validateCompetitionInformation(info);
  if (problems.length > 0) {
    throw new Error(`Invalid ${info.competitionName} match metadata: ${problems.join("; ")}.`);
  }
}
