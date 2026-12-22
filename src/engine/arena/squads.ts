import { averageOverall, rankByOverall, selectBestStartingXI } from "../international/squads";
import { getFormationRequirements } from "../players/formations";
import type { SquadFileRoster } from "../save/squadFile";
import type { ArenaTeam } from "./types";

export function getArenaMatchSquad(squad: SquadFileRoster) {
  return {
    starters: squad.startingXI.flatMap(slot => slot.player ?? []),
    bench: squad.substitutes
  };
}

export function setArenaFormation(team: ArenaTeam, formation: string | null): boolean {
  if (!team.squad) return false;
  const imported = team.importedSquad ?? { squad: team.squad, overall: team.overall };
  if (!formation || formation === imported.squad.formation) {
    if (!team.importedSquad) return false;
    team.squad = imported.squad;
    team.overall = imported.overall;
    delete team.importedSquad;
    return true;
  }

  const requirements = getFormationRequirements(formation);
  if (!requirements.length || formation === team.squad.formation) return false;
  const { starters, bench } = getArenaMatchSquad(imported.squad);
  const roster = [...starters, ...bench];
  const ranked = rankByOverall(roster);
  const xi = selectBestStartingXI(roster, formation, ranked);
  if (!xi) return false;

  const selected = new Set(xi);
  const overall = averageOverall(xi);
  team.importedSquad = imported;
  team.squad = {
    ...imported.squad, formation, overall,
    startingXI: xi.map((player, index) => ({ slot: requirements[index], player })),
    substitutes: ranked.filter(player => !selected.has(player))
  };
  team.overall = overall;
  return true;
}
