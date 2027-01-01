import { useMemo, useState } from "react";
import { useGame } from "../../../store/gameStore";
import type { HistoryMatch } from "../../../engine/international/history/matches";
import { matchRecords, rankingRecords, tournamentRecords, type Leaderboards } from "../../../engine/international/history/nationRecords";
import { playerRecords, type PlayerSection } from "../../../engine/international/history/playerRecords";
import { formatWindowLabel } from "../../../engine/international/calendar/windows";
import { getPlayerName } from "../../../engine/players/display";
import { getPlayersById } from "../../../engine/players/lookup";
import { Empty, NationTag, PageHeader, Panel, PlayerLink, Tabs } from "../../components/common";
import { getCompetitionNameForKind } from "../../competitions";
import { MatchScore, NationSelect } from "./HistoryControls";

const notes: Record<string, string> = {
  Streaks: "Each nation’s longest run in matches. Ties show the first run. Shootouts decide drawn matches. Select a score to open the match report.",
  Scorelines: "Winning margins and combined goals exclude kicks in a shootout.",
  Rankings: "Each nation’s best or worst position after a completed window. Ties show the first time the position was reached.",
  Shootouts: "Includes shootouts that settled a two-legged tie, regardless of the second-leg score.",
  Careers: "Senior internationals, including friendlies and retired players. Peak overall uses recorded season ratings.",
  Ages: "Age in the season of the appearance or goal. Select a score to see the match report."
};
const descriptions: Record<string, string> = {
  "Consecutive qualifications": "Successive appearances in completed finals tournaments of the same competition, including automatic entries.",
  "Consecutive titles": "Successive wins in the same competition, including the UEFA Nations League.",
  "Longest trophy drought (years)": "Calendar years between senior titles or since the most recent title. Nations without a title are excluded.",
  "Most trophies": "Senior team titles only. Includes the UEFA Nations League and excludes individual awards.",
  "Most goals in one tournament": "Goals in a single senior finals edition, including tournaments in progress.",
  "Most World Cup goals": "Goals across all World Cup finals tournaments, excluding qualifying."
};

function FixtureDetails({ result }: { result: HistoryMatch }) {
  return <div className="flex items-center gap-2">
    <NationTag code={result.match.home} /><MatchScore row={result} /><NationTag code={result.match.away} />
    <span>{getCompetitionNameForKind(result.match.kind)} · {formatWindowLabel(result.season, result.windowId)}</span>
  </div>;
}

function Leaderboard({ boards, section }: { boards: Leaderboards; section: string }) {
  const game = useGame();
  const [metric, setMetric] = useState(Object.keys(boards)[0]);
  const [limit, setLimit] = useState(25);
  const ascending = metric === "Highest rank" || metric.startsWith("Youngest");
  const rows = useMemo(() => boards[metric].filter(row => row.value > 0)
    .sort((a,b) => (ascending ? 1 : -1) * (a.value - b.value) || a.nation.localeCompare(b.nation)),
    [boards, metric, ascending]);
  const players = getPlayersById(game.world.players);
  const showPlayer = !!rows[0]?.playerId;
  const context = rows.some(r => r.fixture || r.detail || r.streak);
  let rank = 0;
  return <>
    <div className="mb-4 flex flex-wrap gap-2">
      {Object.keys(boards).map(key => <button key={key} className={key === metric ? "btn-primary" : "btn-ghost"}
        aria-pressed={key === metric} onClick={() => { setMetric(key); setLimit(25); }}>{key}</button>)}
    </div>
    <Panel title={metric}>
      <p className="px-4 py-3 text-xs text-navy-200">{descriptions[metric] ?? notes[section]}</p>
      {!rows.length ? <Empty>No qualifying results yet.</Empty> :
        <div className="max-h-[65vh] overflow-auto">
          <table className="tbl">
            <thead className="sticky top-0 z-10 bg-navy-900"><tr>
              <th className="w-12">#</th>{showPlayer && <th>Player</th>}<th>Nation</th>
              <th>{section === "Ages" ? "Age" : section === "Rankings" ? "Rank" : "Record"}</th>
              {context && <th>Details</th>}
            </tr></thead>
            <tbody>{rows.slice(0,limit).map((row,i) => {
              if (row.value !== rows[i-1]?.value) rank = i + 1;
              const player = row.playerId && players.get(row.playerId);
              const { streak } = row;
              return <tr key={i}>
                <td className="num text-navy-300">{rank}</td>
                {showPlayer && <td>{player && <PlayerLink id={player.id} name={getPlayerName(player)} />}</td>}
                <td><NationTag code={row.nation} label="name" /></td>
                <td className="num font-bold text-accent-yellow">{row.value}</td>
                {context && <td className="text-xs text-navy-200">
                  {row.detail}
                  {row.fixture && <FixtureDetails result={row.fixture} />}
                  {streak && <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1">
                    <dt>First match</dt><dd><FixtureDetails result={streak.first} /></dd>
                    <dt>Last match</dt><dd><FixtureDetails result={streak.last} /></dd>
                    <dt>Broken by</dt><dd>{streak.brokenBy ? <FixtureDetails result={streak.brokenBy} /> : "N/A"}</dd>
                  </dl>}
                </td>}
              </tr>;
            })}</tbody>
          </table>
          {rows.length > limit && <button className="btn-ghost m-3" onClick={() => setLimit(limit + 50)}>Show more</button>}
        </div>}
    </Panel>
  </>;
}

function PlayerRecords({ nation }: { nation: string }) {
  const game = useGame();
  const [section, setSection] = useState<PlayerSection>("Careers");
  const sections: PlayerSection[] = ["Careers", "Ages", "Tournaments"];
  const boards = useMemo(() => playerRecords(game.world, section, nation), [game, section, nation]);
  return <>
    <Tabs tabs={sections.map(id => ({ id, label: id }))} value={section} onChange={setSection} />
    <Leaderboard key={section} section={section} boards={boards} />
  </>;
}

function NationRecords({ nation }: { nation: string }) {
  const game = useGame();
  const [section, setSection] = useState("Streaks");
  const books = useMemo<Record<string, Leaderboards>>(() => {
    const state = game.world.international;
    return { ...matchRecords(state, nation), Rankings: rankingRecords(state, nation), Tournaments: tournamentRecords(state, nation) };
  }, [game, nation]);
  return <>
    <Tabs tabs={Object.keys(books).map(id => ({ id, label: id }))} value={section} onChange={setSection} />
    <Leaderboard key={section} section={section} boards={books[section]} />
  </>;
}

export default function Records() {
  const [tab, setTab] = useState<"nations" | "players">("nations");
  const [nation, setNation] = useState("");
  return <>
    <PageHeader title="Records" subtitle="Senior international records since the start of this save."
      right={<NationSelect label="Filter by nation" value={nation} onChange={setNation} />} />
    <Tabs tabs={[{ id: "nations", label: "National Teams" }, { id: "players", label: "Players" }]} value={tab} onChange={setTab} />
    {tab === "players" ? <PlayerRecords nation={nation} /> : <NationRecords nation={nation} />}
  </>;
}
