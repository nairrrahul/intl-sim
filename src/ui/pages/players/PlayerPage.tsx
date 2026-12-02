import { seasonDisplay } from "../../../engine/config";
import { getPlayerName } from "../../../engine/players/display";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useGame, useGameStore } from "../../../store/gameStore";
import { getPlayer } from "../../../engine/game";
import type { CSSProperties, ReactNode } from "react";
import { Empty, NationTag, OvrBadge, Panel, PosBadge, RetirementIcon, ShortlistButton, Stat, Tabs, TrophyIcon } from "../../components/common";
import type { NationalityDecision, Player, ProgressionEntry } from "../../../engine/players/types";
import { getSeniorNationCode, getYouthNationCode } from "../../../engine/players/nationality";
import { getCompetitionNameForKind } from "../../competitions";

type Tab = "overview" | "progression" | "history";

function sumOf(rows: ProgressionEntry[], key: "goals" | "assists" | "cleanSheets"): number {
  return rows.reduce((total, row) => total + row[key], 0);
}

function capBreakdown(
  capsByNation: Record<string, number>,
  total: number,
  fallbackNation: string,
  unit: "cap" | "youth cap"
): ReactNode {
  const entries = Object.entries(capsByNation)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => Number(b === fallbackNation) - Number(a === fallbackNation) || a.localeCompare(b));
  if (entries.length === 0) {
    return <span>{total} {total === 1 ? unit : `${unit}s`} for <NationTag code={fallbackNation} label="name" muted /></span>;
  }
  return entries.map(([nationCode, count]) => (
    <span key={nationCode}>
      {count} {count === 1 ? unit : `${unit}s`} for <NationTag code={nationCode} label="name" muted />
    </span>
  ));
}

