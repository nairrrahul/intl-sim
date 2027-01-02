import type { CupEditionLike } from "../../../../engine/international/editionInsights";
import { exportWorldCupQualifiers } from "../../../../engine/save/competitionExport";
import { CompetitionExportActions } from "../../../components/CompetitionExportActions";
import { RigDrawControls } from "../../../components/RigDrawControls";
import { ROW_HIGHLIGHT } from "../../../styles";
import type { RowHighlights } from "../../../styles";
import { useState } from "react";
import { getConfederation, getNationName } from "../../../../engine/nations/nations";
import type { CupSnap, EuroRoundSnap, EuroTieSnap, TeamRef } from "../../../bracketTypes";
import type { WorldCupConfederation, WorldCupEdition, WorldCupPhase } from "../../../../engine/international/competitions/worldcup/types";
import { getStandings, getThirdRoundQualification, rankGroupPlaces } from "../../../../engine/international/competitions/worldcup/utils";
import { afcGroupResults, afcHostCount, afcLastRound } from "../../../../engine/international/competitions/worldcup/asia";
import { rankUefaLeague, selectUefaQualifiers, uefaDirectPlaces } from "../../../../engine/international/competitions/worldcup/europe";
import { useGame } from "../../../../store/gameStore";
import InternationalCupPage from "../InternationalCupPage";
import { CupBracketTree, EuroTieCard, SeededPlayoffPath } from "../../../components/brackets";
import { Empty, NationTag, PageHeader, Panel, SeasonSelect, Tabs } from "../../../components/common";
import { InternationalGroupMatchdays } from "../../../components/InternationalGroupMatchdays";
import { InternationalGroupTable, InternationalNthPlacedTeamsTable } from "../../../components/tables";
import { getPlayoff } from "../../../../engine/international/matchInfo";
import { penaltySnapshot, twoLeggedTieSnapshot } from "../../../competitionSnapshots";
import type { InternationalMatch } from "../../../../engine/international/types";

type PhaseConfig = { id: string; label: string };

const CONFEDERATION_LABELS: Record<WorldCupConfederation, string> = {
  UEFA: "UEFA",
  CONCACAF: "CONCACAF",
  CONMEBOL: "CONMEBOL",
  OFC: "OFC",
  AFC: "AFC",
  CAF: "CAF",
  ICPO: "Intercontinental playoff"
};

const PHASES: Record<WorldCupConfederation, PhaseConfig[]> = {
  UEFA: [{ id: "UEFAWCQM", label: "Main Round" }, { id: "UEFAWCQP", label: "Playoffs" }],
  CONCACAF: [{ id: "CCWCQ1", label: "Round 1" }, { id: "CCWCQ2", label: "Round 2" }, { id: "CCWCQ3", label: "Round 3" }],
  CONMEBOL: [{ id: "SAWCQ", label: "Main Round" }],
  OFC: [{ id: "OFCWCQ1", label: "Round 1" }, { id: "OFCWCQ2", label: "Round 2" }, { id: "OFCWCQ3", label: "Round 3" }],
  AFC: [1, 2, 3, 4, 5].map(round => ({ id: `AFCWCQ${round}`, label: `Round ${round}` })),
  CAF: [
    { id: "CAFWCQ1", label: "Preliminary Round" },
    { id: "CAFWCQ", label: "Main Round" },
    { id: "CAFWCQP", label: "Playoffs" }
  ],
  ICPO: [{ id: "ICPO", label: "Playoff paths" }]
};

function teamRef(code: string, teams: string[]): TeamRef {
  return { id: teams.indexOf(code) + 1, name: code, countrycode: code };
}

function toTie(tie: WorldCupPhase["ties"][number], teams: string[]): EuroTieSnap {
  return twoLeggedTieSnapshot(tie.id, tie.firstLeg, tie.secondLeg,
    teamRef(tie.team1, teams), teamRef(tie.team2, teams), tie.winner);
}

