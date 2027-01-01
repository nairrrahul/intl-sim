import type { GoalEvent, InternationalMatch, MatchGoalInfo } from "../../engine/international/types";
import type { GoalDetails } from "../../engine/international/goalDetails";
import { lineup } from "./replayEvents";
import { seededRandom, seedFromString } from "../../engine/shared/random";
import { add, clamp, closeDown, delta, distance, frame, lanes, offset, point, rest, sample, steer,
  type Frame, type Runner } from "./motion";
import { planPlay, shotPace } from "./play";
import { directFreeKick } from "./freeKick";
import { planSupport } from "./movement";
import { defenceSetup, planDefence, type Defence } from "./defence";
export { lineup };
export { sample, type Point } from "./motion";

export interface GoalAnimation {
  players: Runner[];
  ball: Frame[];
  viewHeight: number;
  lateralFollow?: number;
  shotTime: number;
  /** When the ball crosses the line or a shootout kick is saved. */
  goalTime: number;
  attacksLeft?: boolean;
  fixedCamera?: boolean;
  finish?: GoalDetails["finish"];
  wall?: string[];
  freeKickFlight?: "over" | "around" | "under";
  wallTime?: number;
  contacts?: { id: string; receive?: number; release: number }[];
  defence?: Defence;
  duration: number;
}

/** Tracks and stored shot locations use an attack to the right. Rotate the
 * play through 180 degrees when switching ends so the flanks switch too. */
export function sampleOnPitch(animation: GoalAnimation, path: Frame[], time: number) {
  const p = sample(path, time);
  return animation.attacksLeft ? { x: 105 - p.x, y: 68 - p.y, z: p.z } : p;
}

const cache = new WeakMap<GoalEvent, GoalAnimation>();

