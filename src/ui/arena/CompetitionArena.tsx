import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Arena } from "../../engine/arena/types";
import type { LoadedSquads } from "../components/SimulatorFileInput";
import { SquadSimulatorLayout } from "../components/SquadSimulatorLayout";
import { ArenaCompetition } from "./ArenaCompetition";
import { ArenaUpload } from "./ArenaUpload";

const root = "/competition-arena";

export default function CompetitionArena() {
  const navigate = useNavigate();
  const [arena, setArena] = useState<Arena | null>(null);
  const [loadedSquads, setLoadedSquads] = useState<LoadedSquads | null>(null);

  const onLoad = (value: Arena, squads: LoadedSquads) => {
    setArena(value);
    setLoadedSquads(squads);
    navigate(root, { replace: true });
  };
  const onChange = () => { if (arena) setArena({ ...arena }); };

  return <SquadSimulatorLayout
    root={root}
    title="Competition Arena"
    mainLabel="Competition"
    teams={arena?.teams}
    youth={arena?.competition.teamCategory === "u20"}
    getMatches={() => arena?.stages.flatMap(stage => stage.days.flatMap(day => day.matches)) ?? []}
    onChange={onChange}
    main={arena
      ? <ArenaCompetition arena={arena} onChange={onChange} onReset={keepSquads => {
          if (!keepSquads) setLoadedSquads(null);
          setArena(null);
        }} />
      : <ArenaUpload retainedSquads={loadedSquads} onClearSquads={() => setLoadedSquads(null)} onLoad={onLoad} />}
  />;
}