function bracketSnapshot(phase: WorldCupPhase, pathIndex: number, fixtures: InternationalMatch[]): CupSnap {
  const path = phase.paths[pathIndex];
  const roundLabels: Record<number, string[]> = {
    1: ["Final"],
    2: ["Semi-Finals", "Final"],
    3: ["Quarter-Finals", "Semi-Finals", "Final"],
    4: ["Round of 16", "Quarter-Finals", "Semi-Finals", "Final"]
  };
  const labels = roundLabels[path.bracket.rounds.length];
  return {
    rounds: path.bracket.rounds.map((matches, roundIndex) => ({
      round: roundIndex + 1,
      label: labels?.[roundIndex] ?? `Round ${roundIndex + 1}`,
      matchday: roundIndex + 1,
      matches: matches.map((match, matchIndex) => {
        const result = path.results[match.id];
        const fixture = result?.fixture ?? fixtures.find(candidate => {
          const playoff = getPlayoff(candidate, "worldCup");
          return playoff?.path === path.name &&
            playoff.pathRound === roundIndex + 1 &&
            playoff.pathMatch === matchIndex;
        });
        return {
          id: match.id,
          fixture,
          home: match.player1?.team ? teamRef(match.player1.team, path.teams) : null,
          away: match.player2?.team ? teamRef(match.player2.team, path.teams) : null,
          score: result ? {
            h: result.homeGoals,
            a: result.awayGoals,
            ...penaltySnapshot(result.homePenalties, result.awayPenalties)
          } : null,
          winner: match.winner ? teamRef(match.winner, path.teams) : null,
          bye: !match.player1?.team || !match.player2?.team
        };
      })
    })),
    complete: phase.playoffComplete,
    winner: path.bracket.rounds.at(-1)?.[0]?.winner
      ? teamRef(path.bracket.rounds.at(-1)![0].winner!, path.teams)
      : null,
    runnerUp: null
  };
}

function afcRoundDescription(round: string, hosts: number) {
  switch (round) {
    case "AFCWCQ3": return hosts === 3
      ? "Group winners and the two best runners-up qualify for the World Cup. The remaining runner-up and all three third-placed teams advance to Round 4."
      : "The top two in each group qualify for the World Cup. Third and fourth advance to Round 4.";
    case "AFCWCQ4": return [
      "Group winners qualify for the World Cup. Runners-up advance to Round 5.",
      "The top two in each group advance to Round 5. Group winners face each other, as do the runners-up.",
      "Both group winners advance to the intercontinental playoffs.",
      "The lowest-ranked runner-up faces the lowest-ranked third-placed team. The other two third-placed teams meet in the second tie. Both winners advance to the intercontinental playoffs."
    ][hosts];
    case "AFCWCQ5": return hosts === 1
      ? "The group winners play for a World Cup place. The loser joins the winner of the runners-up tie in the intercontinental playoffs."
      : "The winner advances to the intercontinental playoffs.";
  }
}

