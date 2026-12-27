import type { GoalEvent, InternationalMatch, MatchGoalInfo, MatchSide } from "../../engine/international/types";
import type { GoalDetails } from "../../engine/international/goalDetails";
import type { Position } from "../../engine/players/types";
import { seededRandom } from "../../engine/shared/random";

// Metres, seconds. Both teams attack towards (105, 34) in their own replays.
export interface Point { x: number; y: number }
interface Frame extends Point {
  t: number;
  z?: number;
  /** Extra height and sideways bend on the flight INTO this frame. */
  arc?: number;
  bend?: number;
}
interface Player { id: string; side: MatchSide; role: Position }
interface Runner extends Player { path: Frame[] }
export interface GoalAnimation {
  players: Runner[];
  ball: Frame[];
  viewHeight: number;
  shotTime: number;
  /** When the ball crosses the line or a shootout kick is saved. */
  goalTime: number;
  fixedCamera?: boolean;
  duration: number;
}

const cache = new WeakMap<GoalEvent, GoalAnimation>();
const point = (x: number, y: number) => ({ x, y });
const frame = (t: number, p: Point): Frame => ({ t, x: p.x, y: p.y });
const offset = (p: Point, x: number, y = 0) => point(p.x + x, p.y + y);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

export function sample(path: Frame[], t: number) {
  let i = 1;
  while (i < path.length - 1 && path[i].t < t) i++;
  const a = path[i - 1], b = path[i];
  const u = clamp((t - a.t) / (b.t - a.t), 0, 1);
  const flight = 4 * u * (1 - u);
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u + (b.bend ?? 0) * flight,
    z: (a.z ?? 0) * (1 - u) + (b.z ?? 0) * u + (b.arc ?? 0) * flight
  };
}

export function lineup(info: MatchGoalInfo, side: MatchSide, minute: number): Player[] {
  const active = new Map<string, Position>();
  info.startingXI?.[side].forEach((id, i) => active.set(id, info.startingPositions?.[side][i] ?? (i ? "CM" : "GK")));
  for (const sub of info.substitutions ?? []) {
    if (sub.side !== side || sub.minute > minute) continue;
    const role = active.get(sub.offId);
    active.delete(sub.offId);
    // Match the participation intervals in matchEvents.onPitch.
    if (sub.minute < minute) active.set(sub.onId, sub.keeperReplacement ? "GK" : role ?? "CM");
  }
  for (const card of info.cards ?? []) {
    if (card.side === side && card.minute <= minute && card.type !== "yellow") active.delete(card.playerId);
  }
  return Array.from(active, ([id, role]) => ({ id, side, role }));
}

// Lanes are relative to each team's own direction of attack.
const lanes: Record<Position, number> = {
  LB: -17, RB: 17, LM: -15, RM: 15, LW: -14, RW: 14,
  GK: 0, CB: 0, CDM: 0, CM: 0, CAM: 0, ST: 0
};
const attackDepth: Record<Position, number> = {
  GK: 15, CB: 48, LB: 66, RB: 66, CDM: 67, CM: 76, LM: 80, RM: 80, CAM: 84, LW: 88, RW: 88, ST: 94
};
const defenceDepth: Record<Position, number> = {
  GK: 104, CB: 96, LB: 93, RB: 93, CDM: 89, CM: 83, LM: 80, RM: 80, CAM: 77, LW: 73, RW: 73, ST: 62
};

// Plan supporting runs around the ball and the players with scripted touches.
// Use short, speed-limited steps so markers can change direction without jumping.
function supportingRun(path: Frame[], players: Runner[], ball: Frame[], duration: number): Frame[] {
  const steps = Math.ceil(duration * 6);
  const dt = duration / steps;
  const result: Frame[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i * dt;
    const aim = sample(path, t);
    const obstacles = players.map(p => sample(p.path, t));
    const football = sample(ball, t);
    if (football.z < 1.6) obstacles.push(football);
    for (let pass = 0; pass < 3; pass++) {
      for (const p of obstacles) {
        const gap = distance(aim, p);
        const spacing = p === football ? 1.6 : 2.65;
        if (gap >= spacing) continue;
        const push = (spacing - gap) / (gap || 1);
        aim.x += (gap ? aim.x - p.x : 1) * push;
        aim.y += (aim.y - p.y) * push;
      }
      aim.x = clamp(aim.x, 1, 103.5);
      aim.y = clamp(aim.y, 1, 67);
    }
    const prev = result[i - 1];
    if (prev) {
      const step = Math.min(1, 7.6 * dt / distance(aim, prev));
      aim.x = prev.x + (aim.x - prev.x) * step;
      aim.y = prev.y + (aim.y - prev.y) * step;
    }
    result.push(frame(t, aim));
  }
  return result;
}

