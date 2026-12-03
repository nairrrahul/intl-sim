import { useState } from "react";
import type { ReactNode } from "react";
import { competitionExportFilename, competitionExportPayload } from "../../engine/save/competitionExport";
import type { CompetitionExport, CompetitionExportStage } from "../../engine/save/competitionExport";
import { useGame } from "../../store/gameStore";
import { downloadFile } from "../download";

export function CompetitionExportActions({ competition, stageId, selectStage, children }: {
  competition: CompetitionExport | null;
  stageId?: string;
  selectStage?: boolean;
  children?: ReactNode;
}) {
  const { world } = useGame();
  const [selectedStage, setSelectedStage] = useState("");
  if (!competition?.stages[0]?.drawn) return <>{children}</>;
  const drawnStages = competition.stages.filter(stage => stage.drawn);
  const stage = selectStage
    ? drawnStages.find(item => item.id === selectedStage) ?? drawnStages[0]
    : drawnStages.find(item => item.id === stageId);
  const download = (selected?: CompetitionExportStage) => {
    const json = JSON.stringify(competitionExportPayload(competition, world.international, selected), null, 2);
    downloadFile(new Blob([json], { type: "application/json" }), competitionExportFilename(competition, selected));
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {children}
      <button type="button" className="btn-ghost btn-sm" onClick={() => download()}>Export Competition</button>
      {selectStage && stage && (
        <select aria-label="Stage to export" className="input text-xs" value={stage.id} onChange={event => setSelectedStage(event.target.value)}>
          {drawnStages.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      )}
      {stage && <button type="button" className="btn-ghost btn-sm" onClick={() => download(stage)}>Export Stage</button>}
    </div>
  );
}
