import { useState } from "react";
import { playArenaCompetition, playArenaMatchday, retryArenaStage } from "../../engine/arena/simulate";
import type { Arena } from "../../engine/arena/types";
import { Empty, Modal, NationLink, PageHeader, Panel, Tabs } from "../components/common";
import { ArenaStageView } from "./ArenaStageView";

const names: Record<string, string> = {
  WC: "World Cup", WCQICPO: "World Cup Intercontinental Playoff", EURO: "UEFA EURO", EUROQ: "EURO Qualifiers",
  AFCON: "Africa Cup of Nations", AFCONQ: "AFCON Qualifiers", AFCCUP: "Asian Cup", AFCCUPQ: "Asian Cup Qualifiers",
  OFCCUP: "OFC Nations Cup", OFCCUPQ: "OFC Cup Qualifiers", COPA: "Copa América", GC: "Gold Cup",
  GCPO: "Gold Cup Playoff", CONFED: "Confederations Cup", OLY: "Olympics", U20WC: "U20 World Cup", U20WCQ: "U20 World Cup Qualifiers"
};

function competitionName(code: string) {
  return names[code] ?? (code.startsWith("WCQ") ? `${code.slice(3)} World Cup Qualifiers` :
    code.startsWith("NL") ? `${code.slice(2)} Nations League` : code);
}

type ResetMode = "all" | "competition";

export function ArenaCompetition({ arena, onChange, onReset }: {
  arena: Arena; onChange: () => void; onReset: (mode: ResetMode) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState<ResetMode | null>(null);
  const [error, setError] = useState("");
  const { progress } = arena;
  const active = progress.kind === "active" ? arena.stages[progress.index] : undefined;
  const failed = progress.kind === "preparation-failed" ? arena.stages[progress.index] : undefined;
  const stage = arena.stages.find(item => item.definition.id === selected) ?? active ??
    arena.stages.findLast(item => item.status === "completed") ?? arena.stages[0];
  const activeDay = active?.days[active.day];
  const isGroup = stage.groups.length > 0;
  const summary = [
    { label: "Qualified or advancing", codes: stage.qualified },
    { label: "Playoff places", codes: stage.playoffs },
    { label: "Promoted", codes: stage.promoted },
    { label: "Relegated", codes: stage.relegated },
    { label: stage.paths ? "Path winners" : "Winner", codes: isGroup || stage.qualified.length || stage.playoffs.length ? [] : stage.winners }
  ].filter(item => item.codes.length);

  function play(all: boolean) {
    setError("");
    try {
      if (all) playArenaCompetition(arena);
      else playArenaMatchday(arena);
      setSelected(null);
      onChange();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to play this round.");
      onChange();
    }
  }

  return (
    <>
      <PageHeader title={`${arena.competition.tournamentYear} ${competitionName(arena.competition.code)}`}
        subtitle={arena.competition.scope === "stage" ? stage.definition.label : "Competition Arena"}
        right={<div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => setResetMode("all")}>Load Different Files</button>
          <button className="btn-ghost" onClick={() => setResetMode("competition")}>New Competition with Same Squads</button>
        </div>} />
      <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
        <div aria-live="polite">
          <div className="font-semibold">{active?.definition.label ??
            (failed ? `Unable to prepare ${failed.definition.label}` : "Simulation complete")}</div>
          {active && activeDay && <div className="mt-1 text-sm text-navy-300">Matchday {active.day + 1}</div>}
        </div>
        {activeDay && <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => play(false)}>Simulate next matchday</button>
          <button className="btn-yellow" onClick={() => play(true)}>
            {arena.competition.scope === "stage" ? "Simulate stage" : "Simulate competition"}
          </button>
        </div>}
        {failed && <button className="btn-ghost" onClick={() => {
          retryArenaStage(arena);
          setSelected(null);
          onChange();
        }}>Retry stage preparation</button>}
      </div>
      {progress.kind === "preparation-failed" && <p className="mb-4 text-sm text-red-300" role="alert">{progress.error}</p>}
      {error && <p className="mb-4 text-sm text-red-300" role="alert">{error}</p>}
      {arena.stages.length > 1 && <Tabs tabs={arena.stages.map(item => ({ id: item.definition.id, label: item.definition.label }))}
        value={stage.definition.id} onChange={setSelected} />}
      {stage.status === "waiting" && <Panel><Empty>{stage === failed ? "Stage preparation failed." :
        "This stage starts after the preceding stages are played."}</Empty></Panel>}
      <div className="space-y-4">
        {stage.status === "completed" && summary.length > 0 && <Panel title="Stage results">
          <div className="grid gap-4 p-4 md:grid-cols-2">
            {summary.map(item => <div key={item.label}>
              <h2 className="mb-2 text-sm font-semibold text-navy-200">{item.label}</h2>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                {item.codes.map(code => <NationLink key={code} code={code} />)}
              </div>
            </div>)}
          </div>
        </Panel>}
        {stage.days.length > 0 && <ArenaStageView stage={stage} />}
      </div>
      {resetMode && <Modal title={resetMode === "all" ? "Load Different Files?" : "New Competition with Same Squads?"}
        onClose={() => setResetMode(null)}>
        <p className="text-sm text-navy-200">This clears the current Arena competition and its results.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setResetMode(null)}>Cancel</button>
          <button className="btn-yellow" onClick={() => onReset(resetMode)}>
            {resetMode === "all" ? "Choose Files" : "Choose Competition File"}
          </button>
        </div>
      </Modal>}
    </>
  );
}
