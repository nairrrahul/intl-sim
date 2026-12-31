import { clamp, frame, sample, type Frame, type Point, type Runner } from "./motion";

// Limit travel in both directions in time. A late change of assignment
// then shortens the run instead of teleporting the marker to his new man.
function smooth(path: Frame[], pace: number, backward: boolean) {
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1], p = path[i], b = path[i + 1];
    p.x += 0.32 * (a.x + b.x - 2 * p.x);
    p.y += 0.32 * (a.y + b.y - 2 * p.y);
  }
  for (let i = 1; i < path.length; i++) {
    const j = backward ? path.length - i : i;
    const a = path[j - 1], b = path[j];
    const dx = b.x - a.x, dy = b.y - a.y, limit = (b.t - a.t) * pace;
    if (dx * dx + dy * dy > limit * limit) {
      const f = 0.5 * (1 - limit / Math.sqrt(dx * dx + dy * dy));
      a.x += dx * f; a.y += dy * f;
      b.x -= dx * f; b.y -= dy * f;
    }
  }
}

// Keep a hard running-speed limit after the soft formation targets have
// been fitted. Work back from the shot so a short run can still meet it.
function fit(path: Frame[], pace: number) {
  for (let i = path.length - 2; i >= 0; i--) {
    const p = path[i], b = path[i + 1];
    const dx = p.x - b.x, dy = p.y - b.y, max = pace * (b.t - p.t);
    if (dx * dx + dy * dy > max * max) {
      const f = max / Math.sqrt(dx * dx + dy * dy);
      p.x = b.x + dx * f;
      p.y = b.y + dy * f;
    }
  }
}

// Choose a shoulder once per encounter. Pushing radially at every frame
// repeatedly turns the correction and can spin a marker around a stationary
// opponent. A single lateral adjustment lets both players keep their heading.
function avoid(path: Frame[], other: Point[], movable: boolean, gap: number) {
  const radius = gap * 2.4;
  for (let i = 0; i < path.length; i++) {
    const x = path[i].x - other[i].x, y = path[i].y - other[i].y;
    let closest = x * x + y * y;
    if (closest >= radius * radius) continue;

    const start = i;
    let sx = x, sy = y;
    while (i + 1 < path.length) {
      const dx = path[i + 1].x - other[i + 1].x, dy = path[i + 1].y - other[i + 1].y;
      if (dx * dx + dy * dy >= radius * radius) break;
      closest = Math.min(closest, dx * dx + dy * dy);
      sx += dx;
      sy += dy;
      i++;
    }

    if (closest >= gap * gap) continue;

    // For a crossing, slide perpendicular to relative travel. For players
    // moving together, separate along their average line of centres.
    const vx = path[i].x - other[i].x - x;
    const vy = path[i].y - other[i].y - y;
    if (vx * vx + vy * vy > radius * radius) {
      const sign = sx * vy >= sy * vx ? 1 : -1;
      sx = sign * vy;
      sy = -sign * vx;
    }
    const length = Math.hypot(sx, sy);
    const nx = length ? sx / length : 1, ny = length ? sy / length : 0;
    // Ease in and out over half a second. Overlapping corrections use
    // the largest required sidestep so a long encounter can't add them up.
    const from = Math.max(0, start - 5), to = Math.min(path.length - 1, i + 5);
    const shifts = new Array<number>(to - from + 1).fill(0);
    for (let j = start; j <= i; j++) {
      const dx = path[j].x - other[j].x, dy = path[j].y - other[j].y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= gap * gap) continue;
      const along = dx * ny - dy * nx;
      const clearance = Math.sqrt(Math.max(0, gap * gap - along * along));
      const push = (clearance - dx * nx - dy * ny) * (movable ? 0.5 : 1);
      for (let k = Math.max(from, j - 5); k <= Math.min(to, j + 5); k++) {
        const weight = (1 - ((k - j) / 6) ** 2) ** 2;
        shifts[k - from] = Math.max(shifts[k - from], weight * push);
      }
    }
    for (let j = from; j <= to; j++) {
      const amount = shifts[j - from];
      shift(path[j], nx * amount, ny * amount);
      if (movable) shift(other[j], -nx * amount, -ny * amount);
    }
  }
}

function shift(p: Point, dx: number, dy: number) {
  p.x = clamp(p.x + dx, 0.35, 104.65);
  p.y = clamp(p.y + dy, 0.35, 67.65);
}

const directions = Array.from({ length: 16 }, (_, i) => ({
  x: Math.cos(i * Math.PI / 8), y: Math.sin(i * Math.PI / 8)
}));

function clear(x: number, y: number, obstacles: Point[][], i: number, gap: number) {
  if (x < 0.25 || x > 104.75 || y < 0.25 || y > 67.75) return false;
  for (const other of obstacles) {
    const dx = x - other[i].x;
    if (Math.abs(dx) >= gap) continue;
    const dy = y - other[i].y;
    if (dx * dx + dy * dy < gap * gap) return false;
  }
  return true;
}

