import type { Player } from "../players/types";
import { POSITION_GROUP } from "../players/positions";
import { getFormationRequirements } from "../players/formations";
import { averageOverall, selectOptimizedSquad } from "./squads/squadSelection";
import type { MatchSquad } from "./matchEvents";
import type { CardEvent, InternationalMatch, InternationalState, MatchSide, TeamDiscipline } from "./types";

export function teamKey(code: string, youth: boolean) {
  return youth ? code + "-u20" : code;
}

function scope(match: InternationalMatch) {
  const league = match.nationsLeagueInfo;
  if (league) return { phase: "league", edition: league.leagueId };
  const info = match.competitionInformation;
  if (!info) return { phase: match.kind, edition: String(match.windowInfo?.windowYear) };
  return {
    phase: info.competitionName + (info.finalsInfo ? "-finals" : "-qualifying"),
    edition: String(info.tournamentYear)
  };
}

export function warningsFor(team: TeamDiscipline | undefined, match: InternationalMatch) {
  const { phase, edition } = scope(match);
  const record = team?.warnings[phase];
  return record?.edition === edition ? record.players : undefined;
}

// Called after the fixture. Serve old bans before adding any earned today, even
// if the suspended player wasn't called up for this window.
export function recordDiscipline(state: Pick<InternationalState, "discipline">, match: InternationalMatch, side: MatchSide,
  youth: boolean, cards: CardEvent[], arenaQuarterFinal?: boolean) {
  if (match.kind === "friendly") return;
  const teams = state.discipline ??= {};
  const team = teams[teamKey(match[side], youth)] ??= { bans: {}, warnings: {} };
  const { bans, warnings } = team;
  for (const id in bans) if (--bans[id].remaining === 0) delete bans[id];

  const { phase, edition } = arenaQuarterFinal === undefined ? scope(match) : { phase: "arena", edition: "current" };
  if (warnings[phase]?.edition !== edition) warnings[phase] = { edition, players: {} };
  const booked = warnings[phase].players;
  for (const card of cards) {
    if (card.side !== side) continue;
    const id = card.playerId;
    if (card.type === "yellow") {
      // The pair producing a dismissal does not count towards accumulation.
      if (cards.some(other => other.side === side && other.playerId === id && other.type === "secondYellow")) continue;
      if (!booked[id]) {
        booked[id] = true;
        continue;
      }
      delete booked[id];
    }
    card.ban = card.type === "red" ? 2 : 1;
    bans[id] = { remaining: card.ban, reason: card.type };
  }
  if (arenaQuarterFinal || match.competitionInformation?.finalsInfo?.knockoutMatchId?.startsWith("QF")) delete warnings[phase];
}

// Work only with the called-up players. Never change the saved preferred XI.
export function eligibleSquad<P extends Pick<Player, "id" | "overall" | "position" | "secondPositions">>(
  squad: MatchSquad<P>, formation: string, overall: number, team?: TeamDiscipline) {
  const positions = squad.positions ?? getFormationRequirements(formation);
  const bans = team?.bans;
  if (!bans || !Object.keys(bans).length) return { starters: squad.starters, positions, bench: squad.bench, overall };
  const eligible = (player: P) => !bans[player.id];
  const bench = squad.bench.filter(eligible);
  if (squad.starters.every(eligible)) return { starters: squad.starters, positions, bench, overall };

  const pool = squad.starters.filter(eligible).concat(bench);
  const selection = selectOptimizedSquad(pool, formation, "xi");
  const slots = getFormationRequirements(formation);
  const picks = selection?.startingXI ?? slots.map(() => null);
  const remaining = pool.filter(player => !picks.some(pick => pick?.player === player));
  // A small squad may lack a specialist. Prefer an outfielder from the same line.
  for (let i = 0; i < slots.length; i++) {
    if (picks[i]) continue;
    let best = -1;
    let score = -Infinity;
    for (const [index, player] of remaining.entries()) {
      const value = player.overall + (POSITION_GROUP[player.position] === POSITION_GROUP[slots[i]] ? 100 : 0)
        - (player.position === "GK" ? 200 : 0);
      if (value > score) { best = index; score = value; }
    }
    if (best < 0) break;
    const [player] = remaining.splice(best, 1);
    picks[i] = { player, position: slots[i], overall: Math.max(1, player.overall - 10) };
  }
  return {
    starters: picks.flatMap(pick => pick ? [pick.player] : []),
    positions: picks.every(Boolean) ? slots : slots.filter((_, index) => picks[index]),
    bench: remaining, overall: averageOverall(picks)
  };
}