function RecentGames(props: { player: Player }) {
  const { player } = props;
  if (player.recentGames.length === 0) {
    const hasLegacyCaps = player.caps > 0 || player.u20Caps > 0;
    return (
      <Panel title="Most Recent Games Played" className="md:col-span-2">
        <Empty>
          {hasLegacyCaps
            ? "Recent game details are unavailable for this saved game."
            : "No Senior or Youth Caps"}
        </Empty>
      </Panel>
    );
  }

  return (
    <Panel title="Most Recent Games Played" className="md:col-span-2">
      <table className="tbl">
        <thead>
          <tr>
            <th>Against</th>
            <th className="num">Minutes</th>
            <th>Category</th>
            <th>Competition</th>
          </tr>
        </thead>
        <tbody>
          {[...player.recentGames].reverse().map((game, index) => (
            <tr key={`${game.competitionKind}-${game.opponentNationCode}-${index}`}>
              <td><NationTag code={game.opponentNationCode} label="name" /></td>
              <td className="num">{game.minutesPlayed}</td>
              <td>{game.category === "u20" ? "U20" : "Senior"}</td>
              <td>{getCompetitionNameForKind(game.competitionKind)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function CommitmentMeter(props: { player: Player }) {
  const { player } = props;
  const decision: NationalityDecision | null = player.nationalityDecision;
  const secondaryNationality = player.secondaryNationality;
  const hasSecondaryNationality = !!secondaryNationality;
  if (hasSecondaryNationality && !decision) return null;

  const committedNation = decision?.commitment?.nationCode ?? (hasSecondaryNationality ? null : player.primaryNationality);
  const rows = secondaryNationality && decision
    ? [
      { code: player.primaryNationality, preference: decision.primaryPreference },
      { code: secondaryNationality, preference: 1 - decision.primaryPreference }
    ]
    : [{ code: player.primaryNationality, preference: 1 }];

  return (
    <Panel title="Commitment meter">
      <div className="space-y-4 p-4">
        {rows.map(({ code, preference }) => {
          const percentage = Math.round(preference * 100);
          const committed = committedNation === code;
          const mutedAlternative = committedNation !== null && !committed;
          const attempts = decision?.persuasionAttempts[code] ?? 0;
          const fillStyle: CSSProperties = {
            width: `${percentage}%`,
            backgroundColor: committed ? "#22c55e" : mutedAlternative ? "#ef4444" : undefined,
            backgroundImage: committed || mutedAlternative
              ? undefined
              : "linear-gradient(to right, #ef4444 0%, #facc15 52%, #22c55e 100%)",
            backgroundSize: `${percentage > 0 ? 10000 / percentage : 100}% 100%`
          };
          return (
            <div key={code} className={mutedAlternative ? "opacity-50 grayscale" : ""}>
              <div className="mb-1.5 flex flex-wrap items-center gap-2 text-sm">
                <NationTag code={code} label="name" />
                <span className="ml-auto tabular-nums text-navy-200">{percentage}%</span>
                {hasSecondaryNationality && (
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-navy-500 text-[11px] font-bold text-navy-200"
                    data-tooltip={`${attempts} persuasion ${attempts === 1 ? "attempt" : "attempts"} from`}
                    data-tooltip-flag={code}
                    aria-label={`${attempts} persuasion ${attempts === 1 ? "attempt" : "attempts"} from ${code}`}
                    tabIndex={0}
                  >i</span>
                )}
                {committed && (
                  <span className="font-bold text-green-400" role="img" aria-label="Committed">
                    ✓
                  </span>
                )}
              </div>
              <div
                className="h-3 overflow-hidden rounded-full bg-navy-700"
                role="progressbar"
                aria-label={`${code} commitment preference`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percentage}
              >
                <div className="h-full rounded-full transition-[width]" style={fillStyle} />
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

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

/** God Mode: set a player's current overall and potential (growth continues from the new values). */
function PlayerRatingsEditor(props: { player: Player }) {
  const setRatings = useGameStore(s => s.godSetPlayerRatings);
  const [overall, setOverall] = useState(String(props.player.overall));
  const [potential, setPotential] = useState(String(props.player.potential));
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const result = setRatings(props.player.id, Number(overall), Number(potential));
    setError(result.ok ? null : result.error ?? "Unable to update the player.");
  };
  const digits = (value: string) => value.replace(/\D/g, "");

  return (
    <Panel title="Edit ratings (God Mode)">
      <div className="p-4 space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <label className="text-navy-200">
            Overall
            <input className="input mt-1 w-full" inputMode="numeric" value={overall} onChange={event => setOverall(digits(event.target.value))} />
          </label>
          <label className="text-navy-200">
            Potential
            <input className="input mt-1 w-full" inputMode="numeric" value={potential} onChange={event => setPotential(digits(event.target.value))} />
          </label>
        </div>
        {error && <p role="alert" className="text-accent-yellow">{error}</p>}
        <button className="btn-yellow" disabled={overall === "" || potential === ""} onClick={save}>Save ratings</button>
      </div>
    </Panel>
  );
}

export default function PlayerPage() {
  const game = useGame();
  const params = useParams();
  const [tab, setTab] = useState<Tab>("overview");
  const player = params.id ? getPlayer(game, params.id) : null;

  if (!player) {
    return (
      <Panel title="Player not found">
        <Empty>No player found with ID {params.id}.</Empty>
      </Panel>
    );
  }

  const isGoalkeeper = player.position === "GK";
  const retiringThisSeason = !player.isRetired && player.retirementYear === game.world.year;
  const progression = player.progression;
  const fullName = `${player.firstName} ${player.lastName}`.trim();
  const hasDistinctCommonName = !!player.commonName && player.commonName !== fullName;

  return (
    <div>
      <div className="panel mb-4 flex flex-wrap items-stretch overflow-hidden">
        <OvrBadge value={player.overall} size="full" />
        <div className="flex-1 min-w-[16rem] self-center px-6 py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-bold leading-tight">{getPlayerName(player)}</h1>
              {retiringThisSeason && <RetirementIcon className="text-accent-yellow text-2xl" title="Retiring at the end of this season" />}
              <ShortlistButton playerId={player.id} shortlisted={player.isShortlisted} className="text-xl" />
              {player.isRetired && <span className="ml-2 rounded border border-navy-500 px-2 py-1 text-[11px] font-bold uppercase tracking-widest text-navy-200">Retired</span>}
            </div>
            {hasDistinctCommonName && (
              <p className="mt-0.5 text-sm font-normal text-navy-300">{fullName}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center leading-6">
              <PosBadge position={player.position} size="large" />
              <span className="ml-2 text-xl font-semibold">
                <NationTag code={player.primaryNationality} label="name" alignBaseline />
              </span>
              {player.secondaryNationality && (
                <>
                  <span className="mx-2 text-navy-500" aria-hidden="true">|</span>
                  <span className="text-sm text-navy-300">
                    <NationTag code={player.secondaryNationality} label="code" muted alignBaseline />
                  </span>
                </>
              )}
            </div>
          </div>
          {retiringThisSeason && (
            <p className="mt-2 text-sm text-accent-yellow" role="status">
              This player is scheduled to retire at the end of {seasonDisplay(player.retirementYear as number)}.
            </p>
          )}
        </div>
        <div className="m-6 grid min-w-[18rem] grid-cols-4 self-center divide-x divide-navy-700/80 rounded-xl bg-navy-900/70 py-4 text-center">
          <div className="px-3"><Stat label="Age" value={player.age} /></div>
          <div className="px-3"><Stat label="Overall" value={player.overall} /></div>
          <div className="px-3"><Stat label="Potential" value={<span className="text-accent-purple-light">{player.potential}</span>} /></div>
          <div className="px-3"><Stat label="Senior caps" value={player.caps} /></div>
        </div>
      </div>

      <Tabs
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "progression", label: "Overall Progression" },
          { id: "history", label: "History" }
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "overview" && (
        <div className="grid gap-6 md:grid-cols-2">
          <Panel title="Details">
            <dl className="divide-y divide-navy-700/60 text-sm">
              {([
                ["Primary nationality", <NationTag key="n1" code={player.primaryNationality} label="name" />],
                ["Secondary nationality", player.secondaryNationality ? <NationTag key="n2" code={player.secondaryNationality} label="name" /> : "None"],
                ["Age", player.age],
                ["Overall", player.overall],
                ["Potential", player.potential],
                ["International", (
                  <div key="intl" className="space-y-2 text-right">
                    <div className="space-y-0.5">
                      <div className="text-xs text-navy-300">Senior Caps</div>
                      <div className="flex flex-col items-end gap-0.5">
                        {capBreakdown(player.seniorCapsByNation, player.caps, getSeniorNationCode(player), "cap")}
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-xs text-navy-300">Youth Caps</div>
                      <div className="flex flex-col items-end gap-0.5">
                        {capBreakdown(player.youthCapsByNation, player.u20Caps, getYouthNationCode(player), "youth cap")}
                      </div>
                    </div>
                  </div>
                )]
              ] as [string, ReactNode][]).map(([label, value]) => (
                <div key={label} className="flex justify-between px-4 py-2">
                  <dt className="text-navy-300">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <CommitmentMeter player={player} />
          <Panel title="Positions">
            <table className="tbl">
              <tbody>
                <tr><th colSpan={2}>Primary</th></tr>
                <tr>
                  <td><PosBadge position={player.position} /></td>
                  <td className="num"><OvrBadge value={player.overall} size="sm" /></td>
                </tr>
                {player.secondPositions.length > 0 && (
                  <>
                    <tr><th colSpan={2}>Secondary positions</th></tr>
                    {player.secondPositions.map(({ position, overall }) => (
                      <tr key={position}>
                        <td><PosBadge position={position} /></td>
                        <td className="num"><OvrBadge value={overall} size="sm" /></td>
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </Panel>
          <RecentGames player={player} />
          {game.world.godMode && <PlayerRatingsEditor key={`${player.id}-${player.overall}-${player.potential}`} player={player} />}
        </div>
      )}

      {tab === "progression" && (
        <div className="space-y-6">
          <Panel
            title="Overall by season"
          >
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
      )}

      {tab === "history" && (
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
                  <td>{progression.reduce((total, entry) => total + entry.trophies.length, 0) || ""}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </Panel>
      )}
    </div>
  );
}
