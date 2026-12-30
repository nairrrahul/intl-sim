import { internationalTieSnapshot } from "../../competitionSnapshots";
import { exportTwoRoundQualifiers, currentExportSeedRanks } from "../../../engine/save/competitionExport";
import { CompetitionExportActions } from "../../components/CompetitionExportActions";
import { RigDrawControls } from "../../components/RigDrawControls";
import { ROW_HIGHLIGHT } from "../../styles";
import { useState } from "react";
import { getNationName } from "../../../engine/nations/nations";
import { seasonDisplay } from "../../../engine/config";
import { getAfconQualifierStandings } from "../../../engine/international/competitions/afcon";
import { displacedRunnersUp } from "../../../engine/international/competitions/regionalCupQualifying";
import { afconQualifyingHighlights } from "../../afconQualifyingHighlights";
import type { AfconQualifyingEdition } from "../../../engine/international/competitions/afcon";
import { useGame } from "../../../store/gameStore";
import { EuroTieCard } from "../../components/brackets";
import { Empty, NationLink, PageHeader, Panel, SeasonSelect, Tabs } from "../../components/common";
import { InternationalGroupMatchdays } from "../../components/InternationalGroupMatchdays";
import { InternationalGroupTable, InternationalNthPlacedTeamsTable } from "../../components/tables";
import type { EuroRoundSnap } from "../../bracketTypes";

type Tab = "preliminary" | "main" | "history";

function Preliminary(props: { edition: AfconQualifyingEdition }) {
  const { edition } = props;
  if (edition.preliminaryTies.length === 0) {
    return <Panel title="Preliminary round"><Empty>No preliminary ties are required for this edition.</Empty></Panel>;
  }
  const round: EuroRoundSnap = {
    key: "CAFQP",
    label: `AFCON ${edition.suffix} preliminary round`,
    matchdays: [1, 2],
    ties: edition.preliminaryTies.map(internationalTieSnapshot)
  };
  const destinations = new Map(Object.entries(edition.groupCandidates ?? {}).flatMap(([group, codes]) =>
    codes.map(code => [code, group] as const)));
  return (
    <Panel title={`Preliminary round · ${edition.preliminaryComplete ? "Complete" : "Scheduled"}`}>
      <div className="flex flex-col items-center gap-3 p-3">
        {round.ties.map((tie, index) => (
          <div key={tie.id} className="flex flex-col items-center gap-1">
            <span className="text-xs font-bold uppercase tracking-wider text-navy-300">
              Tie {index + 1}
            </span>
            <EuroTieCard tie={tie} round={round} />
          </div>
        ))}
      </div>
      <div className="border-t border-navy-700 p-3 text-sm text-navy-200">
        {edition.preliminaryComplete
          ? <>Qualified winners: {edition.preliminaryTies.map(tie => tie.winner && <span key={tie.id} className="mr-3"><NationLink code={tie.winner} /></span>)}</>
          : edition.groupCandidates ? "Each winner joins the group shown above its tie." : "The winners join the remaining teams in the main qualifying round."}
      </div>
    </Panel>
  );
}

