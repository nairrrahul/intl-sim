import type { PlayedMatch } from "../engine/international/matchInfo";
import type { GoalEvent, MatchGoalInfo, MatchSide } from "../engine/international/types";
import { seededRandom, seedFromString } from "../engine/shared/random";

const cache = new WeakMap<MatchGoalInfo, readonly number[]>();
const direction = (side: MatchSide) => side === "home" ? 1 : -1;

// Work backwards from the shot. A break can interrupt a spell of pressure
// by the other team, while a corner or sustained attack builds over minutes.
function buildup(goal: GoalEvent): number[] {
  const play = goal.details;
  if (goal.penalty || play?.situation === "penalty") return [0.12, 0.38];
  if (play?.situation === "directFreeKick") return [0.14, 0.24];
  if (play?.situation === "corner" || play?.situation === "indirectFreeKick") return [0.45, 0.66, 0.42];
  if (play?.buildup === "counterattack") return [-0.42, -0.6, -0.32];
  if (play?.variant === "pressTurnover") return [-0.16];
  if (play?.buildup === "slowBuildup") return [0.76, 0.6, 0.52, 0.35, 0.2];
  if (play?.buildup === "individualPlay") return [0.24];
  if (play?.buildup === "cross") return [0.64, 0.48, 0.28];
  return [0.5, 0.28];
}

/** Estimated pressure by minute, positive for home and negative for away.
 * Only the report requests this. No samples or random state enter the save. */
export function getMatchMomentum(match: PlayedMatch, hasExtraTime: boolean): readonly number[] {
  const info = match.goalInfo;
  const duration = hasExtraTime ? 120 : 90;
  const cached = cache.get(info);
  if (cached?.length === duration) return cached;

  const identity = [match.home, match.away, match.kind, match.windowInfo?.windowYear, match.windowInfo?.windowId,
    match.competitionInformation?.tournamentYear, info.homeGoals, info.awayGoals,
    ...info.goals.map(g => `${g.minute}:${g.side}:${g.scorerId}`)].join("|");
  const draw = seededRandom(seedFromString(identity));
  const ratings = match.matchChangeInfo;
  const difference = ratings ? ratings.homeOverallBefore - ratings.awayOverallBefore : info.overallDifference ?? 0;
  const strength = difference / 19 + Math.tanh((info.homeGoals - info.awayGoals) / 3) * 0.55;
  const tempo = 0.8 + Math.min(0.2, (info.homeGoals + info.awayGoals) * 0.045);
  const pressure: number[] = [];
  let lead = 0;
  let advantage = 0;
  let lastGoal = 0;
  let nextGoal = 0;
  for (const end of hasExtraTime ? [45, 90, 105, 120] : [45, 90]) {
    const start = pressure.length;
    let remaining = 0;
    let length = 0;
    let peak = 0;
    for (let minute = start + 1; minute <= end; minute++) {
      // Short attacking spells, interspersed with quieter midfield play.
      // A trailing side presses harder late, especially within one goal.
      if (!remaining) {
        const urgency = minute >= 80 ? 0.55 : minute >= 60 ? 0.28 : 0.12;
        const chase = Math.sign(lead) * urgency / Math.max(1, Math.abs(lead));
        const bias = Math.tanh(strength + advantage * 0.55 - chase);
        const side = draw() < 0.5 + 0.4 * bias ? 1 : -1;
        length = remaining = 2 + Math.floor(draw() * 6);
        peak = side * (0.08 + draw() ** 1.5 * 0.88) * tempo * (1 + 0.27 * bias * side);
      }
      const wave = Math.sin(Math.PI * (remaining - 0.5) / length);
      const intensity = peak * wave * (0.55 + draw() * 0.7);
      pressure.push(Math.min(0.97, Math.max(-0.97, intensity)) * (minute === lastGoal + 1 ? 0.25 : 1));
      remaining--;
      for (const card of info.cards ?? []) {
        if (card.minute === minute && card.type !== "yellow") {
          advantage -= direction(card.side);
          remaining = 0;
        }
      }
      while (info.goals[nextGoal]?.minute === minute) {
        const goal = info.goals[nextGoal++];
        const side = direction(goal.side);
        const quality = goal.details?.xG ?? (goal.penalty ? 0.76 : 0.2);
        const shot = side * (0.42 + 0.48 * Math.sqrt(quality) + 0.08 * draw());
        const weights = buildup(goal);
        for (let i = 0; i < weights.length && minute - i - 1 > Math.max(start, lastGoal); i++) {
          const index = minute - i - 2;
          pressure[index] = 0.3 * pressure[index] + shot * weights[i];
        }
        pressure[minute - 1] = shot;
        lead += side;
        lastGoal = minute;
        remaining = 0;
      }
    }
  }
  cache.set(info, pressure);
  return pressure;
}