// A whole run can move to a neighbouring lane without changing its
// speed or acceleration. Only use this for players without ball contacts.
function findLane(path: Frame[], placed: Point[][], gap: number) {
  if (path.every((p, i) => clear(p.x, p.y, placed, i, gap))) return;
  for (let r = 0.25; r <= 10; r += 0.25) {
    const dir = directions.find(d => path.every((p, i) => clear(p.x + d.x * r, p.y + d.y * r, placed, i, gap)));
    if (dir) {
      for (const p of path) { p.x += dir.x * r; p.y += dir.y * r; }
      return;
    }
  }
}

function passingLane(path: Frame[], ball: Frame[], shotTime: number) {
  let i = 0;
  return path.map(({ t }) => {
    while (i < ball.length - 1 && ball[i].t < t) i++;
    // A delivery has a flight or roll into the next contact. During
    // carries the player's own clearance already protects the ball.
    if (!i || t > shotTime || ball[i].arc === undefined && ball[i].roll === undefined) return pointAway;
    const pos = sample(ball, t);
    return pos.z < 1.7 ? pos : pointAway;
  });
}

export function spaceSupport(path: Frame[], others: Runner[], ball: Frame[], shotTime: number) {
  const placed = others.map(p => path.map(({ t }) => sample(p.path, t)));
  findLane(path, [...placed, passingLane(path, ball, shotTime)], 1.65);
}

// Limit changes of velocity, including turns, after spacing corrections.
// Move the middle sample toward the line between its neighbours only
// when the required acceleration exceeds the player's limit.
function ease(path: Frame[], acceleration: number, passes: number) {
  for (let pass = 0; pass < passes; pass++) {
    let worst = 0;
    for (let k = 1; k < path.length - 1; k++) {
      const i = pass % 2 ? path.length - 1 - k : k;
      const a = path[i - 1], p = path[i], b = path[i + 1];
      const dt = p.t - a.t, next = b.t - p.t;
      const dx = (a.x - p.x) / dt + (b.x - p.x) / next;
      const dy = (a.y - p.y) / dt + (b.y - p.y) / next;
      const limit = acceleration * (dt + next) / 2;
      if (dx * dx + dy * dy <= limit * limit) continue;
      const change = Math.sqrt(dx * dx + dy * dy);
      const f = 1.7 * dt * next / (dt + next) * (1 - limit / change);
      p.x += f * dx;
      p.y += f * dy;
      worst = Math.max(worst, change - limit);
    }
    if (worst < 0.002) break;
  }
}

export function spaceRuns(runs: Frame[][], fixed: Runner[], ball: Frame[], shotTime: number, duration: number,
  profiles = runs.map(() => ({ top: 8.25, acceleration: 4.8 }))) {
  const steps = Math.ceil((duration - shotTime) / runs[0][1].t);
  for (const [index, path] of runs.entries()) {
    const end = path.at(-1)!;
    for (let i = 1; i <= steps; i++) path.push(frame(shotTime + i * (duration - shotTime) / steps, end));
    for (let pass = 0; pass < 15; pass++) smooth(path, profiles[index].top, pass % 2 === 1);
    fit(path, profiles[index].top);
    ease(path, profiles[index].acceleration, 18);
  }
  const obstacles = fixed.map(p => runs[0].map(({ t }) => sample(p.path, t)));
  const lane = runs[0].map(({ t }) => {
    const b = sample(ball, t);
    return t <= shotTime && b.z < 1.7 ? b : pointAway;
  });
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < runs.length; i++) {
      const path = runs[i];
      for (let k = 0; k < i; k++) avoid(path, runs[k], true, 1.85);
      avoid(path, lane, false, 1.23);
      for (const other of obstacles) avoid(path, other, false, 1.75);
      smooth(path, profiles[i].top, pass % 2 === 1);
      fit(path, profiles[i].top);
      ease(path, profiles[i].acceleration, 5);
    }
  }
  // Keep the moving ball in the final clearance check. Otherwise the
  // last player-spacing correction can close a previously free lane.
  const placed: Point[][] = [...obstacles, passingLane(runs[0], ball, shotTime)];
  for (const [index, path] of runs.entries()) {
    const { top, acceleration } = profiles[index];
    for (let pass = 0; pass < 8; pass++) {
      for (const other of placed) avoid(path, other, false, 1.68);
      fit(path, top);
      ease(path, acceleration, 80);
      if (path.every((p, i) => clear(p.x, p.y, placed, i, 1.5))) break;
    }
    findLane(path, placed, 1.38);
    placed.push(path);
  }
}

const pointAway = { x: -100, y: -100 };
