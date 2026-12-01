import { useState } from "react";
import { Navigate } from "react-router-dom";
import { PageHeader, Panel, Tabs, NationLink } from "../../components/common";
import { isCompetitionHostSelectionLocked } from "../../../engine/international/competitions/fixedHosts";
import { useGameStore } from "../../../store/gameStore";

const COMP_LABELS = {
  WC: "World Cup",
  AFCON: "AFCON",
  AFCCUP: "AFC Cup",
  OFCCUP: "OFC Cup",
  EURO: "EURO",
  COPA: "Copa America"
} as const;

type CompetitionCode = keyof typeof COMP_LABELS;

export default function RigTournamentHosts() {
  useGameStore(state => state.tick);
  const game = useGameStore(state => state.game);
  const setCompetitionHosts = useGameStore(state => state.godSetCompetitionHosts);
  const [selectedComp, setSelectedComp] = useState<CompetitionCode>("WC");
  const [newYear, setNewYear] = useState("");
  const [newHosts, setNewHosts] = useState("");
  const [editingYear, setEditingYear] = useState<number | null>(null);
  const [editingHosts, setEditingHosts] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!game?.world.godMode) return <Navigate to="/" replace />;

  const hostsByYear = game.world.international.fixedCompetitionHosts[selectedComp] ?? {};
  const sortedYears = Object.keys(hostsByYear).map(Number).sort((a, b) => a - b);
  const tabs = Object.entries(COMP_LABELS).map(([id, label]) => ({ id, label }));

  const saveHosts = (year: number, value: string, mode: "add" | "edit") => {
    const hosts = value.split(",").map(host => host.trim().toUpperCase()).filter(Boolean);
    const result = setCompetitionHosts(selectedComp, year, hosts, mode);
    if (!result.ok) {
      setError(result.error ?? "Unable to update tournament hosts.");
      return false;
    }
    setError(null);
    setEditingYear(null);
    return true;
  };

  const handleAddYear = () => {
    const year = Number(newYear);
    if (Object.prototype.hasOwnProperty.call(hostsByYear, String(year))) {
      setError(`Hosts for ${selectedComp} ${year} already exist. Edit the existing row to change them.`);
      return;
    }
    if (!saveHosts(year, newHosts, "add")) return;
    setNewYear("");
    setNewHosts("");
  };

  return (
    <div>
      <PageHeader title="Rig Tournament Hosts" subtitle="Edit hosts before competition qualifying or the tournament draw begins" />
      <Tabs
        tabs={tabs}
        value={selectedComp}
        onChange={competition => {
          setSelectedComp(competition as CompetitionCode);
          setEditingYear(null);
          setError(null);
        }}
      />
      <Panel
        title={`${COMP_LABELS[selectedComp]} Hosts`}
        bodyClassName={sortedYears.length > 10 ? "max-h-[32rem] overflow-y-auto" : ""}
      >
        <div className="overflow-x-auto">
          <table className="tbl w-full">
            <thead className={sortedYears.length > 10 ? "sticky top-0 z-10 bg-navy-800" : ""}>
              <tr>
                <th className="w-28">Year</th>
                <th>Hosts</th>
                <th className="w-24 text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {sortedYears.map(year => {
                const hosts = hostsByYear[String(year)].split("|").filter(Boolean);
                const locked = isCompetitionHostSelectionLocked(game.world.international, selectedComp, year);
                const isEditing = editingYear === year;
                return (
                  <tr key={year} className={locked ? "bg-navy-950/50 text-navy-300 opacity-60" : ""}>
                    <td className="num font-semibold">{year}</td>
                    <td>
                      {isEditing ? (
                        <input
                          className="input w-full min-w-64"
                          aria-label={`Hosts for ${year}`}
                          value={editingHosts}
                          onChange={event => setEditingHosts(event.target.value)}
                          onKeyDown={event => {
                            if (event.key === "Enter") saveHosts(year, editingHosts, "edit");
                            if (event.key === "Escape") setEditingYear(null);
                          }}
                          autoFocus
                        />
                      ) : (
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {hosts.map(code => (
                            <span key={code} className="inline-flex items-center gap-1.5 rounded-full bg-navy-700/70 px-2.5 py-1 text-sm">
                              <NationLink code={code} />
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="text-center">
                      {locked ? (
                        <span className="text-xs text-navy-300" title="Hosts are locked after qualifying or the tournament draw starts.">
                          Locked
                        </span>
                      ) : isEditing ? (
                        <div className="flex justify-center gap-1">
                          <button className="btn-primary btn-sm" onClick={() => saveHosts(year, editingHosts, "edit")}>Save</button>
                          <button className="btn-ghost btn-sm" onClick={() => setEditingYear(null)}>Cancel</button>
                        </div>
                      ) : (
                        <button
                          className="btn-ghost btn-sm"
                          aria-label={`Edit ${year} hosts`}
                          title="Edit hosts"
                          onClick={() => {
                            setEditingYear(year);
                            setEditingHosts(hosts.join(", "));
                            setError(null);
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {sortedYears.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-sm text-navy-300">No host settings for this competition.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="sticky bottom-0 z-10 mt-4 grid gap-2 border-t border-navy-700 bg-navy-800 px-1 pb-2 pt-4 shadow-[0_-8px_12px_-10px_rgba(0,0,0,0.8)] sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
          <input
            className="input w-full"
            placeholder="Year"
            aria-label="Tournament year"
            inputMode="numeric"
            value={newYear}
            onChange={event => setNewYear(event.target.value)}
          />
          <input
            className="input w-full"
            placeholder="Hosts (comma-separated nation codes)"
            aria-label="Tournament hosts"
            value={newHosts}
            onChange={event => setNewHosts(event.target.value)}
          />
          <button className="btn-primary" onClick={handleAddYear}>Add year</button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
        <p className="mt-3 text-xs leading-relaxed text-navy-300">
          Host codes are checked against eligible host nations, tournament limits, confederation rotation, and the no-back-to-back rule. Host selections are saved with the game and lock when qualifying or the tournament draw begins.
        </p>
      </Panel>
    </div>
  );
}
