import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GoalEvent, InternationalMatch } from "../../engine/international/types";
import { Scorebug } from "./Scorebug";
import { matchKits, type MatchKits } from "../../engine/nations/matchKits";
import { getGoalAnimation, type GoalAnimation } from "./animation";
import { drawFrame, kitImages } from "./pitch";

interface ReplayProps {
  match: InternationalMatch;
  goal: GoalEvent;
  playerName: (id: string, compact?: boolean) => string;
  onClose: () => void;
}

const fallbackKits: MatchKits = {
  home: { style: "plain", primary: "#d42739", secondary: "#fff", text: "#fff" },
  away: { style: "plain", primary: "#fff", secondary: "#000", text: "#000" }
};

export default function GoalReplay(props: ReplayProps) {
  const animation = getGoalAnimation(props.match, props.goal);
  return animation && <ReplayDialog {...props} animation={animation} />;
}

function ReplayDialog({ match, goal: initialGoal, playerName, onClose, animation: initialAnimation }: ReplayProps & { animation: GoalAnimation }) {
  const [{ goal, animation }, setReplay] = useState({ goal: initialGoal, animation: initialAnimation });
  const goals = useMemo(() => match.goalInfo?.goals.filter(event => event.details) ?? [], [match]);
  const index = goals.indexOf(goal);
  const dialog = useRef<HTMLDialogElement>(null);
  const names = useMemo(() => animation.players.map(p => playerName(p.id, p.id !== goal.scorerId)),
    [animation, goal.scorerId, playerName]);
  const kits = useMemo(() => match.goalInfo?.kits ?? matchKits(match.home, match.away) ?? fallbackKits, [match]);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const canvas = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const { duration } = animation;
  const elapsed = useRef(0);
  const repaint = useRef<() => void>(() => {});
  const seek = (value: number) => {
    elapsed.current = value;
    setTime(value);
    repaint.current();
  };

  useLayoutEffect(() => {
    const surface = canvas.current!;
    const paint = () => drawFrame(surface, animation, elapsed.current, names, kits, images);
    repaint.current = paint;
    const images = kitImages(kits, paint);
    const observer = new ResizeObserver(paint);
    observer.observe(surface);
    paint();
    return () => {
      observer.disconnect();
      for (const image of Object.values(images)) if (image) image.onload = null;
    };
  }, [animation, kits, names]);

  useEffect(() => {
    if (!playing) return;
    let request = 0;
    let last = performance.now();
    function tick(now: number) {
      elapsed.current = Math.min(duration, elapsed.current + Math.max(0, now - last) * speed / 1000);
      last = now;
      repaint.current();
      setTime(elapsed.current);
      if (elapsed.current < duration) request = requestAnimationFrame(tick);
      else setPlaying(false);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, duration, animation, speed]);

  const restart = () => {
    elapsed.current = 0;
    setTime(0);
    setPlaying(true);
  };

  const navigate = (step: -1 | 1) => {
    // Build only the requested replay. Skip incomplete records in older saves.
    for (let i = index + step; i >= 0 && i < goals.length; i += step) {
      const next = getGoalAnimation(match, goals[i]);
      if (!next) continue;
      setReplay({ goal: goals[i], animation: next });
      restart();
      return;
    }
  };

  const goalButton = (step: -1 | 1) => {
    if (goals.length < 2) return null;
    const label = step === -1 ? "Previous goal" : "Next goal";
    return (
      <button type="button" title={label} aria-label={label} disabled={!goals[index + step]}
        onClick={() => navigate(step)}
        className="grid h-9 w-8 shrink-0 place-items-center rounded-md text-navy-100 enabled:hover:bg-navy-700 enabled:hover:text-accent-yellow disabled:opacity-30">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={step === -1 ? "M13 4l-6 6 6 6" : "M7 4l6 6-6 6"} />
        </svg>
      </button>
    );
  };

  return (
    <dialog ref={dialog} aria-label="Goal replay" onCancel={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      className="panel m-auto w-[min(96vw,1000px,138vh)] max-h-[96vh] text-white shadow-xl backdrop:bg-navy-950/90">
      <header className="grid grid-cols-[1fr_auto] items-center gap-2 px-2 py-3 sm:grid-cols-[1fr_auto_1fr] sm:px-4">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wider text-navy-200">Goal replay</div>
          <h2 className="truncate font-semibold">
            <span className="mr-2 text-accent-yellow">{goal.displayMinute ?? goal.minute}′</span>
            {playerName(goal.scorerId)}
          </h2>
        </div>
        <div className="col-span-2 row-start-2 flex items-center justify-self-center gap-1 sm:col-span-1 sm:row-start-1 sm:col-start-2">
          {goalButton(-1)}
          <Scorebug match={match} goal={goal} kits={kits} scored={time >= animation.goalTime} />
          {goalButton(1)}
        </div>
        <button type="button" onClick={onClose} aria-label="Close replay"
          className="justify-self-end px-2 text-2xl leading-none text-navy-200 hover:text-white">×</button>
      </header>
      <canvas ref={canvas} aria-label="Top-down replay of the goal" className="block aspect-[17/10] w-full" />
      <div className="flex flex-wrap items-center gap-1 px-2 py-3 sm:gap-2 sm:px-4">
        <button type="button" className="btn-yellow w-20 max-sm:px-2 sm:w-24" onClick={() => time >= duration ? restart() : setPlaying(!playing)}>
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
          {[1, 2, 4].map(rate => (
            <button key={rate} type="button" aria-pressed={speed === rate} onClick={() => setSpeed(rate)}
              className={`h-7 w-8 rounded text-xs font-semibold sm:w-10 ${speed === rate
                ? "bg-navy-600 text-accent-yellow" : "text-navy-200 hover:bg-navy-700 hover:text-white"}`}>
              {rate}×
            </button>
          ))}
        </div>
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