function buildAnimation(goal: GoalEvent, details: GoalDetails, info: MatchGoalInfo, seed: number, advantage: number): GoalAnimation | null {
  const draw = seededRandom(seed);
  const attackers = lineup(info, goal.side, goal.minute);
  const defenders = lineup(info, goal.side === "home" ? "away" : "home", goal.minute);
  const scorer = attackers.find(p => p.id === goal.scorerId);
  const assister = attackers.find(p => p.id === goal.assistId);
  if (!scorer || (goal.assistId && !assister)) return null;
  const keeper = defenders.find(p => p.role === "GK") ?? defenders[0];
  const { situation, finish, xG } = details;
  const firstHalf = goal.minute <= 45 || (goal.minute > 90 && goal.minute <= 105);
  const attacksLeft = firstHalf ? goal.side === "away" : goal.side === "home";
  if (situation === "directFreeKick")
    return directFreeKick(details, attackers, defenders, scorer, keeper, attacksLeft, draw);
  const penalty = situation === "penalty";
  const flank = details.variant === "nearPost" || details.variant === "farPost"
    ? (details.variant === "nearPost" ? 1 : -1) * Math.sign(details.shotLocation.y - 50 || 1)
    : Math.sign(lanes[assister?.role ?? scorer.role]) || (draw() < 0.5 ? -1 : 1);
  const victim = defenders.find(p => p !== keeper && p.role === "CB") ?? defenders.find(p => p !== keeper);
  const setup = defenceSetup(details, advantage, seededRandom(seed ^ 0x769148ab));
  const { players, moves, shot, shotTime, ball, parry } = planPlay(details, attackers, scorer, assister, victim,
    flank, setup.behind || setup.channel, draw);
  const chip = details.variant === "chip", deflect = details.variant === "deflection";
  const targetSide = draw() < 0.5 ? -1 : 1;
  const target = point(105, 34 + targetSide * (3.25 - draw() * (0.6 + xG)));
  const pace = chip ? 13 : finish === "header" ? 10 + 8 * draw() : shotPace(shot, 21 + draw() * 6);
  let goalTime = shotTime + distance(shot, target) / pace;
  if (deflect && victim) {
    const clip = add(shot, delta(shot, point(105, 34 - targetSide * 3)), 0.47);
    const hit = shotTime + distance(shot, clip) / shotPace(shot, 25);
    ball.push({ ...frame(hit, clip), z: 0.56, arc: 0.16 });
    goalTime = hit + distance(clip, target) / 18;
    const block = offset(clip, 0, -targetSide * 0.68);
    players.push({ ...victim, path: [frame(0, offset(block, 3, -targetSide * 2), rest), frame(hit, block, rest)] });
  }
  const duration = goalTime + 3.55;
  const high = chip || draw() < 0.35;
  ball.push({ ...frame(goalTime, target), z: high ? 1.9 : 0.3, arc: chip ? 3.3 : 0.35 },
    { ...frame(goalTime + 0.13, offset(target, 1.65)), z: high ? 1.4 : 0.2 },
    frame(goalTime + 0.6, offset(target, 0.9, -targetSide * 0.35)),
    { ...frame(goalTime + 1, offset(target, 0.6, -targetSide * 0.6)), arc: 0.25 });

  const diveTime = parry ? parry.t - 0.44 : shotTime + (penalty ? 0.01 : 0.12);
  if (keeper && parry) {
    const stop = offset(parry, 0.22, -flank * 0.62);
    players.push({ ...keeper, path: [frame(0, point(104, 34), rest), frame(diveTime, point(104, 34), rest),
      frame(parry.t, stop, rest), frame(duration, stop, rest)] });
  } else if (keeper) {
    const path = [frame(0, point(penalty ? 104.82 : 103.6, 34), rest)];
    steer(path, shotTime, (t, pos) => {
      const b = sample(ball, t - 0.12);
      const depth = chip && t > shotTime - 2.6 ? 8 : clamp((105 - b.x) * 0.46, 0.7, 2.7);
      const y = 34 + clamp((b.y - 34) * depth / Math.max(0.5, 105 - b.x), -2.7, 2.7);
      if (t > shotTime - 0.48) return rest;
      return closeDown(pos, penalty ? point(104.82, 34 + 0.45 * Math.sin(t * 4)) : point(105 - depth, y), chip ? 4.6 : 2.4);
    });
    const ready = path.at(-1)!;
    const dive = deflect || penalty && draw() < 0.45 ? -targetSide : targetSide;
    const reach = clamp((goalTime - shotTime) * 4.6, 1, 2.35);
    const save = chip ? offset(ready, 1.6, targetSide * 0.4)
      : offset(ready, -0.45, clamp(34 + dive * 2.4 - ready.y, -reach, reach));
    path.push(frame(diveTime, ready, rest), frame(diveTime + 0.56, save, rest), frame(duration, save, rest));
    players.push({ ...keeper, path });
  }
  const support = planSupport(players, attackers, defenders, ball, situation, shotTime, draw,
    details.buildup === "counterattack");

  const celebrate = point(Math.min(103, shot.x + 5), shot.y - flank * 6);
  const teammates = players.filter(p => p.side === goal.side && p !== players[0] && p.role !== "GK");
  const proximity = (p: Runner) => distance(p.path.at(-1)!, celebrate);
  teammates.sort((a, b) => proximity(a) - proximity(b));
  for (const p of players) {
    if (!penalty && support.includes(p)) continue;
    if (p.path.at(-1)!.t >= duration) continue;
    const join = teammates.indexOf(p);
    const leader = p === players[0];
    const aim = leader ? celebrate : offset(players[0].path.at(-1)!, -1.9, (join - 1) * 2.1);
    steer(p.path, duration, (t, pos) => {
      if (t >= duration - 0.25) return rest;
      if (t < goalTime + (leader ? 0 : 0.22)) {
        if (penalty && pos.x > 80 && !leader) return point(5, (34 - pos.y) * 0.2);
        return pos.velocity ?? rest;
      }
      if (leader || join >= 0 && join < 3) {
        const speed = Math.min(leader ? 4.8 : 6.4, (duration - t - 0.25) * 4.5);
        return closeDown(pos, aim, speed);
      }
      return rest;
    });
  }
  const defendingSide = goal.side === "home" ? "away" : "home";
  const defence = penalty ? undefined : planDefence(players, support, info.startingPositions?.[defendingSide] ?? [],
    moves, ball, details, shotTime, duration, setup);
  const contacts = moves.map(({ runner, receive, release }, i) => ({
    id: runner.id, receive: i || situation === "openPlay" ? receive : undefined, release
  }));
  return { players, ball, contacts, shotTime, goalTime, finish, duration, attacksLeft, defence,
    viewHeight: penalty ? 32 : situation === "corner" ? 42 : 40,
    // Frame corners halfway between the flag and goal to keep both posts visible.
    lateralFollow: situation === "corner" ? 0.5 : 0.68 };
}

