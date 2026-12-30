import { getPhaseDetails } from "../../engine/international/matchInfo";
import { recordedShootout } from "../../engine/match/shootout";
import type { InternationalMatch, MatchSide } from "../../engine/international/types";
import type { PenaltyTaker } from "../../engine/match/types";
import { seededRandom, seedFromString, type RandomSource } from "../../engine/shared/random";
import { lineup, type GoalAnimation } from "./animation";

export interface ShootoutKick {
  side: MatchSide;
  round: number;
  taker?: PenaltyTaker;
  technique: "placed" | "driven" | "chip";
  result: "Scored" | "Saved" | "Wide" | "Over the bar";
  animation: GoalAnimation;
}

const cache = new WeakMap<InternationalMatch, ShootoutKick[]>();
export const KICK_SECONDS = 3.75;

function makeKick(side: MatchSide, round: number, taker: PenaltyTaker | undefined, keeper: string,
  scored: boolean, draw: RandomSource): ShootoutKick {
  const opponent = side === "home" ? "away" : "home";
  const miss = scored ? 0 : draw();
  const result = scored ? "Scored" : miss < 0.64 ? "Saved" : miss < 0.86 ? "Wide" : "Over the bar";
  const choice = draw();
  const technique = choice < 0.08 && result !== "Wide" ? "chip" : choice < 0.59 ? "placed" : "driven";
  const chip = technique === "chip";
  const direction = draw() < 0.5 ? -1 : 1;
  const saved = result === "Saved";
  const offset = result === "Wide" ? 4.25 + draw() * 1.65 : chip ? draw() * 0.65 :
    saved ? 0.7 + draw() * 1.65 : 2.45 + draw() * 0.85;
  const y = 34 + direction * offset;
  const height = result === "Over the bar" ? 3 + draw() * 1.4 :
    chip ? 1.15 : saved ? 0.3 + draw() * 0.85 : 0.18 + draw() * 1.9;
  const speed = chip ? 12 : technique === "driven" ? 29 : 22;
  const x = saved ? 103.95 : 105;
  const shotTime = 1.55 + draw() * 0.35;
  const goalTime = shotTime + Math.hypot(x - 94, offset) / speed;
  const ball: GoalAnimation["ball"] = [
    { t: 0, x: 94, y: 34 },
    { t: shotTime, x: 94, y: 34 },
    { t: goalTime, x, y, z: height, arc: chip ? 1.55 : 0.28 }
  ];
  if (saved) {
    ball.push({ t: goalTime + 0.43, x: 101.6, y: y + 2 * direction, arc: 0.5 },
      { t: goalTime + 1.12, x: 99.8, y: y + 4 * direction, arc: 0.22 });
  } else if (scored) {
    ball.push({ t: goalTime + 0.13, x: 106.6, y, z: height * 0.8 },
      { t: goalTime + 0.55, x: 105.85, y: y - direction * 0.25 },
      { t: goalTime + 0.95, x: 105.5, y: y - direction * 0.46, arc: 0.18 });
  } else {
    // Misses keep travelling beyond the net, with no rebound off the mesh.
    ball.push({ t: goalTime + 11 / speed, x: 116, y: y + direction * offset, z: height });
  }

  const approach = (draw() < 0.5 ? 1 : -1) * (1.1 + draw() * 2);
  const dive = chip || draw() < 0.6 ? -direction : direction;
  const reach = saved ? y : 34 + dive * (1.65 + draw() * 0.55);
  const animation: GoalAnimation = {
    ball, shotTime, goalTime, duration: KICK_SECONDS, viewHeight: 24, fixedCamera: true,
    players: [
      { id: taker?.playerId ?? "", side, role: "ST", path: [
        { t: 0, x: 88.3, y: 34 + approach },
        { t: 0.42, x: 88.3, y: 34 + approach },
        { t: shotTime - 0.6, x: 90.1, y: 34 + approach * 0.68 },
        { t: shotTime, x: 93.1, y: 34 },
        { t: shotTime + 0.45, x: 94.65, y: 34 - approach * 0.22 },
        { t: KICK_SECONDS, x: scored ? 96 : 94.8, y: 34 - approach * (scored ? 1.15 : 0.4) }
      ] },
      { id: keeper, side: opponent, role: "GK", path: [
        { t: 0, x: 104.85, y: 34 },
        { t: shotTime * 0.5, x: 104.85, y: 34 + draw() - 0.5 },
        { t: shotTime - 0.06, x: 104.85, y: 34 },
        { t: saved ? goalTime : shotTime + 0.56, x: 103.95, y: reach },
        { t: KICK_SECONDS, x: saved ? 102.7 : 104.2, y: reach + (saved ? direction : 0) }
      ] }
    ]
  };
  return { side, round, taker, technique, result, animation };
}

/** Shootouts are simulated in first-leg order, then stored in match order. */
function awayKicksFirst(match: InternationalMatch, home: string[], away: string[]) {
  if (home.length !== away.length) return away.length > home.length;
  const league = match.nationsLeagueInfo;
  return getPhaseDetails(match).leg === 2 || "tie" in match && !!match.tie ||
    !!league?.playoff && league.playoff !== "knockout" && league.leagueRound === 2;
}

/** Generate the whole sequence on entry, with no changes to match or simulation state. */
export function getShootout(match: InternationalMatch): ShootoutKick[] {
  const cached = cache.get(match);
  if (cached) return cached;
  if (!match.homePenalties || !match.awayPenalties) return [];
  // Unequal saved kick counts identify the first kicker even when an
  // obsolete trailing kick is removed from a legacy match.
  const awayFirst = awayKicksFirst(match, match.homePenalties, match.awayPenalties);
  const { home, away } = recordedShootout(match.homePenalties, match.awayPenalties);
  const keeper = (side: MatchSide) => {
    const players = match.goalInfo?.startingXI ? lineup(match.goalInfo, side, Infinity) : [];
    return (players.find(p => p.role === "GK") ?? players[0])?.id ?? "";
  };
  const keepers = { home: keeper("home"), away: keeper("away") };
  const seed = seedFromString([match.home, match.away, match.kind, match.windowInfo?.windowYear,
    match.windowInfo?.windowId, home.join(""), away.join(""),
    match.penaltyTakers?.home[0]?.playerId, match.penaltyTakers?.away[0]?.playerId].join("|"));
  const draw = seededRandom(seed);
  const order: MatchSide[] = awayFirst ? ["away", "home"] : ["home", "away"];
  const kicks: ShootoutKick[] = [];
  for (let i = 0; i < Math.max(home.length, away.length); i++) {
    for (const side of order) {
      const result = (side === "home" ? home : away)[i];
      if (!result) continue;
      kicks.push(makeKick(side, i + 1, match.penaltyTakers?.[side][i],
        keepers[side === "home" ? "away" : "home"], result === "O", draw));
    }
  }
  cache.set(match, kicks);
  return kicks;
}