function PhaseContent(props: {
  phase: WorldCupPhase | undefined;
  edition: WorldCupEdition;
  phaseName: string;
  phaseLabel: string;
  fixtures: InternationalMatch[];
}) {
  const { phase, edition, phaseName } = props;
  const newAfc = phaseName.startsWith("AFCWCQ") && edition.afcFormat === "fiveRounds";
  const hosts = afcHostCount(edition);
  if (props.phaseName === "CAFWCQ1" && !edition.hosts.some(host => getConfederation(host) === "CAF")) {
    return <Panel><Empty>No Preliminary Round</Empty></Panel>;
  }
  if (!phase && (phaseName === "AFCWCQ4" || phaseName === "AFCWCQ5") && Number(phaseName.at(-1)) > afcLastRound(edition)) {
    return <Panel><Empty>Didn't occur for this edition</Empty></Panel>;
  }
  if (!phase) return <Panel><Empty>{props.phaseLabel} has not started yet.</Empty></Panel>;
  if (phase.uefaLeagues) return <UefaLeagueTables phase={phase} edition={edition} />;
  const ranks = newAfc ? phase.seedRanks ?? edition.seedRanks : edition.seedRanks;
  const hasGroups = phase.groups.length > 0;
  const hasKnockout = phase.paths.length > 0 || phase.ties.length > 0;
  const description = newAfc && afcRoundDescription(phaseName, hosts);
  function livePlaces() {
    if (!phase || !hasGroups) return;
    if (phaseName !== "AFCWCQ3" && phaseName !== "CCWCQ3" && phaseName !== "AFCWCQ4") return;
    if (phase.completed) return { direct: phase.qualifiers, next: phase.playoffTeams };
    if (newAfc && phaseName !== "CCWCQ3") return afcGroupResults(edition, phaseName);
    const places = getThirdRoundQualification(edition, phaseName === "CCWCQ3" ? "CONCACAF" : "AFC", phase.groups);
    return { direct: places.direct, next: places.intercontinental };
  }
  const qualification = livePlaces();
  const direct = new Set(qualification?.direct);
  const playoff = new Set(qualification?.next);
  return (
    <div className="space-y-5">
      {description && <Panel><p className="px-4 py-3 text-sm text-navy-200">{description}</p></Panel>}
      {hasGroups && (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {phase.groups.map(group => {
            const rows = getStandings(group, ranks);
            return (
              <Panel key={group.name} title={`Group ${group.name}`}>
                <InternationalGroupTable
                  rows={rows}
                  highlights={qualification ? qualificationHighlights(rows, direct, playoff) : getPhaseHighlights(edition, props.phaseName)}
                />
                <InternationalGroupMatchdays rounds={group.matches} />
              </Panel>
            );
          })}
        </div>
      )}
      {phase.ties.length > 0 && (
        <div className="grid gap-4 xl:grid-cols-2">
          {phase.ties.map((tie, index) => {
            const teams = [
              ...Object.values(edition.regions).flatMap(region => region.teams),
              ...edition.intercontinental.teams
            ];
            const snap = toTie(tie, teams);
            const round: EuroRoundSnap = { key: "WCQ", label: props.phaseLabel, matchdays: [1, 2], ties: [snap] };
            const title = phaseName === "AFCWCQ5" && hosts === 1
              ? index === 0 ? "Group winners" : "Group runners-up"
              : `Tie ${index + 1}`;
            return <Panel key={tie.id} title={title}><div className="flex justify-center p-3"><EuroTieCard tie={snap} round={round} /></div></Panel>;
          })}
        </div>
      )}
      {phase.paths.map((path, index) => {
        const cup = bracketSnapshot(phase, index, props.fixtures);
        return props.phaseName === "UEFAWCQP"
          ? <SeededPlayoffPath key={path.name} title={`Path ${path.name}`} teams={path.teams}
              bottomSeeds={phase.bottomSeeds}
              bottomSeedLabel={edition.regions.UEFA.phases.UEFAWCQM?.uefaLeagues ? "League B" : undefined}
              cup={cup} />
          : <Panel key={path.name} title={path.name}><CupBracketTree cup={cup} showFlag /></Panel>;
      })}
      {props.phaseName === "CAFWCQ" && (
        <InternationalNthPlacedTeamsTable
          place={2}
          advancingCount={4}
          seedRanks={edition.seedRanks}
          rows={rankGroupPlaces(phase.groups, 2, ranks, true)}
        />
      )}
      {newAfc && phaseName === "AFCWCQ3" && hosts === 3 && (
        <InternationalNthPlacedTeamsTable place={2} advancingCount={2} seedRanks={ranks}
          rows={rankGroupPlaces(phase.groups, 2, ranks)} />
      )}
      {!hasGroups && !hasKnockout && (
        <Panel><Empty>{props.phaseLabel} draw has not been made yet.</Empty></Panel>
      )}
    </div>
  );
}

function qualificationHighlights(
  rows: { code: string }[],
  direct: ReadonlySet<string>,
  playoff: ReadonlySet<string>,
  pink: ReadonlySet<string> = new Set()
): RowHighlights {
  const result: RowHighlights = {};
  rows.forEach(({ code }, index) => {
    if (direct.has(code)) result[index + 1] = ROW_HIGHLIGHT.GREEN;
    if (playoff.has(code)) result[index + 1] = ROW_HIGHLIGHT.YELLOW;
    if (pink.has(code)) result[index + 1] = ROW_HIGHLIGHT.PINK;
  });
  return result;
}

