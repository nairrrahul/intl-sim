import { FORMATION_LAYOUTS } from "../../engine/players/formations";
import type { Position } from "../../engine/players/types";
import type { GoalDetails } from "../../engine/international/goalDetails";
import type { RandomSource } from "../../engine/shared/random";
import { clamp, distance, frame, offset, point, runningProfile, sample, steer, rest,
  type Frame, type Point, type Runner } from "./motion";
import type { Possession } from "./movement";
import { spaceRuns } from "./spacing";

type Scheme = "low" | "mid" | "high" | "recovery";
type Failure = "lostRunner" | "latePress" | "steppedOut" | "slowLine" | "beatenDuel";
export interface Defence {
  scheme: Scheme;
  press: { t: number; id?: string; cover?: string }[];
  mistake?: { kind: Failure; id: string; from: number };
}

interface Slot {
  player: Runner;
  line: number;
  lane: number;
  path: Frame[];
  mark?: Runner;
}

// Match the recorded XI, including any slots now vacant through dismissal.
// Substitutes inherit their formation role in lineup(). Y is reversed for
// the side facing left. Old saves may only have the active players' roles.
function formation(players: Runner[], roles: readonly (Position | null)[]): Slot[] {
  const key = (a: readonly (Position | null)[]) => a.filter(p => p && p !== "GK").sort().join();
  const shape = key(roles);
  const layout = Object.values(FORMATION_LAYOUTS).find(rows => key(rows.flat()) === shape);
  const rows = layout ? layout.slice(0, -1).reverse() : [
    ["LB", "CB", "RB"], ["LM", "CDM", "CM", "CAM", "RM"], ["LW", "ST", "RW"]
  ];
  const slots: Slot[] = [];
  for (const [line, row] of rows.entries()) {
    const members = players.filter(p => row.includes(p.role))
      .sort((a, b) => row.indexOf(b.role) - row.indexOf(a.role));
    const gap = members.length >= 5 ? 9 : 10;
    members.forEach((player, i) => slots.push({ player, line, lane: gap * (i - (members.length - 1) / 2), path: [] }));
  }
  return slots;
}

function nearest(slots: Slot[], cost: (s: Slot) => number) {
  let best: Slot | undefined, score = Infinity;
  for (const slot of slots) {
    const value = cost(slot);
    if (value < score) { score = value; best = slot; }
  }
  return best;
}

function block(slots: Slot[], b: Point, scheme: Scheme, t: number, depth: number) {
  const shift = clamp((b.y - 34) * 0.52, -12, 12);
  const narrow = scheme === "low" ? 0.88 : scheme === "recovery" ? clamp(0.68 + t * 0.08, 0.68, 1) : 1;
  const spacing = scheme === "low" ? 8.5 : scheme === "high" ? 11 : 10;
  for (const slot of slots) {
    const far = slot.lane * shift < 0;
    const tuck = far ? Math.abs(shift) * 0.016 : 0;
    const screen = slot.line >= 2 ? clamp((b.y - 34 - slot.lane) * 0.15, -3, 3) : 0;
    slot.path.push(frame(t, point(depth - slot.line * spacing,
      34 + shift + slot.lane * (narrow - tuck) + screen)));
  }
}

const target = (slot: Slot) => slot.path.at(-1)!;
const aim = (slot: Slot, p: Point) => Object.assign(target(slot), { x: p.x, y: p.y });

function fillGap(slots: Slot[], vacant: Slot, busy: Set<Slot>) {
  const neighbour = nearest(slots, s => s.line === vacant.line && !busy.has(s)
    ? Math.abs(s.lane - vacant.lane) : Infinity);
  if (neighbour) target(neighbour).y += (target(vacant).y - target(neighbour).y) * 0.35;
}

