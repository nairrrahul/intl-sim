import type { TeamDiscipline } from "../../engine/international/types";
import { DisciplineCard } from "./DisciplineCard";
import { FORMATIONS, getFormationLayoutSlots, getFormationRequirements } from "../../engine/players/formations";
import { POSITION_GROUP } from "../../engine/players/positions";
import type { Player } from "../../engine/players/types";
import { Empty, OvrBadge, Panel, PlayerLink, PosBadge } from "./common";

export type SquadViewPlayer = Pick<Player, "id" | "position" | "overall"> & { name: string; shortName?: string; warned?: boolean };

const BENCH_SECTIONS = [
  { group: "GK", label: "GK" },
  { group: "DEF", label: "DEF" },
  { group: "MID", label: "MID" },
  { group: "FWD", label: "ATK" }
] as const;

interface SquadViewProps {
  formation: string;
  overall: number;
  viableFormations: ReadonlyMap<string, number>;
  slots: (SquadViewPlayer | null)[];
  substitutes: SquadViewPlayer[];
  bans?: TeamDiscipline["bans"];
  onSelectFormation?: (formation: string) => void;
  reset?: { label: string; onClick: () => void };
  formationNote: string;
  linkPlayers: boolean;
}

export function SquadView(props: SquadViewProps) {
  const requirements = getFormationRequirements(props.formation);
  const rows = getFormationLayoutSlots(props.formation);
  const complete = requirements.every((_, index) => Boolean(props.slots[index]));
  const suspension = (id: string) => {
    const ban = props.bans?.[id];
    if (!ban) return null;
    const reason = ban.reason === "yellow" ? "Yellow card accumulation" : ban.reason === "red" ? "Straight red" : "Second yellow";
    const label = `${reason} · ${ban.remaining} competitive ${ban.remaining === 1 ? "match" : "matches"} left · Eligible for friendlies`;
    return <span className="inline-flex shrink-0 items-center text-xs font-semibold text-red-300" title={label}>
      <DisciplineCard type="red" title={label} />{ban.remaining}
    </span>;
  };
  const playerName = (player: SquadViewPlayer, short = false) => {
    const name = short ? player.shortName || player.name : player.name;
    return <>
      {player.warned && !props.bans?.[player.id] && <DisciplineCard type="yellow" title="One booking from suspension in the upcoming competition" />}
      {props.linkPlayers ? <PlayerLink id={player.id} name={name} /> : <span title={player.name}>{name}</span>}
    </>;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-4">
        <Panel
          title="Formation"
          right={
            <span className="flex items-center gap-3 text-navy-300">
              {props.reset && <button className="btn-ghost btn-sm" onClick={props.reset.onClick}>{props.reset.label}</button>}
              <span>Team OVR <b className="text-white">{props.overall}</b></span>
            </span>
          }
        >
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Object.keys(FORMATIONS).map(formation => {
              const preview = props.viableFormations.get(formation) ?? null;
              const active = props.formation === formation;
              const selectable = Boolean(props.onSelectFormation && preview !== null && !active);
              return (
                <button
                  key={formation}
                  aria-pressed={active}
                  disabled={!selectable}
                  onClick={() => props.onSelectFormation?.(formation)}
                  className={`rounded-md border px-3 py-2 text-left transition-colors ${
                    active ? "bg-accent-purple border-accent-purple-light"
                    : preview === null ? "bg-navy-900 border-navy-700 opacity-50 cursor-not-allowed"
                    : selectable ? "bg-navy-900 border-navy-600 hover:border-accent-purple"
                    : "bg-navy-900 border-navy-700 cursor-default"
                  }`}
                >
                  <div className="font-semibold">{formation}</div>
                  <div className="text-xs text-navy-200">{preview === null ? "Unavailable" : `Best XI OVR ${preview}`}</div>
                </button>
              );
            })}
          </div>
          <p className="px-4 pb-4 text-xs text-navy-300">{props.formationNote}</p>
        </Panel>

        <div className="relative bg-navy-900 border-2 border-navy-500 rounded-xl px-3 py-6 min-h-[34rem] flex flex-col justify-around">
          <div className="absolute inset-x-0 top-1/2 border-t-2 border-navy-600 pointer-events-none" />
          <div className="absolute left-1/2 top-1/2 w-24 h-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-navy-600 pointer-events-none" />
          <div className="absolute left-1/2 top-0 w-48 h-16 -translate-x-1/2 border-2 border-t-0 border-navy-600 pointer-events-none" />
          <div className="absolute left-1/2 bottom-0 w-48 h-16 -translate-x-1/2 border-2 border-b-0 border-navy-600 pointer-events-none" />
          {rows.map((row, rowIndex) => (
            <div key={rowIndex} className="relative flex justify-around items-start">
              {row.map(slotIndex => {
                const player = props.slots[slotIndex];
                return (
                  <div key={slotIndex} className="flex flex-col items-center w-24 min-w-0">
                    <span className="rounded-full">
                      {player ? <OvrBadge value={player.overall} size="lg" /> : (
                        <span className="inline-flex w-12 h-12 items-center justify-center rounded-lg bg-navy-700 text-navy-300 text-xl">?</span>
                      )}
                    </span>
                    <span className="mt-1 text-[11px] font-semibold leading-tight text-center truncate w-full">
                      {player ? playerName(player, true) : "Empty"}
                    </span>
                    <span className="text-[10px] text-navy-300">
                      {player && suspension(player.id)} {requirements[slotIndex]}{player && player.position !== requirements[slotIndex] ? ` (${player.position})` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {!complete && <p className="text-sm text-accent-yellow">This squad cannot fill every position for {props.formation}.</p>}
      </div>

      <Panel title={`Substitutes (${props.substitutes.length})`}>
        {props.substitutes.length === 0 ? <Empty>No substitutes available.</Empty> : BENCH_SECTIONS.map(({ group, label }) => {
          const players = props.substitutes.filter(player => POSITION_GROUP[player.position] === group);
          if (players.length === 0) return null;
          return (
            <div key={group}>
              <h3 className="bg-navy-900/40 px-3 py-1 text-[10px] font-semibold tracking-widest text-navy-300">
                {label}
              </h3>
              <ul>
                {players.map(player => (
                  <li key={player.id} className={`flex items-center gap-3 border-b border-navy-700/60 px-3 py-1.5 text-sm ${props.bans?.[player.id] ? "bg-red-500/10" : ""}`}>
                    <OvrBadge value={player.overall} />
                    <span className="flex flex-1 min-w-0 items-center gap-1">
                      <span className="truncate">{playerName(player)}</span>
                      {suspension(player.id)}
                    </span>
                    <PosBadge position={player.position} />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </Panel>
    </div>
  );
}
