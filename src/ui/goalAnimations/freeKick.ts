import type { GoalDetails } from "../../engine/international/goalDetails";
import type { RandomSource } from "../../engine/shared/random";
import type { GoalAnimation } from "./animation";
import { add, closeDown, delta, distance, frame, offset, point, rest, steer, unit,
  type Frame, type Player, type Runner } from "./motion";
import { shotPace } from "./play";

const wallRadius = 9.15;

export function directFreeKick(details: GoalDetails, attackers: Player[], defenders: Player[], scorer: Player,
  keeper: Player | undefined, attacksLeft: boolean, draw: RandomSource): GoalAnimation {
  const spot = point(details.shotLocation.x * 1.05, details.shotLocation.y * 0.68);
  const metres = distance(spot, point(105, 34));
  const angle = Math.abs(Math.atan2(spot.y - 34, 105 - spot.x));
  const near = Math.sign(spot.y - 34) || (draw() < 0.5 ? -1 : 1);
  const target = point(105, 34 + near * (2.9 + draw() * 0.42));
  const axis = unit(delta(spot, target)), across = point(-axis.y * near, axis.x * near);
  const range = distance(spot, target);
  const roll = draw(), freeKickFlight = roll < 0.65 ? "over" : roll < 0.9 ? "around" : "under";
  const shotTime = 2.2;
  const flight = range / shotPace(spot, 21 + draw() * 6);
  const goalTime = shotTime + flight, duration = goalTime + 3.55;
  const crossing = wallRadius / range;
  const wallTime = shotTime + flight * crossing;

  const run = unit(add(axis, across, -0.52));
  const strike = add(spot, run, -0.95), start = add(strike, run, -3.2);
  const taker = [frame(0, start, rest), frame(shotTime - 1.18, start, rest),
    frame(shotTime, strike, add(rest, run, 5.4))];
  const players: Runner[] = [{ ...scorer, path: taker }];
  const size = angle > 0.65 ? 1 : angle > 0.5 ? 2 : metres > 24 ? 3 : metres > 21 ? 4 : 5;
  const backs = defenders.filter(p => p !== keeper);
  const wall = backs.slice(0, size);
  const ready = point(104.45, 34 - near * 2.25);
  // Space the circular player markers shoulder to shoulder on the legal
  // radius. Leave a clear line from the uncovered post to the ball.
  const spacing = 1.48 / wallRadius;
  const sight = unit(delta(spot, ready));
  const sightAngle = Math.asin(sight.x * across.x + sight.y * across.y);
  const innerAngle = Math.max(wall.length >= 3 ? -spacing : 0, sightAngle + 1.05 / wallRadius);
  for (const [i, player] of wall.entries()) {
    const turn = innerAngle + i * spacing;
    const pos = add(add(spot, axis, wallRadius * Math.cos(turn)), across, wallRadius * Math.sin(turn));
    const watch = add(add(pos, axis, 0.75), across, 0.4 * (i - (wall.length - 1) / 2));
    players.push({ ...player, path: [frame(0, pos, rest), frame(wallTime + 0.3, pos, rest),
      frame(goalTime + 0.8, watch, rest)] });
  }

  // Resolve curl perpendicular to the shot, even at wide angles. An outside
  // bend clears the end marker before curling back to the near post.
  const outside = wallRadius * Math.sin(innerAngle + (wall.length - 1) * spacing);
  const curl = freeKickFlight === "around" ? (outside + 1.65) / (4 * crossing * (1 - crossing))
    : freeKickFlight === "over" ? -0.85 : 0;
  const netHeight = freeKickFlight === "under" ? 0.08 : 1.6 + draw() * 0.52;
  const ball: Frame[] = [frame(0, spot), frame(shotTime, spot)];
  const arc = freeKickFlight === "over" ? 2.9 : freeKickFlight === "around" ? 0.38 : 0.02;
  for (let i = 1; i <= 36; i++) {
    const u = i / 36, curve = 4 * u * (1 - u);
    const p = i === 36 ? target : add(add(spot, axis, range * u), across, curl * curve);
    ball.push({ ...frame(shotTime + flight * u, p), z: netHeight * u + arc * curve });
  }
  ball.push({ ...frame(goalTime + 0.13, offset(target, 1.65)), z: netHeight * 0.7 },
    frame(goalTime + 0.6, offset(target, 0.9, -near * 0.35)),
    { ...frame(goalTime + 1, offset(target, 0.6, -near * 0.6)), arc: 0.25 });

  if (keeper) {
    const step = offset(ready, -0.18, near * 0.38);
    const dive = point(103.9, 34 + near * Math.min(1.55, flight * 5 - 2));
    players.push({ ...keeper, path: [frame(0, ready, rest), frame(shotTime, ready, rest),
      frame(shotTime + 0.18, step, rest), frame(shotTime + 0.24, step, rest),
      frame(goalTime + 0.04, dive, rest)] });
  }

  // Reserve the entire shooting lane and the keeper's sightline. Alternate
  // runners and markers along the edge of the area, clear of the wall.
  const runners = attackers.filter(p => p !== scorer);
  const markers = backs.slice(size);
  const waiting = Array.from({ length: Math.max(runners.length, markers.length) }, (_, i) => [markers[i], runners[i]]).flat();
  const slots = [88, 85, 91, 82, 79].flatMap(x => Array.from({ length: 18 }, (_, i) =>
    point(x + draw() * 2.8 - 1.4, 34 + (i % 2 ? -1 : 1) * (1 + Math.floor(i / 2) * 2.4 + draw()))));
  const celebrate = add(spot, across, 4);
  steer(taker, duration, (t, p) => t < goalTime ? rest : closeDown(p, celebrate, 4));
  let join = 0;
  for (const player of waiting) {
    if (!player) continue;
    const attacking = player.side === scorer.side;
    const pos = player.role === "GK" ? point(15, 34) : slots.find(slot =>
      distance(slot, spot) >= (attacking ? 5 : wallRadius) &&
      Math.abs((slot.x - spot.x) * across.x + (slot.y - spot.y) * across.y) > 6 &&
      players.every(p => distance(slot, p.path[0]) > 2.3))!;
    const path = [frame(0, pos, rest), frame(goalTime, pos, rest)];
    if (attacking && player.role !== "GK") {
      const theta = join++ * 2.4;
      const aim = offset(celebrate, 2.4 * Math.cos(theta), 2.4 * Math.sin(theta));
      steer(path, duration, (t, p) => closeDown(p, aim, Math.min(6.5, (duration - t) * 4.5)));
    }
    players.push({ ...player, path });
  }
  return { players, ball, shotTime, goalTime, duration, attacksLeft, viewHeight: 40, finish: "shot",
    wall: wall.map(p => p.id), wallTime, freeKickFlight, contacts: [{ id: scorer.id, release: shotTime }] };
}
