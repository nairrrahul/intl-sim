import { randInt } from "../shared/random";
import { createSeasonRow } from "./progression";
import { applySecondPositionGrowth } from "./secondPositions";
import type { PeakRange, Player, Position } from "./types";

const FACILITY_MULTIPLIERS: Record<number, { growth: number; decline: number }> = {
  1: { growth: 0.90, decline: 1.10 },
  2: { growth: 0.95, decline: 1.05 },
  3: { growth: 1.00, decline: 1.00 },
  4: { growth: 1.05, decline: 0.95 },
  5: { growth: 1.10, decline: 0.90 }
};

const PEAK_RANGES = {
  ATK: { start: 25, end: 32 },
  MID: { start: 25, end: 32 },
  DEF: { start: 26, end: 33 },
  GK: { start: 27, end: 34 }
};

const PEAK_RANGE_BY_POSITION: Record<Position, PeakRange> = {
  ST: PEAK_RANGES.ATK, LW: PEAK_RANGES.ATK, LM: PEAK_RANGES.ATK, RW: PEAK_RANGES.ATK, RM: PEAK_RANGES.ATK,
  CM: PEAK_RANGES.MID, CAM: PEAK_RANGES.MID, CDM: PEAK_RANGES.MID,
  RB: PEAK_RANGES.DEF, LB: PEAK_RANGES.DEF, CB: PEAK_RANGES.DEF,
  GK: PEAK_RANGES.GK
};

export function getPeakRange(position: Position): PeakRange {
  return Object.hasOwn(PEAK_RANGE_BY_POSITION, position) ? PEAK_RANGE_BY_POSITION[position] : PEAK_RANGES.MID;
}

function getPlayerGrowthRange(player: Player): PeakRange {
  if (player.peakRange?.start !== undefined && player.peakRange?.end !== undefined) {
    return player.peakRange;
  }

  return getPeakRange(player.position);
}

function getGrowthPotential(player: Player): number {
  if (player.playerType === "BURNOUT") return Math.floor(player.potential * 0.80);
  return player.potential;
}

export function calculateOverallChange(player: Player, facilityRating = 3): number {
  const { age, overall, potential } = player;
  const { start: peakStart, end: peakEnd } = getPlayerGrowthRange(player);
  const growthPotential = Math.min(potential, getGrowthPotential(player));

  let newOverall = overall;

  if (age < peakStart) {
    if (age < 20) {
      newOverall = Math.min(
        growthPotential,
        overall + Math.floor(0.65 * randInt(3, 5) * (20 - age))
      );
    } else {
      const coefficient = age < 23 ? 0.8 : 0.7;
      newOverall = Math.min(
        growthPotential,
        overall + Math.floor(
          coefficient * randInt(4, 7 + (age - 18)) / ((age - 18) * (coefficient+0.05))
        )
      );
    }
  } else if (age >= peakStart && age <= peakEnd) {
    if (overall < 0.85 * growthPotential || overall < growthPotential - 9) {
      newOverall = overall + randInt(25,40)/100 * (growthPotential - overall);
    } else {
      newOverall = Math.min(overall + randInt(-2, 2), growthPotential);
    }
  } else {
    newOverall = overall - (0.5 * randInt(1, 2) * (age - peakEnd));
  }

  newOverall = Math.max(20, Math.min(growthPotential, newOverall));

  const rawChange = newOverall - overall;
  const multipliers = FACILITY_MULTIPLIERS[facilityRating] ?? FACILITY_MULTIPLIERS[3];
  let adjustedChange = rawChange;
  if (rawChange > 0) adjustedChange *= multipliers.growth;
  else if (rawChange < 0) adjustedChange *= multipliers.decline;

  const finalOverall = Math.round(overall + adjustedChange);
  return Math.max(20, Math.min(growthPotential, finalOverall)) - overall;
}

export function applyPlayerGrowth(player: Player, facilityRating = 3): number {
  const change = calculateOverallChange(player, facilityRating);
  const previousOverall = player.overall;
  player.overall = Math.max(
    20,
    Math.min(player.playerType === "BURNOUT" ? Math.floor(player.potential * 0.80) : player.potential,
      player.overall + change)
  );
  const actualChange = player.overall - previousOverall;
  applySecondPositionGrowth(player, actualChange);
  return actualChange;
}

/** Ages a player by one year and develops them. Returns the overall change. */
export function advancePlayerOneYear(player: Player, newSeasonYear: number, facilityRating = 3): number {
  player.age += 1;
  const change = applyPlayerGrowth(player, facilityRating);
  player.progression.push(createSeasonRow(newSeasonYear, player.age, player.overall, player.potential));
  return change;
}
