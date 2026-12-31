import { createGame, simulateNextMatchday } from "../src/engine/game";
import { seededRandom } from "../src/engine/shared/random";
import { getGoalAnimation, sample, type GoalAnimation, type Point } from "../src/ui/goalAnimations/animation";

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const percent = (count: number, total: number) => (100 * count / total).toFixed(1) + "%";

// node scripts/run.mjs measure-replays
// Sample both teams at 10 Hz. Estimate possession from proximity so the same
// pressure test also works on animations without recorded contact times.
export function main(args: string[] = []) {
  const defence = args.includes("--defence");
  const speed = args.includes("--speed");
  const limit = defence || speed ? 550 : 300;
  const game = createGame(seededRandom(42));
  const fixtures = () => game.world.international.windows.flatMap(w => w.rounds.flatMap(r => r.matches))
    .filter(m => m.goalInfo?.startingXI);
  while (fixtures().length < limit) {
    const result = simulateNextMatchday(game);
    if (!result.ok) throw new Error(result.error);
  }
  const pressure: number[] = [];
  const openSpeeds = speedTotals(), counterSpeeds = speedTotals();
  const shape = { depths: [] as number[], box: 0, free: 0, carries: 0, unpressed: 0 };
  let goals = 0, support = 0, forward = 0, tracks = 0, spikes = 0, moving = 0, short = 0, contacts = 0;
  let outfieldSpikes = 0;
  const dt = 0.1;
  for (const match of fixtures().slice(0, limit)) {
    for (const goal of match.goalInfo!.goals) {
      if ((defence || speed) && goal.details?.situation !== "openPlay") continue;
      const replay = getGoalAnimation(match, goal);
      if (!replay) continue;
      if (speed) {
        measureSpeed(replay, openSpeeds);
        if (goal.details?.buildup === "counterattack") measureSpeed(replay, counterSpeeds);
        if (!defence) continue;
      }
      if (defence) {
        measureShape(replay, shape);
        goals++;
        continue;
      }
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
  if (speed) {
    reportSpeed("Open play", openSpeeds);
    reportSpeed("Counterattacks", counterSpeeds);
    if (!defence) return;
  }
  if (defence) {
    const { depths, box, free, carries, unpressed } = shape;
    depths.sort((a, b) => a - b);
    console.log({ goals, samples: depths.length, medianDepth: depths[Math.floor(depths.length / 2)].toFixed(2),
      over6m: percent(depths.filter(x => x > 6).length, depths.length),
      box, unmarked: percent(free, box), carries, unpressured: percent(unpressed, carries) });
    return;
  }
  pressure.sort((a, b) => a - b);
  console.log({ goals, contacts, pressureSamples: pressure.length, over3m: percent(pressure.filter(x => x > 3).length, pressure.length),
    median: pressure[Math.floor(pressure.length / 2)].toFixed(2), forward: percent(forward, support),
    spikes: percent(spikes, tracks), outfieldSpikes, moving: percent(moving, tracks), under12s: percent(short, goals) });
}

// node scripts/run.mjs measure-replays --speed
// Outfield player speeds in km/h, including time spent stationary. Only
// count complete 100 ms intervals before the shot, never the celebration.
function speedTotals() {
  const team = () => ({ sum: 0, peak: 0, samples: 0, sprint: 0 });
  return { goals: 0, attack: team(), defence: team(), recovering: [] as number[] };
}

function measureSpeed(clip: GoalAnimation, totals: ReturnType<typeof speedTotals>) {
  const outfield = clip.players.filter(p => p.role !== "GK");
  totals.goals++;
  for (let i = 1; i <= Math.floor(clip.shotTime * 10); i++) {
    let recovering = 0;
    for (const p of outfield) {
      const team = p.side === clip.players[0].side ? totals.attack : totals.defence;
      const speed = gap(sample(p.path, (i - 1) / 10), sample(p.path, i / 10)) * 36;
      team.sum += speed;
      team.peak = Math.max(team.peak, speed);
      team.samples++;
      if (speed > 25) {
        team.sprint++;
        if (team === totals.defence) recovering++;
      }
    }
    totals.recovering.push(recovering);
  }
}

function reportSpeed(phase: string, { goals, attack, defence, recovering }: ReturnType<typeof speedTotals>) {
  if (!goals) return;
  const report = (team: typeof attack) => ({
    meanKmh: (team.sum / team.samples).toFixed(2), peakKmh: team.peak.toFixed(2),
    above25Kmh: percent(team.sprint, team.samples)
  });
  recovering.sort((a, b) => a - b);
  console.log({ phase, goals, attack: report(attack), defence: report(defence),
    medianDefendersSprinting: recovering[Math.floor(recovering.length / 2)] });
}

// node scripts/run.mjs measure-replays --defence
// Only the line metric filters the active presser and scripted error.
// Keep even failed challenges in the marking/pressure totals.
function measureShape(clip: GoalAnimation, totals: {
  depths: number[]; box: number; free: number; carries: number; unpressed: number;
}) {
  const { players, contacts, shotTime, defence } = clip;
  const attack = players.filter(p => p.side === players[0].side && p.role !== "GK");
  const defenceTeam = players.filter(p => p.side !== players[0].side && p.role !== "GK");
  const backs = defenceTeam.filter(p => p.role === "CB" || p.role === "RB" || p.role === "LB");
  const free = (at: Point, t: number) => defenceTeam.every(d => gap(at, sample(d.path, t)) > 3);
  for (let t = 0; t < shotTime; t += 0.25) {
    const press = defence?.press.findLast(p => p.t <= t);
    const failure = defence?.mistake;
    const line = backs.filter(p => p.id !== press?.id && !(failure && t >= failure.from && p.id === failure.id))
      .map(p => sample(p.path, t).x);
    if (line.length >= 2) totals.depths.push(Math.max(...line) - Math.min(...line));
    const possession = contacts?.find(c => c.receive !== undefined && t >= c.receive && t < c.release);
    const carrier = attack.find(p => p.id === possession?.id);
    if (carrier) {
      totals.carries++;
      if (free(sample(carrier.path, t), t)) totals.unpressed++;
    }
  }
  for (const player of attack) {
    const p = sample(player.path, shotTime);
    if (p.x < 88.5 || Math.abs(p.y - 34) > 20.16) continue;
    totals.box++;
    if (free(p, shotTime)) totals.free++;
  }
}
