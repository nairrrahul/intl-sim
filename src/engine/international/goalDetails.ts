import type { GoalEvent } from "./types";
import type { Position } from "../players/types";
import { seededRandom, seedFromString } from "../shared/random";

export interface GoalDetails {
  situation: "penalty" | "corner" | "directFreeKick" | "indirectFreeKick" | "openPlay";
  buildup?: "cross" | "counterattack" | "throughBall" | "slowBuildup" | "individualPlay";
  variant?: "longShot" | "tikiTaka" | "cutback" | "overlap" | "switchOfPlay" | "oneTwo" | "longBall" | "pressTurnover" |
    "soloRun" | "rebound" | "chip" | "deflection" | "shortCorner" | "nearPost" | "farPost";
  finish: "shot" | "header" | "volley";
  /** Heuristic chance quality for this scored goal, not a match xG total. */
  xG: number;
  /** 0–100 on a 105 × 68 m pitch, always attacking toward (100, 50).
   * The location is where the shot was taken, not where it entered the net. */
  shotLocation: { x: number; y: number };
}

type Attack = Pick<GoalDetails, "buildup" | "variant"> & { situation?: GoalDetails["situation"] };
const winger = (p?: Position) => p === "LW" || p === "RW" || p === "LM" || p === "RM";
const centralMid = (p?: Position) => p === "CM" || p === "CAM" || p === "CDM";

