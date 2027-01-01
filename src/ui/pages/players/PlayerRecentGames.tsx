import type { Player } from "../../../engine/players/types";
import { DisciplineCard } from "../../components/DisciplineCard";
import { NationTag } from "../../components/common";
import { getCompetitionNameForKind } from "../../competitions";
import { OverviewCard } from "./OverviewCard";

export function RecentGames({ player }: { player: Player }) {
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
                <td className="num">{game.card && <DisciplineCard type={game.card} />}{game.minutesPlayed}</td>
                <td>{game.category === "olympics" ? "U23" : game.category === "u20" ? "U20" : "Senior"}</td>
                <td>{getCompetitionNameForKind(game.competitionKind)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </OverviewCard>
  );
}
