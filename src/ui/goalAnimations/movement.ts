import type { GoalDetails } from "../../engine/international/goalDetails";
import type { RandomSource } from "../../engine/shared/random";
import { add, attackDepth, clamp, closeDown, defenceDepth, delta, distance, frame, lanes, offset,
  point, rest, sample, steer, unit, type Frame, type Player, type Point, type Runner } from "./motion";

export interface Possession {
  runner: Runner;
  receive: number;
  release: number;
}

const nominalLane = (p: Player, team: Player[]) => {
  const peers = team.filter(other => other.role === p.role);
  return lanes[p.role] + 9 * (peers.indexOf(p) - (peers.length - 1) / 2);
};

function makeSpace(target: Point, players: Runner[], t: number, gap: number) {
  let result = target;
  for (const player of players) {
    const other = sample(player.path, t);
    const d = distance(result, other);
    if (d < gap) result = add(result, unit(delta(other, result)), gap - d);
  }
  return point(clamp(result.x, 1, 104), clamp(result.y, 1, 67));
}

export function moveTeams(players: Runner[], attackers: Player[], defenders: Player[], ball: Frame[],
  moves: Possession[], situation: GoalDetails["situation"], shotTime: number, draw: RandomSource) {
  const open = situation === "openPlay", penalty = situation === "penalty", direct = situation === "directFreeKick";
  const shot = sample(ball, shotTime);
  const unused = (p: Player) => !players.some(r => r.side === p.side && r.id === p.id);
  const backs = defenders.filter(unused).sort((a, b) => defenceDepth[b.role] - defenceDepth[a.role]);
  const others = [...backs, ...attackers.filter(unused)];
  const waiting = others.filter(p => p.role !== "GK").sort((a, b) =>
    nominalLane(a, attackers.includes(a) ? attackers : defenders) - nominalLane(b, attackers.includes(b) ? attackers : defenders));
  const press = new Map<Player, Possession>();
  // Hand pressure off to a local opponent on each pass. Leave a covering
  // defender between the duel and the centre of goal.
  if (open) {
    for (const move of moves.slice().reverse()) {
      if (move.runner.side !== attackers[0].side) continue;
      const at = sample(move.runner.path, move.receive);
      const cost = (p: Player) => Math.hypot(at.x - defenceDepth[p.role] + 5, at.y - 34 + nominalLane(p, defenders));
      const marker = backs.filter(p => !press.has(p)).sort((a, b) => cost(a) - cost(b))[0];
      if (marker) press.set(marker, move);
    }
  }
  const cover = open ? backs.find(p => !press.has(p)) : undefined;
  const support = attackers.filter(p => unused(p) && p.role !== "GK")
    .sort((a, b) => attackDepth[b.role] - attackDepth[a.role])[0];
  const lineX = clamp(Math.max(ball[0].x + 11, shot.x - 13), 58, 98);
  for (const p of others) {
    const defending = backs.includes(p);
    const lane = nominalLane(p, defending ? defenders : attackers) * (defending ? -1 : 1);
    const mark = backs.indexOf(p);
    const depth = (defending ? defenceDepth : attackDepth)[p.role];
    const mode = draw();
    const lag = 0.14 + draw() * 0.15;
    const assignment = press.get(p);
    const inside = assignment && sample(assignment.runner.path, assignment.receive).y > 34 ? -1 : 1;
    const drift = mode < 0.3 ? -0.9 : mode < 0.61 ? 0 : 1.45;
    const home = point(depth - Math.max(0, 92 - ball[0].x) * 0.42 + draw() * 3 - 1.5, 34 + lane);
    const wall = direct && mark >= 0 && mark < 4;
    function shape(t: number): Point {
      const b = sample(ball, t - lag);
      const shift = (b.y - 34) * (defending ? 0.42 : 0.23);
      if (p.role === "GK") return point(15, 34 + shift * 0.2);
      if (penalty) {
        const index = waiting.indexOf(p);
        const dy = (index - (waiting.length - 1) / 2) * 2;
        const limit = Math.min(87.4, 94 - Math.sqrt(Math.max(0, 100 - dy * dy)));
        const drop = !defending && depth < 70 ? 14 : index % 2 ? 4 : 0;
        return point(limit - drop + 0.38 * Math.sin(t * 2.5 + index), 34 + dy + 0.22 * Math.cos(index + t * 3));
      }
      if (wall) {
        const angle = Math.atan2(34 - shot.y, 105 - shot.x);
        const across = (mark - 1.5) * 1.68;
        return offset(shot, 9.3 * Math.cos(angle) - across * Math.sin(angle),
          9.3 * Math.sin(angle) + across * Math.cos(angle));
      }
      if (!open) {
        if (!direct && mark === 0) {
          const runner = sample(players[0].path, Math.max(0, t - 0.42));
          return offset(runner, 1.1, 1.65);
        }
        if (!direct && (depth > 77 || p.role === "CB")) {
          return point(91 + mode * 5 + Math.max(0, t - 1) * 1.5, 34 + lane * 0.62 + shift * 0.22);
        }
        return offset(home, t * drift * 0.5);
      }
      if (assignment && t <= assignment.release + lag) {
        const { runner, receive, release } = assignment;
        const carrier = sample(runner.path, t - lag);
        // Close the gap as the pass arrives, then match the run from inside.
        const extra = clamp(receive - t, 0, 3);
        const beaten = runner === players[0] && t > receive + 0.35;
        const cushion = mode * mode * 2.4;
        return offset(carrier, (beaten ? -0.6 : 1.55) + extra + cushion * 0.5,
          inside * (1.4 + cushion + 0.45 * extra + 0.22 * Math.min(1, release - t)) + shift * 0.08);
      }
      if (p === support) {
        const side = shot.y < 34 ? 1 : -1;
        return point(shot.x - 5 - Math.min(12, 2.7 * (shotTime - t)), shot.y + side * 5 + shift);
      }
      if (p === cover) return point(Math.min(102, b.x + 5.2), 34 + (b.y - 34) * 0.8);
      if (defending) {
        const line = clamp(lineX + (b.x - ball[0].x) * 0.56, 55, 99);
        return point(line + depth - 96 + (mode - 0.5) * 1.4, 34 + lane * 0.83 + shift);
      }
      return offset(home, drift * Math.min(t, 5), shift);
    }
    const start = shape(0);
    const startVelocity = assignment && assignment.receive < 0.6 ? assignment.runner.path[0].velocity : rest;
    const path = [frame(0, wall || penalty ? start : makeSpace(start, players, 0, 2.25), startVelocity)];
    steer(path, shotTime, (t, pos) => {
      if (wall) return rest;
      if (penalty) return closeDown(pos, shape(t), 0.85);
      const target = makeSpace(shape(t), players, t, assignment ? 1.95 : 2.7);
      const velocity = closeDown(pos, target, assignment || p === cover ? 7.5 : defending ? 5.2 : 3.5);
      if (assignment && t < assignment.release) {
        const past = sample(assignment.runner.path, t - lag - 0.1);
        const now = sample(assignment.runner.path, t - lag);
        const chase = add(velocity, delta(past, now), assignment.runner === players[0] && t > assignment.receive ? 4 : 8);
        return closeDown(pos, add(pos, chase, 0.8), 7.5);
      }
      return velocity;
    });
    players.push({ ...p, path });
  }
}