function UefaLeagueTables({ phase, edition }: { phase: WorldCupPhase; edition: WorldCupEdition }) {
  const [league, setLeague] = useState<"A" | "B">("A");
  const groups = phase.groups.map(group => ({ ...group, rows: getStandings(group, edition.seedRanks) }));
  const leagueTables = (division: "A" | "B") => {
    const tables = groups.filter(group => phase.uefaLeagues?.[division].groups.includes(group.name));
    return { tables, ranking: rankUefaLeague(tables, edition.seedRanks) };
  };
  const leagueA = leagueTables("A");
  const leagueB = leagueTables("B");
  const { tables, ranking } = league === "A" ? leagueA : leagueB;
  const places = selectUefaQualifiers(
    leagueA.ranking.map(row => row.code), leagueB.ranking.map(row => row.code),
    edition.hosts, uefaDirectPlaces(edition.hosts)
  );
  const hasUefaHost = edition.hosts.some(host => getConfederation(host) === "UEFA");
  const icpoTeam = edition.regions.UEFA.intercontinental[0];
  const icpoTeams = new Set(edition.regions.UEFA.intercontinental);
  const direct = new Set(places.direct);
  const playoff = new Set([
    ...places.playoffA,
    ...places.playoffB,
    ...(hasUefaHost && places.nextBestA ? [places.nextBestA] : [])
  ]);
  const icpoCandidates = places.playoffA.slice(0, 3);
  return (
    <div className="space-y-5">
      <Tabs
        tabs={[{ id: "A", label: "League A" }, { id: "B", label: "League B" }]}
        value={league}
        onChange={setLeague}
      />
      <section key={league} className="space-y-4">
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {tables.map(group => (
            <Panel key={group.name} title={`Group ${group.name}`}>
              <InternationalGroupTable rows={group.rows} highlights={qualificationHighlights(group.rows, direct, playoff, icpoTeams)} />
              <InternationalGroupMatchdays rounds={group.matches} />
            </Panel>
          ))}
        </div>
        {league === "A" && hasUefaHost && (
          <Panel title="Intercontinental playoff draw">
            <div className="space-y-2 px-4 py-3 text-sm text-navy-200">
              <div>
                <span>ICPO candidates: </span>
                {icpoCandidates.map((team, index) => (
                  <span key={team}>
                    {index > 0 && ", "}
                    <NationTag code={team} label="name" />
                  </span>
                ))}
              </div>
              {icpoTeam && <div>Drawn to ICPO: <NationTag code={icpoTeam} label="name" /></div>}
            </div>
          </Panel>
        )}
        <Panel>
          <details className="group">
            <summary className="panel-title list-none cursor-pointer hover:text-white">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="text-[10px] transition-transform group-open:rotate-90">{"\u25b6"}</span>
                League {league} aggregate standings
              </span>
            </summary>
            <InternationalGroupTable rows={ranking} highlights={qualificationHighlights(ranking, direct, playoff, icpoTeams)} />
          </details>
        </Panel>
      </section>
    </div>
  );
}

function getPhaseHighlights(edition: WorldCupEdition, phaseName: string): RowHighlights {
  const region = phaseName === "ICPO"
    ? edition.intercontinental
    : Object.values(edition.regions).find(item => item.phases[phaseName]);
  const phase = region?.phases[phaseName];
  if (!phase) return {};
  const hostCount = edition.hosts.filter(host => getConfederation(host) === region?.confederation).length;
  const green = ROW_HIGHLIGHT.GREEN;
  const yellow = ROW_HIGHLIGHT.YELLOW;
  if (phaseName === "SAWCQ") {
    const direct = Math.max(0, 6 - hostCount);
    return Object.fromEntries([
      ...Array.from({ length: direct }, (_, index) => [index + 1, green]),
      ...Array.from({ length: hostCount ? 2 : 1 }, (_, index) => [direct + index + 1, yellow])
    ]);
  }
  if (phaseName === "CAFWCQ") return { 1: green, 2: yellow };
  if (phaseName === "CCWCQ2" || phaseName === "AFCWCQ2" || phaseName === "OFCWCQ2") return { 1: green, 2: green };
  if (phaseName === "UEFAWCQM") return { 1: green, 2: yellow };
  return {};
}

