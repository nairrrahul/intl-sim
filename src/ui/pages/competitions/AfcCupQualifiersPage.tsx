import { exportTwoRoundQualifiers, currentExportSeedRanks } from "../../../engine/save/competitionExport";
import { CompetitionExportActions } from "../../components/CompetitionExportActions";
import { ROW_HIGHLIGHT } from "../../styles";
import { useState } from "react";
import { getNationName } from "../../../engine/nations/nations";
import { getAfcCupQualifierStandings } from "../../../engine/international/competitions/afcCup";
import type { AfcCupQualifyingEdition } from "../../../engine/international/competitions/afcCup";
import type { GoldCupPlayoffTie } from "../../../engine/international/competitions/goldCup";
import { useGame } from "../../../store/gameStore";
import { EuroTieCard } from "../../components/brackets";
import { Empty, NationLink, PageHeader, Panel, SeasonSelect, Tabs } from "../../components/common";
import { InternationalGroupMatchdays } from "../../components/InternationalGroupMatchdays";
import { InternationalGroupTable, InternationalNthPlacedTeamsTable } from "../../components/tables";
import type { EuroRoundSnap, EuroTieSnap, TeamRef } from "../../bracketTypes";

type Tab = "preliminary" | "main" | "history";

function toTeamRef(code: string, id: number): TeamRef {
  return { id, name: code, countrycode: code };
}

function toTie(tie: GoldCupPlayoffTie): EuroTieSnap {
  const home = toTeamRef(tie.team1, 1);
  const away = toTeamRef(tie.team2, 2);
  const firstPlayed = tie.firstLeg.goalInfo !== null;
  const secondPlayed = tie.secondLeg.goalInfo !== null;
  return {
    id: tie.id,
    fixtures: [tie.firstLeg, tie.secondLeg],
    home,
    away,
    bye: false,
    legs: [
      ...(firstPlayed ? [{ matchday: 1, score: { h: tie.firstLeg.goalInfo!.homeGoals, a: tie.firstLeg.goalInfo!.awayGoals } }] : []),
      ...(secondPlayed ? [{ matchday: 2, score: { h: tie.secondLeg.goalInfo!.awayGoals, a: tie.secondLeg.goalInfo!.homeGoals } }] : [])
    ],
    aggregate: firstPlayed && secondPlayed
      ? {
          h: tie.firstLeg.goalInfo!.homeGoals + tie.secondLeg.goalInfo!.awayGoals,
          a: tie.firstLeg.goalInfo!.awayGoals + tie.secondLeg.goalInfo!.homeGoals
        }
      : null,
    tiebreak: tie.penalties
      ? {
          h: 0,
          a: 0,
          ph: tie.penalties.home.filter(kick => kick === "O").length,
          pa: tie.penalties.away.filter(kick => kick === "O").length
        }
      : null,
    winner: tie.winner ? tie.winner === tie.team1 ? home : away : null
  };
}

function Preliminary(props: { edition: AfcCupQualifyingEdition }) {
  const { edition } = props;
  if (edition.preliminaryTies.length === 0) {
    return <Panel title="Preliminary round"><Empty>No preliminary ties are required for this edition.</Empty></Panel>;
  }
  const round: EuroRoundSnap = {
    key: "AFCQP",
    label: `${edition.year + 1} Asian Cup preliminary round`,
    matchdays: [1, 2],
    ties: edition.preliminaryTies.map(toTie)
  };
  return (
    <Panel title={`Preliminary round · ${edition.preliminaryComplete ? "Complete" : "Scheduled"}`}>
      <div className="flex flex-col items-center gap-3 p-3">
        {edition.preliminaryTies.map((tie, index) => (
          <div key={tie.id} className="flex flex-col items-center gap-1">
            <span className="text-xs font-bold uppercase tracking-wider text-navy-300">Tie {index + 1}</span>
            <EuroTieCard tie={toTie(tie)} round={round} />
          </div>
        ))}
      </div>
      <div className="border-t border-navy-700 p-3 text-sm text-navy-200">
        {edition.preliminaryComplete
          ? <>Qualified winners: {edition.preliminaryTies.map(tie => tie.winner && <span key={tie.id} className="mr-3"><NationLink code={tie.winner} /></span>)}</>
          : "The winners join the remaining teams in the main qualifying round."}
      </div>
    </Panel>
  );
}