function buildAnimation(goal: GoalEvent, details: GoalDetails, info: MatchGoalInfo, seed: number): GoalAnimation | null {
  const draw = seededRandom(seed);
  const jitter = (n: number) => (draw() * 2 - 1) * n;
  const attackers = lineup(info, goal.side, goal.minute);
  const defenders = lineup(info, goal.side === "home" ? "away" : "home", goal.minute);
  const scorer = attackers.find(p => p.id === goal.scorerId);
  const assister = attackers.find(p => p.id === goal.assistId);
  if (!scorer || (goal.assistId && !assister)) return null;
  const keeper = defenders.find(p => p.role === "GK") ?? defenders[0];
  const { situation, buildup, finish, shotLocation, xG } = details;
  const shot = point(shotLocation.x * 1.05, shotLocation.y * 0.68);
  const penalty = situation === "penalty", direct = situation === "directFreeKick";
  const corner = situation === "corner", indirect = situation === "indirectFreeKick";
  const crossing = corner || indirect || buildup === "cross";
  const fast = buildup === "counterattack" || buildup === "throughBall";
  const flank = Math.sign(lanes[assister?.role ?? scorer.role]) || (draw() < 0.5 ? -1 : 1);
  const ball: Frame[] = [];
  const players: Runner[] = [];
  const run = (p: Player, ...path: Frame[]) => players.push({ ...p, path });
  const contact = offset(shot, -0.95);
  let delivery: Point | undefined;
  let shotTime: number;
  let approach: Frame[];

  if (penalty || direct) {
    shotTime = 2.25;
    const start = offset(contact, -4.6, flank * 2.1);
    approach = [frame(0, start), frame(0.85, start), frame(1.6, offset(contact, -3, flank)), frame(shotTime, contact)];
    ball.push(frame(0, shot));
  } else if (assister) {
    // A dead ball, a wide delivery, or a pass into the scorer's run.
    const pass = corner ? point(104.4, 34 + flank * 33.4)
      : indirect ? point(74 + jitter(4), 34 + flank * 18)
      : crossing ? point(97 + jitter(5), 34 + flank * 26)
      : point(shot.x - (fast ? 21 : 12), clamp(shot.y + flank * (12 + jitter(4)), 6, 62));
    delivery = pass;
    const receive = crossing ? shot : offset(shot, fast ? -6 : -3, flank * 1.5);
    const start = corner || indirect ? pass : offset(pass, fast ? -11 : -6, -flank * 2);
    let release = corner || indirect ? 1.65 : 2.1;
    let startTime = 0;
    const support = attackers.find(p => p !== scorer && p !== assister && ["CM", "CAM", "CDM", "LM", "RM"].includes(p.role));
    if (support && buildup === "slowBuildup") {
      const first = offset(start, -6, -flank * 13);
      startTime = 0.75 + distance(first, start) / 13;
      release += startTime;
      ball.push(frame(0, offset(first, -2)), frame(0.75, first));
      run(support, frame(0, offset(first, -3)), frame(0.75, offset(first, -1)), frame(release + 2, offset(first, 9, flank * 3)));
    }
    const arrival = release + distance(pass, receive) / (crossing ? 20 : 16);
    shotTime = arrival + (crossing ? 0 : fast ? 1 : 0.85);
    const kick = corner ? offset(pass, 0, flank * 0.95) : offset(pass, -0.95);
    const from = corner ? offset(kick, -2, flank * 2) : offset(start, indirect ? -4 : -1);
    run(assister, frame(0, from), ...(startTime ? [frame(startTime, from)] : []),
      frame(release, kick), frame(shotTime + 1, offset(kick, corner ? -2 : 2, -flank * 3)));
    ball.push(frame(startTime, start), frame(release, pass));
    if (!crossing) ball.push({ ...frame(arrival, receive), arc: fast ? 0.65 : 0.15 });
    const runStart = offset(receive, fast ? -19 : -7, -flank * (3 + draw() * 3));
    approach = [frame(0, runStart),
      frame(release, offset(receive, fast ? -10 : -4, -flank * 2)),
      ...(!crossing ? [frame(arrival, offset(receive, -0.95))] : []), frame(shotTime, contact)];
  } else {
    shotTime = 3.5;
    const dribble = [frame(0, offset(shot, -15, flank * 5)), frame(1.45, offset(shot, -8, flank * 4)),
      frame(2.45, offset(shot, -5, -flank))];
    ball.push(...dribble);
    approach = [...dribble.map(p => frame(p.t, offset(p, -0.95))), frame(shotTime, contact)];
  }

  const height = finish === "header" ? 1.95 : finish === "volley" ? 0.9 : 0;
  ball.push({ ...frame(shotTime, shot), z: height, arc: crossing ? 2.5 + height : 0, bend: crossing ? flank * 1.6 : 0 });
  const targetSide = draw() < 0.5 ? -1 : 1;
  const target = point(105, 34 + targetSide * (3.25 - draw() * (0.6 + xG)));
  const goalTime = shotTime + distance(shot, target) / (finish === "header" ? 15 : 24 + jitter(3));
  const duration = goalTime + 1.9;
  const high = direct || draw() < 0.35;
  ball.push({ ...frame(goalTime, target), z: high ? 1.9 : 0.3, arc: direct ? 2.3 : 0.35, bend: direct ? targetSide * 1.6 : 0 },
    { ...frame(goalTime + 0.13, offset(target, 1.65)), z: high ? 1.4 : 0.2 },
    frame(goalTime + 0.6, offset(target, 0.9, -targetSide * 0.35)),
    { ...frame(goalTime + 1, offset(target, 0.6, -targetSide * 0.6)), arc: 0.25 });
  approach.push(frame(shotTime + 0.5, offset(contact, 1.4)),
    frame(duration, point(Math.min(104, shot.x + 5), shot.y - flank * 6)));

  // Draw and label the scorer ahead of supporting players.
  players.unshift({ ...scorer, path: approach });

  if (keeper) {
    const angle = Math.atan2(shot.y - 34, 105 - shot.x);
    const depth = penalty ? 0.18 : Math.min(fast ? 5 : 2.4, (105 - shot.x) * 0.48);
    const ready = point(105 - depth, 34 + Math.sin(angle) * 3);
    const dive = penalty && draw() < 0.45 ? -targetSide : targetSide;
    const reach = Math.min(2.5, (goalTime - shotTime) * 5.8);
    const save = offset(ready, -0.55, clamp(34 + dive * 2 - ready.y, -reach, reach));
    run(keeper, frame(0, point(penalty ? 104.82 : 103.6, 34 + (crossing ? flank * 2 : 0))),
      frame(shotTime + (penalty ? -0.06 : 0.1), ready), frame(goalTime + 0.18, save), frame(duration, offset(save, 0.25)));
  }

  // Place the two lines around the play. Leave the area and arc clear until
  // the penalty is struck, and keep a wall 9.15 m from a direct free kick.
  const others = [...defenders, ...attackers].filter(p => !players.some(r => r.side === p.side && r.id === p.id));
  const marking = others.filter(p => p.side !== goal.side).sort((a, b) => defenceDepth[b.role] - defenceDepth[a.role]);
  const line = others.filter(p => p.role !== "GK").sort((a, b) => lanes[a.role] - lanes[b.role]);
  for (const p of others) {
    const attacking = p.side === goal.side;
    const team = attacking ? attackers : defenders;
    const peers = team.filter(other => other.role === p.role);
    const lane = (lanes[p.role] + 9 * (peers.indexOf(p) - (peers.length - 1) / 2)) * (attacking ? 1 : -1);
    const mark = marking.indexOf(p);
    const depth = (attacking ? attackDepth : defenceDepth)[p.role];
    const push = (fast ? 16 : crossing ? 5 : 8) * (0.8 + jitter(0.2));
    let end = point(depth - Math.max(0, 92 - shot.x) * 0.6 + jitter(2.5),
      clamp(34 + lane + (shot.y - 34) * 0.4 + jitter(2), 3, 65));
    let start = offset(end, -push, flank * (crossing ? 4 : 2) + jitter(2));
    if (p.role === "GK") {
      start = end = point(15, 34);
    } else if (penalty) {
      const index = line.indexOf(p);
      const dy = (index - (line.length - 1) / 2) * 1.75 + jitter(1);
      const limit = Math.min(87.3, 94 - Math.sqrt(Math.max(0, 100 - dy * dy)));
      const drop = attacking && depth < 70 ? 14 : index % 2 ? 4 : 0;
      start = end = point(limit - drop - draw() * 2, 34 + dy);
    } else if (direct) {
      if (mark >= 0 && mark < 4) {
        const angle = Math.atan2(34 - shot.y, 105 - shot.x);
        const across = (mark - 1.5) * 1.8;
        start = end = offset(shot, 9.3 * Math.cos(angle) - across * Math.sin(angle),
          9.3 * Math.sin(angle) + across * Math.cos(angle));
      } else {
        end = point(depth + jitter(2), 34 + lane + jitter(2));
        start = offset(end, -1, jitter(1));
      }
    } else if (mark === 0) {
      start = offset(approach[0], fast ? 6 : 4, flank * 2);
      end = offset(shot, fast ? -3 : 0, flank * 2.8);
    } else if (mark === 1 && delivery && !corner && !indirect) {
      start = offset(ball[0], 6, -flank * 4);
      end = offset(delivery, 2, -flank * 3);
    } else if ((corner || indirect) && (depth > 77 || p.role === "CB")) {
      end = point(95 + jitter(4), 34 + lane * 0.55 + jitter(3));
      start = offset(end, -4, jitter(3));
    }
    const chase = offset(end, penalty ? 5 : 2 + jitter(1), clamp((shot.y - end.y) * 0.2, -4, 4));
    const path = [frame(0, start), frame(shotTime, end), frame(duration, chase)];
    const wall = direct && mark >= 0 && mark < 4;
    run(p, ...(wall ? path : supportingRun(path, players, ball, duration)));
  }
  return { players, ball, shotTime, goalTime, duration, viewHeight: penalty ? 32 : 40 };
}

export function replaySeed(identity: string) {
  let seed = 2166136261;
  for (let i = 0; i < identity.length; i++) seed = Math.imul(seed ^ identity.charCodeAt(i), 16777619);
  return seed;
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
  const animation = buildAnimation(goal, goal.details, info, replaySeed(identity));
  if (animation) cache.set(goal, animation);
  return animation;
}
