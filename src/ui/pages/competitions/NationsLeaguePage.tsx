import { useState } from "react";
import type { ReactNode } from "react";
import { Navigate, useParams } from "react-router-dom";
import {
  getNationsLeagueDivisionHistory, getNationsLeagueEditionMovement, getNationsLeagueStandings,
  isNationsLeagueConfederation, precedesUefaSwissFormat
} from "../../../engine/international/competitions/nationsLeague";
import type { NationsLeagueEdition, NationsLeagueGroup } from "../../../engine/international/competitions/nationsLeague";
import { getSwissNationsLeagueMovement } from "../../../engine/international/competitions/nationsLeagueSwiss";
import { seasonDisplay } from "../../../engine/config";
import { computeRankings } from "../../../engine/international/rankings";
import { useGame } from "../../../store/gameStore";
import { Empty, NationLink, PageHeader, Panel, SeasonSelect, Tabs } from "../../components/common";
import { exportNationsLeague } from "../../../engine/save/competitionExport";
import { CompetitionExportActions } from "../../components/CompetitionExportActions";
import { RigDrawControls } from "../../components/RigDrawControls";
import { InternationalGroupMatchdays } from "../../components/InternationalGroupMatchdays";
import { InternationalGroupTable, InternationalNthPlacedTeamsTable } from "../../components/tables";
import { ROW_HIGHLIGHT } from "../../styles";
import type { RowHighlights } from "../../styles";
import type { InternationalMatch } from "../../../engine/international/types";
import { NationsLeaguePlayoffs } from "./NationsLeaguePlayoffs";
import { getNationsLeagueHighlights } from "./nationsLeagueHighlights";

type Tab = "current" | "playoffs" | "history" | "divisionHistory";

/**
 * Position highlights for a Nations League group: green for promotion, red for relegation.
 * Rules differ by confederation and League (A is the top division).
 */
function getGroupHighlights(edition: NationsLeagueEdition, division: string, groupSize: number): RowHighlights {
  if (edition.format === "swiss") {
    const { promotion, relegation } = getSwissNationsLeagueMovement(division);
    const highlights: RowHighlights = {};
    if (division !== "A") highlights[2] = ROW_HIGHLIGHT.YELLOW;
    if (division !== "C") highlights[groupSize - 1] = ROW_HIGHLIGHT.YELLOW;
    for (let place = 1; place <= promotion; place++) highlights[place] = ROW_HIGHLIGHT.GREEN;
    for (let place = groupSize - relegation + 1; place <= groupSize; place++) highlights[place] = ROW_HIGHLIGHT.RED;
    return highlights;
  }
  const { confederation } = edition;
  const first = { 1: ROW_HIGHLIGHT.GREEN };
  const lastRed = { [groupSize]: ROW_HIGHLIGHT.RED };
  if (confederation === "CONCACAF") {
    if (division === "A") return lastRed;
    if (division === "B") return { ...first, ...lastRed };
    if (division === "C") return first;
  }
  if (confederation === "UEFA") {
    if (division === "A") return lastRed;
    if (division === "B" || division === "C") return { ...first, ...lastRed };
    if (division === "D") return { 1: ROW_HIGHLIGHT.GREEN, 2: ROW_HIGHLIGHT.GREEN };
  }
  return {};
}

/** A group's fixtures as rounds (index 0 = matchday 1). */
function getGroupRounds(edition: NationsLeagueEdition, division: string, group: NationsLeagueGroup): InternationalMatch[][] {
  const rounds: InternationalMatch[][] = [];
  for (const match of edition.matches) {
    if (match.nationsLeagueInfo?.leagueDivision !== division || match.nationsLeagueInfo?.leagueGroup !== group.name) continue;
    const index = (match.nationsLeagueInfo?.leagueRound ?? 1) - 1;
    (rounds[index] ??= []).push(match);
  }
  return Array.from(rounds, round => round ?? []);
}

