import { seasonDisplay } from "../../../engine/config";
import { getPlayerName } from "../../../engine/players/display";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useGame, useGameStore } from "../../../store/gameStore";
import { getPlayer } from "../../../engine/game";
import { getNationName } from "../../../engine/nations/nations";
import type { CSSProperties, ReactNode } from "react";
import { ConfirmDialog, Empty, NationTag, OvrBadge, Panel, PosBadge, RetirementIcon, ShortlistButton, Stat, Tabs, TrophyIcon } from "../../components/common";
import type { NationalityDecision, Player, Position, ProgressionEntry } from "../../../engine/players/types";
import { getPrimaryNationalityPreference, getSeniorNationCode, getYouthNationCode } from "../../../engine/players/nationality";
import { getCompetitionNameForKind } from "../../competitions";
import "./PlayerOverview.css";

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

function OverviewCard({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`panel min-w-0 p-4 sm:p-5 xl:p-6 ${className}`}>
      <h2 className="mb-4 text-base font-semibold sm:text-lg">{title}</h2>
      {children}
    </section>
  );
}

function RecentGames({ player }: { player: Player }) {
  const hasLegacyCaps = player.caps > 0 || player.u20Caps > 0;

  return (
    <OverviewCard title="Most recent games played" className="lg:col-span-2">
      <div className="overflow-x-auto">
        <table className="player-recent-games w-full text-sm">
          <colgroup>
            <col className="w-[30%]" />
            <col className="w-[18%]" />
            <col className="w-[12%]" />
            <col className="w-[15%]" />
            <col className="w-1/4" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Against</th>
              <th scope="col">Window</th>
              <th scope="col" className="num">Minutes</th>
              <th scope="col">Category</th>
              <th scope="col">Competition</th>
            </tr>
          </thead>
          <tbody>
            {player.recentGames.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-navy-300">
                  {hasLegacyCaps ? "Recent game details are unavailable for this saved game." : "No games played yet."}
                </td>
              </tr>
            ) : [...player.recentGames].reverse().map((game, index) => (
              <tr key={`${game.competitionKind}-${game.opponentNationCode}-${index}`}>
                <td><NationTag code={game.opponentNationCode} label="name" /></td>
                <td className="whitespace-nowrap">{game.windowLabel ?? "—"}</td>
                <td className="num">{game.minutesPlayed}</td>
                <td>{game.category === "u20" ? "U20" : "Senior"}</td>
                <td>{getCompetitionNameForKind(game.competitionKind)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </OverviewCard>
  );
}

function ForceCommitment({ player, secondaryNationality }: { player: Player; secondaryNationality: string }) {
  const forceCommitment = useGameStore(s => s.godForcePlayerCommitment);
  const [pendingNation, setPendingNation] = useState<string | null>(null);

  return (
    <div className="mt-4 border-t border-navy-700 pt-3">
      <p className="mb-2 text-sm text-navy-200">Force commitment</p>
      <div className="flex flex-wrap gap-2">
        {[player.primaryNationality, secondaryNationality].map(code => (
          <button key={code} type="button" className="btn-ghost btn-sm" onClick={() => setPendingNation(code)}>
            Commit to {getNationName(code)}
          </button>
        ))}
      </div>
      {pendingNation && (
        <ConfirmDialog
          title="Force commitment"
          message={`Permanently commit ${getPlayerName(player)} to ${getNationName(pendingNation)}? This cannot be undone.`}
          confirmLabel="Commit player"
          onCancel={() => setPendingNation(null)}
          onConfirm={() => {
            setPendingNation(null);
            forceCommitment(player.id, pendingNation);
          }}
        />
      )}
    </div>
  );
}

function CommitmentMeter({ player, godMode }: { player: Player; godMode: boolean }) {
  const decision: NationalityDecision | null = player.nationalityDecision;
  const secondaryNationality = player.secondaryNationality;
  const hasSecondaryNationality = !!secondaryNationality;
  const forceControls = godMode && !player.isRetired && player.caps === 0 && secondaryNationality && !decision?.commitment
    ? <ForceCommitment key={player.id} player={player} secondaryNationality={secondaryNationality} />
    : null;
  if (hasSecondaryNationality && !decision) {
    return (
      <OverviewCard title="Commitment">
        <p className="text-sm text-navy-300">Commitment information is unavailable.</p>
        {forceControls}
      </OverviewCard>
    );
  }

  const committedNation = decision?.commitment?.nationCode ?? (hasSecondaryNationality ? null : player.primaryNationality);
  const primaryPreference = getPrimaryNationalityPreference(player);
  const rows = secondaryNationality && decision
    ? [
      { code: player.primaryNationality, preference: primaryPreference },
      { code: secondaryNationality, preference: 1 - primaryPreference }
    ]
    : [{ code: player.primaryNationality, preference: 1 }];

  return (
    <OverviewCard title="Commitment">
      <div className="space-y-3">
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
                className="h-1.5 overflow-hidden rounded-full bg-navy-700"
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
      {forceControls}
    </OverviewCard>
  );
}

function PlayerDetails({ player, godMode }: { player: Player; godMode: boolean }) {
  const details = [
    { label: "Primary nationality", value: <NationTag code={player.primaryNationality} label="name" /> },
    { label: "Secondary nationality", value: player.secondaryNationality
      ? <NationTag code={player.secondaryNationality} label="name" />
      : "None" },
    { label: "Senior caps", value: capBreakdown(player.seniorCapsByNation, player.caps, getSeniorNationCode(player), "cap") },
    { label: "Youth caps", value: capBreakdown(player.youthCapsByNation, player.u20Caps, getYouthNationCode(player), "youth cap") }
  ];

  return (
    <OverviewCard title="Details">
      <PlayerMetrics key={`${player.id}-${player.overall}-${player.potential}`} player={player} editable={godMode} />
      <dl className="divide-y divide-navy-700 border-t border-navy-700 text-sm">
        {details.map(({ label, value }) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
            <dt className="text-navy-200">{label}</dt>
            <dd className={`ml-auto flex min-w-0 flex-col items-end gap-1 text-right ${label === "Youth caps" ? "text-navy-200" : ""}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </OverviewCard>
  );
}

const PITCH_POSITIONS: Record<Position, { name: string; x: number; y: number }> = {
  GK: { name: "Goalkeeper", x: 8, y: 50 },
  LB: { name: "Left-Back", x: 24, y: 17 },
  CB: { name: "Center-Back", x: 24, y: 50 },
  RB: { name: "Right-Back", x: 24, y: 83 },
  CDM: { name: "Defensive Midfielder", x: 38, y: 50 },
  LM: { name: "Left Midfielder", x: 50, y: 17 },
  CM: { name: "Central Midfielder", x: 50, y: 50 },
  RM: { name: "Right Midfielder", x: 50, y: 83 },
  CAM: { name: "Attacking Midfielder", x: 63, y: 50 },
  LW: { name: "Left Winger", x: 77, y: 20 },
  RW: { name: "Right Winger", x: 77, y: 80 },
  ST: { name: "Striker", x: 88, y: 50 }
};

function PlayerPositions({ player }: { player: Player }) {
  const positions = [{ position: player.position, overall: player.overall }, ...player.secondPositions];
  const ratings = new Map(positions.map(({ position, overall }) => [position, overall]));

  return (
    <OverviewCard title="Positions" className="player-positions">
      <div className="player-positions-layout">
        <div className="player-pitch" aria-hidden="true">
          <div className="player-pitch-boundary">
            <div className="player-pitch-halfway" />
            <div className="player-pitch-circle" />
            <div className="player-pitch-box left-0 border-l-0" />
            <div className="player-pitch-box right-0 border-r-0" />
          </div>
          {(Object.keys(PITCH_POSITIONS) as Position[]).map(position => {
            const { x, y } = PITCH_POSITIONS[position];
            const rating = ratings.get(position);
            return (
              <div key={position} className="player-pitch-marker" style={{ left: `${x}%`, top: `${y}%` }}>
                {rating === undefined ? (
                  <span className="player-pitch-inactive">{position}</span>
                ) : (
                  <>
                    <span className={`block size-full rounded-full ${position === player.position ? "ring-2 ring-navy-100" : ""}`}>
                      <OvrBadge value={rating} size="pitch" />
                    </span>
                    <span className="player-pitch-label">{position}</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <ul className="min-w-0 divide-y divide-navy-700">
          {positions.map(({ position, overall }) => (
            <li key={position} className="flex items-center gap-2.5 py-2.5 first:pt-0">
              <PosBadge position={position} />
              <div className="min-w-0 flex-1 text-sm">
                <div>{PITCH_POSITIONS[position].name}</div>
                <div className="text-xs text-navy-200">{position === player.position ? "Primary" : "Secondary"}</div>
              </div>
              <OvrBadge value={overall} size="sm" />
            </li>
          ))}
        </ul>
      </div>
    </OverviewCard>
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

function PlayerMetrics({ player, editable }: { player: Player; editable: boolean }) {
  const setRatings = useGameStore(s => s.godSetPlayerRatings);
  const [overall, setOverall] = useState(String(player.overall));
  const [potential, setPotential] = useState(String(player.potential));
  const [error, setError] = useState<string | null>(null);
  const changed = overall !== String(player.overall) || potential !== String(player.potential);
  const metrics = [
    { label: "Age", value: player.age },
    { label: "Overall", value: player.overall, draft: overall, setDraft: setOverall },
    { label: "Potential", value: player.potential, draft: potential, setDraft: setPotential }
  ];
  const fields = (
    <dl className="flex flex-wrap items-end gap-x-6 gap-y-2 sm:gap-x-10">
      {metrics.map(({ label, value, draft, setDraft }) => (
        <div key={label} className="flex flex-col-reverse gap-1">
          <dt className="text-sm text-navy-200">{label}</dt>
          <dd className={`text-3xl font-semibold leading-none tabular-nums sm:text-4xl ${label === "Potential" ? "text-accent-purple-light" : ""}`}>
            {editable && setDraft ? (
              <input
                className="input h-12 w-20 px-1 py-0 text-center text-inherit [font-size:inherit] focus:border-accent-purple"
                aria-label={label}
                inputMode="numeric"
                value={draft}
                onChange={event => {
                  setDraft(event.target.value.replace(/\D/g, ""));
                  setError(null);
                }}
              />
            ) : value}
          </dd>
        </div>
      ))}
    </dl>
  );
  if (!editable) return <div className="mb-4">{fields}</div>;

  return (
    <form className="mb-4" onSubmit={event => {
      event.preventDefault();
      if (!changed || !overall || !potential) return;
      const result = setRatings(player.id, Number(overall), Number(potential));
      setError(result.ok ? null : result.error ?? "Unable to update the player.");
    }}>
      <div className="flex flex-wrap items-center gap-3">
        {fields}
        <button type="submit" className="btn-yellow btn-sm" disabled={!changed || !overall || !potential}>Save ratings</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-accent-yellow">{error}</p>}
    </form>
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
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="grid content-start gap-3 lg:grid-rows-[auto_1fr]">
            <PlayerDetails player={player} godMode={game.world.godMode} />
            <CommitmentMeter player={player} godMode={game.world.godMode} />
          </div>
          <PlayerPositions player={player} />
          <RecentGames player={player} />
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
