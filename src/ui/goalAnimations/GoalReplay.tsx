import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GoalEvent, InternationalMatch } from "../../engine/international/types";
import { Scorebug } from "./Scorebug";
import { getShootout, type ShootoutKick } from "./shootout";
import { ShootoutStatus } from "./ShootoutStatus";
import { matchKits, type MatchKits } from "../../engine/nations/matchKits";
import { getGoalAnimation, type GoalAnimation } from "./animation";
import { drawFrame, kitImages } from "./pitch";
import type { ReplayRequest } from "./replayEvents";

const AUTO_PLAY_DELAY_MS = 250;

interface ReplayProps extends ReplayRequest {
  playerName: (id: string, compact?: boolean) => string;
  onClose: () => void;
}

const fallbackKits: MatchKits = {
  home: { style: "plain", primary: "#d42739", secondary: "#fff", text: "#fff" },
  away: { style: "plain", primary: "#fff", secondary: "#000", text: "#000" }
};

interface Replay {
  goal: GoalEvent | null;
  animations: GoalAnimation[];
  kicks?: ShootoutKick[];
}

function loadReplay(match: InternationalMatch, goal: GoalEvent | null): Replay | null {
  if (goal) {
    const animation = getGoalAnimation(match, goal);
    return animation && { goal, animations: [animation] };
  }
  const kicks = getShootout(match);
  return kicks.length ? { goal, animations: kicks.map(kick => kick.animation), kicks } : null;
}

export default function GoalReplay(props: ReplayProps) {
  const initial = loadReplay(props.match, props.start === "all" ? props.events[0] : props.start);
  return initial && <ReplayDialog {...props} initial={initial} />;
}

