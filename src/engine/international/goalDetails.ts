import type { GoalEvent } from "./types";
import type { Position } from "../players/types";
import { seededRandom } from "../shared/random";

export interface GoalDetails {
  situation: "penalty" | "corner" | "directFreeKick" | "indirectFreeKick" | "openPlay";
  buildup?: "cross" | "counterattack" | "throughBall" | "slowBuildup" | "individualPlay";
  variant?: "cutback" | "overlap" | "switchOfPlay" | "oneTwo" | "longBall" | "pressTurnover" |
    "soloRun" | "rebound" | "chip" | "deflection" | "shortCorner" | "nearPost" | "farPost";
  finish: "shot" | "header" | "volley";
  /** Heuristic chance quality for this scored goal, not a match xG total. */
  xG: number;
  /** 0–100 on a 105 × 68 m pitch, always attacking toward (100, 50).
   * The location is where the shot was taken, not where it entered the net. */
  shotLocation: { x: number; y: number };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Generate descriptive data using a local stream. This must not consume the
 * simulation's random stream or change scorers, assists, or match outcomes.
 * Weights and xG coefficients are gameplay estimates, not a fitted data model. */
export function generateGoalDetails(goal: GoalEvent, position: Position, assistPosition?: Position): GoalDetails {
  let seed = 2166136261;
  const identity = `${goal.scorerId}|${goal.assistId ?? ""}|${goal.side}|${goal.minute}|${position}|${!!goal.penalty}`;
  for (let i = 0; i < identity.length; i++) seed = Math.imul(seed ^ identity.charCodeAt(i), 16777619);
  const draw = seededRandom(seed >>> 0);
  if (goal.penalty) {
    return { situation: "penalty", finish: "shot", xG: 0.76,
      shotLocation: { x: round(100 * (105 - 11) / 105), y: 50 } };
  }

  const aerial = position === "CB" || position === "ST";
  let situation: GoalDetails["situation"] = "openPlay";
  let buildup: GoalDetails["buildup"];
  const choice = draw();
  if (goal.assistId) {
    if (choice < (position === "CB" ? 0.35 : 0.12)) situation = "corner";
    else if (choice < (position === "CB" ? 0.41 : 0.18)) situation = "indirectFreeKick";
    else {
      const attack = draw();
      buildup = attack < 0.25 ? "cross" : attack < 0.45 ? "counterattack" :
        attack < 0.7 ? "throughBall" : "slowBuildup";
    }
  } else if (choice < 0.22) situation = "directFreeKick";
  else buildup = "individualPlay";

  let finish: GoalDetails["finish"] = "shot";
  const delivery = situation === "corner" || situation === "indirectFreeKick" || buildup === "cross";
  if (delivery) {
    const technique = draw();
    finish = technique < (aerial ? 0.65 : 0.4) ? "header" : technique < 0.8 ? "volley" : "shot";
  }

  // Distances are metres from the goal line, offsets from the centre of goal.
  const between = (min: number, max: number) => min + (max - min) * draw();
  const central = (width: number) => (draw() + draw() - 1) * width;
  let distance: number, offset: number;
  if (situation === "directFreeKick") {
    distance = between(18, 32); offset = central(17);
  } else if (delivery) {
    distance = between(3, 15); offset = central(11);
  } else if (buildup === "throughBall" || buildup === "counterattack") {
    distance = between(5, 20); offset = central(16);
  } else {
    distance = draw() < 0.2 ? between(18, 30) : between(4, 18);
    offset = central(19);
  }
  // Pick compatible variations only after the original local draws. Older
  // matches without a variation keep their stored finish and coordinates.
  let variant: GoalDetails["variant"];
  const roll = draw();
  if (situation === "corner") {
    variant = roll < 0.2 ? "shortCorner" : roll < 0.5 ? "nearPost" : roll < 0.8 ? "farPost" : undefined;
    if (variant === "nearPost" || variant === "farPost") {
      distance = between(4, 9);
      offset = Math.sign(offset || 1) * between(2, variant === "nearPost" ? 4 : 6);
    }
  } else if (buildup === "cross") {
    const fullback = assistPosition === "LB" || assistPosition === "RB";
    variant = fullback && roll < 0.7 ? "overlap" : roll < 0.28 ? "cutback" : roll < 0.5 ? "switchOfPlay" : undefined;
    if (variant === "cutback") {
      finish = "shot";
      distance = between(9, 16);
    }
  } else if (buildup === "throughBall") {
    variant = roll < 0.24 ? "oneTwo" : roll < 0.46 ? "longBall" : roll < 0.62 ? "chip" : undefined;
  } else if (buildup === "individualPlay") {
    variant = roll < 0.44 ? "soloRun" : roll < 0.68 ? "pressTurnover" : roll < 0.8 ? "chip" : undefined;
  } else if (buildup === "slowBuildup") {
    // Deflect 3% of slow buildups (about 0.6% of all goals). Keep the existing solo-run range.
    variant = roll < 0.16 ? "rebound" : roll < 0.31 ? "pressTurnover" : roll < 0.34 ? "deflection"
      : roll >= 0.48 && roll < 0.61 ? "soloRun" : undefined;
    if (variant === "soloRun") buildup = "individualPlay";
    if (variant === "pressTurnover" || variant === "rebound") buildup = undefined;
  }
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
