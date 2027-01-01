import { useState } from "react";
import type { ReactNode } from "react";
import { useParams } from "react-router-dom";
import { seasonDisplay } from "../../../engine/config";
import { teamKey } from "../../../engine/international/discipline";
import { getPlayer } from "../../../engine/game";
import { getPlayerName } from "../../../engine/players/display";
import { getSeniorNationCode, getYouthNationCode } from "../../../engine/players/nationality";
import type { Player, Position } from "../../../engine/players/types";
import { useGame, useGameStore } from "../../../store/gameStore";
import { Empty, NationTag, OvrBadge, Panel, PosBadge, RetirementIcon, ShortlistButton, Stat, Tabs } from "../../components/common";
import { OverviewCard } from "./OverviewCard";
import { CommitmentMeter } from "./PlayerCommitment";
import { PlayerProgression, PlayerSeasonHistory } from "./PlayerProgression";
import { RecentGames } from "./PlayerRecentGames";
import "./PlayerOverview.css";

type Tab = "overview" | "progression" | "history";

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

function PlayerDetails({ player, godMode }: { player: Player; godMode: boolean }) {
  const discipline = useGame().world.international.discipline;
  const details = [
    ...(["senior", "u20", "olympics"] as const).flatMap(team => {
      const code = team !== "senior" ? getYouthNationCode(player) : getSeniorNationCode(player);
      const ban = discipline?.[teamKey(code, team)]?.bans[player.id];
      return ban ? [{ label: team === "olympics" ? "Olympic suspension" : team === "u20" ? "U20 suspension" : "Senior suspension",
        value: <span className="text-red-400">{ban.remaining} competitive {ban.remaining === 1 ? "match" : "matches"} left</span> }] : [];
    }),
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
      setError(result.ok ? null : result.error);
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

  const retiringThisSeason = !player.isRetired && player.retirementYear === game.world.year;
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

      {tab === "progression" && <PlayerProgression progression={player.progression} />}
      {tab === "history" && <PlayerSeasonHistory player={player} />}
    </div>
  );
}