function ReplayDialog({ match, events, start, playerName, onClose, initial }: ReplayProps & { initial: Replay }) {
  const [{ goal, animations, kicks }, setReplay] = useState(initial);
  const playAll = start === "all";
  const eventIndex = events.indexOf(goal);
  const goalCount = events.length - Number(events.at(-1) === null);
  const dialog = useRef<HTMLDialogElement>(null);
  const names = useMemo(() => animations.map((animation, i) => animation.players.map((p, j) => {
    if (kicks && j === 0) return kicks[i].taker?.name || "?";
    return p.id ? playerName(p.id, p.id !== goal?.scorerId) : "?";
  })), [animations, kicks, goal, playerName]);
  const kits = useMemo(() => match.goalInfo?.kits ?? matchKits(match.home, match.away) ?? fallbackKits, [match]);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const canvas = useRef<HTMLCanvasElement>(null);
  const [position, setPosition] = useState({ time: 0, index: 0 });
  const { time, index } = position;
  const positionRef = useRef(position);
  const [playing, setPlaying] = useState(true);
  const [autoPlay, setAutoPlay] = useState(playAll);
  const [speed, setSpeed] = useState(1);
  const [pauseAfterKick, setPauseAfterKick] = useState(false);
  // The shootout uses equal-length kick clips on one continuous timeline.
  const clipSeconds = animations[0].duration;
  const duration = animations.length * clipSeconds;
  const finished = time >= duration;
  const advance = autoPlay && !kicks && eventIndex + 1 < events.length;
  const revealed = time - index * clipSeconds >= animations[index].goalTime;
  const repaint = useRef<() => void>(() => {});
  // At a shared boundary we can show either the finished kick or the next run-up.
  const seek = useCallback((value: number, clip = Math.min(animations.length - 1, Math.floor(value / clipSeconds))) => {
    positionRef.current = { time: value, index: clip };
    setPosition(positionRef.current);
    repaint.current();
  }, [animations.length, clipSeconds]);

  useLayoutEffect(() => {
    const surface = canvas.current!;
    const paint = () => {
      const { index: i, time: seconds } = positionRef.current;
      drawFrame(surface, animations[i], seconds - i * clipSeconds, names[i], kits, images);
    };
    repaint.current = paint;
    const images = kitImages(kits, paint);
    const observer = new ResizeObserver(paint);
    observer.observe(surface);
    paint();
    return () => {
      observer.disconnect();
      for (const image of Object.values(images)) if (image) image.onload = null;
    };
  }, [animations, clipSeconds, kits, names]);

  // Each goal has its own timeline. Load only the selected event, leaving
  // the shootout's equal-length clips together on their existing timeline.
  const playEvent = useCallback((target: number) => {
    if (target < 0 || target >= events.length) return false;
    const next = loadReplay(match, events[target]);
    if (!next) return false;
    setReplay(next);
    seek(0);
    setPlaying(true);
    return true;
  }, [match, events, seek]);

  useEffect(() => {
    if (!playing) return;
    // Hold the last frame briefly, independent of replay speed. Leaving this
    // frame, pausing, or disabling auto-play cancels the pending transition.
    if (finished) {
      if (!advance) {
        setPlaying(false);
        return;
      }
      const timer = window.setTimeout(() => playEvent(eventIndex + 1), AUTO_PLAY_DELAY_MS);
      return () => window.clearTimeout(timer);
    }
    let request = 0;
    let last = performance.now();
    function tick(now: number) {
      const start = positionRef.current.time;
      const next = start + Math.max(0, now - last) * speed / 1000;
      last = now;
      const clip = Math.floor(start / clipSeconds);
      const end = kicks && pauseAfterKick ? (clip + 1) * clipSeconds : duration;
      if (next >= end) {
        seek(end, end === duration ? animations.length - 1 : clip);
        if (!advance) setPlaying(false);
      } else {
        seek(next);
        request = requestAnimationFrame(tick);
      }
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, finished, duration, animations, speed, clipSeconds, kicks, pauseAfterKick, seek, advance, playEvent, eventIndex]);

  const restart = () => {
    if (playAll && eventIndex > 0) return playEvent(0);
    seek(0);
    setPlaying(true);
  };

  const playKick = (step: -1 | 1) => {
    seek((index + step) * clipSeconds);
    setPlaying(true);
  };

  const goalButton = (step: -1 | 1) => {
    if (events.length < 2) return null;
    const target = eventIndex + step;
    const disabled = target < 0 || target >= events.length;
    const label = step === -1 ? "Previous goal" : events[target] === null ? "Watch penalty shootout" : "Next goal";
    return (
      <button type="button" title={label} aria-label={label} disabled={disabled}
        onClick={() => playEvent(target)}
        className="grid h-9 w-8 shrink-0 place-items-center rounded-md text-navy-100 enabled:hover:bg-navy-700 enabled:hover:text-accent-yellow disabled:opacity-30">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={step === -1 ? "M13 4l-6 6 6 6" : "M7 4l6 6-6 6"} />
        </svg>
      </button>
    );
  };

  return (
    <dialog ref={dialog} aria-label={kicks ? "Penalty shootout" : "Goal replay"} onCancel={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      className={`panel m-auto max-h-[96vh] text-white shadow-xl backdrop:bg-navy-950/90 ${
        kicks ? "w-[min(96vw,1000px,124vh)]" : "w-[min(96vw,1000px,138vh)]"
      }`}>
      <header className="grid grid-cols-[1fr_auto] items-center gap-2 px-2 py-3 sm:grid-cols-[1fr_auto_1fr] sm:px-4">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wider text-navy-200">
            {kicks ? "Penalty shootout" : playAll ? `Goal ${eventIndex + 1} of ${goalCount}` : "Goal replay"}
          </div>
          <h2 className="truncate font-semibold">
            <span className="mr-2 text-accent-yellow">
              {goal ? `${goal.displayMinute ?? goal.minute}′` : `#${index + 1}`}
            </span>
            {goal ? playerName(goal.scorerId) : names[index][0]}
          </h2>
        </div>
        <div className="col-span-2 row-start-2 flex items-center justify-self-center gap-1 sm:col-span-1 sm:row-start-1 sm:col-start-2">
          {goalButton(-1)}
          <Scorebug match={match} goal={goal} kits={kits} scored={!!goal && revealed} />
          {goalButton(1)}
        </div>
        <button type="button" onClick={onClose} aria-label="Close replay"
          className="justify-self-end px-2 text-2xl leading-none text-navy-200 hover:text-white">×</button>
      </header>
      <div className="relative">
        <canvas ref={canvas} aria-label={kicks ? "Penalty shootout replay" : "Top-down replay of the goal"}
          className="block aspect-[17/10] w-full" />
        {kicks && <ShootoutStatus match={match} kits={kits} kicks={kicks} index={index} revealed={revealed} />}
      </div>
      {kicks && (
        <div className="flex items-center justify-between gap-2 border-b border-navy-700 px-2 py-1.5 text-xs sm:px-4">
          <label className="flex cursor-pointer items-center gap-2 text-navy-100">
            <input type="checkbox" className="h-4 w-4 cursor-pointer accent-accent-yellow focus-visible:ring-2"
              checked={pauseAfterKick} onChange={event => setPauseAfterKick(event.currentTarget.checked)} />
            Pause after each kick
          </label>
          <div role="group" aria-label="Penalty navigation" className="flex shrink-0 items-center gap-2">
            <button type="button" className="btn-ghost btn-sm" aria-label="Previous penalty" title="Previous penalty"
              disabled={index === 0} onClick={() => playKick(-1)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                <path d="M2 2h2v12H2zm12 0v12L5 8z" />
              </svg>
              <span className="hidden sm:inline">Previous</span>
            </button>
            <span className="tabular-nums text-navy-100">Kick {index + 1}</span>
            <button type="button" className="btn-ghost btn-sm" aria-label="Next penalty" title="Next penalty"
              disabled={index === kicks.length - 1} onClick={() => playKick(1)}>
              <span className="hidden sm:inline">Next</span>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                <path d="M12 2h2v12h-2zM2 2v12l9-6z" />
              </svg>
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 px-2 py-3 sm:gap-2 sm:px-4">
        <button type="button" className="btn-yellow w-20 max-sm:px-2 sm:w-24"
          onClick={() => !playing && finished && !advance ? restart() : setPlaying(!playing)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
            <path d={playing ? "M3 2h4v12H3zm6 0h4v12H9z" : "M3 1l12 7L3 15z"} />
          </svg>
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" className="btn-ghost max-sm:px-2" onClick={restart}>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <path d="M2 2v5h5M2 7a6 6 0 1 1 .8 4" />
          </svg>
          Restart
        </button>
        <div role="group" aria-label="Replay speed" className="flex rounded-md bg-navy-900 p-0.5">
          {[0.5, 1, 2, 4].map(rate => (
            <button key={rate} type="button" aria-pressed={speed === rate} onClick={() => setSpeed(rate)}
              className={`h-7 w-8 rounded text-xs font-semibold sm:w-10 ${speed === rate
                ? "bg-navy-600 text-accent-yellow" : "text-navy-200 hover:bg-navy-700 hover:text-white"}`}>
              {rate}×
            </button>
          ))}
        </div>
        {!kicks && (
          <label className="flex cursor-pointer items-center gap-1.5 px-1 text-xs text-navy-100">
            <input type="checkbox" className="h-4 w-4 cursor-pointer accent-accent-yellow focus-visible:ring-2"
              checked={autoPlay} onChange={event => setAutoPlay(event.currentTarget.checked)} />
            Auto-play
          </label>
        )}
        <div className="flex min-w-[11rem] flex-1 items-center gap-2">
          <input type="range" aria-label="Replay time" min="0" max={duration} step="any" value={time}
            onChange={event => { setPlaying(false); seek(event.currentTarget.valueAsNumber); }}
            className="mx-1 min-w-0 flex-1 cursor-pointer accent-accent-yellow focus-visible:ring-2" />
          <span className="text-xs tabular-nums text-navy-200">{time.toFixed(1)} / {duration.toFixed(1)}s</span>
        </div>
      </div>
    </dialog>
  );
}
