import { eligibleSquad, teamKey, warningsFor } from "../../../../engine/international/discipline";
import { getUpcomingNationFixtures } from "../../../../engine/international/nationFixtureProjections";
import { useGame, useGameStore } from "../../../../store/gameStore";
import { getPlayersById } from "../../../../engine/players/lookup";
import { getPlayerName } from "../../../../engine/players/display";
import { U20_SUBSTITUTE_COUNT, getU20Candidates } from "../../../../engine/international/squads";
import { getOptimizedViableFormations } from "../../../../engine/international/squads/squadSelection";
import { getSeniorNationCode } from "../../../../engine/players/nationality";
import type { Player } from "../../../../engine/players/types";
import { Empty, Panel, PlayerLink } from "../../../components/common";
import { SquadView } from "../../../components/SquadView";

const playerForView = (player: Player) => ({
  id: player.id, name: getPlayerName(player), shortName: player.commonName || player.lastName,
  position: player.position, overall: player.overall
});

/** A nation's formation, starting XI and substitutes (senior or U20). Formations can only be changed in God Mode. */
export default function NationSquad({ code, team = "senior" }: { code: string; team?: "senior" | "u20" }) {
  const game = useGame();
  const setFormation = useGameStore(s => s.godSetFormation);
  const resetFormation = useGameStore(s => s.godResetFormation);
  const nation = game.world.international.nations[code];
  const squad = team === "senior" ? nation : nation.u20;
  const godMode = game.world.godMode;

  if (team === "u20" && !nation.u20.formed) {
    return (
      <Panel title="U20 Squad">
        <Empty>
          <span className="font-semibold">U20 Squad Cannot be Formed</span>
          <span className="block text-sm text-navy-300 mt-1">
            It needs players aged 20 or under, outside the senior squad, who can fill a full formation and a bench of {U20_SUBSTITUTE_COUNT}.
          </span>
        </Empty>
      </Panel>
    );
  }

  const playersById = getPlayersById(game.world.players);
  const state = game.world.international;
  const discipline = state.discipline?.[teamKey(code, team === "u20")];
  const next = discipline && getUpcomingNationFixtures(state, code, game.world.year, { team, revision: game.revision })[0]?.projection;
  const friendly = next?.kind === "friendly";
  const warnings = next && warningsFor(discipline, next);
  const view = (player: Player) => ({ ...playerForView(player), warned: !!warnings?.[player.id] });
  const resolve = (id: string | null) => id ? playersById.get(id) ?? [] : [];
  const called = { starters: squad.startingXI.flatMap(resolve), bench: squad.substitutes.flatMap(resolve) };
  const available = eligibleSquad(called, squad.formation, squad.overall, friendly ? undefined : discipline);
  const slots = available.starters === called.starters
    ? squad.startingXI.map(id => id && playersById.has(id) ? view(playersById.get(id)!) : null)
    : available.starters.map(view);
  const substitutes = available.bench.map(view);
  const bans = Object.entries(discipline?.bans ?? {});
  const activePlayers = game.world.players.filter(player => !player.isRetired && getSeniorNationCode(player) === code);
  const viable = getOptimizedViableFormations(
    team === "senior" ? activePlayers : getU20Candidates(activePlayers, nation), team
  );
  const note = squad.formationLocked
    ? "This formation was set manually (God Mode)."
    : "The formation with the highest-rated starting XI is chosen automatically.";

  return <div className="space-y-4">
    {bans.length > 0 && <Panel title="Competitive suspensions">
      <div className="p-3 space-y-2 text-sm">
        {bans.map(([id, ban]) => <div key={id} className="flex flex-wrap gap-2">
          <PlayerLink id={id} name={playersById.has(id) ? getPlayerName(playersById.get(id)!) : id} />
          <span className="text-navy-300">{ban.reason === "yellow" ? "Yellow card accumulation" :
            ban.reason === "red" ? "Straight red" : "Second yellow"}</span>
          <span className="ml-auto text-red-400">{ban.remaining} {ban.remaining === 1 ? "match" : "matches"} left</span>
        </div>)}
        <p className="text-xs text-navy-300">{friendly ? "Players are eligible for the upcoming friendly." :
          `Showing the available XI for competitive play. Preferred XI OVR ${squad.overall}.`}</p>
      </div>
    </Panel>}
    <SquadView
      formation={squad.formation}
      overall={available.overall}
      viableFormations={new Map(viable.map(option => [option.formation, option.overall]))}
      slots={slots}
      substitutes={substitutes}
      onSelectFormation={godMode ? formation => setFormation(code, formation, team) : undefined}
      reset={godMode && squad.formationLocked ? { label: "Back to automatic", onClick: () => resetFormation(code, team) } : undefined}
      formationNote={godMode ? note : note + " Enable God Mode to choose a different one."}
      linkPlayers
    />
  </div>;
}
