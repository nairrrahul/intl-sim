import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GoalEvent, InternationalMatch } from "../../engine/international/types";
import { Scorebug } from "./Scorebug";
import { matchKits, type MatchKits } from "../../engine/nations/matchKits";
import { getGoalAnimation, type GoalAnimation } from "./animation";
import { drawFrame, kitImages } from "./pitch";

interface ReplayProps {
  match: InternationalMatch;
  goal: GoalEvent;
  playerName: (id: string) => string;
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

function ReplayDialog({ match, goal, playerName, onClose, animation }: ReplayProps & { animation: GoalAnimation }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const names = useMemo(() => animation.players.map(p => playerName(p.id)), [animation, playerName]);
  const kits = useMemo(() => match.goalInfo?.kits ?? matchKits(match.home, match.away) ?? fallbackKits, [match]);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const canvas = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const { duration } = animation;
  const elapsed = useRef(0);
  const repaint = useRef<() => void>(() => {});
  const seek = (value: number) => {
    elapsed.current = value;
    setTime(value);
    repaint.current();
  };

  useEffect(() => {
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
      elapsed.current = Math.min(duration, elapsed.current + Math.max(0, now - last) / 1000);
      last = now;
      repaint.current();
      setTime(elapsed.current);
      if (elapsed.current < duration) request = requestAnimationFrame(tick);
      else setPlaying(false);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, duration]);

  const restart = () => {
    seek(0);
    setPlaying(true);
  };
  return (
    <dialog ref={dialog} aria-label="Goal replay" onCancel={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      className="panel m-auto w-[min(96vw,1000px,138vh)] max-h-[96vh] text-white shadow-xl backdrop:bg-navy-950/90">
      <header className="grid grid-cols-[1fr_auto] items-center gap-2 px-4 py-3 sm:grid-cols-[1fr_auto_1fr]">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wider text-navy-200">Goal replay</div>
          <h2 className="truncate font-semibold">
            <span className="mr-2 text-accent-yellow">{goal.displayMinute ?? goal.minute}′</span>
            {playerName(goal.scorerId)}
          </h2>
        </div>
        <div className="col-span-2 row-start-2 justify-self-center sm:col-span-1 sm:row-start-1 sm:col-start-2">
          <Scorebug match={match} goal={goal} kits={kits} scored={time >= animation.goalTime} />
        </div>
        <button type="button" onClick={onClose} aria-label="Close replay"
          className="justify-self-end px-2 text-2xl leading-none text-navy-200 hover:text-white">×</button>
      </header>
      <canvas ref={canvas} aria-label="Top-down replay of the goal" className="block aspect-[17/10] w-full" />
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button type="button" className="btn-yellow w-24" onClick={() => time >= duration ? restart() : setPlaying(!playing)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
            <path d={playing ? "M3 2h4v12H3zm6 0h4v12H9z" : "M3 1l12 7L3 15z"} />
          </svg>
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" className="btn-ghost" onClick={restart}>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <path d="M2 2v5h5M2 7a6 6 0 1 1 .8 4" />
          </svg>
          Restart
        </button>
        <input type="range" aria-label="Replay time" min="0" max={duration} step="any" value={time}
          onChange={event => { setPlaying(false); seek(event.currentTarget.valueAsNumber); }}
          className="mx-1 min-w-20 flex-1 cursor-pointer accent-accent-yellow focus-visible:ring-2" />
        <span className="text-xs tabular-nums text-navy-200">{time.toFixed(1)} / {duration.toFixed(1)}s</span>
      </div>
    </dialog>
  );
}
