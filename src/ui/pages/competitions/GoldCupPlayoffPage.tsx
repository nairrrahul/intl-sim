import { internationalTieSnapshot } from "../../competitionSnapshots";
import { exportGoldCupPlayoff } from "../../../engine/save/competitionExport";
import { CompetitionExportActions } from "../../components/CompetitionExportActions";
import { useState } from "react";
import { useGame } from "../../../store/gameStore";
import { findLatestGoldCupPlayoff } from "../../../engine/international/competitions/goldCup";
import type { GoldCupPlayoffEdition } from "../../../engine/international/competitions/goldCup";
import { seasonDisplay } from "../../../engine/config";
import { Empty, NationLink, PageHeader, Panel, SeasonSelect, Tabs } from "../../components/common";
import { EuroTieCard } from "../../components/brackets";
import type { EuroRoundSnap } from "../../bracketTypes";

type Tab = "current" | "history";

function EditionView(props: { edition: GoldCupPlayoffEdition }) {
  const { edition } = props;
  const round: EuroRoundSnap = {
    key: "GCPO",
    label: "Gold Cup Playoff",
    matchdays: [1, 2],
    ties: edition.ties.map(internationalTieSnapshot)
  };
  return (
    <div className="space-y-5">
      <Panel title={`Playoff ties · ${edition.completed ? "Complete" : "Scheduled"}`}>
        <div className="flex flex-col items-center gap-3 p-3">
          {round.ties.map((tie, index) => (
            <div key={tie.id} className="flex flex-col items-center gap-1">
              <span className="text-xs font-bold uppercase tracking-wider text-navy-300">Tie {index + 1}</span>
              <EuroTieCard tie={tie} round={round} />
            </div>
          ))}
        </div>
      </Panel>
      <Panel title={`Qualified from the playoff · ${edition.qualifiers.length}/7`}>
        {edition.qualifiers.length === 0
          ? <Empty>The seven qualifiers will be confirmed after the second legs.</Empty>
          : <div className="flex flex-wrap gap-x-4 gap-y-2 p-3">{edition.qualifiers.map(code => <NationLink key={code} code={code} />)}</div>}
      </Panel>
    </div>
  );
}

export default function GoldCupPlayoffPage() {
  const editions = useGame().world.international.goldCup.playoffEditions;
  const latest = findLatestGoldCupPlayoff({ playoffEditions: editions, editions: [] });
  const [tab, setTab] = useState<Tab>("current");
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const year = selectedYear ?? latest?.year ?? 2026;
  const selected = editions.find(edition => edition.year === year) ?? latest;
  const years = [...new Set(editions.map(edition => edition.year))].sort((a, b) => a - b);
  if (!years.includes(year)) years.push(year);

  return (
    <div>
      <PageHeader
        title="Gold Cup Playoff"
        subtitle={selected
          ? `${seasonDisplay(selected.year)} · ${selected.completed ? `${selected.qualifiers.length} teams qualified` : "Home-and-away qualification ties"}`
          : "Home-and-away qualification ties for the Gold Cup"}
        right={<CompetitionExportActions competition={selected ? exportGoldCupPlayoff(selected) : null} stageId={"current"}>
          {years.length > 1 ? <SeasonSelect years={years.map(value => ({ year: value, label: String(value) }))} value={year} onChange={setSelectedYear} /> : undefined}
        </CompetitionExportActions>}
      />
      <Tabs
        tabs={[
          { id: "current", label: "Current edition" },
          { id: "history", label: "History" }
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "current" && (selected
        ? <EditionView edition={selected} />
        : <Panel><Empty>The Gold Cup playoff has not started yet.</Empty></Panel>
      )}
      {tab === "history" && (
        selected
          ? <EditionView edition={selected} />
          : <Panel><Empty>No Gold Cup playoff editions are available yet.</Empty></Panel>
      )}
    </div>
  );
}
