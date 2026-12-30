import { useEffect, useRef, useState } from "react";
import { drawLayout, pendingGroupDraws } from "../../engine/international/groupRigging";
import { getNationName } from "../../engine/nations/nations";
import { useGame, useGameStore } from "../../store/gameStore";
import { FlagIcon } from "./FlagIcon";

type Pending = ReturnType<typeof pendingGroupDraws>[number];

export function GroupDrawDialog() {
  const { world } = useGame();
  const [first, ...others] = pendingGroupDraws(world);
  return first ? <DrawDialog key={first.stage.key + first.draw.id} pending={first} others={others} /> : null;
}

function Team({ code }: { code: string }) {
  return <>
    <FlagIcon code={code} />
    <span className="truncate">{getNationName(code)}</span>
  </>;
}

function DrawDialog({ pending, others }: { pending: Pending; others: Pending[] }) {
  const { stage, draw } = pending;
  const resolve = useGameStore(s => s.resolveGroupDraw);
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  const finish = (allocation: string[][] | null) => {
    const result = resolve(stage.key, draw.id, allocation);
    if (!result.ok) setError(result.error);
  };
  return (
    <dialog ref={dialog} aria-labelledby="draw-title" onCancel={e => e.preventDefault()}
      className={`panel max-h-[94dvh] w-[96vw] p-0 text-white shadow-xl backdrop:bg-navy-950/80 ${editing ? "max-w-6xl" : "max-w-lg"}`}>
      <header className="border-b border-navy-700 px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="draw-title" className="font-semibold">Rig Group Draw</h2>
          <span className="text-xs text-accent-yellow">Simulation paused</span>
        </div>
        <p className="mt-1 text-sm text-navy-100">{draw.year} {stage.name}</p>
        <p className="text-xs text-navy-300">
          {draw.groups.reduce((n, g) => n + g.teams.length, 0)} teams · {draw.groups.length} groups
          {others.length > 0 && ` · ${others.length} more ${others.length === 1 ? "draw" : "draws"} waiting`}
        </p>
      </header>
      {error && <p role="alert" className="px-5 pt-3 text-sm text-red-300">{error}</p>}
      {editing ? <DrawEditor pending={pending} finish={finish} /> : (
        <div className="space-y-4 p-5">
          <p className="text-sm text-navy-200">
            Assign the teams one pot at a time, then review and swap teams. Host placements, forbidden pairings and confederation limits are lifted.
          </p>
          {others.length > 0 && <div className="rounded-md bg-navy-900 p-3">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-navy-200">Up next</div>
            {others.map(item => <div className="text-sm" key={item.stage.key}>{item.draw.year} {item.stage.name}</div>)}
          </div>}
          <div className="flex flex-wrap justify-end gap-2">
            <button className="btn-ghost" onClick={() => finish(null)}>Use automatic draw</button>
            <button className="btn-primary" onClick={() => setEditing(true)}>Rig Draw</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

function DrawEditor({ pending, finish }: { pending: Pending; finish: (allocation: string[][] | null) => void }) {
  const { draw } = pending;
  const [{ pots, slots }] = useState(() => drawLayout(draw));
  const [groups, setGroups] = useState(() => slots.map(row => row.map(() => "")));
  const [pot, setPot] = useState(0);
  const [selected, setSelected] = useState("");
  const review = pot === pots.length;
  const placed = new Set(groups.flat().filter(Boolean));
  const remaining = review ? [] : pots[pot].filter(team => !placed.has(team));

  function select(code: string) {
    setSelected(code === selected ? "" : code);
  }
  function place(code: string, group: number, slot: number) {
    if (!code || (review ? !placed.has(code) : !pots[pot].includes(code) || slots[group][slot] !== pot)) return;
    const previous = groups[group][slot];
    // A move from the pot returns an occupied slot's team to the pot.
    // A move between slots exchanges the occupants, also during review.
    setGroups(groups.map((row, i) => row.map((team, j) =>
      i === group && j === slot ? code : team === code ? previous : team)));
    setSelected("");
  }
  function fillRemaining() {
    let next = 0;
    setGroups(groups.map((row, i) => row.map((code, j) =>
      !code && slots[i][j] === pot ? remaining[next++] : code)));
    setSelected("");
  }
  function advance() {
    if (review) return finish(groups);
    setSelected("");
    setPot(pot + 1);
  }
  return <>
    <div className="grid gap-4 p-4 md:grid-cols-[16rem_minmax(0,1fr)]">
      <section aria-label="Draw pots" className="space-y-2 md:max-h-[65dvh] md:overflow-y-auto md:pr-1">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-navy-800 pb-1">
          <h3 className="text-sm font-semibold">Draw pots</h3>
          {!review && <button className="btn-ghost btn-sm" onClick={fillRemaining} disabled={!remaining.length}>Fill remaining slots</button>}
        </div>
        {pots.map((teams, index) => (
          <details key={index} open={index === pot} className={`rounded-lg border bg-navy-850 ${index === pot ? "border-accent-yellow" : "border-navy-700"}`}>
            <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
              Pot {index + 1}
              <span className={`float-right text-xs ${index < pot ? "text-green-400" : "text-navy-200"}`}>
                {index < pot ? "Confirmed" : `${teams.filter(t => placed.has(t)).length} / ${teams.length}`}
              </span>
            </summary>
            <div className="grid grid-cols-2 gap-1 p-2 pt-0 md:grid-cols-1">
              {teams.map(code => {
                const assigned = groups.findIndex(row => row.includes(code));
                return <button key={code} disabled={index !== pot} title={getNationName(code)}
                  draggable={index === pot} aria-pressed={selected === code}
                  onDragStart={event => event.dataTransfer.setData("text/plain", code)}
                  onClick={() => select(code)}
                  className={`flex items-center gap-2 rounded px-2 py-1 text-left text-sm enabled:cursor-grab enabled:hover:bg-navy-600 ${selected === code ? "bg-accent-purple-dark" : assigned >= 0 ? "text-navy-300" : "bg-navy-700"}`}>
                  <Team code={code} />
                  {assigned >= 0 && <span className="ml-auto text-xs">{draw.groups[assigned].name}</span>}
                </button>;
              })}
            </div>
          </details>
        ))}
      </section>
      <section aria-label="Group allocations" className="min-w-0">
        <h3 className="text-sm font-semibold">{review ? "Review groups" : `Pot ${pot + 1} of ${pots.length}`}</h3>
        <p className="mb-3 text-sm text-navy-200" aria-live="polite">
          {selected ? `${getNationName(selected)} selected. Choose a ${review ? "team to swap with" : "highlighted slot"}.`
            : review ? "Drag a team onto another or select two teams to swap them, even across pots."
            : "Drag teams into the highlighted slots, or select a team and then a slot."}
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 md:max-h-[58dvh] md:overflow-y-auto">
          {groups.map((row, i) => {
            const empty = row.findIndex((code, j) => !code && slots[i][j] === pot);
            return <div key={i} className="space-y-1 rounded-lg border border-navy-700 bg-navy-850 p-2"
              onDragOver={event => { if (empty >= 0) event.preventDefault(); }}
              onDrop={event => {
                event.preventDefault();
                if (empty >= 0) place(event.dataTransfer.getData("text/plain"), i, empty);
              }}>
              <h4 className="px-1 text-sm font-semibold">Group {draw.groups[i].name}</h4>
              {row.map((code, j) => {
                const active = review || slots[i][j] === pot;
                return <button key={j} disabled={!active} draggable={active && !!code}
                  aria-label={`Group ${draw.groups[i].name}, slot ${j + 1}, ${code ? getNationName(code) : "empty"}`}
                  title={code ? getNationName(code) : undefined}
                  onClick={() => selected ? place(selected, i, j) : select(code)}
                  onDragStart={event => event.dataTransfer.setData("text/plain", code)}
                  onDragOver={event => { if (active) event.preventDefault(); }}
                  onDrop={event => {
                    if (!active) return;
                    event.preventDefault();
                    event.stopPropagation();
                    place(event.dataTransfer.getData("text/plain"), i, j);
                  }}
                  className={`flex h-8 w-full items-center gap-2 rounded border px-2 text-left text-xs enabled:hover:bg-navy-600 disabled:pointer-events-none md:h-[1.625rem]
                    ${code && selected === code ? "border-accent-yellow bg-accent-purple-dark" : active ? "border-accent-purple bg-navy-700" : "border-navy-700"}
                    ${code ? "enabled:cursor-grab" : "border-dashed text-navy-300"}`}>
                  {code ? <Team code={code} /> : <span className={active ? "text-accent-purple-light" : ""}>Pot {slots[i][j] + 1}</span>}
                </button>;
              })}
            </div>;
          })}
        </div>
      </section>
    </div>
    <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-navy-700 bg-navy-800 px-4 py-3">
      <button className="btn-ghost btn-sm" onClick={() => finish(null)}>Use automatic draw</button>
      <div className="flex items-center gap-3">
        <span className="text-xs tabular-nums text-navy-200">{placed.size} / {pots.flat().length} placed</span>
        <button className="btn-primary" disabled={remaining.length > 0} onClick={advance}>
          {review ? "Confirm draw" : `Confirm Pot ${pot + 1}`}
        </button>
      </div>
    </footer>
  </>;
}
