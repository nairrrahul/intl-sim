import { seasonDisplay } from "../../../engine/config";
import type { Player, ProgressionEntry } from "../../../engine/players/types";
import { Empty, Panel, TrophyIcon } from "../../components/common";

function ProgressionChart(props: { entries: ProgressionEntry[] }) {
  const { entries } = props;
  const width = 640;
  const height = 240;
  const pad = { left: 36, right: 16, top: 16, bottom: 28 };
  const values = entries.map(entry => entry.overall);
  const min = Math.max(0, Math.floor((Math.min(...values) - 5) / 5) * 5);
  const max = Math.min(100, Math.ceil((Math.max(...values) + 2) / 5) * 5);
  const x = (index: number) =>
    pad.left + (entries.length === 1 ? (width - pad.left - pad.right) / 2 : (index / (entries.length - 1)) * (width - pad.left - pad.right));
  const y = (value: number) => pad.top + (1 - (value - min) / (max - min || 1)) * (height - pad.top - pad.bottom);
  const ticks: number[] = [];
  for (let v = min; v <= max; v += 5) ticks.push(v);
  const overall = entries.map((entry, i) => `${x(i)},${y(entry.overall)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      {ticks.map(tick => (
        <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="#213a75" strokeWidth={1} />
          <text x={pad.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={8} fill="#7d93c6">{tick}</text>
        </g>
      ))}
      <polyline points={overall} fill="none" stroke="#facc15" strokeWidth={2.5} />
      {entries.map((entry, i) => (
        <g key={entry.year}>
          <circle cx={x(i)} cy={y(entry.overall)} r={3.5} fill="#facc15" />
          {(entries.length <= 12 || i % 2 === 0 || i === entries.length - 1) && (
            <text x={x(i)} y={height - 8} textAnchor="middle" fontSize={8} fill="#aab9dc">{entry.year}</text>
          )}
        </g>
      ))}
    </svg>
  );
}

export function PlayerProgression({ progression }: { progression: ProgressionEntry[] }) {
  return (
    <div className="space-y-6">
      <Panel title="Overall by season">
        <div className="p-4">
          {progression.length < 2 && (
            <p className="text-xs text-navy-300 mb-2">Progression is recorded each time a new season begins.</p>
          )}
          <ProgressionChart entries={progression} />
        </div>
      </Panel>
      <Panel title="Year by year">
        <table className="tbl">
          <thead>
            <tr><th>Season</th><th className="num">Age</th><th className="num">OVR</th><th className="num">Change</th><th className="num">POT</th></tr>
          </thead>
          <tbody>
            {[...progression].reverse().map((entry, reversedIndex) => {
              const index = progression.length - 1 - reversedIndex;
              const previous = index > 0 ? progression[index - 1] : null;
              const delta = previous ? entry.overall - previous.overall : null;
              return (
                <tr key={entry.year}>
                  <td>{seasonDisplay(entry.year)}</td>
                  <td className="num">{entry.age}</td>
                  <td className="num font-semibold">{entry.overall}</td>
                  <td className={`num ${delta === null ? "text-navy-400" : delta > 0 ? "text-accent-yellow" : delta < 0 ? "text-navy-300" : ""}`}>
                    {delta === null ? "–" : delta > 0 ? `+${delta}` : delta}
                  </td>
                  <td className="num text-navy-200">{entry.potential}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function sumOf(rows: ProgressionEntry[], key: "goals" | "assists" | "cleanSheets" | "yellowCards" | "redCards"): number {
  return rows.reduce((total, row) => total + (row[key] ?? 0), 0);
}

export function PlayerSeasonHistory({ player }: { player: Player }) {
  const { progression } = player;
  const isGoalkeeper = player.position === "GK";
  return (
    <Panel title="Season history">
      {progression.length === 0 ? <Empty>No history yet.</Empty> : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Season</th>
              <th className="num">Age</th>
              <th className="num">Senior caps</th>
              {isGoalkeeper
                ? <th className="num">Clean sheets</th>
                : <><th className="num">Goals</th><th className="num">Assists</th></>}
              <th className="num text-yellow-400" title="Senior yellow cards">YC</th>
              <th className="num text-red-400" title="Senior dismissals">RC</th>
              <th>Trophies</th>
            </tr>
          </thead>
          <tbody>
            {[...progression].reverse().map(entry => (
              <tr key={entry.year}>
                <td>{seasonDisplay(entry.year)}</td>
                <td className="num">{entry.age}</td>
                <td className="num">{entry.caps}</td>
                {isGoalkeeper
                  ? <td className="num">{entry.cleanSheets}</td>
                  : <><td className="num">{entry.goals}</td><td className="num">{entry.assists}</td></>}
                <td className="num">{entry.yellowCards ?? 0}</td>
                <td className="num">{entry.redCards ?? 0}</td>
                <td>
                  <span className="inline-flex gap-1">
                    {entry.trophies.map((trophy, index) => <TrophyIcon key={index} name={trophy} />)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td colSpan={2}>Total</td>
              <td className="num">{player.caps}</td>
              {isGoalkeeper
                ? <td className="num">{sumOf(progression, "cleanSheets")}</td>
                : <><td className="num">{sumOf(progression, "goals")}</td><td className="num">{sumOf(progression, "assists")}</td></>}
              <td className="num">{sumOf(progression, "yellowCards")}</td>
              <td className="num">{sumOf(progression, "redCards")}</td>
              <td>{progression.reduce((total, entry) => total + entry.trophies.length, 0) || ""}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </Panel>
  );
}
