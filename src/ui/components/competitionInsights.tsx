import { useMemo } from "react";
import { useGame } from "../../store/gameStore";
import { getPlayersById } from "../../engine/players/lookup";
import { getPlayerName } from "../../engine/players/display";
import { getActualRanking, getPredictedRanking, getStatLeaders } from "../../engine/international/editionInsights";
import type { CompetitionKey, CupEditionLike } from "../../engine/international/editionInsights";
import type { PredictedTier, StatLeader } from "../../engine/international/types";
import { Empty, NationTag, Panel, PlayerLink } from "./common";
import { FlagIcon } from "./FlagIcon";

/** A finished edition's frozen predictions/stats, or live ones while it is in progress. */
function useInsights(competition: CompetitionKey, edition: CupEditionLike) {
  const game = useGame();
  const state = game.world.international;
  const playersById = getPlayersById(game.world.players);
  const frozenLeaders = edition.statLeaders;
  // Live results change with every simulated match; frozen ones never do.
  const liveKey = frozenLeaders ? 0 : game.revision;
  const ranking = getPredictedRanking(edition);
  const actualRanking = getActualRanking(edition);
  const leaders = useMemo(() => frozenLeaders ?? getStatLeaders(state, competition, edition, playersById),
    [state, competition, edition, playersById, liveKey, frozenLeaders]);
  return { ranking, actualRanking, leaders, playersById };
}

function RankingTable(props: { ranking: PredictedTier[] }) {
  let place = 0;
  return (
    <table className="tbl">
      {props.ranking.map(tier => (
        <tbody key={tier.label}>
          <tr><th colSpan={2} className="bg-navy-900 text-xs uppercase tracking-wider text-navy-300 !py-1.5">{tier.label}</th></tr>
          {tier.teams.map(code => (
            <tr key={code}>
              <td className="w-14 text-center tabular-nums text-navy-200">{++place}</td>
              <td><NationTag code={code} label="name" /></td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

/** Predicted final standings: every match is simulated from the draw using team overall (world ranking breaks ties). */
export function PredictionsTab(props: { competition: CompetitionKey; edition: CupEditionLike }) {
  const { ranking, actualRanking } = useInsights(props.competition, props.edition);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel title="Predicted results">
        <RankingTable ranking={ranking} />
      </Panel>
      <Panel title="Actual results">
        {!actualRanking ? <Empty>Actual results are available once the tournament is complete.</Empty> : (
          <>
            <RankingTable ranking={actualRanking} />
          </>
        )}
      </Panel>
    </div>
  );
}

function LeaderPanel(props: { title: string; valueLabel: string; leaders: StatLeader[]; playersById: Map<string, { firstName: string; lastName: string; commonName: string | null }> }) {
  return (
    <Panel title={props.title}>
      {props.leaders.length === 0 ? <Empty>None yet.</Empty> : (
        <table className="tbl">
          <thead><tr><th className="w-10 text-center">#</th><th>Player</th><th className="num">GP</th><th className="num">{props.valueLabel}</th></tr></thead>
          <tbody>
            {props.leaders.map((leader, index) => {
              const player = props.playersById.get(leader.playerId);
              return (
                <tr key={leader.playerId}>
                  <td className="text-center tabular-nums text-navy-200">{index + 1}</td>
                  <td>
                    <span className="inline-flex items-center gap-2">
                      <NationTag code={leader.nation} />
                      {player ? <PlayerLink id={leader.playerId} name={getPlayerName(player)} /> : <span className="text-navy-300">Unknown player</span>}
                    </span>
                  </td>
                  <td className="num text-navy-200">{leader.games}</td>
                  <td className="num font-semibold">{leader.value}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

/** Top 10 goals, assists and clean sheets (ties: fewer games, then player overall, then team world ranking). */
export function StatsTab(props: { competition: CompetitionKey; edition: CupEditionLike }) {
  const { leaders, playersById } = useInsights(props.competition, props.edition);
  return (
    <div className="grid gap-6 xl:grid-cols-3 md:grid-cols-2">
      <LeaderPanel title="Most goals" valueLabel="Goals" leaders={leaders.goals} playersById={playersById} />
      <LeaderPanel title="Most assists" valueLabel="Assists" leaders={leaders.assists} playersById={playersById} />
      {leaders.yellowCards && <LeaderPanel title="Most yellow cards" valueLabel="Yellows" leaders={leaders.yellowCards} playersById={playersById} />}
      {leaders.redCards && <LeaderPanel title="Most red cards" valueLabel="Reds" leaders={leaders.redCards} playersById={playersById} />}
      <LeaderPanel title="Most clean sheets" valueLabel="Clean sheets" leaders={leaders.cleanSheets} playersById={playersById} />
    </div>
  );
}

/** The golden boot winner of an edition: "[flag] Player Name (N)". */
export function GoldenBoot(props: { competition: CompetitionKey; edition: CupEditionLike }) {
  const { leaders, playersById } = useInsights(props.competition, props.edition);
  const top = leaders.goals[0];
  const player = top && playersById.get(top.playerId);
  if (!top) return <span className="text-navy-400">–</span>;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <FlagIcon code={top.nation} />
      {player ? <PlayerLink id={top.playerId} name={getPlayerName(player)} /> : <span className="text-navy-300">Unknown player</span>}
      <span className="text-navy-300">({top.value})</span>
    </span>
  );
}
