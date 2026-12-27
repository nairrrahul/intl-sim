import type { GoalDetails } from "../../engine/international/goalDetails";
import type { RandomSource } from "../../engine/shared/random";
import { add, attackDepth, clamp, delta, distance, frame, lanes, length, offset, point, rest, unit,
  type Frame, type Player, type Point, type Runner } from "./motion";
import type { Possession } from "./movement";

const ballLead = 0.95;

/** Driven strikes get an extra 7 m/s from outside the penalty area. */
export function shotPace(from: Point, normal: number) {
  return from.x < 88.5 || Math.abs(from.y - 34) > 20.16 ? normal + 7 : normal;
}

interface Leg {
  player: Player;
  kick: Point;
  hold: number;
  speed: number;
  direction: Point;
  flightSpeed: number;
  flightTime?: number;
  arc?: number;
  bend?: number;
  dead?: boolean;
}

// Work backwards from a known contact. Accelerate into a run at 4.5 m/s²,
// then carry at pace, so moving a pass in time also moves the receiver.
function runIn(t: number, end: Point, direction: Point, speed: number, cruise: number) {
  const ramp = speed / 4.5;
  const start = t - cruise - ramp;
  const path: Frame[] = [];
  if (start > 0) path.push(frame(0, add(end, direction, -speed * (cruise + ramp / 2)), rest));
  if (t > cruise) {
    const dt = Math.min(t - cruise, ramp);
    const v = speed - 4.5 * dt;
    path.push(frame(Math.max(0, start), add(end, direction, -speed * cruise - (v + speed) * dt / 2),
      add(rest, direction, v)));
  }
  if (cruise > 0 && t > 0)
    path.push(frame(Math.max(0, t - cruise), add(end, direction, -speed * Math.min(cruise, t)), add(rest, direction, speed)));
  path.push(frame(t, end, add(rest, direction, speed)));
  return path;
}

function soloRun(end: Point, flank: number) {
  // Ease off, cut inside, then accelerate past the second challenge.
  const path = [frame(0, offset(end, -18.4, flank * 5.6), point(4.8, flank * 1.8))];
  for (const v of [point(3, -flank * 1.5), point(4, -flank * 3), point(6, -flank * 2), point(6, 0)]) {
    const prev = path.at(-1)!;
    path.push(frame(prev.t + 1, add(prev, add(prev.velocity!, v), 0.5), v));
  }
  return path;
}

