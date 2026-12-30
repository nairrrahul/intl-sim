import { useId } from "react";
import type { PlayedMatch } from "../../engine/international/matchInfo";
import type { MatchSide } from "../../engine/international/types";
import type { MatchKits } from "../../engine/nations/matchKits";
import { getMatchMomentum } from "../matchMomentum";
import { FlagIcon } from "./FlagIcon";

function graphColors(kits?: MatchKits) {
  // Two distinct shirts (e.g. checks against plain white) can share a primary.
  const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const distinct = (a: string, b: string) => {
    const other = rgb(b);
    return Math.hypot(...rgb(a).map((value, i) => value - other[i])) > 115;
  };
  const tint = (hex: string) => {
    // Brighten dark kits before mixing in white to preserve their hue.
    const channels = rgb(hex);
    const scale = Math.max(1, 200 / Math.max(80, ...channels));
    const [r, g, b] = channels.map(channel => channel * scale);
    const brightness = 0.3 * r + 0.6 * g + 0.1 * b;
    const white = brightness < 135 ? (135 - brightness) / (255 - brightness) : 0;
    return `rgb(${[r, g, b].map(channel => Math.round(channel * (1 - white) + 255 * white)).join(" ")})`;
  };
  if (kits) {
    for (const home of [kits.home.primary, kits.home.secondary]) {
      for (const away of [kits.away.primary, kits.away.secondary]) {
        if (distinct(home, away)) return { home: tint(home), away: tint(away) };
      }
    }
  }
  return { home: "#38bdf8", away: "#fb7185" };
}

// Each minute occupies one unit. Return to the baseline at each whistle,
// keeping the curve inside the neighbouring samples even at a sharp reversal.
function pressurePath(pressure: readonly number[]) {
  let path = "";
  let start = 0;
  for (const end of pressure.length === 120 ? [45, 90, 105, 120] : [45, 90]) {
    path += `M${start} 0`;
    let previous = 0;
    for (let i = start; i < end; i++) {
      const y = -pressure[i];
      path += `C${i} ${previous} ${i} ${y} ${i + 0.5} ${y}`;
      previous = y;
    }
    path += `Q${end} ${previous} ${end} 0Z`;
    start = end;
  }
  return path;
}

export default function MatchMomentumGraph({ match, hasExtraTime }: { match: PlayedMatch; hasExtraTime: boolean }) {
  const gradient = useId();
  const pressure = getMatchMomentum(match, hasExtraTime);
  const { kits, goals, cards } = match.goalInfo;
  const duration = pressure.length;
  const position = (time: number) => `${100 * time / duration}%`;
  const colors = graphColors(kits);
  const team = (side: MatchSide) => (
    <div className="flex flex-col items-center justify-center gap-1">
      <FlagIcon code={match[side]} size={1.15} />
      <span className="text-[11px] font-bold" style={{ color: `color-mix(in srgb, ${colors[side]}, white 25%)` }}>{match[side]}</span>
    </div>
  );
  const score = { home: 0, away: 0 };
  const markers = goals.map(goal => {
    score[goal.side]++;
    const label = goal.penalty ? "Penalty goal" : "Goal";
    return { side: goal.side, minute: goal.minute, goal: true,
      text: `${goal.displayMinute ?? goal.minute}′ · ${match[goal.side]} · ${label} (${score.home}–${score.away})` };
  });
  for (const card of cards ?? []) {
    if (card.type === "yellow") continue;
    markers.push({ side: card.side, minute: card.minute, goal: false,
      text: `${card.minute}′ · ${match[card.side]} · ${card.type === "secondYellow" ? "Second yellow" : "Red card"}` });
  }
  // Stagger nearby events on the same side without shifting their minutes.
  const lastMarker = { home: -Infinity, away: -Infinity };
  markers.sort((a, b) => a.minute - b.minute);
  const ticks = Array.from({ length: duration / 15 + 1 }, (_, i) => i * 15);
  return (
    <figure className="mt-4 rounded-lg border border-navy-700 bg-navy-950/60 px-3 py-3 sm:px-4">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm font-semibold">Match momentum</span>
        <span className="text-xs text-navy-300">Estimated attacking pressure</span>
      </figcaption>
      <div className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pr-2">
        <div className="grid grid-rows-2">{team("home")}{team("away")}</div>
        <div className="relative h-40 sm:h-48">
          {ticks.map(t => (
            <div key={t} className={`absolute inset-y-0 border-l ${t === 45 || t === 90 || t === 105
              ? "border-dashed border-navy-300/60" : "border-navy-700/60"}`} style={{ left: position(t) }} />
          ))}
          <svg className="absolute inset-x-0 top-4 h-[calc(100%-2rem)] w-full" preserveAspectRatio="none"
            viewBox={`0 -1 ${duration} 2`} role="img"
            aria-label={`Estimated pressure over ${duration} minutes. ${match.home} above the line, ${match.away} below.`}>
            <defs>
              <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="-1" y2="1">
                <stop stopColor={colors.home} />
                <stop offset="50%" stopColor={colors.home} stopOpacity="0.7" />
                <stop offset="50%" stopColor={colors.away} stopOpacity="0.7" />
                <stop offset="100%" stopColor={colors.away} />
              </linearGradient>
            </defs>
            <path d={pressurePath(pressure)} fill={`url(#${gradient})`} />
          </svg>
          <div className="absolute inset-x-0 top-1/2 h-px bg-navy-200/70" />
          {markers.map(({ side, minute, goal, text }, i) => {
            const stagger = minute - lastMarker[side] < duration / 16;
            if (!stagger) lastMarker[side] = minute;
            return (
              <div key={i} role="img" aria-label={text} data-tooltip={text}
                className={`absolute flex w-4 -translate-x-1/2 cursor-help items-center ${side === "home" ? "bottom-1/2 flex-col" : "top-1/2 flex-col-reverse"}`}
                style={{ left: position(minute - 0.5), height: stagger ? "calc(50% - 1rem)" : "50%" }}>
                {goal ? <span className="text-xs leading-4">⚽</span> : <span className="my-0.5 h-3 w-2 rounded-[1px] bg-red-500" />}
                <span className="w-px flex-1 bg-white/60" />
              </div>
            );
          })}
        </div>
        <div className="relative col-start-2 mt-1 h-4 text-[10px] tabular-nums text-navy-300 sm:text-xs">
          {ticks.map(t => {
            const label = t === 45 ? "HT" : t === 90 ? "FT" : t === 120 ? "AET" : null;
            return <span key={t} style={{ left: position(t) }}
              className={`absolute -translate-x-1/2 ${label ? "font-bold text-navy-100" : ""}`}>{label ?? `${t}′`}</span>;
          })}
        </div>
      </div>
    </figure>
  );
}
