import { useMemo, useState } from "react";
import { compareTeams, isElimination, isTitleMatch, playedMatches, type HistoryMatch } from "../../../engine/international/history/matches";
import { formatWindowLabel } from "../../../engine/international/calendar/windows";
import { matchTeamCategory } from "../../../engine/international/matchResolution";
import type { TeamCategory } from "../../../engine/players/types";
import { useGame } from "../../../store/gameStore";
import { Empty, NationTag, PageHeader, Panel, Tabs } from "../../components/common";
import { getCompetitionNameForKind } from "../../competitions";
import { getMatchStage } from "../../matchStageLabels";
import { MatchScore, NationSelect } from "./HistoryControls";

function Summary({ codes, rows }: { codes: string[]; rows: HistoryMatch[] }) {
  const teams = codes.map(code => compareTeams(rows, code));
  const metrics = [
    ["Draws", "draws"], ["Losses", "losses"], ["Goals scored", "goals"],
    ["Finals won", "finals"], ["Shootouts won", "shootouts"], ["Biggest win", "biggest"]
  ] as const;
  function heading(i: number) {
    return <th className="w-1/3 !text-center !py-4">
      <NationTag code={codes[i]} label="name" />
      <div className="mt-2 text-3xl font-bold text-white tabular-nums">{teams[i].wins}</div>Wins
    </th>;
  }
  function value(i: number, key: typeof metrics[number][1]) {
    const team = teams[i];
    if (key !== "biggest") return team[key];
    return team.biggest ? <MatchScore row={team.biggest} perspective={codes[i]} /> : "—";
  }
  return <Panel title={`${rows.length} ${rows.length === 1 ? "meeting" : "meetings"}`}>
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr>{heading(0)}<th className="!text-center">vs</th>{heading(1)}</tr></thead>
        <tbody>{metrics.map(([title, key]) => <tr key={key}>
          <td className="!text-center num">{value(0, key)}</td>
          <td className="!text-center text-navy-200">{title}</td>
          <td className="!text-center num">{value(1, key)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </Panel>;
}

export default function HeadToHead() {
  const game = useGame();
  const state = game.world.international;
  const [team, setTeam] = useState<TeamCategory>("senior");
  const [[left, right], setPair] = useState(() => {
    const last = state.windows.findLast(window => window.matchdaysPlayed > 0);
    const match = last?.rounds.flatMap(round => round.matches).findLast(m => m.goalInfo && matchTeamCategory(m) === "senior");
    return [match?.home ?? "ARG", match?.away ?? "BRA"];
  });
  const [competition, setCompetition] = useState("");
  const [stage, setStage] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const meetings = useMemo(() => [...playedMatches(state, team, left, right)].reverse()
    .map(row => ({ ...row, competition: getCompetitionNameForKind(row.match.kind) })),
    [state, game.revision, team, left, right]);
  const competitions = [...new Set(meetings.map(row => row.competition))].sort();
  const years = [...new Set(meetings.map(row => row.year))];
  const rows = meetings.filter(row => (!competition || row.competition === competition)
    && (!from || row.year >= Number(from)) && (!to || row.year <= Number(to))
    && (!stage || (stage === "final" ? isTitleMatch(row.match) : isElimination(row.match))));
  function reset() {
    setCompetition(""); setStage(""); setFrom(""); setTo("");
  }
  return <>
    <PageHeader title="Head-to-Head History" subtitle="Compare two nations across played matches in this save." />
    <Tabs tabs={[{id:"senior",label:"Senior"}, {id:"u20",label:"U20"}, {id:"olympics",label:"Olympics"}]}
      value={team} onChange={id => { setTeam(id); reset(); }} />
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-end">
        <NationSelect label="First nation" value={left} exclude={right} onChange={code => { setPair([code,right]); reset(); }} />
        <button className="btn-ghost" aria-label="Swap nations" onClick={() => setPair([right,left])}>⇄</button>
        <NationSelect label="Second nation" value={right} exclude={left} onChange={code => { setPair([left,code]); reset(); }} />
      </div>
      <div className="flex flex-wrap gap-2 items-end">
        <select aria-label="Competition" className="input" value={competition} onChange={e => setCompetition(e.target.value)}>
          <option value="">All competitions</option>
          {competitions.map(name => <option key={name}>{name}</option>)}
        </select>
        <select aria-label="Stage" className="input" value={stage} onChange={e => setStage(e.target.value)}>
          <option value="">All stages</option><option value="ko">Knockouts and playoffs</option><option value="final">Finals only</option>
        </select>
        {(["From", "To"] as const).map(label => <label key={label} className="text-xs text-navy-200">
          {label} <select className="input" value={label === "From" ? from : to}
            onChange={e => (label === "From" ? setFrom : setTo)(e.target.value)}>
            <option value="">Any year</option>
            {years.map(year => <option key={year} disabled={label === "From" ? !!to && year > +to : !!from && year < +from}>{year}</option>)}
          </select>
        </label>)}
        <button className="btn-ghost" onClick={reset}>Clear filters</button>
      </div>
      {!rows.length ? <Panel><Empty>{meetings.length ? "No meetings match these filters." : "These teams have not met yet."}</Empty></Panel> : <>
        <Summary codes={[left,right]} rows={rows} />
        <Panel title="Match history">
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="tbl">
              <thead><tr><th>Window</th><th>Competition</th><th>Stage</th><th>Home</th><th>Score</th><th>Away</th></tr></thead>
              <tbody>{rows.map((row,i) => <tr key={i}>
                <td>{formatWindowLabel(row.season,row.windowId)}</td><td>{row.competition}</td>
                <td className="text-navy-200">{getMatchStage(row.match) ?? (row.match.nationsLeagueInfo
                  ? `Division ${row.match.nationsLeagueInfo.leagueDivision} · Group ${row.match.nationsLeagueInfo.leagueGroup}` : "—")}</td>
                <td><NationTag code={row.match.home} /></td><td><MatchScore row={row} /></td><td><NationTag code={row.match.away} /></td>
              </tr>)}</tbody>
            </table>
          </div>
        </Panel>
        <p className="text-xs text-navy-300">Select a score for the match report. Shootouts decide drawn matches and count separately from goals. Finals exclude qualifying playoffs.</p>
      </>}
    </div>
  </>;
}
