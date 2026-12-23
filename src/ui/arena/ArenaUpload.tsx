import { useEffect, useRef, useState } from "react";
import { readArenaCompetition } from "../../engine/arena/imports";
import { createArena } from "../../engine/arena/simulate";
import type { Arena } from "../../engine/arena/types";
import { PageHeader, Panel } from "../components/common";
import { readSimulatorSquads, SimulatorSquadInput, simulatorFileInputClass } from "../components/SimulatorFileInput";
import { readJsonFile } from "../readJsonFile";
import type { LoadedSquads } from "../components/SimulatorFileInput";

type UploadState = { kind: "choosing" | "reading" } | { kind: "failed"; error: string };

export function ArenaUpload({ retainedSquads, onClearSquads, onLoad }: {
  retainedSquads?: LoadedSquads;
  onClearSquads: () => void;
  onLoad: (arena: Arena, squads: LoadedSquads) => void;
}) {
  const squads = useRef<HTMLInputElement>(null);
  const competition = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<UploadState>({ kind: "choosing" });
  const read = useRef<AbortController | null>(null);
  useEffect(() => () => read.current?.abort(), []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (read.current) return;
    const squadFile = squads.current?.files?.[0];
    const competitionFile = competition.current?.files?.[0];
    if ((!retainedSquads && !squadFile) || !competitionFile) return;
    if (!competitionFile.name.toLowerCase().endsWith(".comp.json")) {
      setUpload({ kind: "failed", error: "Choose a competition file ending in .comp.json." });
      return;
    }
    const request = new AbortController();
    read.current = request;
    setUpload({ kind: "reading" });
    try {
      const [loadedSquads, format] = await Promise.all([
        squadFile ? readSimulatorSquads(squadFile) : retainedSquads,
        readJsonFile(competitionFile).then(readArenaCompetition)
      ]);
      if (request.signal.aborted || !loadedSquads) return;
      onLoad(createArena(format, loadedSquads.data), loadedSquads);
    } catch (error) {
      if (!request.signal.aborted) {
        setUpload({ kind: "failed", error: error instanceof Error ? error.message : "Unable to load the Arena files." });
      }
    } finally {
      read.current = null;
    }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Competition Arena" />
      <Panel title="Load a competition">
        <form className="space-y-5 p-4 sm:p-6" onSubmit={submit}>
          {retainedSquads ? <div className="space-y-2">
            <div className="font-semibold">Squad file</div>
            <div className="input flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-all">{retainedSquads.filename}</span>
              <button type="button" className="btn-ghost btn-sm" disabled={upload.kind === "reading"} onClick={() => {
                setUpload({ kind: "choosing" });
                onClearSquads();
              }}>Change Squad File</button>
            </div>
          </div> : <SimulatorSquadInput inputRef={squads} />}
          <label className="block space-y-2">
            <span className="block font-semibold">Competition file</span>
            <span className="block text-sm text-navy-300">Choose a .comp.json file from Export Competition or Export Stage.</span>
            <input ref={competition} className={simulatorFileInputClass} type="file" accept=".comp.json" required />
          </label>
          {upload.kind === "failed" && <p className="text-sm text-red-300" role="alert">{upload.error}</p>}
          <button type="submit" className="btn-yellow" disabled={upload.kind === "reading"}>
            {upload.kind === "reading" ? "Loading…" : "Load competition"}
          </button>
        </form>
      </Panel>
    </div>
  );
}
