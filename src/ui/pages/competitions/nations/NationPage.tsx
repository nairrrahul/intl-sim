import { signed } from "../../../format";
import NationSquad from "./NationSquad";
import { NationMatches } from "./NationMatches";
import NationU20Team from "./NationU20Team";
import { getPlayerName } from "../../../../engine/players/display";
import { useMemo, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { useGame } from "../../../../store/gameStore";
import { getConfederation, getNationName } from "../../../../engine/nations/nations";
import { getNationTrophies } from "../../../../engine/international/trophies";
import { getNationRankingHistory } from "../../../../engine/international/rankings";
import { seasonDisplay } from "../../../../engine/config";
import {
  Empty, OvrBadge, PageHeader, Panel, PlayerLink, PosBadge, ShortlistButton, Stat, Tabs, RetiringMark } from "../../../components/common";
import { FlagIcon } from "../../../components/FlagIcon";
import OverviewTab from "./OverviewTab";
import { getTournamentHistory } from "./tournamentHistory";
import AllTimeXI from "./AllTimeXI";
import type { Player } from "../../../../engine/players/types";
import { isPlayerCommittedToNation } from "../../../../engine/players/nationality";

type Tab = "overview" | "squad" | "u20" | "players" | "ranking" | "matches" | "history";

/** Seasons of ranking history shown ("past 5 years"). */
const RANKING_HISTORY_YEARS = 10;

function PlayersTab(props: { code: string }) {
  const game = useGame();
  const players = game.world.players
    .filter(player => !player.isRetired && isPlayerCommittedToNation(player, props.code))
    .sort((a, b) => b.overall - a.overall || b.potential - a.potential)
    .slice(0, 25);
  return (
    <Panel title="Best players">
      {players.length === 0 ? (
        <Empty>No players from {getNationName(props.code)} have been generated yet.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr><th className="w-8"></th><th>Pos</th><th>Name</th><th className="num">Age</th><th className="num">OVR</th><th className="num">POT</th><th className="num">Caps</th></tr>
            </thead>
            <tbody>
              {players.map(player => (
                <tr key={player.id}>
                  <td><ShortlistButton playerId={player.id} shortlisted={player.isShortlisted} /></td>
                  <td><PosBadge position={player.position} /></td>
                  <td><PlayerLink id={player.id} name={getPlayerName(player)} /><RetiringMark player={player} seasonYear={game.world.year} /></td>
                  <td className="num">{player.age}</td>
                  <td className="num"><OvrBadge value={player.overall} /></td>
                  <td className="num text-navy-200">{player.potential}</td>
                  <td className="num">{player.caps}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/**
 * Ranking after each window. Rank 1 is at the top (like a Football Manager ranking graph), so a
 * rising line means a better ranking.
 */
function RankingChart(props: { entries: { year: number; label: string; rank: number }[]; totalNations: number }) {
  const { entries } = props;
  const width = 640;
  const height = 240;
  const pad = { left: 40, right: 16, top: 16, bottom: 28 };
  // Full world-ranking scale: #1 at the top, the last-ranked nation at the bottom.

  const lowest = Math.min(...entries.map(entry => entry.rank));
  const highest = Math.max(...entries.map(entry => entry.rank));
  const buffer = highest - lowest < 20 ? 5 : 0;
  const min = Math.max(1, lowest - buffer);
  const max = Math.min(props.totalNations, highest + buffer)

  const x = (index: number) =>
    pad.left + (entries.length === 1 ? (width - pad.left - pad.right) / 2 : (index / (entries.length - 1)) * (width - pad.left - pad.right));
  // Inverted: the best (lowest) rank is drawn highest.
  const y = (rank: number) => pad.top + ((rank - min) / (max - min || 1)) * (height - pad.top - pad.bottom);
  const ticks = [...new Set(Array.from({ length: 5 }, (_, i) => Math.round(min + ((max - min) * i) / 4)))];
  const line = entries.map((entry, i) => `${x(i)},${y(entry.rank)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      {ticks.map(tick => (
        <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="#213a75" strokeWidth={1} />
          <text x={pad.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={8} fill="#7d93c6">{tick}</text>
        </g>
      ))}
      <polyline points={line} fill="none" stroke="#facc15" strokeWidth={2.5} strokeLinejoin="round" />
      {entries.map((entry, i) => {
        const firstOfSeason = i === 0 || entries[i - 1].year !== entry.year;
        return (
          <g key={`${entry.year}-${i}`}>
            <circle cx={x(i)} cy={y(entry.rank)} r={3.5} fill="#facc15">
              <title>{`${seasonDisplay(entry.year)} · ${entry.label}: #${entry.rank}`}</title>
            </circle>
            {firstOfSeason && (
              <text x={x(i)} y={height - 8} textAnchor="middle" fontSize={8} fill="#aab9dc">{seasonDisplay(entry.year)}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function RankingTab(props: { code: string }) {
  const game = useGame();
  const all = getNationRankingHistory(game.world.international, props.code);
  const withChange = all.map((entry, index) => ({
    ...entry,
    rankChange: index > 0 ? all[index - 1].rank - entry.rank : null,
    pointsChange: index > 0 ? entry.points - all[index - 1].points : null
  }));
  // Chronological (for the graph); the table below shows the same entries newest first.
  const windowed = withChange.filter(entry => entry.year > game.world.year - RANKING_HISTORY_YEARS);
  const shown = [...windowed].reverse();

  return (
    <div className="space-y-6">
    {windowed.length > 0 && (
      <Panel title="World ranking after each window">
        <div className="p-4">
          <RankingChart entries={windowed} totalNations={Object.keys(game.world.international.nations).length} />
        </div>
      </Panel>
    )}
    <Panel title={`Ranking history — last ${RANKING_HISTORY_YEARS} seasons`}>
      {shown.length === 0 ? (
        <Empty>No international window has been completed yet. Rankings are recorded after each window.</Empty>
      ) : (
        <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
          <table className="tbl">
            <thead>
              <tr><th>Season</th><th>After</th><th className="num">Rank</th><th className="num">Change</th><th className="num">Points</th><th className="num">Change</th></tr>
            </thead>
            <tbody>
              {shown.map(entry => (
                <tr key={`${entry.year}-${entry.windowId}`}>
                  <td className="font-medium">{seasonDisplay(entry.year)}</td>
                  <td className="text-navy-200">{entry.label}</td>
                  <td className="num font-semibold">{entry.rank}</td>
                  <td className={`num ${entry.rankChange === null ? "text-navy-400" : entry.rankChange > 0 ? "text-accent-yellow" : entry.rankChange < 0 ? "text-navy-300" : ""}`}>
                    {entry.rankChange === null ? "–" : entry.rankChange > 0 ? `▲ ${entry.rankChange}` : entry.rankChange < 0 ? `▼ ${-entry.rankChange}` : "–"}
                  </td>
                  <td className="num">{entry.points.toFixed(2)}</td>
                  <td className={`num ${entry.pointsChange === null ? "text-navy-400" : entry.pointsChange > 0 ? "text-accent-yellow" : entry.pointsChange < 0 ? "text-navy-300" : ""}`}>
                    {entry.pointsChange === null ? "–" : signed(entry.pointsChange)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
    </div>
  );
}

function Trophies(props: { code: string }) {
  const game = useGame();
  const trophies = getNationTrophies(game.world.international, props.code);
  const grouped = new Map<string, number[]>();
  for (const trophy of trophies) {
    const years = grouped.get(trophy.name) ?? [];
    years.push(trophy.year);
    grouped.set(trophy.name, years);
  }

  return (
    <Panel title={`Trophies (${trophies.length})`}>
      {trophies.length === 0 ? <Empty>No trophies won yet.</Empty> : (
        <div className="divide-y divide-navy-700/60">
          {[...grouped.entries()].map(([name, years]) => (
            <div key={name} className="flex items-center gap-4 px-4 py-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-accent-yellow font-bold text-navy-950">
                {years.length}
              </span>
              <div>
                <div className="font-semibold">{name}</div>
                <div className="text-xs text-navy-300">{years.join(", ")}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function TournamentHistory({ code }: { code: string }) {
  const game = useGame();
  const history = useMemo(
    () => getTournamentHistory(game.world.international, code),
    [game.world.international, game.revision, code]
  );
  const [selection, setSelection] = useState("");
  const competitions = [...history.keys()];
  if (!competitions.length) {
    return <Panel><Empty>No tournament matches played yet.</Empty></Panel>;
  }
  const selected = history.has(selection) ? selection : competitions[0];

  return (
    <Panel>
      <label className="flex flex-wrap items-center gap-2 border-b border-navy-700 px-4 py-3">
        <span className="text-sm font-medium text-navy-200">Tournament</span>
        <select className="input max-w-full" value={selected} onChange={event => setSelection(event.target.value)}>
          {competitions.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      <table className="tbl" aria-label={`${selected} history`}>
        <thead>
          <tr><th className="w-24">Year</th><th>Finish</th></tr>
        </thead>
        <tbody>
          {history.get(selected)?.map(row => (
            <tr key={row.id}>
              <td className="font-semibold tabular-nums">{row.year}</td>
              <td><span className="whitespace-normal">{row.finish}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function NationHistoryTab({ code }: { code: string }) {
  const [tab, setTab] = useState<"trophies" | "tournaments" | "xi">("trophies");
  return (
    <>
      <Tabs
        tabs={[
          { id: "trophies", label: "Trophies" },
          { id: "tournaments", label: "Tournament History" },
          { id: "xi", label: "All-Time Best XI" }
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "trophies" && <Trophies code={code} />}
      {tab === "tournaments" && <TournamentHistory code={code} />}
      {tab === "xi" && <AllTimeXI code={code} />}
    </>
  );
}

function OverviewPlayerTable(props: {
  title: string;
  players: Player[];
  seasonYear: number;
}) {
  const { players, seasonYear } = props;

  return (
    <Panel title={props.title}>
      {players.length === 0 ? (
        <Empty>No players available.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>OVR</th>
                <th>Name</th>
                <th className="num">Age</th>
                <th className="num">Pos</th>
              </tr>
            </thead>

            <tbody>
              {players.map(player => (
                <tr key={player.id}>
                  <td>
                    <OvrBadge value={player.overall} />
                  </td>

                  <td className="font-medium">
                    <PlayerLink
                      id={player.id}
                      name={getPlayerName(player)}
                    />
                    <RetiringMark
                      player={player}
                      seasonYear={seasonYear}
                    />
                  </td>

                  <td className="num">
                    {player.age}
                  </td>

                  <td className="num">
                    <PosBadge position={player.position} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}


export default function NationPage() {
  const game = useGame();
  const params = useParams();
  const code = String(params.code ?? "").toUpperCase();
  const [tab, setTab] = useState<Tab>("overview");

  const confederation = getConfederation(code);
  if (!confederation) return <Navigate to="/rankings" replace />;

  return (
    <div>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-3">
            <FlagIcon code={code} size={1.1} />
            {getNationName(code)}
          </span>
        }
        subtitle={`National team · ${confederation}`}
      />
      <Tabs
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "squad", label: "Starting XI" },
          { id: "u20", label: "U20 Team" },
          { id: "players", label: "Best players" },
          { id: "ranking", label: "Ranking history" },
          { id: "matches", label: "Match history" },
          { id: "history", label: "History" }
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "squad" && <NationSquad code={code} />}
      {tab === "u20" && <NationU20Team code={code} />}

      {tab === "overview" && <OverviewTab code={code} />}
      {tab === "players" && <PlayersTab code={code} />}
      {tab === "ranking" && <RankingTab code={code} />}
      {tab === "matches" && <NationMatches code={code} />}
      {tab === "history" && <NationHistoryTab code={code} />}
    </div>
  );
}
