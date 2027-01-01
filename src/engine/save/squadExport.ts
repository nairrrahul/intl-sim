import { getActiveWindow } from "../international/calendar/windows";
import { getNationName } from "../nations/nations";
import { getPlayerName } from "../players/display";
import { getFormationRequirements } from "../players/formations";
import { getPlayersById } from "../players/lookup";
import type { SquadState } from "../international/types";
import type { World } from "../world/world";
import { exportTimestamp } from "./exportTimestamp";

import type { SquadFile, SquadFilePlayer, SquadFileRoster } from "./squadFile";

export function exportSeniorSquads(world: World): Required<SquadFile> {
  const playersById = getPlayersById(world.players);
  function playerDetails(id: string | null): SquadFilePlayer | null {
    const player = id ? playersById.get(id) : undefined;
    if (!player) return null;
    return {
      id: player.id,
      name: getPlayerName(player),
      age: player.age,
      position: player.position,
      overall: player.overall,
      potential: player.potential,
      secondPositions: player.secondPositions.map(position => ({ ...position }))
    };
  }

  function squadDetails(code: string, squad: Pick<SquadState, "formation" | "overall" | "startingXI" | "substitutes">): SquadFileRoster {
    const slots = getFormationRequirements(squad.formation);
    return {
      nationCode: code,
      nationName: getNationName(code),
      formation: squad.formation,
      overall: squad.overall,
      startingXI: squad.startingXI.map((id, index) => ({ slot: slots[index] ?? null, player: playerDetails(id) })),
      substitutes: squad.substitutes.map(playerDetails).filter(player => player !== null)
    };
  }
  const nations = Object.values(world.international.nations).sort((a, b) => a.code.localeCompare(b.code));
  return {
    seasonYear: world.year,
    window: getActiveWindow(world.international.windows)?.label ?? null,
    squads: nations.map(nation => squadDetails(nation.code, nation)),
    olympicSquads: world.international.olympics.editions.filter(edition => edition.year === world.year)
      .flatMap(edition => edition.teams.map(code => squadDetails(code, edition.squads[code]))),
    u20Squads: nations.filter(nation => nation.u20.formed).map(nation => squadDetails(nation.code, nation.u20))
  };
}

export function seniorSquadsFilename(date = new Date()): string {
  return `squads_${exportTimestamp(date)}.squads.json`;
}
