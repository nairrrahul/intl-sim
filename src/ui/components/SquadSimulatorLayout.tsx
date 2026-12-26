import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, NavLink, Navigate, Route, Routes } from "react-router-dom";
import type { Arena, ArenaTeam } from "../../engine/arena/types";
import { clearMatchRig, setMatchRig } from "../../engine/international/matchInfo";
import type { InternationalMatch } from "../../engine/international/types";
import { createMatchModalOptions } from "../../engine/world/world";
import { MatchModalOptionsPanel } from "./MatchModalOptionsPanel";
import { ArenaSquads } from "../arena/ArenaSquads";
import { NationLinkDestination, PageHeader, Panel } from "./common";
import { MatchInteractionsProvider } from "./MatchInteractionsProvider";
import { TooltipLayer } from "./layout/TooltipLayer";

export function SquadSimulatorLayout({ root, title, mainLabel, main, teams, discipline, youth, getMatches, onChange, settings }: {
  root: string;
  title: string;
  mainLabel: string;
  main: ReactNode;
  teams: ReadonlyMap<string, ArenaTeam> | undefined;
  discipline?: Arena["discipline"];
  youth?: boolean;
  getMatches: () => InternationalMatch[];
  onChange: () => void;
  settings?: ReactNode;
}) {
  const [options, setOptions] = useState(createMatchModalOptions);
  const [rigging, setRigging] = useState(false);
  const [canChangeFormations, setCanChangeFormations] = useState(false);
  const playerNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const { squad } of teams?.values() ?? []) {
      if (!squad) continue;
      for (const { player } of squad.startingXI) if (player) names.set(player.id, player.name);
      for (const player of squad.substitutes) names.set(player.id, player.name);
    }
    return names;
  }, [teams]);

  function changeRigging(enabled: boolean) {
    if (!enabled) {
      let changed = false;
      for (const match of getMatches()) {
        if (match.rigged && clearMatchRig(match).changed) changed = true;
      }
      if (changed) onChange();
    }
    setRigging(enabled);
  }

  return (
    <div className="flex h-full flex-col bg-navy-950 sm:flex-row">
      <aside className="shrink-0 border-b border-navy-700 bg-navy-900 sm:w-56 sm:border-b-0 sm:border-r">
        <div className="px-4 py-4 sm:px-5">
          <Link to="/start" className="text-xs font-bold uppercase tracking-widest text-accent-yellow" aria-label="Back to start screen">FA.SIM</Link>
          <div className="mt-1 font-semibold">{title}</div>
        </div>
        <nav aria-label={title} className="flex gap-1 px-3 pb-3 sm:flex-col">
          {[
            { label: "Go To Start", to: "/start" },
            { label: "Squads", to: `${root}/squads`, disabled: !teams },
            { label: mainLabel, to: root },
            { label: "Settings", to: `${root}/settings` }
          ].map(item => item.disabled ? (
            <span key={item.to} role="link" aria-disabled="true" className="cursor-not-allowed rounded px-3 py-2 text-sm text-navy-400 opacity-60">
              {item.label}
            </span>
          ) : (
            <NavLink key={item.to} to={item.to} end
              className={({ isActive }) => `rounded px-3 py-2 text-sm ${isActive
                ? "bg-navy-700 font-semibold text-white" : "text-navy-200 hover:bg-navy-800 hover:text-white"}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <NationLinkDestination.Provider value={code => `${root}/squads?nation=${encodeURIComponent(code)}`}>
        <MatchInteractionsProvider godMode={rigging} options={options} actions={{
          rig: (match, home, away) => {
            const result = setMatchRig(match, home, away);
            if (result.changed) onChange();
            return result;
          },
          clearRig: match => {
            const result = clearMatchRig(match);
            if (result.changed) onChange();
            return result;
          },
          renderPlayer: id => playerNames.get(id) ?? "Unknown player"
        }}>
          <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <Routes>
              <Route index element={main} />
              <Route path="squads" element={teams
                ? <ArenaSquads teams={teams} discipline={discipline} youth={youth} canChangeFormations={canChangeFormations} onChange={onChange} />
                : <Navigate to={root} replace />} />
              <Route path="settings" element={<div className="max-w-3xl">
                <PageHeader title="Settings" />
                <Panel title="Simulation">
                  <label className="flex cursor-pointer items-start gap-3 p-4">
                    <input type="checkbox" className="mt-1 accent-accent-yellow" checked={rigging}
                      onChange={event => changeRigging(event.target.checked)} />
                    <span>
                      <span className="block text-sm font-semibold">Enable Match Rigging</span>
                      <span className="block text-xs text-navy-300">Right-click an upcoming match to set its score.</span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-3 border-t border-navy-700 p-4">
                    <input type="checkbox" className="accent-accent-yellow" checked={canChangeFormations}
                      onChange={event => setCanChangeFormations(event.target.checked)} />
                    <span className="text-sm font-semibold">Can Change Team Formations</span>
                  </label>
                  {settings}
                </Panel>
                <div className="mt-4">
                  <MatchModalOptionsPanel options={options}
                    onChange={(key, enabled) => setOptions(current => ({ ...current, [key]: enabled }))} />
                </div>
              </div>} />
              <Route path="*" element={<Navigate to={root} replace />} />
            </Routes>
          </main>
          <TooltipLayer />
        </MatchInteractionsProvider>
      </NationLinkDestination.Provider>
    </div>
  );
}