function History(props: { editions: WorldCupEdition[]; confederation: WorldCupConfederation; onSelect: (year: number) => void }) {
  const rows = [...props.editions].sort((a, b) => b.year - a.year);
  if (!rows.length) return <Panel><Empty>No World Cup qualifying editions are available yet.</Empty></Panel>;
  return (
    <Panel title={`${CONFEDERATION_LABELS[props.confederation]} World Cup qualifying history`}>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Year</th><th>Hosts</th><th>Qualifiers</th><th>Status</th><th></th></tr></thead>
          <tbody>{rows.map(edition => {
            const region = props.confederation === "ICPO" ? edition.intercontinental : edition.regions[props.confederation];
            const phases = Object.values(region.phases);
            return (
              <tr key={edition.id}>
                <td className="font-semibold">{edition.year + 1}</td>
                <td>{edition.hosts.map(getNationName).join(" / ")}</td>
                <td>{region.qualified.length + region.intercontinental.length}</td>
                <td>{phases.some(phase => !phase.completed) ? "In progress" : phases.length ? "Complete" : "Not started"}</td>
                <td className="text-right"><button className="btn-ghost btn-sm" onClick={() => props.onSelect(edition.year)}>View edition</button></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </Panel>
  );
}

export default function WorldCupQualifiersPage(props: { confederation: WorldCupConfederation }) {
  const game = useGame();
  const editions = game.world.international.worldCup.editions;
  const latest = [...editions].sort((a, b) => b.year - a.year)[0] ?? null;
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [tab, setTab] = useState(PHASES[props.confederation][0]?.id ?? "history");
  const selected = editions.find(edition => edition.year === (selectedYear ?? latest?.year)) ?? latest;
  const phases = PHASES[props.confederation];
  const region = selected
    ? props.confederation === "ICPO" ? selected.intercontinental : selected.regions[props.confederation]
    : null;
  const tabs = [...phases.map(phase => ({ id: phase.id, label: phase.label })), { id: "history", label: "History" }];
  const activeTab = tabs.some(item => item.id === tab) ? tab : tabs[0]?.id ?? "history";
  const fixtures = selected
    ? game.world.international.windows.flatMap(window => window.rounds.flatMap(round => round.matches))
      .filter(match => {
        const playoff = getPlayoff(match, "worldCup");
        return playoff?.playoffId === selected.id && playoff.stage === activeTab;
      })
    : [];

  return (
    <div>
      <PageHeader
        title={`${CONFEDERATION_LABELS[props.confederation]} World Cup Qualifiers`}
        subtitle={selected ? `${selected.year + 1} · Hosts: ${selected.hosts.map(getNationName).join(" / ")}` : "Qualification for the FIFA World Cup"}
        right={<CompetitionExportActions competition={selected ? exportWorldCupQualifiers(selected, props.confederation, phases, game.world.international) : null} stageId={activeTab}>
          {selected && editions.length > 1
            ? <SeasonSelect years={editions.map(edition => ({ year: edition.year, label: String(edition.year + 1) }))} value={selected.year} onChange={setSelectedYear} />
            : undefined}
        </CompetitionExportActions>}
      />
      <RigDrawControls stage={activeTab} />
      <Tabs tabs={tabs} value={activeTab} onChange={setTab} />
      {activeTab === "history"
        ? <History editions={editions} confederation={props.confederation} onSelect={year => { setSelectedYear(year); setTab(tabs[0]?.id ?? "history"); }} />
        : selected && region
          ? <PhaseContent
              phase={region.phases[activeTab]}
              edition={selected}
              phaseName={activeTab}
              phaseLabel={phases.find(phase => phase.id === activeTab)?.label ?? activeTab}
              fixtures={fixtures}
            />
          : <Panel><Empty>World Cup qualifying has not started yet.</Empty></Panel>}
    </div>
  );
}

export function WorldCupPage() {
  const worldCupEditions = useGame().world.international.worldCup.editions;
  // The page shows a derived copy of each tournament; predictions and stats use the engine's own object.
  const tournamentsById = new Map(worldCupEditions.flatMap(edition => (edition.tournament ? [[edition.tournament.id, edition.tournament] as const] : [])));
  const editions = worldCupEditions.flatMap(edition => {
    const tournament = edition.tournament;
    if (!tournament) return [];
    return [{
      id: tournament.id,
      year: tournament.year,
      windowId: "WC",
      hosts: tournament.hosts,
      teams: tournament.teams,
      pots: tournament.pots,
      seedRanks: tournament.seedRanks,
      groups: tournament.groups,
      knockout: tournament.knockout?.map(round => ({
        label: round.label,
        matches: round.matches
      })) ?? null,
      completed: tournament.completed,
      winner: tournament.winner,
      runnerUp: tournament.runnerUp,
      semifinalists: tournament.semifinalists,
      playoffTeams: tournament.playoffTeams
    }];
  });
  return (
    <InternationalCupPage
      title="World Cup"
      subtitle="The FIFA World Cup"
      competition="worldCup"
      resolveEngineEdition={edition => tournamentsById.get(edition.id) as unknown as CupEditionLike}
      editions={editions}
      groupHighlights={{ 1: ROW_HIGHLIGHT.GREEN, 2: ROW_HIGHLIGHT.GREEN, 3: ROW_HIGHLIGHT.YELLOW }}
      nthPlaceAdvancement={{ place: 3, advancingCount: 8, tieBreakers: ["goalDifference", "goalsFor"] }}
      groupQualifiedByConfederation
    />
  );
}
