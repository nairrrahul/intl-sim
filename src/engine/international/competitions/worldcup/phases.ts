/**
 * Window types that belong to the World Cup (qualifying phases, intercontinental play-off, finals).
 * This is the existing World Cup phase configuration: stage identifiers on World Cup matches are validated against it.
 */
export const WORLD_CUP_OPEN_QUALIFYING_STAGES = [
  "SAWCQ", "CAFWCQ1", "CAFWCQ", "CCWCQ1", "CCWCQ2", "CCWCQ3",
  "AFCWCQ1", "AFCWCQ2", "AFCWCQ3", "AFCWCQ4", "AFCWCQ5", "OFCWCQ1", "OFCWCQ2", "OFCWCQ3", "UEFAWCQM"
] as const;

/** Phases that are only ever played as play-offs. */
const PLAYOFF_ONLY_STAGES = ["UEFAWCQP", "CAFWCQP", "ICPO"] as const;
export const WORLD_CUP_PLAYOFF_ONLY_PHASES: ReadonlySet<string> = new Set(PLAYOFF_ONLY_STAGES);

export const WORLD_CUP_PHASE_NAMES = [...WORLD_CUP_OPEN_QUALIFYING_STAGES, ...PLAYOFF_ONLY_STAGES] as const;
export type WorldCupPhaseName = typeof WORLD_CUP_PHASE_NAMES[number];
export type WorldCupWindowType = WorldCupPhaseName | "WC";
export const WORLD_CUP_WINDOW_TYPES: ReadonlySet<string> = new Set([...WORLD_CUP_PHASE_NAMES, "WC"]);

/** Every phase a World Cup qualifying or play-off match can carry as its stage (everything but the finals). */
export const WORLD_CUP_QUALIFYING_PHASES: ReadonlySet<string> = new Set(WORLD_CUP_PHASE_NAMES);

export function isWorldCupPhaseName(value: unknown): value is WorldCupPhaseName {
  return typeof value === "string" && WORLD_CUP_QUALIFYING_PHASES.has(value);
}

export function isWorldCupWindowType(value: string): value is WorldCupWindowType {
  return WORLD_CUP_WINDOW_TYPES.has(value);
}

export function isWorldCupPlayoffOnlyStage(stage: WorldCupPhaseName): stage is typeof PLAYOFF_ONLY_STAGES[number] {
  return WORLD_CUP_PLAYOFF_ONLY_PHASES.has(stage);
}
