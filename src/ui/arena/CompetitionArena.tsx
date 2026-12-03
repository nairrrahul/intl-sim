import { useMemo, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import type { Arena } from "../../engine/arena/types";
import { setMatchRig } from "../../engine/international/matchInfo";
import { NationLinkDestination, PageHeader, Panel } from "../components/common";
import { MatchInteractionsProvider } from "../components/matchInteractions";
import { TooltipLayer } from "../components/layout/TooltipLayer";
import { ArenaCompetition } from "./ArenaCompetition";
import { ArenaSquads } from "./ArenaSquads";
import { ArenaUpload } from "./ArenaUpload";
import type { LoadedSquads } from "./ArenaUpload";

const root = "/competition-arena";

export default function CompetitionArena() {
  const navigate = useNavigate();
  const [arena, setArena] = useState<Arena | null>(null);
  const [loadedSquads, setLoadedSquads] = useState<LoadedSquads | null>(null);
  const [rigging, setRigging] = useState(false);
  const [canChangeFormations, setCanChangeFormations] = useState(false);
  const teams = arena?.teams;
  const playerNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const { squad } of teams?.values() ?? []) {
      if (!squad) continue;
      for (const { player } of squad.startingXI) if (player) names.set(player.id, player.name);
      for (const player of squad.substitutes) names.set(player.id, player.name);
    }
    return names;
  }, [teams]);
  const onLoad = (value: Arena, squads: LoadedSquads) => {
    setArena(value);
    setLoadedSquads(squads);
    navigate(root, { replace: true });
  };
  const onChange = () => { if (arena) setArena({ ...arena }); };
  const onRiggingChange = (enabled: boolean) => {
    if (!enabled && arena) {
      for (const stage of arena.stages) for (const day of stage.days) for (const match of day.matches) {
        if (!match.goalInfo) delete match.rigged;
      }
    }
    setRigging(enabled);
  };

  return (
    <div className="flex h-full flex-col bg-navy-950 sm:flex-row">
      <aside className="shrink-0 border-b border-navy-700 bg-navy-900 sm:w-56 sm:border-b-0 sm:border-r">
        <div className="px-4 py-4 sm:px-5">
          <Link to="/start" className="text-xs font-bold uppercase tracking-widest text-accent-yellow" aria-label="Back to start screen">FA.SIM</Link>
          <div className="mt-1 font-semibold">Competition Arena</div>
        </div>
        <nav aria-label="Competition Arena" className="flex gap-1 px-3 pb-3 sm:flex-col">
          {[
            { label: "Home", to: "/start" },
            { label: "Squads", to: `${root}/squads`, disabled: !arena },
            { label: "Competition", to: root },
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
      <MatchInteractionsProvider godMode={rigging} actions={{
        rig: (match, home, away) => {
          const error = setMatchRig(match, home, away);
          if (error) return { ok: false, error };
          onChange();
          return { ok: true };
        },
        clearRig: match => { delete match.rigged; onChange(); },
        renderPlayer: id => playerNames.get(id) ?? "Unknown player"
      }}>
      <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <Routes>
          <Route path="/" element={arena
            ? <ArenaCompetition arena={arena} onChange={onChange} onReset={keepSquads => {
                if (!keepSquads) setLoadedSquads(null);
                setArena(null);
              }} />
            : <ArenaUpload retainedSquads={loadedSquads} onClearSquads={() => setLoadedSquads(null)} onLoad={onLoad} />} />
          <Route path="squads" element={arena
            ? <ArenaSquads arena={arena} canChangeFormations={canChangeFormations} onChange={onChange} />
            : <Navigate to={root} replace />} />
          <Route path="settings" element={<div className="max-w-3xl">
            <PageHeader title="Settings" />
            <Panel title="Simulation">
              <label className="flex cursor-pointer items-start gap-3 p-4">
                <input type="checkbox" className="mt-1 accent-accent-yellow" checked={rigging}
                  onChange={event => onRiggingChange(event.target.checked)} />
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
            </Panel>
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
