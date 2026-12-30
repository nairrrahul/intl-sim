import type { MatchKits } from "../../engine/nations/matchKits";
import type { MatchSide } from "../../engine/international/types";
import { jerseyImage } from "../jerseyImage";
import { sampleOnPitch, type GoalAnimation } from "./animation";

type Context = CanvasRenderingContext2D;

function circle(ctx: Context, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function drawPitch(ctx: Context) {
  ctx.fillStyle = "#1c553e";
  ctx.fillRect(-10, -20, 130, 110);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 ? "#318958" : "#358f5d";
    ctx.fillRect(i * 105 / 16, 0, 105 / 16 + 0.03, 68);
  }
  ctx.strokeStyle = ctx.fillStyle = "rgba(255,255,244,0.84)";
  ctx.lineWidth = 0.14;
  ctx.strokeRect(0, 0, 105, 68);
  ctx.beginPath();
  ctx.moveTo(52.5, 0);
  ctx.lineTo(52.5, 68);
  ctx.stroke();
  circle(ctx, 52.5, 34, 9.15);
  ctx.stroke();
  circle(ctx, 52.5, 34, 0.2);
  ctx.fill();
  ctx.save();
  drawEnd(ctx);
  ctx.restore();
  ctx.save();
  ctx.translate(105, 68);
  ctx.scale(-1, -1);
  drawEnd(ctx);
  ctx.restore();
}

function drawEnd(ctx: Context) {
  ctx.strokeRect(88.5, 13.84, 16.5, 40.32);
  ctx.strokeRect(99.5, 24.84, 5.5, 18.32);
  circle(ctx, 94, 34, 0.2);
  ctx.fill();
  const angle = Math.acos(5.5 / 9.15);
  ctx.beginPath();
  ctx.arc(94, 34, 9.15, Math.PI - angle, Math.PI + angle);
  ctx.stroke();
  for (const y of [0, 68]) {
    ctx.beginPath();
    ctx.arc(105, y, 1, y ? Math.PI : Math.PI / 2, y ? Math.PI * 1.5 : Math.PI);
    ctx.stroke();
    circle(ctx, 105, y, 0.19);
    ctx.fillStyle = "#ffe155";
    ctx.fill();
  }
  // Goal, net and posts
  ctx.fillStyle = "#09262d66";
  ctx.fillRect(105.25, 30.7, 2.25, 7.32);
  ctx.fillStyle = "#edfaff22";
  ctx.fillRect(105, 30.34, 2, 7.32);
  ctx.lineWidth = 0.045;
  ctx.strokeStyle = "#ffffff99";
  ctx.beginPath();
  for (let i = 1; i <= 6; i++) {
    ctx.moveTo(105 + i / 3, 30.34);
    ctx.lineTo(105 + i / 3, 37.66);
  }
  for (let i = 0; i <= 22; i++) {
    ctx.moveTo(105, 30.34 + i * 7.32 / 22);
    ctx.lineTo(107, 30.34 + i * 7.32 / 22);
  }
  ctx.stroke();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 0.16;
  ctx.strokeRect(105, 30.34, 2, 7.32);
  ctx.fillStyle = "#fff";
  for (const y of [30.34, 37.66]) {
    circle(ctx, 105, y, 0.17);
    ctx.fill();
  }
}

export function kitImages(kits: MatchKits, onLoad: () => void) {
  const load = (side: MatchSide) => {
    const url = jerseyImage(kits[side]);
    if (!url) return;
    const image = new Image();
    image.onload = onLoad;
    image.src = url;
    return image;
  };
  return { home: load("home"), away: load("away") };
}

function drawBall(ctx: Context, animation: GoalAnimation, t: number) {
  const { x, y, z } = sampleOnPitch(animation, animation.ball, t);
  ctx.fillStyle = "#07182f55";
  circle(ctx, x + z * 0.28, y + 0.18 + z * 0.44, 0.4);
  ctx.fill();
  // A short fading trail makes fast passes and the shot easy to follow.
  for (let i = 6; i > 0; i--) {
    const p = sampleOnPitch(animation, animation.ball, t - i * 0.022);
    ctx.fillStyle = "rgba(255,255,255," + (7 - i) * 0.075 + ")";
    circle(ctx, p.x, p.y, 0.26 + p.z * 0.04);
    ctx.fill();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 + z * 0.13, 1 + z * 0.13);
  circle(ctx, 0, 0, 0.42);
  ctx.strokeStyle = "#122334";
  ctx.lineWidth = 0.085;
  ctx.fillStyle = "white";
  ctx.fill();
  ctx.stroke();
  ctx.clip();
  ctx.fillStyle = "#122334";
  circle(ctx, 0, 0, 0.14);
  ctx.fill();
  ctx.rotate(x + y);
  for (let i = 0; i < 5; i++) {
    ctx.rotate(2 * Math.PI / 5);
    circle(ctx, 0.43, 0, 0.12);
    ctx.fill();
  }
  ctx.restore();
}