function MainRound(props: { edition: AfconQualifyingEdition }) {
  const { edition } = props;
  if (!edition.mainGroups) {
    if (edition.groupCandidates) {
      return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(edition.groupCandidates).map(([name, codes]) => {
            const tie = edition.preliminaryTies.find(item => codes.includes(item.team1));
            return (
              <Panel key={name} title={`Group ${name}`}>
                <ul className="space-y-2 p-4 text-sm">
                  {codes.filter(code => edition.mainByes.includes(code)).map(code => (
                    <li key={code}><NationLink code={code} /></li>
                  ))}
                  {tie && <li className="text-navy-200">Winner of {getNationName(tie.team1)} v {getNationName(tie.team2)}</li>}
                </ul>
              </Panel>
            );
          })}
        </div>
      );
    }
    return <Panel title="Main qualifying round"><Empty>The main round draw will be made after the preliminary round.</Empty></Panel>;
  }
  const standings = edition.mainGroups.map(group => getAfconQualifierStandings(edition, group));
  const displaced = edition.hostsInGroups ? displacedRunnersUp(standings, edition.hosts, edition.seedRanks) : [];
  return (
    <div className="space-y-5">
      <Panel title={`Main qualifying round · Matchdays ${edition.mainRoundsPlayed}/6`}>
        <p className="px-4 py-3 text-sm text-navy-200">
          {edition.hostsInGroups
            ? "Each group has two qualifying places. Hosts qualify automatically and take a place in their group."
            : <>The 12 group winners and the best {12 - edition.hosts.length} runners-up qualify alongside {edition.hosts.length} host{edition.hosts.length === 1 ? "" : "s"}.</>}
          {displaced.length > 0 && " Extra hosts in the same group take places from the lowest-ranked runners-up in groups without hosts."}
        </p>
      </Panel>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {edition.mainGroups.map((group, index) => {
          const rows = standings[index];
          const highlights = edition.hostsInGroups
            ? afconQualifyingHighlights(rows, edition.hosts)
            : { 1: ROW_HIGHLIGHT.GREEN, 2: ROW_HIGHLIGHT.YELLOW };
          if (displaced.includes(rows[1].code)) delete highlights[2];
          return (
            <Panel key={group.name} title={`Group ${group.name}`}>
              <InternationalGroupTable rows={rows} highlights={highlights} />
              <InternationalGroupMatchdays rounds={group.matches} />
            </Panel>
          );
        })}
      </div>
      {!edition.hostsInGroups && <InternationalNthPlacedTeamsTable
        place={2}
        advancingCount={12 - edition.hosts.length}
        seedRanks={edition.seedRanks}
        rows={edition.mainGroups.flatMap(group =>
          getAfconQualifierStandings(edition, group)
            .filter(row => row.position === 2)
            .map(row => ({ ...row, group: group.name }))
        )}
      />}
    </div>
  );
}

function EditionHistory(props: { editions: AfconQualifyingEdition[]; onSelect: (year: number) => void }) {
  if (props.editions.length === 0) return <Panel><Empty>No AFCON qualifying editions are available yet.</Empty></Panel>;
  return (
    <Panel title="AFCON qualifying history">
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Season</th><th>Hosts</th><th>Preliminary</th><th>Main round</th><th></th></tr></thead>
          <tbody>
            {[...props.editions].sort((a, b) => b.year - a.year).map(edition => (
              <tr key={edition.id}>
                <td className="font-semibold">{seasonDisplay(edition.year)}</td>
                <td>{edition.hosts.map(getNationName).join(" / ")}</td>
                <td>{edition.preliminaryComplete ? "Complete" : "In progress"}</td>
                <td>{edition.completed ? `${edition.mainQualifiers.length + (edition.hostsInGroups ? edition.hosts.length : 0)} teams qualified` : `${edition.mainRoundsPlayed}/6 matchdays`}</td>
                <td className="text-right"><button className="btn-ghost btn-sm" onClick={() => props.onSelect(edition.year)}>View edition</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export default function AfconQualifiersPage() {
  const { international } = useGame().world;
  const editions = international.afcon.qualifyingEditions;
  const latest = [...editions].sort((a, b) => b.year - a.year)[0] ?? null;
  const [tab, setTab] = useState<Tab>("preliminary");
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const selected = editions.find(edition => edition.year === (selectedYear ?? latest?.year)) ?? latest;
  const years = [...editions].map(edition => ({
    year: edition.year,
    label: `${edition.year+1}`
  }));
  const uniqueYears = [...new Map(years.map(item => [item.year, item])).values()];

  return (
    <div>
      <PageHeader
        title="AFCON Qualifiers"
        subtitle={selected
          ? `${selected.year+1} · Hosts: ${selected.hosts.map(getNationName).join(" / ")}`
          : "Two-round qualification for the Africa Cup of Nations"}
        right={<CompetitionExportActions competition={selected ? exportTwoRoundQualifiers("AFCONQ", selected, currentExportSeedRanks(international)) : null} stageId={tab}>
          {selected && uniqueYears.length > 1
            ? <SeasonSelect years={uniqueYears} value={selected.year} onChange={setSelectedYear} />
            : undefined}
        </CompetitionExportActions>}
      />
      <RigDrawControls stage="afconQualifying" />
      <Tabs
        tabs={[
          { id: "preliminary", label: "Preliminary round" },
          { id: "main", label: "Main round" },
          { id: "history", label: "History" }
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "preliminary" && (selected
        ? <Preliminary edition={selected} />
        : <Panel><Empty>AFCON qualifying has not started yet.</Empty></Panel>
      )}
      {tab === "main" && (selected
        ? <MainRound edition={selected} />
        : <Panel><Empty>AFCON qualifying has not started yet.</Empty></Panel>
      )}
      {tab === "history" && <EditionHistory editions={editions} onSelect={year => { setSelectedYear(year); setTab("main"); }} />}
    </div>
  );
}
