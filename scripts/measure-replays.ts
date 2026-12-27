import { createGame, simulateNextMatchday } from "../src/engine/game";
import { seededRandom } from "../src/engine/shared/random";
import { getGoalAnimation, sample, type Point } from "../src/ui/goalAnimations/animation";

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const percent = (count: number, total: number) => (100 * count / total).toFixed(1) + "%";

// node scripts/run.mjs measure-replays
// Sample both teams at 10 Hz. Estimate possession from proximity so the same
// pressure test also works on animations without recorded contact times.
export function main() {
  const game = createGame(seededRandom(42));
  const fixtures = () => game.world.international.windows.flatMap(w => w.rounds.flatMap(r => r.matches))
    .filter(m => m.goalInfo?.startingXI);
  while (fixtures().length < 300) {
    const result = simulateNextMatchday(game);
    if (!result.ok) throw new Error(result.error);
  }
  const pressure: number[] = [];
  let goals = 0, support = 0, forward = 0, tracks = 0, spikes = 0, moving = 0, short = 0, contacts = 0;
  let outfieldSpikes = 0;
  const dt = 0.1;
  for (const match of fixtures().slice(0, 300)) {
    for (const goal of match.goalInfo!.goals) {
      const replay = getGoalAnimation(match, goal);
      if (!replay) continue;
      const { players, ball, shotTime, duration } = replay;
      for (const contact of replay.contacts ?? []) {
        const player = players.find(p => p.id === contact.id)!;
        for (const t of [contact.receive, contact.release]) {
          if (t === undefined) continue;
          const error = Math.abs(gap(sample(player.path, t), sample(ball, t)) - 0.95);
          if (!(error < 1e-6)) throw new Error(`Missed contact at ${t} for ${player.id}`);
          contacts++;
        }
      }
      goals++;
      if (duration < 12) short++;
      const open = goal.details?.situation === "openPlay";
      if (open) {
        const attackers = players.filter(p => p.side === goal.side && p.role !== "GK");
        const defenders = players.filter(p => p.side !== goal.side && p.role !== "GK");
        for (let t = 0; t < shotTime; t += dt) {
          const b = sample(ball, t);
          if (b.z > 1.5) continue;
          const nearest = attackers.map(p => sample(p.path, t)).sort((a, c) => gap(a, b) - gap(c, b))[0];
          if (nearest && gap(nearest, b) <= 1.5 && defenders.length)
            pressure.push(Math.min(...defenders.map(p => gap(nearest, sample(p.path, t)))));
        }
      }
      for (const p of players) {
        const at = (t: number) => sample(p.path, t);
        if (open && p.role !== "GK" && p.id !== goal.scorerId && p.id !== goal.assistId) {
          support++;
          if (at(shotTime).x - at(0).x > 1) forward++;
        }
        tracks++;
        if (gap(at(duration), at(duration - dt)) / dt > 0.5) moving++;
        for (let t = dt; t + dt <= duration; t += dt) {
          const a = at(t - dt), b = at(t), c = at(t + dt);
          if (Math.hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y) / (dt * dt) > 8) {
            spikes++;
            if (p.role !== "GK") outfieldSpikes++;
            break;
          }
        }
      }
    }
  }
  pressure.sort((a, b) => a - b);
  console.log({ goals, contacts, pressureSamples: pressure.length, over3m: percent(pressure.filter(x => x > 3).length, pressure.length),
    median: pressure[Math.floor(pressure.length / 2)].toFixed(2), forward: percent(forward, support),
    spikes: percent(spikes, tracks), outfieldSpikes, moving: percent(moving, tracks), under12s: percent(short, goals) });
}