function GroupTable(props: {
  edition: NationsLeagueEdition;
  division: string;
  group: NationsLeagueGroup;
  teamColors: ReturnType<typeof getNationsLeagueHighlights>;
}) {
  const { edition, division, group, teamColors } = props;
  const rows = getNationsLeagueStandings(edition, division, group);
  const highlights: RowHighlights = teamColors ? {} : getGroupHighlights(edition, division, rows.length);
  if (teamColors) {
    for (const row of rows) {
      const color = teamColors.get(row.code);
      if (color) highlights[row.position] = color;
    }
  }
  return (
    <Panel title={`Group ${group.name}`}>
      <InternationalGroupTable rows={rows} highlights={highlights} />
      <InternationalGroupMatchdays rounds={getGroupRounds(edition, division, group)} />
    </Panel>
  );
}

function EditionTables(props: {
  edition: NationsLeagueEdition;
  goldCupWorldRanks?: Record<string, number>;
}) {
  const teamColors = getNationsLeagueHighlights(props.edition);
  return (
    <div className="space-y-5">
      {precedesUefaSwissFormat(props.edition) && props.edition.playoffWindowId && props.edition.status !== "complete" && (
        <p className="text-sm text-navy-300">
          Green marks knockout qualification or promotion, yellow marks promotion and relegation playoffs, and red marks relegation.
        </p>
      )}
      {props.edition.format === "swiss" && props.edition.status !== "complete" && (
        <p className="text-sm text-navy-300">Group winners in B and C move up. Last-place teams in A and B move down.
          Yellow marks the two-legged promotion and relegation playoffs.</p>
      )}
      {Object.entries(props.edition.divisions).sort(([a], [b]) => a.localeCompare(b)).map(([division, groups]) => (
        <section key={division} className="space-y-3">
          <h3 className="text-lg font-semibold">League {division}</h3>
          <div className="grid gap-4 xl:grid-cols-2">
            {groups.map(group => (
              <GroupTable
                key={`${division}-${group.name}`}
                edition={props.edition}
                division={division}
                group={group}
                teamColors={teamColors}
              />
            ))}
          </div>
          {props.edition.confederation === "CONCACAF" && division === "B" && props.goldCupWorldRanks && (
            <InternationalNthPlacedTeamsTable
              place={3}
              advancingCount={2}
              seedRanks={props.goldCupWorldRanks}
              tieBreakers={["goalDifference"]}
              rows={groups.flatMap(group =>
                getNationsLeagueStandings(props.edition, division, group)
                  .filter(row => row.position === 3)
                  .map(row => ({ ...row, group: group.name }))
              )}
            />
          )}
        </section>
      ))}
    </div>
  );
}

function TransitionRules({ edition }: { edition: NationsLeagueEdition }) {
  return (
    <p className="px-3 py-2 text-sm text-navy-300">
      The two lowest-ranked fourth-place teams in League A drop to League B. All four League B group winners
      move up to League A. League C group winners move up to League B, and all League D teams join League C.
      {edition.playoffWindowId && " Two-legged playoffs decide the remaining changes between A and B and between B and C."}
    </p>
  );
}