function chooseAttack(scorer: Position, assist: Position | undefined, draw: () => number): Attack {
  const roll = draw() * 100;
  const through = { buildup: "throughBall" } as const;
  const counter = { buildup: "counterattack" } as const;
  const longBall = { ...through, variant: "longBall" } as const;
  const cross = { buildup: "cross" } as const;
  const cutback = { ...cross, variant: "cutback" } as const;
  if (scorer === "CB") {
    if (roll < 60) return { situation: "corner" };
    if (roll < 82) return { situation: "indirectFreeKick" };
    return { variant: roll < 94 ? "rebound" : "longShot" };
  }
  if (assist === "GK") return longBall;
  if (scorer === "ST" && centralMid(assist)) {
    if (roll < 35) return through;
    if (roll < 65) return { ...through, variant: "tikiTaka" };
    if (roll < 80) return counter;
    if (roll < 88) return cross;
    if (roll < 96) return { situation: draw() < 2 / 3 ? "corner" : "indirectFreeKick" };
    return longBall;
  }
  const fullback = assist === "LB" || assist === "RB";
  if (scorer === "ST" && (winger(assist) || fullback)) {
    if (roll < 45) return { ...cross, variant: fullback && draw() < 0.7 ? "overlap" : undefined };
    if (roll < 70) return cutback;
    if (roll < 85) return counter;
    return roll < 95 ? through : { buildup: "slowBuildup" };
  }
  if (winger(scorer)) {
    if (roll < 30) return { buildup: "individualPlay", variant: "soloRun" };
    if (roll < 60) return through;
    return roll < 85 ? counter : { ...cross, variant: "farPost" };
  }
  if (centralMid(scorer)) {
    if (roll < 25) return { variant: "longShot" };
    if (roll < 50) return cutback;
    if (roll < 75) return { buildup: "slowBuildup" };
    return roll < 90 ? { ...through, variant: "oneTwo" } : counter;
  }

  // Keep the general mix and its variations for all remaining pairings.
  if (roll < 12) return { situation: "corner" };
  if (roll < 18) return { situation: "indirectFreeKick" };
  const play = draw(), v = draw();
  if (play < 0.25) return { ...cross, variant: fullback && v < 0.7 ? "overlap" :
    v < 0.28 ? "cutback" : v < 0.5 ? "switchOfPlay" : undefined };
  if (play < 0.45) return counter;
  if (play < 0.7) return { ...through, variant: v < 0.24 ? "oneTwo" : v < 0.46 ? "longBall" : v < 0.62 ? "chip" : undefined };
  if (v < 0.31) return { variant: v < 0.16 ? "rebound" : "pressTurnover" };
  if (v >= 0.48 && v < 0.61) return { buildup: "individualPlay", variant: "soloRun" };
  return { buildup: "slowBuildup", variant: v < 0.34 ? "deflection" : undefined };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Generate descriptive data using a local stream. This must not consume the
 * simulation's random stream or change scorers, assists, or match outcomes.
 * Weights and xG coefficients are gameplay estimates, not a fitted data model. */
export function generateGoalDetails(goal: GoalEvent, position: Position, assistPosition?: Position): GoalDetails {
  const identity = `${goal.scorerId}|${goal.assistId ?? ""}|${goal.side}|${goal.minute}|${position}|${!!goal.penalty}`;
  const draw = seededRandom(seedFromString(identity));
  if (goal.penalty) {
    return { situation: "penalty", finish: "shot", xG: 0.76,
      shotLocation: { x: round(100 * (105 - 11) / 105), y: 50 } };
  }

  const aerial = position === "CB" || position === "ST";
  const attack: Attack = goal.assistId ? chooseAttack(position, assistPosition, draw) : { situation: "directFreeKick" };
  const { situation = "openPlay", buildup } = attack;
  let { variant } = attack;

  let finish: GoalDetails["finish"] = "shot";
  const delivery = situation === "corner" || situation === "indirectFreeKick" || buildup === "cross";
  if (delivery && variant !== "cutback") {
    const technique = draw();
    finish = technique < (aerial ? 0.65 : 0.4) ? "header" : technique < 0.8 ? "volley" : "shot";
  }

  // Distances are metres from the goal line, offsets from the centre of goal.
  const between = (min: number, max: number) => min + (max - min) * draw();
  const central = (width: number) => (draw() + draw() - 1) * width;
  // Choose which side of the box line the run ends on before sampling
  // the finish. This keeps the occasional early shot from the full range.
  const runDistance = (outsideChance: number, min: number, max: number) =>
    draw() < outsideChance ? between(16.5, max) : between(min, 16.5);
  let distance: number, offset: number;
  if (situation === "directFreeKick" || variant === "longShot") {
    const bearing = between(-0.77, 0.77);
    // Even a wide foul needs to be outside the penalty area.
    const radius = between(variant === "longShot" ? 20.01 : Math.max(18.01, 16.6 / Math.cos(bearing)), 29.99);
    distance = radius * Math.cos(bearing);
    offset = radius * Math.sin(bearing);
  } else if (delivery) {
    distance = between(3, 15); offset = central(11);
  } else if (buildup === "throughBall" || buildup === "counterattack") {
    distance = runDistance(buildup === "throughBall" ? 0.11 : 0.135, 5, 20);
    offset = central(16);
  } else if (buildup === "individualPlay") {
    distance = runDistance(0.2, 4, 30);
    offset = central(19);
  } else {
    distance = draw() < 0.2 ? between(18, 30) : between(4, 18);
    offset = central(19);
  }
  if (situation === "corner") {
    const roll = draw();
    variant = roll < 0.2 ? "shortCorner" : roll < 0.5 ? "nearPost" : roll < 0.8 ? "farPost" : undefined;
  }
  if (variant === "nearPost" || variant === "farPost") {
    distance = between(4, 9);
    offset = Math.sign(offset || 1) * between(2, variant === "nearPost" ? 4 : 6);
  }
  if (variant === "cutback") distance = between(9, 16);
  if (variant === "rebound") { distance = between(5, 10); offset = central(7); }
  if (variant === "pressTurnover") { distance = between(7, 14); offset = central(10); }
  if (variant === "chip") { distance = between(12, 19); offset = central(9); }
  if (variant === "deflection") { distance = between(15, 24); offset = central(12); }
  const shotLocation = { x: round(100 * (105 - distance) / 105), y: round(100 * (34 + offset) / 68) };
  // Calculate from the rounded, stored coordinates so the data is reproducible.
  const forward = (100 - shotLocation.x) * 1.05;
  const lateral = (shotLocation.y - 50) * 0.68;
  const metres = Math.hypot(forward, lateral);
  const angle = Math.abs(Math.atan2(3.66 - lateral, forward) - Math.atan2(-3.66 - lateral, forward));
  let logOdds = -0.65 - 0.09 * metres + 1.9 * angle;
  if (finish === "header") logOdds -= 0.55;
  if (finish === "volley") logOdds -= 0.3;
  if (situation === "directFreeKick") logOdds -= 0.65;
  if (buildup === "throughBall") logOdds += 0.35;
  if (buildup === "counterattack") logOdds += 0.2;
  const xG = Math.round(Math.max(0.01, Math.min(0.95, 1 / (1 + Math.exp(-logOdds)))) * 1000) / 1000;
  return { situation, ...(buildup ? { buildup } : {}), ...(variant ? { variant } : {}), finish, xG, shotLocation };
}