function MainRound(props: { edition: AfcCupQualifyingEdition }) {
  const { edition } = props;
  if (!edition.mainGroups) {
    return <Panel title="Main qualifying round"><Empty>The main round draw will be made after the preliminary round.</Empty></Panel>;
  }
  return (
    <div className="space-y-5">
      <Panel title={`Main qualifying round · Matchdays ${edition.mainRoundsPlayed}/6`}>
        <p className="px-4 py-3 text-sm text-navy-200">
          The top two teams in each group and the best {4 - edition.hosts.length} third-place team{4 - edition.hosts.length === 1 ? "" : "s"} qualify alongside {edition.hosts.length} host{edition.hosts.length === 1 ? "" : "s"}.
        </p>
      </Panel>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {edition.mainGroups.map(group => {
          const rows = getAfcCupQualifierStandings(edition, group);
          return (
            <Panel key={group.name} title={`Group ${group.name}`}>
              <InternationalGroupTable rows={rows} highlights={{ 1: ROW_HIGHLIGHT.GREEN, 2: ROW_HIGHLIGHT.GREEN, 3: ROW_HIGHLIGHT.YELLOW }} />
              <InternationalGroupMatchdays rounds={group.matches} />
            </Panel>
          );
        })}
      </div>
      {4 - edition.hosts.length > 0 && (
        <InternationalNthPlacedTeamsTable
          place={3}
          advancingCount={4 - edition.hosts.length}
          seedRanks={edition.seedRanks}
          rows={edition.mainGroups.flatMap(group =>
            getAfcCupQualifierStandings(edition, group)
              .filter(row => row.position === 3)
              .map(row => ({ ...row, group: group.name }))
          )}
        />
      )}
    </div>
  );
}

function EditionHistory(props: { editions: AfcCupQualifyingEdition[]; onSelect: (year: number) => void }) {
  if (props.editions.length === 0) return <Panel><Empty>No Asian Cup qualifying editions are available yet.</Empty></Panel>;
  return (
    <Panel title="Asian Cup qualifying history">
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Season</th><th>Hosts</th><th>Preliminary</th><th>Main round</th><th></th></tr></thead>
          <tbody>
            {[...props.editions].sort((a, b) => b.year - a.year).map(edition => (
              <tr key={edition.id}>
                <td className="font-semibold">{edition.year + 1}</td>
                <td>{edition.hosts.map(getNationName).join(" / ")}</td>
                <td>{edition.preliminaryComplete ? "Complete" : "In progress"}</td>
                <td>{edition.completed ? `${edition.mainQualifiers.length} teams qualified` : `${edition.mainRoundsPlayed}/6 matchdays`}</td>
                <td className="text-right"><button className="btn-ghost btn-sm" onClick={() => props.onSelect(edition.year)}>View edition</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export default function AfcCupQualifiersPage() {
  const { international } = useGame().world;
  const editions = international.afcCup.qualifyingEditions;
  const latest = [...editions].sort((a, b) => b.year - a.year)[0] ?? null;
  const [tab, setTab] = useState<Tab>("preliminary");
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const selected = editions.find(edition => edition.year === (selectedYear ?? latest?.year)) ?? latest;
  const years = [...new Set(editions.map(edition => edition.year))].sort((a, b) => a - b);

  return (
    <div>
      <PageHeader
        title="Asian Cup Qualifiers"
        subtitle={selected
          ? `${selected.year + 1} · Hosts: ${selected.hosts.map(getNationName).join(" / ")}`
          : "Preliminary and group qualification for the Asian Cup"}
        right={<CompetitionExportActions competition={selected ? exportTwoRoundQualifiers("AFCCUPQ", selected, currentExportSeedRanks(international)) : null} stageId={tab}>
          {selected && years.length > 1
            ? <SeasonSelect years={years.map(year => ({ year, label: String(year + 1) }))} value={selected.year} onChange={setSelectedYear} />
            : undefined}
        </CompetitionExportActions>}
      />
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
        : <Panel><Empty>Asian Cup qualifying has not started yet.</Empty></Panel>
      )}
      {tab === "main" && (selected
        ? <MainRound edition={selected} />
        : <Panel><Empty>Asian Cup qualifying has not started yet.</Empty></Panel>
      )}
      {tab === "history" && <EditionHistory editions={editions} onSelect={year => { setSelectedYear(year); setTab("main"); }} />}
    </div>
  );
}