export function planPlay(details: GoalDetails, attackers: Player[], scorer: Player, assister: Player | undefined, victim: Player | undefined,
  flank: number, draw: RandomSource) {
  const { situation, buildup, finish, shotLocation, variant } = details;
  const shot = point(shotLocation.x * 1.05, shotLocation.y * 0.68);
  const height = finish === "header" ? 1.95 : finish === "volley" ? 0.9 : 0;
  const penalty = situation === "penalty", direct = situation === "directFreeKick";
  const corner = situation === "corner", indirect = situation === "indirectFreeKick";
  const cross = corner || indirect || buildup === "cross";
  const cutback = variant === "cutback", overlap = variant === "overlap", switchPlay = variant === "switchOfPlay";
  const near = variant === "nearPost", far = variant === "farPost";
  const giveAndGo = variant === "oneTwo", long = variant === "longBall", solo = variant === "soloRun";
  const turnover = variant === "pressTurnover", rebound = variant === "rebound";
  const counter = buildup === "counterattack", fast = counter || buildup === "throughBall";
  const ball: Frame[] = [];
  const moves: Possession[] = [];
  let parry: Frame | undefined;
  const legs: Leg[] = [];
  const forward = point(1, 0);
  const range = (min: number, max: number) => min + Math.floor(draw() * (max - min + 1));
  const wide = (x: number, y: number) => point(x, 34 + flank * y);

  if (assister && !penalty && !direct) {
    const pool = attackers.filter(p => p !== assister && p !== scorer && p.role !== "GK");
    const short = variant === "shortCorner" && pool.length > 0;
    const kick = solo ? offset(shot, -26, -flank * 4) : turnover ? offset(shot, -9, flank * 7) : rebound ? offset(shot, -11, flank * 7)
      : giveAndGo ? offset(shot, -6, flank * 9) : long ? offset(shot, -39, flank * 11)
      : short ? wide(100, 29) : corner ? wide(104.4, 33.4) : indirect ? wide(70 + draw() * 8, 18)
      : cutback ? wide(103.7, 17) : overlap ? wide(99, 27)
      : cross ? wide(92 + draw() * 9, 24 + draw() * 4)
      : point(shot.x - (fast ? 24 : 13), clamp(shot.y + flank * (8 + draw() * 5), 8, 60));
    legs.push({ player: assister, kick, hold: short ? 0.44 : corner || indirect ? 1.6 : fast ? 0.65 : overlap ? 1.06 : 0.82,
      direction: short ? unit(point(1, -flank)) : corner ? unit(point(1, -0.4 * flank)) : forward,
      speed: corner ? 3 : indirect ? 4 : overlap ? 6.6 : cutback ? 3.2 : fast ? 5.5 : cross ? 4.6 : 2.8,
      flightSpeed: near ? 23 : far ? 18 : cross ? 20 : fast ? 19 : 15,
      arc: cutback ? 0.06 : cross ? (near ? 1.55 : far ? 3.6 : 2.6) + height * 0.8 : fast ? 0.48 : 0.1,
      bend: cutback ? 0 : cross ? flank * (near ? -1.6 : far ? 3 : 1.9) : 0, dead: (corner && !short) || indirect });
    if (short) {
      const player = pool.sort((a, b) => flank * (lanes[b.role] - lanes[a.role]))[0];
      legs.unshift({ player, kick: wide(104.4, 33.4), hold: 0.95, speed: 2.2,
        direction: unit(point(1, -0.45 * flank)), flightSpeed: 12, dead: true });
    }

    if (giveAndGo) {
      legs[0].hold = 0.15;
      legs[0].flightTime = 0.55;
    }
    if (turnover) legs[0].hold = 0.52;
    const count = corner || indirect || giveAndGo || turnover || rebound || solo ? 0 : switchPlay || long ? 1 : counter ? range(1, 2) : cross ? range(1, 3)
      : fast ? range(1, 2) : range(2, 5);
    for (let i = 0; i < count && pool.length; i++) {
      const next = legs[0];
      const target = add(next.kick, next.direction, -next.speed * next.hold);
      // A reset to a deeper midfielder breaks up the slow build-up.
      const reset = !cross && !fast && i === 1;
      const x = target.x + (reset ? 3 : fast ? -13 : cross ? -7 : -4);
      const y = cross ? target.y - flank * (i === 0 ? 9 : 6) :
        target.y + (target.y > 34 ? -1 : 1) * (9 + draw() * 7);
      const from = switchPlay ? wide(target.x - 19, -21) : overlap && !i ? wide(87, 19) : point(x, y);
      const cost = (p: Player) => distance(from, point(attackDepth[p.role] - (fast ? 20 : 6), 34 + lanes[p.role]))
        + (p.role === "CB" ? 6 : 0) - (overlap && !i && ["LW", "RW", "LM", "RM"].includes(p.role) ? 12 : 0);
      const player = pool.sort((a, b) => cost(a) - cost(b)).shift()!;
      legs.unshift({ player, kick: from, hold: overlap && !i ? 1.25 : fast ? 0.52 : 0.58, speed: fast ? 5 : 2.4,
        direction: unit(point(1, (target.y - from.y) * 0.07)), flightSpeed: switchPlay ? 23 : fast ? 21 : 16,
        arc: switchPlay ? 6.5 : 0.08 });
    }
  }

  let time = 0;
  const firstTime = (cross || rebound) && !!legs.length;
  const shotSpeed = solo ? 6 : penalty || direct ? 5.6 : cutback ? 5.8 : firstTime ? 4.2 : fast ? 6.3 : legs.length ? 3.7 : 4.5;
  const shotDirection = solo ? forward : unit(point(1, flank * (near ? 0.93 : far ? -0.98 : direct || penalty ? -0.42 : firstTime ? -0.54 : -0.2)));
  const shotHold = solo ? 4 : turnover ? assister ? 0.45 : 1.35 : giveAndGo ? 0.52
    : penalty || direct ? 2.15 : firstTime ? 0 : fast ? 0.98 : legs.length ? 0.76 : 3.3;
  legs.push({ player: scorer, kick: shot, speed: shotSpeed, direction: shotDirection, flightSpeed: 0,
    hold: shotHold, dead: penalty || direct });
  if (giveAndGo && assister) {
    // Sight both passes along a single uninterrupted sprint.
    legs.unshift({ player: scorer, kick: add(shot, shotDirection, -shotSpeed * (shotHold + 1.25)),
      direction: shotDirection, speed: shotSpeed, hold: 0.58, flightTime: 0.55, flightSpeed: 18 });
  }
  if (turnover && victim) {
    const thief = legs[0];
    legs.unshift({ player: victim, kick: add(thief.kick, thief.direction, -thief.hold * thief.speed),
      hold: 1.15, direction: point(-1, 0), speed: 2.5, flightSpeed: 0, flightTime: 0 });
  }

  for (const [i, leg] of legs.entries()) {
    const { kick, direction, speed, hold, dead } = leg;
    const previous = legs[i - 1];
    const body = dead || !hold ? add(kick, direction, -ballLead)
      : offset(kick, leg.player.side === scorer.side ? -ballLead : ballLead);
    const curve = solo && leg.player === scorer ? soloRun(body, flank) : undefined;
    const receive = curve ? offset(curve[0], ballLead) : dead ? kick : add(kick, direction, -speed * hold);
    const bounce = long && leg.player === scorer;
    if (rebound && previous) {
      const save = point(103.6, 34 + flank * 1.4);
      time += distance(previous.kick, save) / shotPace(previous.kick, 23);
      parry = { ...frame(time, save), z: 0.78, arc: 0.42 };
      ball.push(parry);
      time += distance(save, receive) / 10;
    } else if (bounce && previous) {
      const land = add(previous.kick, delta(previous.kick, receive), 0.78);
      time += distance(previous.kick, land) / 20;
      ball.push({ ...frame(time, land), arc: 5.3 });
      time += distance(land, receive) / 15;
    } else if (previous) time += previous.flightTime ?? distance(previous.kick, receive) / previous.flightSpeed;
    const release = time + hold;
    const cruise = giveAndGo || long && leg.player === scorer ? 2.65 : fast ? 1.15
      : overlap && leg.player === assister ? 2 : firstTime && leg.player === scorer ? 1.05 : 0.5;
    const path = curve ? [
      ...runIn(time, curve[0], unit(curve[0].velocity!), length(curve[0].velocity!), 0.5),
      ...curve.slice(1).map(p => ({ ...p, t: time + p.t }))
    ] : runIn(release, body, direction, speed, dead ? 0.21 : hold + cruise);
    const runner = { ...leg.player, path };
    moves.push({ runner, receive: time, release });
    if (previous?.flightTime !== 0) ball.push({ ...frame(time, receive, curve?.[0].velocity), z: hold ? 0 : height,
      arc: parry ? 0.32 : bounce ? 0.58 : previous?.arc, bend: previous?.bend,
      roll: previous && !bounce && !parry && (previous.arc ?? 0) < 0.5 ? 0.17 : 0 });
    // Straight carries only need endpoints. Mirror the runner's velocity on
    // curved carries so the ball stays the same distance ahead through turns.
    if (curve) {
      for (const p of curve.slice(1, -1)) ball.push(frame(time + p.t, offset(p, ballLead), p.velocity));
    }
    if (hold) ball.push({ ...frame(release, kick, curve?.at(-1)?.velocity), z: leg.player === scorer ? height : 0 });
    time = release;
  }
  // Give the scorer and assister priority in the label layout.
  if (giveAndGo && assister) moves[0].runner = moves.at(-1)!.runner;
  const players = [...new Set(moves.map(m => m.runner).reverse())];
  return { players, moves, shot, shotTime: time, ball, parry };
}