function markBox(slots: Slot[], busy: Set<Slot>, runners: Runner[], t: number, line: number,
  setPiece: boolean, delivery: number, freeKick: boolean) {
  for (const s of busy) s.mark = undefined;
  const threats = runners.map(runner => ({ runner, p: sample(runner.path, t) }))
    .filter(({ p }) => setPiece || p.x > 85 && Math.abs(p.y - 34) < 23)
    .sort((a, b) => {
      // On a corner the zonal guards leave fewer markers than runners.
      // Preserve the scorer's duel even when he hangs back for a cutback.
      if (setPiece && a.runner === runners[0]) return -1;
      if (setPiece && b.runner === runners[0]) return 1;
      return b.p.x - a.p.x;
    });
  for (const { runner, p } of threats) {
    const marker = nearest(slots, s => {
      if (busy.has(s)) return Infinity;
      // Keep assignments across frames. A holding midfielder takes runners
      // at the top of the area rather than dragging a centre back forward.
      const wrongLine = s.line === 0 && line - p.x > 5;
      return distance(target(s), p) + (wrongLine ? 7 : 0) - (s.mark === runner ? 5 : 0);
    });
    if (!marker) break;
    marker.mark = runner;
    busy.add(marker);
    const y = p.y + (p.y > 34 ? -0.9 : 0.9);
    let x = Math.min(103, p.x + 1.55);
    if (!setPiece && marker.line === 0) x = clamp(x, line - 2.4, line + 2.4);
    if (freeKick) x = line + clamp((t - delivery) * 1.5, 0, 1) * (Math.max(line + 1, x) - line);
    aim(marker, point(x, y));
  }
  for (const s of slots) if (!busy.has(s)) s.mark = undefined;
}

function setPieceShape(slots: Slot[], attackers: Runner[], t: number, delivery: number, freeKick: boolean, line: number) {
  const busy = new Set<Slot>();
  if (!freeKick) {
    const zones = slots.length > 9 ? [30, 34, 38] : [31, 37];
    for (const y of zones) {
      const guard = nearest(slots, s => busy.has(s) ? Infinity : distance(target(s), point(100, y)));
      if (!guard) break;
      busy.add(guard);
      aim(guard, point(100, y));
    }
    const edge = nearest(slots, s => busy.has(s) ? Infinity : distance(target(s), point(87, 34)));
    if (edge) {
      busy.add(edge);
      aim(edge, point(87, 34));
    }
  }
  markBox(slots, busy, attackers, t, line, true, delivery, freeKick);
}

function failure(details: GoalDetails, draw: RandomSource): Failure | undefined {
  if (details.variant === "longShot") return undefined;
  if (details.buildup === "cross" || details.situation !== "openPlay" || details.variant === "rebound")
    return "lostRunner";
  if (details.buildup === "individualPlay" || details.variant === "pressTurnover") return "beatenDuel";
  if (details.buildup === "throughBall" || details.buildup === "counterattack")
    return draw() < 0.5 ? "steppedOut" : "slowLine";
  return "latePress";
}

// A dispossessed defender is part of the scripted play. Keep the carry
// and contact times intact, then peel away from the oncoming runner.
function recoverTurnover(move: Possession, attackers: Runner[], ball: Frame[], duration: number) {
  const { runner, release } = move;
  const contact = sample(runner.path, release);
  let best = -1, path = runner.path;
  const profile = runningProfile(runner);
  // Curve the carry away from the challenge. Match the ball's tangents
  // to the runner so the ball stays at his feet until the turnover.
  for (const fraction of [0.45, 0.6, 0.3]) {
    for (const side of [1, -1]) {
      const change = profile.acceleration * release / 2;
      const dx = change * fraction, dy = side * change * Math.sqrt(1 - fraction ** 2);
      const vx = (contact.x - runner.path[0].x) / release;
      const trial = [frame(0, runner.path[0], point(vx - dx, -dy)), frame(release, contact, point(vx + dx, dy))];
      steer(trial, duration, t => t < release + 0.6 ? point(1, side * 5) : rest, profile);
      let clearance = 10;
      for (let t = 0; t <= duration; t += 0.04) {
        const pos = sample(trial, t);
        for (const a of attackers) clearance = Math.min(clearance, distance(pos, sample(a.path, t)));
      }
      if (clearance > best) { path = trial; best = clearance; }
      if (best > 1.5) break;
    }
    if (best > 1.5) break;
  }
  runner.path = path;
  ball[0].velocity = path[0].velocity;
  ball[1].velocity = path[1].velocity;
}

