import type { CardEvent, GoalEvent, InternationalMatch, MatchSide, SubstitutionEvent } from "../engine/international/types";
import type { MatchModalOptions } from "../engine/world/world";

type SubstitutionWindow = {
  type: "substitution";
  minute: number;
  home: SubstitutionEvent[];
  away: SubstitutionEvent[];
};

export type TimelineEvent =
  | { type: "card"; minute: number; side: MatchSide; card: CardEvent }
  | SubstitutionWindow
  | { type: "goal"; minute: number; side: MatchSide; goal: GoalEvent };

type MatchTimeline = {
  firstHalf: TimelineEvent[];
  secondHalf: TimelineEvent[];
  firstExtraTime: TimelineEvent[];
  secondExtraTime: TimelineEvent[];
  hasExtraTime: boolean;
  totalEvents: number;
};

/** Filter only at display time. Stable sorting keeps bookings before penalty goals. */
export function buildTimeline(match: InternationalMatch, options: Pick<MatchModalOptions, "viewYellowCards" | "viewAllSubstitutions">): MatchTimeline {
  const goals = match.goalInfo?.goals ?? [];
  const cards = (match.goalInfo?.cards ?? []).filter(card => options.viewYellowCards || card.type !== "yellow");
  const windows = new Map<number, SubstitutionWindow>();
  for (const sub of match.goalInfo?.substitutions ?? []) {
    const visible = options.viewAllSubstitutions || sub.keeperReplacement ||
      goals.some(goal => goal.side === sub.side && (goal.scorerId === sub.onId || goal.assistId === sub.onId)) ||
      cards.some(card => card.side === sub.side && card.playerId === sub.onId);
    if (!visible) continue;
    let group = windows.get(sub.minute);
    if (!group) {
      group = { type: "substitution", minute: sub.minute, home: [], away: [] };
      windows.set(sub.minute, group);
    }
    group[sub.side].push(sub);
  }
  const events: TimelineEvent[] = [
    ...windows.values(),
    ...cards.map(card => ({ type: "card" as const, minute: card.minute, side: card.side, card })),
    ...goals.map(goal => ({ type: "goal" as const, minute: goal.minute, side: goal.side, goal }))
  ].sort((a, b) => a.minute - b.minute);
  const firstHalf = events.filter(e => e.minute >= 1 && e.minute <= 45);
  const secondHalf = events.filter(e => e.minute >= 46 && e.minute <= 90);
  const firstExtraTime = events.filter(e => e.minute >= 91 && e.minute <= 105);
  const secondExtraTime = events.filter(e => e.minute >= 106);

  return {
    firstHalf,
    secondHalf,
    firstExtraTime,
    secondExtraTime,
    hasExtraTime: match.goalInfo?.duration === 120 || !!match.homePenalties?.length ||
      firstExtraTime.length > 0 || secondExtraTime.length > 0,
    totalEvents: events.length
  };
}
