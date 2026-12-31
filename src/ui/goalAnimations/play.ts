import type { GoalDetails } from "../../engine/international/goalDetails";
import type { RandomSource } from "../../engine/shared/random";
import { add, attackDepth, changeVelocity, clamp, closeDown, delta, distance, frame, lanes, length, offset, point, rest, runningProfile, sample, steer, unit,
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
  flightSpeed?: number;
  flightTime?: number;
  arc?: number;
  bend?: number;
  dead?: boolean;
}

function passTime(metres: number, variation: number) {
  return metres / (clamp(8 + 0.5 * metres, 10, 22) * variation);
}

// The defensive planner already reserves space at the feet of the
// passer and receiver. Only the height of an obstructed flight can change.
export function liftBlockedPasses(ball: Frame[], moves: Possession[], players: Runner[]) {
  const opponents = players.filter(p => p.side !== moves.at(-1)!.runner.side);
  for (let i = 1; i < moves.length; i++) {
    const start = moves[i - 1].release, end = moves[i].receive;
    const arrival = ball.find(b => b.t === end);
    if (!arrival?.roll || end <= start) continue;
    const steps = Math.ceil((end - start) / 0.015);
    for (let j = 1; j < steps; j++) {
      const u = j / steps, t = start + u * (end - start);
      const pos = sample(ball, t);
      if (opponents.some(d => distance(pos, sample(d.path, t)) < 1.05))
        arrival.arc = Math.max(arrival.arc ?? 0, Math.min(4.5, 2.2 / (4 * u * (1 - u))));
    }
  }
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

// Plan backwards from the first touch. A receiver can sprint into space
// and ease down to carrying speed without changing either contact.
function approach(leg: Leg, contact: Frame, burst: boolean, counter: boolean, others: Runner[]) {
  const { direction, speed, player } = leg;
  const { top, acceleration } = runningProfile(player);
  const at = contact, time = contact.t;
  const room = Math.min((at.x - 0.6) / direction.x,
    direction.y ? (direction.y > 0 ? at.y - 0.6 : 67.4 - at.y) / Math.abs(direction.y) : Infinity);
  const jog = counter ? 2.3 : 1.55;
  const peak = Math.min(burst ? top : speed + 1.6, Math.sqrt(Math.max(speed ** 2, acceleration * room)));
  const steps = Math.ceil(time * 10);
  const desired: number[] = [];
  let v = speed, left = room;
  const dt = time / steps;
  for (let j = 1; j <= steps; j++) {
    const target = j * dt < (peak - speed) / acceleration + (burst ? 1.1 : 0.35) ? peak : jog;
    const safe = Math.sqrt(Math.max(0, 2 * acceleration * (left - v * dt)));
    const prev = clamp(Math.min(target, safe), v - acceleration * dt, v + acceleration * dt);
    left -= (v + prev) * dt / 2;
    desired.push(prev);
    v = prev;
  }

  // If the direct route meets a teammate, try approaching from either
  // shoulder. The first touch and its velocity stay fixed in every trial.
  let best = -1, route: Frame[] = [];
  for (const angle of [0, 0.28, -0.28, 0.6, -0.6, 1, -1]) {
    const heading = add(add(rest, direction, Math.cos(angle)), point(-direction.y, direction.x), Math.sin(angle));
    let next = contact, clearance = 1.65;
    const path: Frame[] = [];
    for (const speed of desired) {
      const velocity = changeVelocity(next.velocity!, add(rest, heading, speed), acceleration, dt);
      const p = add(next, add(velocity, next.velocity!), -dt / 2);
      next = frame((steps - path.length - 1) * dt, p, velocity);
      if (p.x < 0 || p.x > 105 || p.y < 0 || p.y > 68) clearance = 0;
      for (const other of others) clearance = Math.min(clearance, distance(p, sample(other.path, next.t)));
      path.push(next);
    }
    if (clearance > best) { best = clearance; route = path; }
    if (best >= 1.65) break;
  }
  return route.reverse();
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
  const penalty = situation === "penalty";
  const corner = situation === "corner", indirect = situation === "indirectFreeKick";
  const cross = corner || indirect || buildup === "cross";
  const cutback = variant === "cutback", overlap = variant === "overlap", switchPlay = variant === "switchOfPlay";
  const near = variant === "nearPost", far = variant === "farPost";
  const giveAndGo = variant === "oneTwo", long = variant === "longBall", solo = variant === "soloRun";
  const turnover = variant === "pressTurnover", rebound = variant === "rebound";
  const counter = buildup === "counterattack", fast = counter || buildup === "throughBall";
  const ball: Frame[] = [];
  const moves: Possession[] = [];
  const receivers: { leg: Leg; runner: Runner; burst: boolean }[] = [];
  let parry: Frame | undefined;
  const legs: Leg[] = [];
  const forward = point(1, 0);
  const range = (min: number, max: number) => min + Math.floor(draw() * (max - min + 1));
  const wide = (x: number, y: number) => point(x, 34 + flank * y);

  const tiki = variant === "tikiTaka" && assister && attackers.filter(p => p.role !== "GK").length >= 5;
  if (tiki) {
    // Work back from a slipped pass into the striker's run. The final A-B-A
    // exchange guarantees a return even in the shortest four-pass sequence.
    const pool = attackers.filter(p => p !== assister && p !== scorer && p.role !== "GK")
      .sort((a, b) => attackDepth[b.role] - attackDepth[a.role]);
    const receive = add(shot, unit(point(1, -0.2 * flank)), -6.3 * 0.98);
    const link = (player: Player, dx: number, dy: number): Leg => ({
      player, kick: offset(receive, dx, flank * dy), hold: 0.22, speed: 1, direction: forward
    });
    const a = link(pool[0], -14, -2), b = link(pool[1], -19 - draw() * 2, 2 + draw());
    const c = link(pool[2], -14, 4 + draw() * 3);
    legs.push(...[a, b, c, a, b, a].slice(-range(3, 6)), link(assister, -7 - draw() * 2, 3 + draw() * 2));
  } else if (assister && !penalty) {
    const pool = attackers.filter(p => p !== assister && p !== scorer && p.role !== "GK");
    const short = variant === "shortCorner" && pool.length > 0;
    const kick = solo ? offset(shot, -26, -flank * 4) : turnover ? offset(shot, -9, flank * 7) : rebound ? offset(shot, -11, flank * 7)
      : giveAndGo ? offset(shot, -6, flank * 9) : long && assister.role === "GK" ? wide(15, 5)
      : long ? offset(shot, -39, flank * 11)
      : short ? wide(100, 29) : corner ? wide(104.4, 33.4) : indirect ? wide(70 + draw() * 8, 18)
      : cutback ? wide(103.7, 17) : overlap ? wide(99, 27)
      : cross ? wide(92 + draw() * 9, 24 + draw() * 4)
      : point(shot.x - (fast ? 24 : 15), clamp(shot.y + flank * (8 + draw() * 5), 8, 60));
    legs.push({ player: assister, kick, hold: short ? 0.44 : corner || indirect ? 1.6 : fast ? 0.65 : overlap ? 1.06 : 0.82,
      direction: short ? unit(point(1, -flank)) : corner ? unit(point(1, -0.4 * flank)) : forward,
      speed: corner ? 3 : indirect ? 4 : overlap ? 6.6 : cutback ? 3.2 : fast ? 5.5 : cross ? 4.6 : 2.8,
      flightSpeed: !cross || cutback ? undefined : near ? 23 : far ? 18 : 20,
      arc: cutback ? 0.06 : cross ? (near ? 1.55 : far ? 3.6 : 2.6) + height * 0.8 : fast ? 0.48 : 0.1,
      bend: cutback ? 0 : cross ? flank * (near ? -1.6 : far ? 3 : 1.9) : 0, dead: (corner && !short) || indirect });
    if (short) {
      const player = pool.sort((a, b) => flank * (lanes[b.role] - lanes[a.role]))[0];
      legs.unshift({ player, kick: wide(104.4, 33.4), hold: 0.95, speed: 2.2,
        direction: unit(point(1, -0.45 * flank)), dead: true });
    }

    if (giveAndGo) legs[0].hold = 0.15;
    if (turnover) legs[0].hold = 0.52;
    const count = corner || indirect || giveAndGo || turnover || rebound || solo || assister.role === "GK" ? 0 : switchPlay || long ? 1 : counter ? range(1, 2) : cross ? range(1, 3)
      : fast ? range(1, 2) : range(2, 5);
    for (let i = 0; i < count && pool.length; i++) {
      const next = legs[0];
      const target = add(next.kick, next.direction, -next.speed * next.hold);
      // A reset to a deeper midfielder breaks up the slow build-up.
      const reset = !cross && !fast && i === 1;
      const x = target.x + (reset ? 3 : fast ? -13 : cross ? -7 : -6);
      const y = cross ? target.y - flank * (i === 0 ? 9 : 6) :
        target.y + (target.y > 34 ? -1 : 1) * (fast ? 9 + draw() * 7 : 12 + draw() * 9);
      const from = switchPlay ? wide(target.x - 19, -21) : overlap && !i ? wide(87, 19) : point(x, y);
      const cost = (p: Player) => distance(from, point(attackDepth[p.role] - (fast ? 20 : 6), 34 + lanes[p.role]))
        + (p.role === "CB" ? 6 : 0) - (overlap && !i && ["LW", "RW", "LM", "RM"].includes(p.role) ? 12 : 0);
      const player = pool.sort((a, b) => cost(a) - cost(b)).shift()!;
      legs.unshift({ player, kick: from, hold: overlap && !i ? 1.25 : fast ? 0.52 : 0.58, speed: fast ? 5 : 2.4,
        direction: unit(point(1, (target.y - from.y) * 0.07)), flightSpeed: switchPlay ? 23 : undefined,
        arc: switchPlay ? 6.5 : 0.08 });
    }
    if (counter && legs.length > 1) {
      const carrier = legs[0];
      carrier.hold = Math.max(17, (carrier.kick.x - 49) / carrier.direction.x) / carrier.speed;
    }
  }

  let time = 0;
  const firstTime = (cross || rebound) && !!legs.length;
  const shotSpeed = solo ? 6 : penalty ? 5.6 : cutback ? 5.8 : firstTime ? 4.2 : fast ? 6.3 : legs.length ? 3.7 : 4.5;
  const shotDirection = solo ? forward : unit(point(1, flank * (near ? 0.93 : far ? -0.98 : penalty ? -0.42 : firstTime ? -0.54 : -0.2)));
  const shotHold = solo ? 4 : turnover ? assister ? 0.45 : 1.35 : giveAndGo ? 0.52
    : penalty ? 2.15 : firstTime ? 0 : fast ? 0.98 : legs.length ? 0.76 : 3.3;
  legs.push({ player: scorer, kick: shot, speed: shotSpeed, direction: shotDirection,
    hold: shotHold, dead: penalty });
  if (giveAndGo && assister) {
    // Solve for the first kick along one uninterrupted sprint. Moving it
    // changes the length (and thus the flight time) of the outbound pass.
    const link = legs[0], variation = 0.9 + draw() * 0.2;
    const returnPoint = add(shot, shotDirection, -shotSpeed * shotHold);
    link.flightTime = passTime(distance(link.kick, returnPoint), 0.9 + draw() * 0.2);
    const atLink = add(link.kick, link.direction, -link.hold * link.speed);
    const start = (dt: number) => add(returnPoint, shotDirection, -shotSpeed * (dt + link.hold + link.flightTime!));
    let flightTime = 0.7;
    for (let i = 0; i < 10; i++) flightTime = passTime(distance(start(flightTime), atLink), variation);
    legs.unshift({ player: scorer, kick: start(flightTime), direction: shotDirection, speed: shotSpeed, hold: 0.58, flightTime });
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
    } else if (previous) {
      const metres = distance(previous.kick, receive);
      time += previous.flightTime ?? (previous.flightSpeed ? metres / previous.flightSpeed : passTime(metres, 0.9 + draw() * 0.2));
    }
    const release = time + hold;
    const cruise = giveAndGo ? release : long && leg.player === scorer ? 2.65 : fast ? 1.15
      : overlap && leg.player === assister ? 2 : firstTime && leg.player === scorer ? 1.05 : 0.5;
    const carry = counter && !i && !dead && hold >= 3;
    const openRun = situation === "openPlay" && !giveAndGo && !turnover && time > 0 && leg.player.role !== "GK";
    const burst = fast || overlap && leg.player === assister || leg.player === scorer && (long || cross);
    const path = curve ? [
      ...runIn(time, curve[0], unit(curve[0].velocity!), length(curve[0].velocity!), 0.5),
      ...curve.slice(1).map(p => ({ ...p, t: time + p.t }))
    ] : openRun ? [frame(time, hold ? offset(receive, -ballLead) : body, add(rest, direction, speed)),
      ...(hold ? [frame(release, body, add(rest, direction, speed))] : [])] : runIn(release, body, direction, speed, dead ? 0.21 : hold + cruise);
    // The first counter carry has open grass. Accelerate over the same
    // distance and duration, mirroring both velocities on the ball.
    if (carry) {
      const gain = runningProfile(leg.player).top * 0.86 - speed;
      path[0].velocity = add(rest, direction, speed - gain);
      path.at(-1)!.velocity = add(rest, direction, speed + gain);
    }
    const repeat = tiki && moves.find(m => m.runner.id === leg.player.id);
    const runner = repeat ? repeat.runner : { ...leg.player, path };
    if (repeat) {
      runner.path.push(frame(time, offset(receive, -ballLead), add(rest, direction, speed)), path.at(-1)!);
    }
    if (openRun && !repeat && !curve) receivers.push({ leg, runner, burst });
    moves.push({ runner, receive: time, release });
    if (previous?.flightTime !== 0) ball.push({ ...frame(time, receive, carry ? path[0].velocity : curve?.[0].velocity), z: hold ? 0 : height,
      arc: parry ? 0.32 : bounce ? 0.58 : previous?.arc, bend: previous?.bend,
      roll: previous && !bounce && !parry && (previous.arc ?? 0) < 0.5 ? 0.17 : 0 });
    // Straight carries only need endpoints. Mirror the runner's velocity on
    // curved carries so the ball stays the same distance ahead through turns.
    if (curve) {
      for (const p of curve.slice(1, -1)) ball.push(frame(time + p.t, offset(p, ballLead), p.velocity));
    }
    if (hold) ball.push({ ...frame(release, kick, carry ? path.at(-1)!.velocity : curve?.at(-1)?.velocity), z: leg.player === scorer ? height : 0 });
    time = release;
  }
  // Give the scorer and assister priority in the label layout.
  if (giveAndGo && assister) moves[0].runner = moves.at(-1)!.runner;
  const players = [...new Set(moves.map(m => m.runner).reverse())];
  for (const runner of players) {
    const end = runner.path.at(-1)!;
    const forward = counter ? Math.min(shot.x - end.x - 4, (time - end.t) * 3.6) : 4;
    const follow = offset(end, forward, -flank * 2);
    steer(runner.path, time, (t, p) => closeDown(p, follow, forward > 5 ? 5.8 : t < end.t + 0.4 ? 4 : 2),
      runningProfile(runner));
  }
  for (const { leg, runner, burst } of receivers) {
    const others = players.filter(p => p !== runner && p.path[0].t === 0);
    runner.path.unshift(...approach(leg, runner.path[0], burst, counter, others));
  }
  return { players, moves, shot, shotTime: time, ball, parry };
}
