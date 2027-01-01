import { FORMATIONS } from "../../players/formations";
import { POSITION_GROUP } from "../../players/positions";
import type { World } from "../../world/world";
import { createOptimizedSquadSelector } from "../squads/squadSelection";
import { seniorCareers } from "./playerRecords";

/** The assignment solver expects integer ratings up to 99. Keep the real peak separate for display. */
export function allTimeSquads(world: World, code: string) {
  const { careers } = seniorCareers(world, code);
  const candidates = careers.map(career => {
    const { player, peak, caps, goals, assists, cleanSheets, trophies, awards, tournamentGames } = career;
    const group = POSITION_GROUP[player.position];
    const production = group === "GK" ? cleanSheets / 40
      : (goals + assists) / ({ DEF: 15, MID: 35, FWD: 55 }[group]);
    const overall = Math.min(99, Math.round(peak * 0.60 + 15 * Math.min(1, caps / 100)
      + 10 * Math.min(1, production) + 5 * Math.min(1, tournamentGames / 25)
      + 6 * Math.min(1, trophies / 3) + 4 * Math.min(1, awards / 3)));
    const secondPositions = player.secondPositions.map(other => ({
      position: other.position, overall: Math.max(1, overall - Math.max(0, player.overall - other.overall))
    }));
    return { career, position: player.position, overall, secondPositions };
  }).sort((a,b) => b.career.caps - a.career.caps || b.career.peak - a.career.peak ||
    a.career.player.id.localeCompare(b.career.player.id));

  const select = createOptimizedSquadSelector(candidates, "xi");
  return Object.keys(FORMATIONS).map(formation => {
    const { startingXI } = select(formation)!;
    const count = startingXI.filter(Boolean).length;
    const score = startingXI.reduce((total, slot) => total + (slot?.overall ?? 0), 0);
    return { formation, count, score, slots: startingXI.map(slot => slot?.player.career) };
  }).sort((a,b) => b.count - a.count || b.score - a.score);
}