// Pick the shape of the break before timing either side of the final pass.
export function defenceSetup(details: GoalDetails, advantage: number, draw: RandomSource) {
  const threshold = 7 + draw() * 3;
  const scheme: Scheme = details.buildup === "counterattack" || details.variant === "pressTurnover" ? "recovery"
    : advantage < -threshold ? "low" : advantage > threshold ? "high" : "mid";
  const delay = 0.2 + draw() * 0.1;
  const error = failure(details, draw);
  const lag = 0.5 + 0.2 * draw();
  const through = details.buildup === "throughBall" && details.variant !== "oneTwo";
  const route = draw();
  const behind = through && route < 0.5 || details.buildup === "counterattack" && route < 0.28;
  const channel = through && !behind && route < 0.85;
  return { scheme, delay, error, lag, behind, channel };
}

export function planDefence(players: Runner[], defenders: Runner[], roles: readonly (Position | null)[],
  moves: Possession[], ball: Frame[], details: GoalDetails, shotTime: number, duration: number,
  setup: ReturnType<typeof defenceSetup>): Defence {
  const { scheme, delay, error, lag, behind, channel } = setup;
  const slots = formation(defenders, roles);
  const plan: Defence = { scheme, press: [] };
  if (!slots.length) return plan;
  const scorer = players[0];
  const attackers = players.filter(p => p.side === scorer.side && p.role !== "GK");
  if (moves[0].runner.side !== scorer.side) recoverTurnover(moves[0], attackers, ball, duration);
  const delivery = moves.at(-2)?.release ?? 0;
  const lineError = error === "steppedOut" || error === "slowLine";
  const setPiece = details.situation !== "openPlay";
  const others = attackers.filter(p => p !== moves.at(-2)?.runner);
  const steps = Math.ceil(shotTime * 10);
  const counter = details.buildup === "counterattack";
  const finish = clamp(sample(ball, shotTime).x + 3, 89, 97);
  const reception = moves.at(-1)!.receive;
  const startRun = sample(scorer.path, delivery);
  const collect = sample(scorer.path, reception);
  const freeLine = Math.max(88, startRun.x + 1.6);
  // Match the defence to the space the final pass attacks. A recovering
  // line has time to turn, but the runner already has a flying start.
  const releaseLine = startRun.x + (behind ? 1.55 : 3.2);
  const receiveLine = Math.max(releaseLine, collect.x + (behind ? -3.6 : 0.5));
  const breakTime = moves[0].release + delay;
  let centre = ball[0].y;
  let index = 0, presser: Slot | undefined, cover: Slot | undefined, culprit: Slot | undefined;
  for (let i = 0; i <= steps; i++) {
    const t = shotTime * i / steps;
    const b = sample(ball, t - delay);
    // Start with the back line goal-side of the break. Let the ball go
    // past midfield without pulling every line along at passing speed.
    const remaining = shotTime - t;
    const drop = Math.min(2.85 * shotTime - 0.55 * t, Math.max(0.55 * remaining, (delivery + 0.6 - t) * 8.6));
    let depth = counter ? finish - drop
      : clamp(b.x + (scheme === "high" ? 8 : 12), scheme === "low" ? 86 : 62, 98);
    if (behind || channel) {
      const progress = clamp((t - delivery) / (reception - delivery), 0, 1);
      const retreat = releaseLine + (receiveLine - releaseLine) * progress + 6 * Math.max(0, t - reception);
      depth = t < delivery ? clamp(depth, releaseLine - 4 * (delivery - t), releaseLine) : retreat;
    }
    centre += clamp(b.y - centre, -0.42, 0.42);
    block(slots, point(b.x, centre), scheme, t, depth);
    if (counter && !behind) {
      // The midfield recovers first. The back line turns as the forward
      // pass threatens the space behind it, then sets for the shot.
      for (const s of slots) {
        if (!s.line) continue;
        const recovery = s.line === 1 && s.lane * (centre - 34) >= 0
          ? Math.max(1.2 * remaining, 2.65 * shotTime - 7.6 * Math.min(t, breakTime))
          : 2.35 * remaining;
        target(s).x += drop - recovery;
      }
    }
    const handoff = index + 1 < moves.length && moves[index].release + delay <= t;
    if (handoff) index++;
    const move = moves[index];
    const carrier = sample(move.runner.path, t);
    const active = !setPiece && move.runner.side === scorer.side && (scheme === "recovery" || scheme === "high" ||
      carrier.x >= (scheme === "low" ? 75 : 48));
    if (active && (!presser || handoff)) {
      const cost = (s: Slot) => s === culprit && lineError ? Infinity : distance(s.path.at(-2) ?? target(s), carrier) +
        (s.line === 0 && depth - carrier.x > 6 ? 5 : 0) - (s === presser ? 1.6 : 0);
      presser = nearest(slots, cost);
      const help = offset(carrier, 5, (34 - carrier.y) * 0.18);
      cover = nearest(slots, s => s === presser || s === culprit ? Infinity : distance(target(s), help));
      plan.press.push({ t, id: presser?.player.id, cover: cover?.player.id });
    } else if (!active && presser) {
      presser = cover = undefined;
      plan.press.push({ t });
    }
    const busy = new Set<Slot>();
    if (presser) busy.add(presser);
    if (cover) busy.add(cover);
    if (presser) {
      fillGap(slots, presser, busy);
      const side = carrier.y > 34 ? -1 : 1;
      aim(presser, offset(carrier, 1.2, side * (scheme === "high" ? 1 : 1.35)));
      if (cover) {
        const x = cover.line === 0 ? clamp(carrier.x + 5, depth - 2, depth + 2) : carrier.x + 5;
        aim(cover, point(x, carrier.y + side * 2.8));
      }
    }
    if (lineError && culprit) busy.add(culprit);
    if (setPiece) setPieceShape(slots, others, t, delivery, details.situation === "indirectFreeKick", freeLine);
    else markBox(slots, busy, attackers.filter(p => p !== move.runner), t, depth, false, delivery, false);

    const from = lineError ? Math.max(0, delivery - 0.7) : Math.max(delivery + delay, shotTime - 1.15);
    if (error && t >= from) {
      if (!culprit) {
        const run = sample(scorer.path, t);
        culprit = lineError ? nearest(slots, s => s.line === 0 && s !== presser
          ? distance(target(s), run) + (s.player.role === "CB" ? 0 : 6) : Infinity)
          : slots.find(s => s.mark === scorer) ?? presser;
        if (culprit) plan.mistake = { id: culprit.player.id, kind: error, from: t };
      }
      if (culprit) {
        const runner = sample(scorer.path, t);
        const inside = runner.y > 34 ? -1 : 1;
        if (error === "lostRunner") {
          const late = clamp(lag - Math.max(0, t - delivery - delay - lag) * 0.7, 0.2, lag);
          aim(culprit, offset(sample(scorer.path, t - late), 1.65, 0.9 * inside));
        }
        if (error === "latePress") aim(culprit, offset(runner, 1.9, 2 * inside));
        if (error === "steppedOut") aim(culprit, point(depth - 6, runner.y + inside * 4));
        if (error === "slowLine") target(culprit).x = Math.min(102, depth + 4.5);
        if (error === "beatenDuel") {
          aim(culprit, offset(runner, 1.2 - Math.min(3.4, (t - from) * 5), 1.7 * inside));
          if (cover) aim(cover, offset(runner, 4, 5 * inside));
        }
      }
    }
    if (behind || channel) {
      for (const s of slots) {
        const p = target(s);
        const cushion = (s === culprit && error === "slowLine" ? 1.4 : 0.55) + (behind ? 1 : 4) * Math.max(0, t - reception);
        p.x = Math.min(p.x, depth + cushion);
        if (channel && s.line === 0 && t >= delivery - 0.6) {
          // Close the channel again once the runner takes possession.
          const width = Math.max(0, 2.8 - 3.5 * Math.max(0, t - reception));
          const dy = p.y - collect.y;
          if (Math.abs(dy) < width) p.y = collect.y + (dy < 0 ? -width : width);
        }
      }
    }
    // Screening forwards and far-side midfielders can trail the break.
    if (!setPiece && i) {
      for (const s of slots) {
        if (busy.has(s) || s === culprit || s.line === 0) continue;
        const far = s.lane * (centre - 34) < 0;
        const pace = s.line >= 2 ? 2.25 : far ? 3.45 : counter && t < breakTime ? 7.6 : 5.1;
        const prev = s.path[i - 1], p = target(s);
        const f = Math.min(1, (p.t - prev.t) * pace / (distance(prev, p) || 1));
        aim(s, point(prev.x + f * (p.x - prev.x), prev.y + f * (p.y - prev.y)));
      }
    }
  }
  spaceRuns(slots.map(s => s.path), players.filter(p => !defenders.includes(p)), ball, shotTime, duration,
    slots.map(s => runningProfile(s.player)));
  for (const slot of slots) slot.player.path = slot.path;
  return plan;
}
