import secondPositionWeightsRaw from "./data/second_positions.json";
import { randInt, weightedPick, random } from "../shared/random";
import type { Player, Position, SecondPosition } from "./types";

type PositionWeights = Partial<Record<Position, number>>;
const SECOND_POSITION_WEIGHTS = secondPositionWeightsRaw as Partial<Record<Position, PositionWeights>>;
const MIN_OVR_PCT = 88;
const MAX_OVR_PCT = 95;

function chooseSecondaryPositions(position: Position): Position[] {
  if (position === "GK") return [];

  const options = Object.entries(SECOND_POSITION_WEIGHTS[position] ?? {})
    .filter(([candidate, weight]) => candidate !== position && weight > 0) as [Position, number][];
  if (options.length === 0) {
    throw new Error(`No secondary-position weights are defined for ${position}.`);
  }

  const chance = random();
  const count = chance < 0.4 ? 0 : chance < 0.8 ? 1 : chance < 0.99 ? 2 : 3;
  if (count === 0) return [];
  if (count >= options.length) return options.map(([candidate]) => candidate);

  const selected: Position[] = [];
  const remaining = [...options];
  while (selected.length < count) {
    const choice = weightedPick(remaining);
    if (!choice) throw new Error(`Unable to select a secondary position for ${position}.`);
    selected.push(choice);
    const index = remaining.findIndex(([candidate]) => candidate === choice);
    remaining.splice(index, 1);
  }
  return selected;
}

export function createSecondPositions(position: Position, overall: number): SecondPosition[] {
  return chooseSecondaryPositions(position).map(secondaryPosition => ({
    position: secondaryPosition,
    overall: Math.round(overall * randInt(MIN_OVR_PCT, MAX_OVR_PCT) / 100)
  }));
}

/** Re-rolls starting ratings after an intake adjustment changes the player's initial overall. */
export function resetSecondPositionOveralls(player: Player): void {
  for (const secondPosition of player.secondPositions) {
    secondPosition.overall = Math.round(player.overall * randInt(MIN_OVR_PCT, MAX_OVR_PCT) / 100);
  }
}

/** Applies an independently randomized share of the primary position's actual overall change. */
export function applySecondPositionGrowth(player: Player, overallChange: number): void {
  if (overallChange === 0) return;
  for (const secondPosition of player.secondPositions) {
    const change = Math.round(overallChange * randInt(85, 120) / 100);
    secondPosition.overall = Math.min(player.overall, Math.max(20, secondPosition.overall + change));
  }
}

export function capSecondPositionOveralls(player: Player): void {
  for (const secondPosition of player.secondPositions) {
    secondPosition.overall = Math.min(secondPosition.overall, player.overall);
  }
}
