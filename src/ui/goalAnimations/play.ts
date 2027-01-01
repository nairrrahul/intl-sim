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

// Lay out a combination in a moving frame. Work back from the last
// release, accounting for both ball travel and touches. A player who
// appears twice keeps running at the same velocity between receptions.
function combination(players: Player[], points: Point[], speed: number, quick: boolean, draw: RandomSource) {
  const legs = players.map((player, i): Leg => ({
    player, kick: points[i], direction: point(1, 0), speed,
    hold: quick ? 0.12 + draw() * 0.32 : 0.35 + draw() * 0.65, arc: 0.05
  }));
  let back = 0;
  for (let i = legs.length - 2; i >= 0; i--) {
    const next = legs[i + 1], variation = 0.9 + draw() * 0.2;
    const d = delta(points[i], points[i + 1]);
    let flight = 0;
    for (let j = 0; j < 8; j++) flight = passTime(Math.hypot(d.x + speed * flight, d.y), variation);
    back += flight + next.hold;
    legs[i].flightTime = flight;
    legs[i].kick = offset(points[i], -speed * back);
  }
  return legs;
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
  const { direction, player } = leg;
  const speed = length(contact.velocity!);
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
  flank: number, intoSpace: boolean, draw: RandomSource) {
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
  const outlet = counter && draw() < 0.3;
  const square = counter && draw() < 0.17;
  const ball: Frame[] = [];
  const moves: Possession[] = [];
  const receivers: { leg: Leg; runner: Runner; burst: boolean }[] = [];
  let parry: Frame | undefined;
  const legs: Leg[] = [];
  const forward = point(1, 0);
  const range = (min: number, max: number) => min + Math.floor(draw() * (max - min + 1));
  const wide = (x: number, y: number) => point(x, 34 + flank * y);

  const between = (min: number, max: number) => min + draw() * (max - min);
  const tiki = variant === "tikiTaka" && assister && attackers.filter(p => p.role !== "GK").length >= 5;
  const firstTime = !!assister && (cross || rebound);
  const shotSpeed = solo ? 6 : penalty ? 5.6 : cutback ? 5.8 : firstTime ? 4.2 : fast ? between(5.5, 6.8) : assister ? 3.7 : 4.5;
  const shotDirection = solo ? forward : unit(point(1, flank * (near ? 0.93 : far ? -0.98 : penalty ? -0.42
    : firstTime ? -0.54 : fast ? between(-0.42, 0.12) : -0.2)));
  const shotHold = solo ? 4 : turnover ? assister ? 0.45 : 1.35 : giveAndGo ? between(0.32, 0.66)
    : penalty ? 2.15 : firstTime ? 0 : fast ? between(0.55, 1.28) : assister ? between(0.4, 1.1) : 3.3;
  const finalTouch = add(shot, shotDirection, -shotSpeed * shotHold);
  if (tiki) {
    const pool = attackers.filter(p => p !== assister && p !== scorer && p.role !== "GK")
      .sort((a, b) => attackDepth[b.role] - attackDepth[a.role]);
    const side = draw() < 0.5 ? flank : -flank;
    const spots = [offset(finalTouch, -15, -2 * side), offset(finalTouch, between(-19, -18.4), side * between(4, 4.8)),
      offset(finalTouch, -11.3, side * between(6.1, 7.2)), offset(finalTouch, between(-8.7, -8), side * between(3.5, 4.2))];
    const pattern = draw() < 0.5 ? [0, 1, 2, 0, 1, 0, 3] : [1, 0, 2, 0, 1, 0, 3];
    const order = pattern.slice(-range(4, 7));
    const group = [...pool.slice(0, 3), assister];
    legs.push(...combination(order.map(i => group[i]), order.map(i => spots[i]), between(1.5, 2.1), true, draw));
  } else if (assister && !penalty) {
    const pool = attackers.filter(p => p !== assister && p !== scorer && p.role !== "GK");
    const short = variant === "shortCorner" && pool.length > 0;
    const driven = cross && !corner && !indirect && finish === "shot" && draw() < 0.45;
    const kick = solo ? offset(shot, -between(24, 33), -flank * between(3, 11))
      : turnover ? offset(shot, -9, flank * 7) : rebound ? offset(shot, -11, flank * 7)
      : giveAndGo ? offset(finalTouch, -between(2, 5), flank * between(6, 11))
      : long && assister.role === "GK" ? wide(between(9, 16), between(-6, 6))
      : long ? offset(finalTouch, -between(30, 44), flank * between(6, 15))
      : short ? wide(between(97, 101), between(26, 30)) : corner ? wide(104.4, 33.4)
      : indirect ? wide(between(68, 79), between(12, 25))
      : cutback ? wide(between(101, 103.5), between(12, 19)) : overlap ? wide(between(95, 100), between(24, 29))
      : cross ? wide(between(85, 101), between(21, 30))
      : square ? offset(finalTouch, -between(0.5, 3), flank * between(10, 18))
      : offset(finalTouch, -between(fast ? 13 : 6, fast ? 23 : 16), flank * between(4, fast ? 15 : 12));
    kick.y = clamp(kick.y, 0.6, 67.4);
    legs.push({ player: assister, kick,
      hold: short ? between(0.3, 0.8) : corner || indirect ? 1.6 : fast ? between(0.32, 0.92)
        : overlap ? between(0.85, 1.25) : cross ? between(0.44, 1.16) : between(0.55, 1.5),
      direction: short ? unit(point(1, -flank)) : corner ? unit(point(1, -0.4 * flank)) : forward,
      speed: corner ? 3 : indirect ? 4 : overlap ? 6.6 : cutback ? 3.2 : fast ? 5.5 : cross ? 4.6 : 2.8,
      flightSpeed: !cross || cutback ? undefined : near || driven ? between(21, 24) : far ? between(17, 20) : between(18, 22),
      arc: cutback ? 0.06 : driven ? 0.35 : cross ? (near ? 1.55 : far ? 3.6 : 2.6) + height * 0.8 : fast ? 0.2 : 0.1,
      bend: cutback || driven ? 0 : cross ? flank * (near ? -1.6 : far ? 3 : 1.9) : 0, dead: (corner && !short) || indirect });
    if (short) {
      const player = pool.sort((a, b) => flank * (lanes[b.role] - lanes[a.role]))[0];
      legs.unshift({ player, kick: wide(104.4, 33.4), hold: 0.95, speed: 2.2,
        direction: unit(point(1, -0.45 * flank)), dead: true });
    }

    if (giveAndGo) legs[0].hold = between(0.1, 0.32);
    if (turnover) legs[0].hold = 0.52;
    const count = corner || indirect || giveAndGo || turnover || rebound || solo || assister.role === "GK" ? 0
      : switchPlay || long ? 1 : fast ? range(1, 2) : cross ? range(1, 3) : range(2, 5);
    const recycle = !fast && !cross && count >= 3 && draw() < 0.48;
    const reset = !fast && !cross && !recycle && draw() < 0.7 ? range(0, count - 1) : -1;
    for (let i = 0; i < count && pool.length; i++) {
      const next = legs[0];
      const target = add(next.kick, next.direction, -next.speed * next.hold);
      const dx = reset === i ? between(2, 7) : -between(fast ? 8 : 3, square ? 20 : fast ? 16 : 10);
      const side = cross ? -flank : target.y > 34 ? -1 : 1;
      const dy = side * between(cross ? 4 : 6, fast ? 16 : cross ? 11 : 18);
      const from = switchPlay ? wide(target.x - between(10, 19), -between(17, 23))
        : overlap && !i ? offset(target, -between(4, 6), -flank * between(6, 10))
        : point(Math.max(10, target.x + dx), clamp(target.y + dy, 3, 65));
      const cost = (p: Player) => distance(from, point(attackDepth[p.role] - (fast ? 20 : 6), 34 + lanes[p.role]))
        + (p.role === "CB" ? 6 : 0) - (overlap && !i && ["LW", "RW", "LM", "RM"].includes(p.role) ? 12 : 0);
      const player = pool.sort((a, b) => cost(a) - cost(b)).shift()!;
      if (recycle && i === count - 3 && pool.length) {
        const helper = pool.shift()!;
        const layoff = offset(from, -between(4, 8), (from.y > 34 ? -1 : 1) * between(8, 14));
        legs.unshift(...combination([player, helper, player], [from, layoff, from], between(1.2, 1.75), false, draw));
        break;
      }
      legs.unshift({ player, kick: from, hold: overlap && !i ? between(1.05, 1.45) : fast ? between(0.3, 0.85)
        : cross ? between(0.4, 1.15) : between(0.48, 1.65), speed: fast ? 5 : between(1.7, 3.1),
        direction: unit(point(1, (target.y - from.y) * 0.07)), flightSpeed: switchPlay ? between(21, 25) : undefined,
        arc: switchPlay ? 6.5 : 0.08 });
    }
    if (counter && legs.length > 1) {
      // Either break immediately or play an early outlet to the runner.
      // Move the opening pass back with him to keep the first touch deep.
      const carrier = legs[outlet ? 1 : 0];
      const run = Math.max(between(17, 23), (legs[0].kick.x - 49) / carrier.direction.x);
      carrier.hold = run / carrier.speed;
      if (outlet) legs[0].kick.x = Math.max(6, legs[0].kick.x - run * carrier.direction.x);
    }
  }
  let time = 0;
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
    const { kick, direction, dead } = leg;
    let { speed, hold } = leg;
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
      const flight = distance(previous.kick, land) / (assister?.role === "GK" ? 25 : 19);
      time += flight;
      ball.push({ ...frame(time, land), arc: 9.81 * flight ** 2 / 8 });
      time += distance(land, receive) / 15;
    } else if (previous) {
      const metres = distance(previous.kick, receive);
      time += previous.flightTime ?? (previous.flightSpeed ? metres / previous.flightSpeed : passTime(metres, 0.9 + draw() * 0.2));
    }
    const openRun = (situation === "openPlay" || indirect) && !giveAndGo && !turnover && time > 0 && leg.player.role !== "GK";
    const carry = counter && !dead && hold >= 3;
    let gain = 0, push: number | undefined;
    if (openRun && fast && !tiki && !long && (leg.player !== scorer || intoSpace)) {
      // Keep the planned touches, retiming the run between them. A square
      // pass or a quick layoff leaves less room to take the ball in stride.
      const metres = speed * hold;
      const pass = unit(delta(previous.kick, receive));
      const alignment = pass.x * direction.x + pass.y * direction.y;
      const space = carry ? 1 : clamp(alignment / 0.8, 0, 1) * clamp((metres - 1.5) / 2.5, 0, 1);
      const { top } = runningProfile(leg.player);
      const target = top * (counter ? 0.87 : 0.93);
      gain = carry ? 0.035 * top : 0;
      speed += space * Math.max(0, target - speed) + gain;
      hold = metres / speed;
      if (space > 0) push = space * 0.32;
    } else if (carry) {
      // A break starting in possession still needs a standing start.
      gain = Math.min(2.9, runningProfile(leg.player).top * 0.86 - speed);
    }
    const release = time + hold;
    const cruise = giveAndGo ? release : long && leg.player === scorer ? 2.65 : fast ? 1.15
      : overlap && leg.player === assister ? 2 : firstTime && leg.player === scorer ? 1.05 : 0.5;
    const burst = fast || indirect || overlap && leg.player === assister || leg.player === scorer && (long || cross);
    const path = curve ? [
      ...runIn(time, curve[0], unit(curve[0].velocity!), length(curve[0].velocity!), 0.5),
      ...curve.slice(1).map(p => ({ ...p, t: time + p.t }))
    ] : openRun ? [frame(time, hold ? offset(receive, -ballLead) : body, add(rest, direction, speed)),
      ...(hold ? [frame(release, body, add(rest, direction, speed))] : [])] : runIn(release, body, direction, speed, dead ? 0.21 : hold + cruise);
    if (carry) {
      path[0].velocity = add(rest, direction, speed - gain);
      path.at(-1)!.velocity = add(rest, direction, speed + gain);
    }
    const repeat = !giveAndGo && moves.find(m => m.runner.id === leg.player.id);
    const runner = repeat ? repeat.runner : { ...leg.player, path };
    if (repeat) {
      runner.path.push(frame(time, offset(receive, -ballLead), add(rest, direction, speed)), path.at(-1)!);
    }
    if (openRun && !repeat && !curve) receivers.push({ leg, runner, burst });
    moves.push({ runner, receive: time, release });
    if (previous?.flightTime !== 0) ball.push({ ...frame(time, receive, carry && !push ? path[0].velocity : curve?.[0].velocity), z: hold ? 0 : height,
      arc: previous && !parry ? Math.min(bounce ? 0.58 : previous.arc ?? 0,
        9.81 * (time - ball.at(-1)!.t) ** 2 / 8) : parry ? 0.32 : undefined, bend: previous?.bend,
      roll: previous && !bounce && !parry && (previous.arc ?? 0) < 0.5 ? 0.17 : 0 });
    // Let the first touch run ahead, then catch it before release. On a
    // long outlet, match the accelerating runner again after one stride.
    if (carry && push) {
      const settle = time + 0.9;
      const velocity = add(path[0].velocity!, direction, 2 * gain * (settle - time) / hold);
      ball.push({ ...frame(settle, offset(sample(path, settle), ballLead), velocity), roll: push });
    } else if (curve) {
      for (const p of curve.slice(1, -1)) ball.push(frame(time + p.t, offset(p, ballLead), p.velocity));
    }
    if (hold) ball.push({ ...frame(release, kick, carry ? path.at(-1)!.velocity : curve?.at(-1)?.velocity),
      roll: carry ? undefined : push, z: leg.player === scorer ? height : 0 });
    time = release;
  }
  // Give the scorer and assister priority in the label layout.
  if (giveAndGo && assister) moves[0].runner = moves.at(-1)!.runner;
  const players = [...new Set(moves.map(m => m.runner).reverse())];
  for (const runner of players) {
    const end = runner.path.at(-1)!;
    const forward = counter ? Math.min(shot.x - end.x - 4, (time - end.t) * 3.6) : 4;
    const follow = offset(end, Math.min(forward, 103 - end.x), -flank * 2);
    steer(runner.path, time, (t, p) => closeDown(p, follow, forward > 5 ? 5.8 : t < end.t + 0.4 ? 4 : 2),
      runningProfile(runner));
  }
  for (const { leg, runner, burst } of receivers) {
    const others = players.filter(p => p !== runner && p.path[0].t === 0);
    runner.path.unshift(...approach(leg, runner.path[0], burst, counter, others));
  }
  return { players, moves, shot, shotTime: time, ball, parry };
}