// Validate the actual moving players, including the keeper and off-ball
// runners. Offside at release takes priority over any number of tight lanes.
function passCost({ players, contacts, ball, goalTime }: GoalAnimation, details: GoalDetails) {
  if (!contacts || contacts.length < 2) return 0;
  const opponents = players.filter(p => p.side !== players[0].side);
  let cost = 0;
  for (let i = 1; i < contacts.length; i++) {
    const from = contacts[i - 1], to = contacts[i];
    const start = from.release, end = to.receive;
    if (end === undefined || end <= start) continue; // Turnover
    const receiver = players.find(p => p.id === to.id)!;
    const x = sample(receiver.path, start).x;
    const corner = i === 1 && details.situation === "corner";
    if (!corner && opponents.length >= 2 && x > Math.max(52.5, sample(ball, start).x) &&
      opponents.filter(p => sample(p.path, start).x >= x).length < 2) cost += 10;
    if (details.variant === "rebound") continue; // Intentional keeper contact
    const others = players.filter(p => p.id !== from.id && p.id !== to.id);
    for (let t = start + 0.05; t < end - 0.05; t += 0.035) {
      const b = sample(ball, t);
      if (b.z > 1.6) continue;
      if (others.some(p => distance(sample(p.path, t), b) < (p.side !== receiver.side && b.z < 0.55 ? 1 : 0.72))) {
        cost++;
        break;
      }
    }
  }
  // Two players with scripted touches cannot be shifted by the spacing
  // solver. Pick another combination if their runs cross at the same time.
  const involved = players.filter(p => p.side === players[0].side && contacts.some(c => c.id === p.id));
  for (let t = 0; t <= goalTime; t += 0.1) {
    const positions = involved.map(p => sample(p.path, t));
    if (positions.some((p, i) => positions.some((q, j) => j < i && distance(p, q) < 1.15))) return cost + 1;
  }
  return cost;
}

/** Only invoked from the lazy replay dialog. Reopening reuses the tracks.
 * Reloading a save reconstructs them from immutable match data, independently
 * of the simulation RNG, current squads and current team colours. */
export function getGoalAnimation(match: InternationalMatch, goal: GoalEvent): GoalAnimation | null {
  const info = match.goalInfo;
  if (!goal.details || !info?.startingXI) return null;
  const cached = cache.get(goal);
  if (cached) return cached;
  const identity = [match.home, match.away, match.kind, match.windowInfo?.windowYear, match.windowInfo?.windowId,
    info.goals.indexOf(goal), goal.side, goal.minute, goal.scorerId, goal.assistId].join("|");
  const ratings = match.matchChangeInfo;
  const difference = ratings ? ratings.homeOverallBefore - ratings.awayOverallBefore : info.overallDifference ?? 0;
  const advantage = goal.side === "home" ? -difference : difference;
  // Try another angle and timing for a blocked route. Bound the work for
  // crowded boxes and legacy lineups with very few available players.
  let animation: GoalAnimation | null = null, best = Infinity;
  for (let attempt = 0; attempt < 4 && best > 0; attempt++) {
    const seed = seedFromString(attempt ? identity + "|route|" + attempt : identity);
    const trial = buildAnimation(goal, goal.details, info, seed, advantage);
    if (!trial) break;
    const cost = passCost(trial, goal.details);
    if (cost < best) {
      best = cost;
      animation = trial;
    }
  }
  if (animation) cache.set(goal, animation);
  return animation;
}
