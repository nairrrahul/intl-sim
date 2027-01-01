import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Arena } from "../../engine/arena/types";
import type { LoadedSquads } from "../components/SimulatorFileInput";
import { SquadSimulatorLayout } from "../components/SquadSimulatorLayout";
import { ArenaCompetition } from "./ArenaCompetition";
import { ArenaUpload } from "./ArenaUpload";

const root = "/competition-arena";

type ArenaSession =
  | { kind: "upload"; retainedSquads?: LoadedSquads }
  | { kind: "competition"; arena: Arena; squads: LoadedSquads };

export default function CompetitionArena() {
  const navigate = useNavigate();
  const [session, setSession] = useState<ArenaSession>({ kind: "upload" });
  const arena = session.kind === "competition" ? session.arena : undefined;

  const onLoad = (value: Arena, squads: LoadedSquads) => {
    setSession({ kind: "competition", arena: value, squads });
    navigate(root, { replace: true });
  };
  const onChange = () => setSession(current =>
    current.kind === "competition" ? { ...current, arena: { ...current.arena } } : current
  );

  return <SquadSimulatorLayout
    root={root}
    title="Competition Arena"
    mainLabel="Competition"
    teams={arena?.teams}
    discipline={arena?.discipline}
    youth={arena && arena.competition.teamCategory !== "senior"}
    getMatches={() => arena?.stages.flatMap(stage => stage.days.flatMap(day => day.matches)) ?? []}
    onChange={onChange}
    main={session.kind === "competition"
      ? <ArenaCompetition arena={session.arena} onChange={onChange} onReset={mode => {
          setSession({ kind: "upload", retainedSquads: mode === "competition" ? session.squads : undefined });
        }} />
      : <ArenaUpload retainedSquads={session.retainedSquads} onClearSquads={() => setSession({ kind: "upload" })} onLoad={onLoad} />}
  />;
}
