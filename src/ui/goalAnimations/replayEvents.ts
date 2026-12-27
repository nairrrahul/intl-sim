import type { GoalEvent, InternationalMatch, MatchGoalInfo, MatchSide } from "../../engine/international/types";
import type { Position } from "../../engine/players/types";
import type { Player } from "./motion";

export function lineup(info: MatchGoalInfo, side: MatchSide, minute: number): Player[] {
  const active = new Map<string, Position>();
  info.startingXI?.[side].forEach((id, i) => active.set(id, info.startingPositions?.[side][i] ?? (i ? "CM" : "GK")));
  for (const sub of info.substitutions ?? []) {
    if (sub.side !== side || sub.minute > minute) continue;
    const role = active.get(sub.offId);
    active.delete(sub.offId);
    // Match the participation intervals in matchEvents.onPitch.
    if (sub.minute < minute) active.set(sub.onId, sub.keeperReplacement ? "GK" : role ?? "CM");
  }
  for (const card of info.cards ?? []) {
    if (card.side === side && card.minute <= minute && card.type !== "yellow") active.delete(card.playerId);
  }
  return Array.from(active, ([id, role]) => ({ id, side, role }));
}

/** List playable events without loading the animation engine.
 * A null entry represents the entire shootout, always played last. */
export function replayEvents(match: InternationalMatch): (GoalEvent | null)[] {
  const info = match.goalInfo;
  const events: (GoalEvent | null)[] = [];
  if (info?.startingXI) {
    for (const goal of info.goals) {
      if (!goal.details) continue;
      const team = lineup(info, goal.side, goal.minute);
      if (team.some(p => p.id === goal.scorerId) && (!goal.assistId || team.some(p => p.id === goal.assistId))) {
        events.push(goal);
      }
    }
  }
  if (match.homePenalties && match.awayPenalties && (match.homePenalties.length || match.awayPenalties.length)) {
    events.push(null);
  }
  return events;
}

export interface ReplayRequest {
  match: InternationalMatch;
  events: (GoalEvent | null)[];
  start: GoalEvent | null | "all";
}
