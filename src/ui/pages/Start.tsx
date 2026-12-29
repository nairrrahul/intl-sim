import { useState } from "react";
import { Link, useMatch, useNavigate } from "react-router-dom";
import { useGameStore } from "../../store/gameStore";
import { LoadGameButton } from "../components/SaveLoad";
import { ConfirmDialog } from "../components/common";
import { RealLifeGroupsToggle } from "../components/RealLifeGroupsToggle";
import { RealAfconQualifyingToggle } from "../components/RealAfconQualifyingToggle";

export default function Start() {
  const startGame = useGameStore(s => s.startGame);
  const hasGame = useGameStore(s => s.game !== null);
  const [confirmNewGame, setConfirmNewGame] = useState(false);
  const [realLifeGroups, setRealLifeGroups] = useState(true);
  const [realAfconQualifying, setRealAfconQualifying] = useState(false);
  const startRoute = useMatch("/start");
  const navigate = useNavigate();

  const enterSimulation = () => { if (startRoute) navigate("/", { replace: true }); };
  const startNewGame = () => {
    setConfirmNewGame(false);
    startGame(realLifeGroups, realAfconQualifying);
    enterSimulation();
  };

  return (
    <div className="min-h-full bg-navy-950">
      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="mb-8">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold uppercase tracking-widest text-accent-yellow">FA.SIM</div>
            <div className="flex flex-wrap justify-end gap-2">
              {hasGame && <Link to="/" className="btn-ghost">Resume simulation</Link>}
              <LoadGameButton className="btn-ghost" label="Load saved game" confirmReplace={hasGame} onLoaded={enterSimulation} />
            </div>
          </div>
          <h1 className="text-4xl font-bold mt-1">International Soccer Simulator</h1>
          <p className="text-navy-200 mt-2 max-w-2xl">
            Simulate every national team competition, one year at a time. Build your own future.
          </p>
        </div>

        <div className="panel p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">New Simulation</h2>
            <p className="text-sm text-navy-300">
              Starts in the 2026-27 season
            </p>
          </div>
          <button className="btn-yellow shrink-0" onClick={() => {
            setRealLifeGroups(true);
            setRealAfconQualifying(false);
            setConfirmNewGame(true);
          }}>
            Start Simulation ▸
          </button>
        </div>
        <Link
          to="/competition-arena"
          className="panel mt-4 flex flex-col gap-3 p-4 focus-visible:outline focus-visible:outline-accent-yellow sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <h2 className="font-semibold">Competition Arena</h2>
            <p className="text-sm text-navy-300">Simulate an exported competition or stage with your squads.</p>
          </div>
          <span className="btn-yellow shrink-0 self-start sm:self-auto">Open Arena ▸</span>
        </Link>
        <div className="panel mt-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Standalone Match Simulator</h2>
            <p className="text-sm text-navy-300">Enter your own fixtures and play them with your uploaded squads.</p>
          </div>
          <Link to="/standalone-match-simulator" className="btn-yellow shrink-0 self-start sm:self-auto">Open Match Simulator ▸</Link>
        </div>
      </div>
      {confirmNewGame && <ConfirmDialog title="Start a new simulation?" confirmLabel="Start Simulation"
        secondaryAction={hasGame && <Link to="/" replace className="btn-ghost">Continue Current Simulation</Link>}
        message={<div className="space-y-4">
          <RealLifeGroupsToggle checked={realLifeGroups} onChange={setRealLifeGroups} />
          <RealAfconQualifyingToggle checked={realAfconQualifying} onChange={setRealAfconQualifying} newGame />
          {hasGame && <p>This replaces the simulation currently in memory.</p>}
        </div>}
        onConfirm={startNewGame} onCancel={() => setConfirmNewGame(false)} />}
    </div>
  );
}
