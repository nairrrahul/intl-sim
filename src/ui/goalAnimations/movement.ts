import type { GoalDetails } from "../../engine/international/goalDetails";
import type { RandomSource } from "../../engine/shared/random";
import { spaceSupport } from "./spacing";
import { add, attackDepth, clamp, closeDown, defenceDepth, delta, distance, frame, lanes, offset,
  point, rest, runningProfile, sample, steer, unit, type Frame, type Player, type Point, type Runner } from "./motion";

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

// Build attacking runs before fitting the defensive paths.
export function planSupport(players: Runner[], attackers: Player[], defenders: Player[], ball: Frame[],
  situation: GoalDetails["situation"], shotTime: number, draw: RandomSource, counter: boolean) {
  const open = situation === "openPlay", penalty = situation === "penalty";
  const shot = sample(ball, shotTime);
  const unused = (p: Player) => !players.some(r => r.side === p.side && r.id === p.id);
  const backs = defenders.filter(unused).sort((a, b) => defenceDepth[b.role] - defenceDepth[a.role]);
  const others = [...backs, ...attackers.filter(unused)];
  const waiting = others.filter(p => p.role !== "GK").sort((a, b) =>
    nominalLane(a, attackers.includes(a) ? attackers : defenders) - nominalLane(b, attackers.includes(b) ? attackers : defenders));
  const support = attackers.filter(p => unused(p) && p.role !== "GK")
    .sort((a, b) => attackDepth[b.role] - attackDepth[a.role])[0];
  const obstacles = players.slice();
  const references: Runner[] = [];
  for (const p of others) {
    const defending = backs.includes(p);
    const lane = nominalLane(p, defending ? defenders : attackers) * (defending ? -1 : 1);
    const mark = backs.indexOf(p);
    const depth = (defending ? defenceDepth : attackDepth)[p.role];
    const mode = draw();
    const lag = 0.14 + draw() * 0.15;
    const drift = mode < 0.3 ? -0.9 : mode < 0.61 ? 0 : 1.45;
    const home = point(depth - Math.max(0, 92 - ball[0].x) * 0.42 + draw() * 3 - 1.5, 34 + lane);
    if (defending && open) {
      const runner = { ...p, path: [] };
      references.push(runner);
      players.push(runner);
      continue;
    }
    const profile = runningProfile(p);
    const breaking = counter && !defending && p.role !== "GK";
    const run = depth >= 80 ? 4.1 : depth >= 66 ? 2.7 : 1.3;
    function shape(t: number): Point {
      const b = sample(ball, t - lag);
      const shift = (b.y - 34) * (defending ? 0.42 : 0.23);
      if (p.role === "GK") return point(15, 34 + shift * 0.2);
      if (breaking) {
        const end = p === support ? shot.x - 5 : Math.min(shot.x - 6, depth + 1);
        const progress = clamp((t - lag) / shotTime, 0, 1);
        // The front line attacks the channels. Deeper players trail the
        // break and keep a covering position behind the pass.
        const lead = depth >= 80 ? 0.8 : 0.35;
        const x = end - run * shotTime * (1 - progress - lead * progress * (1 - progress));
        const y = p === support ? shot.y + (shot.y < 34 ? 6 : -6) : 34 + lane;
        return point(x, y + shift);
      }
      if (penalty) {
        const index = waiting.indexOf(p);
        const dy = (index - (waiting.length - 1) / 2) * 2;
        const limit = Math.min(87.4, 94 - Math.sqrt(Math.max(0, 100 - dy * dy)));
        const drop = !defending && depth < 70 ? 14 : index % 2 ? 4 : 0;
        return point(limit - drop + 0.38 * Math.sin(t * 2.5 + index), 34 + dy + 0.22 * Math.cos(index + t * 3));
      }
      if (!open) {
        if (mark === 0) {
          const runner = sample(players[0].path, Math.max(0, t - 0.42));
          return offset(runner, 1.1, 1.65);
        }
        if (depth > 77 || p.role === "CB") {
          return point(91 + mode * 5 + Math.max(0, t - 1) * 1.5, 34 + lane * 0.62 + shift * 0.22);
        }
        return offset(home, t * drift * 0.5);
      }
      if (p === support) {
        const side = shot.y < 34 ? 1 : -1;
        return point(shot.x - 5 - Math.min(12, 2.7 * (shotTime - t)), shot.y + side * 5 + shift);
      }
      return offset(home, drift * Math.min(t, 5) + clamp(b.x - ball[0].x, -6, 24) * 0.45, shift);
    }
    const start = shape(0);
    const startVelocity = breaking ? point(run * 0.85, 0) : rest;
    const path = [frame(0, penalty ? start : makeSpace(start, obstacles, 0, 2.25), startVelocity)];
    steer(path, shotTime, (t, pos) => {
      if (penalty) return closeDown(pos, shape(t), 0.85);
      const target = makeSpace(shape(breaking ? t + 0.55 : t), obstacles, t, 2.7);
      return closeDown(pos, target, defending ? 5.2 : breaking || p === support ? profile.top : 4.6);
    }, open ? profile : undefined);
    if (!defending && !penalty && p.role !== "GK") spaceSupport(path, obstacles, ball, shotTime);
    const runner = { ...p, path };
    players.push(runner);
    obstacles.push(runner);
    if (defending) references.push(runner);
  }
  return references;
}