function PromotionRelegationOverview(props: { edition: NationsLeagueEdition; right?: ReactNode }) {
  const divisions = Object.keys(props.edition.divisions).sort();
  const { promoted, relegated } = getNationsLeagueEditionMovement(props.edition);
  return (
    <Panel title="Promotion and Relegation Overview" right={props.right}>
      {precedesUefaSwissFormat(props.edition)}
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Division</th>
              <th>Promoted</th>
              <th>Relegated</th>
            </tr>
          </thead>
          <tbody>
            {divisions.map(division => (
              <tr key={division}>
                <td className="font-semibold">League {division}</td>
                <td>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {(promoted[division] ?? []).map(code => <NationLink key={code} code={code} />)}
                    {(promoted[division] ?? []).length === 0 && <span className="text-navy-400">—</span>}
                  </div>
                </td>
                <td>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {(relegated[division] ?? []).map(code => <NationLink key={code} code={code} />)}
                    {(relegated[division] ?? []).length === 0 && <span className="text-navy-400">—</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function DivisionBadge({ division }: { division?: string }) {
  const tones: Record<string, string> = {
    A: "bg-yellow-400 text-black",
    B: "bg-purple-700 text-white",
    C: "bg-purple-300 text-black",
    D: "bg-gray-500 text-white"
  };
  const tone = division ? tones[division] ?? "bg-navy-500 text-white" : "bg-black";
  return (
    <span
      className={`inline-flex h-7 w-7 items-center justify-center rounded-sm text-xs font-bold ${tone}`}
      title={division ? `League ${division}` : "Did not participate"}
    >
      {division ?? <span className="sr-only">Did not participate</span>}
    </span>
  );
}

function DivisionHistory(props: { editions: NationsLeagueEdition[] }) {
  const { editions, rows } = getNationsLeagueDivisionHistory(props.editions, {
    includeCurrent: props.editions[0]?.format === "swiss"
  });
  if (rows.length === 0) {
    return <Panel><Empty>No completed edition is available for division history yet.</Empty></Panel>;
  }
  const rankColumnWidth = 56;
  const nationColumnWidth = 220;
  const editionColumnWidth = 96;
  const tableWidth = rankColumnWidth + nationColumnWidth + editions.length * editionColumnWidth;

  return (
    <Panel title="Division history">
      <div className="w-full overflow-x-auto">
        <table className="tbl division-history-table table-fixed" style={{ width: tableWidth }}>
          <colgroup>
            <col style={{ width: rankColumnWidth }} />
            <col style={{ width: nationColumnWidth }} />
            {editions.map(edition => <col key={edition.id} style={{ width: editionColumnWidth }} />)}
          </colgroup>
          <thead>
            <tr>
              <th
                className="division-history-sticky sticky left-0 z-20 bg-navy-800 text-center"
                style={{ textAlign: "center" }}
              >
                Rank
              </th>
              <th
                className="division-history-sticky sticky z-20 bg-navy-800"
                style={{ left: rankColumnWidth }}
              >
                Nation
              </th>
              {editions.map(edition => (
                <th key={edition.id} className="text-center whitespace-nowrap" style={{ textAlign: "center" }}>
                  {seasonDisplay(edition.year)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.code}>
                <td className="division-history-sticky sticky left-0 z-10 bg-navy-800 text-center tabular-nums">
                  {row.aggregateRank}
                </td>
                <td
                  className="division-history-sticky sticky z-10 bg-navy-800"
                  style={{ left: rankColumnWidth }}
                >
                  <NationLink code={row.code} />
                </td>
                {editions.map(edition => (
                  <td key={edition.id} className="text-center" style={{ textAlign: "center" }}>
                    <div className="flex w-full justify-center">
                      <DivisionBadge division={row.divisions[edition.id]} />
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export default function NationsLeaguePage() {
  const game = useGame();
  const { confederation: rawConfederation } = useParams();
  const confederation = String(rawConfederation ?? "").toUpperCase();
  const [tab, setTab] = useState<Tab>("current");
  const [historyEditionId, setHistoryEditionId] = useState<string | null>(null);
  const [uefaSeason, setUefaSeason] = useState<number | null>(null);
  if (!isNationsLeagueConfederation(confederation)) return <Navigate to="/international" replace />;

  const isUefa = confederation === "UEFA";
  const editions = game.world.international.nationsLeague.editions
    .filter(edition => edition.confederation === confederation)
    .sort((a, b) => b.startWindowIndex - a.startWindowIndex);
  const current = (isUefa ? editions.find(edition => edition.year === uefaSeason) : undefined) ?? editions[0] ?? null;
  const currentWorldRanks = Object.fromEntries(
    computeRankings(game.world.international).map(row => [row.code, row.rank])
  );
  const history = editions.filter(edition => edition.status === "complete");
  const historyEdition = history.find(edition => edition.id === historyEditionId) ?? history[0] ?? null;
  const historyIndex = historyEdition ? history.findIndex(edition => edition.id === historyEdition.id) : -1;
  const selectedEdition = tab === "divisionHistory" ? null : tab === "history" && !isUefa ? historyEdition : current;
  const viewUefaSeason = (year: number) => {
    setUefaSeason(year);
    if (tab !== "playoffs") setTab("current");
  };

  return (
    <div>
      <PageHeader
        title={`${confederation} Nations League`}
        // subtitle={selectedEdition?.format === "swiss"
        //   ? "Six Swiss-style group matches per team, with three at home and three away"
        //   : "Nations League group standings, fixtures, and results"}
        right={
          <CompetitionExportActions competition={selectedEdition ? exportNationsLeague(selectedEdition) : null} selectStage>
            {isUefa && selectedEdition && editions.length > 1 && (
              <SeasonSelect
                years={editions.map(edition => ({ year: edition.year, label: seasonDisplay(edition.year) }))}
                value={selectedEdition.year}
                onChange={viewUefaSeason}
              />
            )}
          </CompetitionExportActions>
        }
      />
      <RigDrawControls stage={`nl-${confederation}`} />
      <Tabs<Tab>
        tabs={[
          { id: "current", label: isUefa ? "League standings" : "Current league standings" },
          ...(isUefa ? [{ id: "playoffs" as const, label: "Playoffs" }] : []),
          { id: "history", label: "History" },
          { id: "divisionHistory", label: "Division History" }
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "playoffs" && current && <NationsLeaguePlayoffs edition={current} />}

      {tab === "current" && (
        current ? (
          <div className="space-y-4">
            <Panel
              title={seasonDisplay(current.year)}
              right={<span className="capitalize">{current.status}</span>}
            >
              {current.status === "scheduled" && (
                <p className="px-3 py-2 text-sm text-navy-300">
                  The groups have been drawn. The league stage begins in its first assigned Nations League window.
                </p>
              )}
              {current.status === "active" && (
                <p className="px-3 py-2 text-sm text-navy-300">
                  {current.playoffs ? "The group stage is complete. See Playoffs for the knockout bracket and promotion and relegation ties."
                    : "League standings update as each international window is simulated."}
                </p>
              )}
              {current.status === "complete" && !isUefa && (
                <p className="px-3 py-2 text-sm text-navy-300">The league stage is complete. See History for final standings and movement.</p>
              )}
            </Panel>
            {isUefa && current.status === "complete" && <PromotionRelegationOverview edition={current} />}
            <EditionTables key={isUefa ? current.id : undefined} edition={current} goldCupWorldRanks={currentWorldRanks} />
          </div>
        ) : (
          <Panel>
            <Empty>
              No {confederation} Nations League edition has been drawn yet. Groups are drawn during the international window immediately before the competition begins.
            </Empty>
          </Panel>
        )
      )}

      {tab === "history" && (
        history.length === 0 ? (
          <Panel><Empty>No completed Nations League editions yet.</Empty></Panel>
        ) : isUefa ? (
          <Panel title="UEFA Nations League history">
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Season</th><th>Champion</th><th>Runner-up</th><th></th></tr></thead>
                <tbody>
                  {history.map(edition => (
                    <tr key={edition.id}>
                      <td>{seasonDisplay(edition.year)}</td>
                      <td>{edition.playoffs?.finalRanking && <NationLink code={edition.playoffs.finalRanking[0]} />}</td>
                      <td>{edition.playoffs?.finalRanking && <NationLink code={edition.playoffs.finalRanking[1]} />}</td>
                      <td className="text-right">
                        <button className="btn-ghost btn-sm" onClick={() => viewUefaSeason(edition.year)}>View edition</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ) : (
          historyEdition && (
            <div className="space-y-4">
              <PromotionRelegationOverview
                edition={historyEdition}
                right={
                  <span className="inline-flex items-center gap-2">
                    <button
                      className="btn-ghost btn-sm"
                      aria-label="Older edition"
                      disabled={historyIndex >= history.length - 1}
                      onClick={() => setHistoryEditionId(history[historyIndex + 1]?.id ?? null)}
                    >
                      ‹
                    </button>
                    <button
                      className="btn-ghost btn-sm"
                      aria-label="Newer edition"
                      disabled={historyIndex <= 0}
                      onClick={() => setHistoryEditionId(history[historyIndex - 1]?.id ?? null)}
                    >
                      ›
                    </button>
                    <span>{seasonDisplay(historyEdition.year)}</span>
                    <span>Completed</span>
                  </span>
                }
              />
              <EditionTables edition={historyEdition} />
            </div>
          )
        )
      )}

      {tab === "divisionHistory" && (
        <DivisionHistory editions={editions} />
      )}
    </div>
  );
}
