import { useGame, useGameStore } from "../../../../store/gameStore";
import { getPlayersById } from "../../../../engine/players/lookup";
import { getPlayerName } from "../../../../engine/players/display";
import { U20_SUBSTITUTE_COUNT, getU20Candidates } from "../../../../engine/international/squads";
import { getOptimizedViableFormations } from "../../../../engine/international/squads/squadSelection";
import { getSeniorNationCode } from "../../../../engine/players/nationality";
import type { Player } from "../../../../engine/players/types";
import { Empty, Panel } from "../../../components/common";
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
  const slots = squad.startingXI.map(id => {
    const player = id ? playersById.get(id) : undefined;
    return player ? playerForView(player) : null;
  });
  const substitutes = squad.substitutes.flatMap(id => {
    const player = playersById.get(id);
    return player ? [playerForView(player)] : [];
  });
  const activePlayers = game.world.players.filter(player => !player.isRetired && getSeniorNationCode(player) === code);
  const viable = getOptimizedViableFormations(
    team === "senior" ? activePlayers : getU20Candidates(activePlayers, nation), team
  );
  const note = squad.formationLocked
    ? "This formation was set manually (God Mode)."
    : "The formation with the highest-rated starting XI is chosen automatically.";

  return <SquadView
    formation={squad.formation}
    overall={squad.overall}
    viableFormations={new Map(viable.map(option => [option.formation, option.overall]))}
    slots={slots}
    substitutes={substitutes}
    onSelectFormation={godMode ? formation => setFormation(code, formation, team) : undefined}
    reset={godMode && squad.formationLocked ? { label: "Back to automatic", onClick: () => resetFormation(code, team) } : undefined}
    formationNote={godMode ? note : note + " Enable God Mode to choose a different one."}
    linkPlayers
  />;
}
