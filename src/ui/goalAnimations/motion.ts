import type { MatchSide } from "../../engine/international/types";
import type { Position } from "../../engine/players/types";
import { seededRandom, seedFromString } from "../../engine/shared/random";

export interface Point { x: number; y: number }
export interface Frame extends Point {
  t: number;
  z?: number;
  /** Flight into this frame. */
  arc?: number;
  bend?: number;
  roll?: number;
  velocity?: Point;
}
export interface Player { id: string; side: MatchSide; role: Position }
export interface Runner extends Player { path: Frame[] }

// Saves don't contain individual track speeds. Give each player a stable
// physical profile independent of which side currently has possession.
export function runningProfile(player: Player) {
  const draw = seededRandom(seedFromString("pace|" + player.id));
  const wide = Math.abs(lanes[player.role]) > 0;
  const top = 8.05 + draw() * 1.1 + (wide ? 0.4 : player.role === "ST" ? 0.25 : 0);
  return { top, acceleration: 4.2 + draw() * 0.6 };
}

export const point = (x: number, y: number) => ({ x, y });
export const frame = (t: number, p: Point, velocity?: Point): Frame => ({ t, x: p.x, y: p.y, velocity });
export const offset = (p: Point, x: number, y = 0) => point(p.x + x, p.y + y);
export const add = (p: Point, v: Point, k = 1) => offset(p, v.x * k, v.y * k);
export const delta = (a: Point, b: Point) => point(b.x - a.x, b.y - a.y);
export const length = (a: Point) => Math.hypot(a.x, a.y);
export const distance = (a: Point, b: Point) => length(delta(a, b));
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
export const rest = point(0, 0);
export const unit = (v: Point) => length(v) ? add(rest, v, 1 / length(v)) : point(1, 0);
const limit = (v: Point, max: number) => length(v) > max ? add(rest, unit(v), max) : v;

export function changeVelocity(v: Point, aim: Point, acceleration: number, dt: number) {
  return add(v, limit(delta(v, aim), acceleration * dt));
}

export function sample(path: Frame[], t: number) {
  let low = 0, high = path.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (path[mid].t < t) low = mid;
    else high = mid;
  }
  const a = path[low], b = path[high];
  const dt = b.t - a.t;
  const u = dt ? clamp((t - a.t) / dt, 0, 1) : 0;
  // Integrated constant acceleration between steering updates. Scripted runs
  // use the same interpolator with matching position and velocity at contacts.
  if (a.velocity && b.velocity) {
    const tangent = (x: number, y: number) => dt * u * (1 - u) * ((1 - u) * x - u * y);
    const p = add(a, delta(a, b), u * u * (3 - 2 * u));
    return { x: p.x + tangent(a.velocity.x, b.velocity.x), y: p.y + tangent(a.velocity.y, b.velocity.y), z: 0 };
  }
  const progress = u + (b.roll ?? 0) * u * (1 - u);
  const flight = 4 * u * (1 - u);
  return {
    x: a.x + (b.x - a.x) * progress,
    y: a.y + (b.y - a.y) * progress + (b.bend ?? 0) * flight,
    z: (a.z ?? 0) * (1 - u) + (b.z ?? 0) * u + (b.arc ?? 0) * flight
  };
}

// Cap the vector change, including the lateral acceleration needed to turn.
// Plan for stopping distance at the boundaries instead of clipping positions.
export function steer(path: Frame[], until: number, desired: (t: number, p: Frame) => Point,
  profile = { acceleration: 4.8, top: Infinity }) {
  const start = path.at(-1)!;
  const steps = Math.ceil((until - start.t) * 10);
  for (let i = 1; i <= steps; i++) {
    const prev = path.at(-1)!;
    const t = i === steps ? until : start.t + (until - start.t) * i / steps;
    const dt = t - prev.t;
    const v = prev.velocity ?? rest;
    const wanted = limit(desired(prev.t, prev), profile.top);
    const safe = (d: number) => Math.sqrt(Math.max(0, 7 * d));
    const aim = point(clamp(wanted.x, -safe(prev.x), safe(104.7 - prev.x)),
      clamp(wanted.y, -safe(prev.y), safe(68 - prev.y)));
    const next = changeVelocity(v, aim, profile.acceleration, dt);
    path.push(frame(t, add(prev, add(v, next), dt / 2), next));
  }
}

export function closeDown(p: Point, target: Point, speed: number) {
  const d = delta(p, target);
  return limit(add(rest, d, 1.7), Math.min(speed, Math.sqrt(7 * length(d))));
}

// Lanes are relative to each team's own direction of attack.
export const lanes: Record<Position, number> = {
  LB: -17, RB: 17, LM: -15, RM: 15, LW: -14, RW: 14,
  GK: 0, CB: 0, CDM: 0, CM: 0, CAM: 0, ST: 0
};
export const attackDepth: Record<Position, number> = {
  GK: 15, CB: 48, LB: 66, RB: 66, CDM: 67, CM: 76, LM: 80, RM: 80, CAM: 84, LW: 88, RW: 88, ST: 94
};
export const defenceDepth: Record<Position, number> = {
  GK: 104, CB: 96, LB: 96, RB: 96, CDM: 89, CM: 83, LM: 80, RM: 80, CAM: 77, LW: 73, RW: 73, ST: 62
};