export function drawFrame(canvas: HTMLCanvasElement, animation: GoalAnimation, time: number,
  names: string[], kits: MatchKits, images: ReturnType<typeof kitImages>) {
  const ctx = canvas.getContext("2d");
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!ctx || !width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const { viewHeight } = animation;
  const scale = height / viewHeight;
  // Keep the penalty spot and posts stationary, with room for the tally on small screens.
  let left = 115 - width / scale;
  let top = 34 - viewHeight / 2 - (width < 350 ? 2.5 : width < 500 ? 1.4 : 0);
  if (!animation.fixedCamera) {
    // Lead the flight, then ease back to the scorer as the celebration starts.
    let focusX = 0, focusY = 0;
    const follow = Math.max(0, Math.min(1, (time - animation.goalTime - 0.3) / 1.4));
    for (let i = -5; i <= 5; i++) {
      const t = time + 0.12 + i * 0.1;
      const ball = sampleOnPitch(animation, animation.ball, t);
      const scorer = sampleOnPitch(animation, animation.players[0].path, t);
      focusX += (ball.x + (scorer.x - ball.x) * follow) / 11;
      focusY += (ball.y + (scorer.y - ball.y) * follow) / 11;
    }
    const viewWidth = width / scale;
    left = animation.attacksLeft ? Math.max(-6, focusX - viewWidth * 0.72)
      : Math.min(111 - viewWidth, focusX - viewWidth * 0.28);
    const centerY = 34 + (focusY - 34) * (animation.lateralFollow ?? 0.68);
    top = Math.max(-7, Math.min(75 - viewHeight, centerY - viewHeight / 2));
  }
  ctx.setTransform(scale * ratio, 0, 0, scale * ratio, -left * scale * ratio, -top * scale * ratio);
  drawPitch(ctx);

  // A low free kick disappears beneath the jumping wall for a few frames.
  const underWall = animation.freeKickFlight === "under" && Math.abs(time - animation.wallTime!) < 0.09;
  if (underWall) drawBall(ctx, animation, time);
  const players = animation.players.map((p, i) => ({ ...sampleOnPitch(animation, p.path, time), side: p.side, name: names[i] }));
  const radius = Math.max(0.79, 5.6 / scale);
  for (let i = players.length - 1; i >= 0; i--) {
    const { x, y, side } = players[i];
    const kit = images[side];
    const wall = animation.wall?.includes(animation.players[i].id);
    const strike = time - animation.shotTime;
    const peak = (animation.wallTime ?? animation.shotTime + 0.32) - animation.shotTime;
    const jump = wall ? Math.max(0, 1 - ((strike - peak) / peak) ** 2)
      : !i && animation.finish === "header" ? Math.max(0, 1 - (strike / 0.32) ** 2) : 0;
    circle(ctx, x + 0.08 + jump * 0.25, y + 0.18 + jump * 0.55, radius + 0.08);
    ctx.fillStyle = "#06251d77";
    ctx.fill();
    const keeper = animation.players[i].role === "GK" && side !== players[0].side;
    if (!i && animation.finish === "volley" && Math.abs(strike) < 0.22) {
      const extension = 1 - Math.abs(strike) / 0.22;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const direction = animation.attacksLeft ? -1 : 1;
      ctx.lineTo(x + direction * 1.32 * extension, y + direction * 2.5 * strike);
      ctx.lineWidth = 0.38;
      ctx.strokeStyle = "#132134";
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 + 0.24 * jump, 1 + 0.24 * jump);
    ctx.translate(-x, -y);
    circle(ctx, x, y, radius);
    ctx.fillStyle = kits[side].primary;
    ctx.fill();
    if (kit?.naturalWidth) {
      ctx.save();
      ctx.clip();
      // Center the 4:5 jersey inside the circular clip without stretching it.
      const kitHeight = radius * 2 * 5 / 4;
      ctx.drawImage(kit, x - radius, y - kitHeight / 2, radius * 2, kitHeight);
      ctx.restore();
    }
    ctx.strokeStyle = "#0b1e32";
    ctx.lineWidth = 0.12;
    ctx.stroke();
    circle(ctx, x, y, radius + 0.085);
    ctx.strokeStyle = keeper ? "#ffdc65" : "#ffffffde";
    ctx.lineWidth = keeper ? 0.14 : 0.065;
    ctx.stroke();
    ctx.restore();
  }

  // Reserve space for the carrier before the scorer and assister. At a
  // turnover the new carrier receives the ball as the previous one releases it.
  const contact = animation.contacts?.findLast(c => (c.receive ?? 0) <= time && time <= c.release);
  const carrier = contact ? animation.players.findIndex(p => p.id === contact.id) : -1;
  const font = Math.max(10, scale * (animation.fixedCamera ? 0.68 : 0.85));
  const labels: { x: number; y: number; half: number }[] = [];
  ctx.save();
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.font = `${animation.fixedCamera ? 500 : 600} ${font}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = animation.fixedCamera ? 2 : 3;
  ctx.strokeStyle = "#0c2c28dd";
  ctx.fillStyle = "#fff";
  const drawLabel = (i: number) => {
    const p = players[i];
    const cx = (p.x - left) * scale, cy = (p.y - top) * scale;
    const gap = radius * scale + font * 0.88;
    let y = cy - gap;
    if (cx < 0 || cx > width || y > height) return;
    const name = p.name;
    const half = ctx.measureText(name).width / 2 + 2;
    const x = Math.max(half, Math.min(width - half, cx));
    const blocked = (at: number) => players.some(other => other !== p &&
      Math.abs((other.x - left) * scale - x) < half + radius * scale &&
      Math.abs((other.y - top) * scale - at) < font * 0.5 + radius * scale);
    if (i === carrier) {
      // Try below a crowded marker, but keep the name even if both sides are busy.
      const below = cy + gap;
      if (y < font / 2 || (blocked(y) && below + font / 2 <= height && !blocked(below))) y = below;
    } else {
      if (y < font / 2 || (i > 0 && blocked(y))) return;
      if (labels.some(l => Math.abs(x - l.x) < half + l.half && Math.abs(y - l.y) < font * 1.3)) return;
    }
    labels.push({ x, y, half });
    ctx.strokeText(name, x, y);
    ctx.fillText(name, x, y);
  };
  if (carrier >= 0) drawLabel(carrier);
  for (let i = 0; i < players.length; i++) if (i !== carrier) drawLabel(i);
  ctx.restore();
  if (!underWall) drawBall(ctx, animation, time);
}
