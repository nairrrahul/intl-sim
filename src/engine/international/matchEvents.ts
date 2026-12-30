import { generateGoalDetails } from "./goalDetails";
import { canPlayPosition } from "../players/formations";
import { shuffleInPlace, shuffledCopy, weightedPick, weightedPickBy, randInt, random, seededRandom, seedFromString } from "../shared/random";
import type { Shootout } from "../match/types";
import type { Player, Position } from "../players/types";
import type { CardEvent, GoalEvent, MatchSide, SubstitutionEvent } from "./types";

type MatchPlayer = Pick<Player, "id" | "position" | "overall"> & Partial<Pick<Player, "secondPositions">>;

/** The players a nation brought to a match: the starting XI and the substitutes' bench. */
export interface MatchSquad<P extends MatchPlayer = Player> {
  starters: P[];
  positions?: readonly (Position | null)[];
  bench: P[];
}

export interface MatchDetails<P extends MatchPlayer = Player> {
  duration: 90 | 120;
  goals: GoalEvent[];
  cards: CardEvent[];
  /** All substitutions, including those hidden in the short report. */
  substitutions: SubstitutionEvent[];
  /** Everyone who played: the starters plus every substitute who came on. */
  appearances: Record<MatchSide, P[]>;
  /** Minutes aligned by index with `appearances` for each side. */
  minutesPlayed: Record<MatchSide, number[]>;
  /** The goalkeeper credited with a clean sheet, per side. */
  cleanSheets: Record<MatchSide, P | null>;
}

/** Extra substitutions per side, grouped into "substitution windows" (several changes in one minute). */
const MAX_EXTRA_SUBSTITUTIONS = 3;
const MAX_EXTRA_WINDOWS = 2;
const EXTRA_WINDOW_FIRST_MINUTE = 60;
const EXTRA_WINDOW_LAST_MINUTE = 89;

const MATCH_MINUTES = 90;
const EXTRA_TIME_MATCH_MINUTES = 120;
const REGULATION_MINUTES = Array.from({ length: MATCH_MINUTES }, (_, index) => index + 1);
const EXTRA_TIME_MINUTES = Array.from(
  { length: EXTRA_TIME_MATCH_MINUTES - MATCH_MINUTES }, (_, index) => MATCH_MINUTES + index + 1
);
const FIRST_SUBSTITUTION_MINUTE = 46;
const LAST_SUBSTITUTION_MINUTE = 88;

/** How many substitutions a side makes (weighted). */
const SUBSTITUTION_COUNTS: [number, number][] = [[3, 25], [4, 30], [5, 45]];

/** Chance a goal is a penalty (penalties have no assister). */
const PENALTY_CHANCE = 0.1;

// Conditional on a non-penalty goal. Averaged over the scoring mix, about 1 in 30.
const FREE_KICK_CHANCE: Record<Position, number> = {
  CAM: 0.07, CM: 0.06, CDM: 0.04, LW: 0.05, RW: 0.05, LM: 0.05, RM: 0.05,
  ST: 0.022, LB: 0.025, RB: 0.025, CB: 0.003, GK: 0
};

/** Substitutes are less likely to be the one involved in a goal than a starter in the same position. */
const SUBSTITUTE_FACTOR = 0.75;

/** Relative chance a player in each position scores a given goal. */
const SCORING_WEIGHT: Record<Position, number> = {
  ST: 10, RW: 6, LW: 6, CAM: 5, RM: 4, LM: 4, CM: 3, CDM: 1.5, CB: 1.5, RB: 1.2, LB: 1.2, GK: 0
};

/** Relative chance a player in each position assists a given goal. */
const ASSIST_WEIGHT: Record<Position, number> = {
  RW: 8, LW: 8, CAM: 8, RM: 6, LM: 6, CM: 6, ST: 4, RB: 4, LB: 4, CDM: 3, CB: 1.5, GK: 0.02
};

interface PlannedSubstitution<P extends MatchPlayer> {
  minute: number;
  off: P;
  on: P;
}

/** Pair substitutes with the roles they will inherit, including in extra windows. */
function planSubstitutions<P extends MatchPlayer>(squad: MatchSquad<P>): PlannedSubstitution<P>[] {
  const count = weightedPick(SUBSTITUTION_COUNTS) ?? 3;
  const availableOff = squad.starters.map((off, i) => ({ off, role: squad.positions?.[i] ?? off.position }))
    .filter(({ off, role }) => off.position !== "GK" && role !== "GK");
  const availableOn = squad.bench.filter(on => on.position !== "GK");
  const minutes = Array.from({ length: Math.min(count, availableOff.length, availableOn.length) }, () =>
    randInt(FIRST_SUBSTITUTION_MINUTE, LAST_SUBSTITUTION_MINUTE)
  );
  const extra = randInt(0, MAX_EXTRA_SUBSTITUTIONS);
  if (extra) {
    const windows = Array.from({ length: randInt(1, MAX_EXTRA_WINDOWS) },
      () => randInt(EXTRA_WINDOW_FIRST_MINUTE, EXTRA_WINDOW_LAST_MINUTE));
    for (let i = 0; i < extra; i++) minutes.push(windows[i % windows.length]);
  }

  // Reserve like-for-like changes first, then use the same eligibility rules as the XI.
  // If no one can cover a remaining role, leave that change unused.
  shuffleInPlace(availableOff);
  shuffleInPlace(availableOn);
  const plan: PlannedSubstitution<P>[] = [];
  for (const exact of [true, false]) {
    for (let i = availableOff.length - 1; i >= 0 && plan.length < minutes.length; i--) {
      const { off, role } = availableOff[i];
      const index = availableOn.findIndex(on => exact ? on.position === role :
        canPlayPosition(on.position, role) || on.secondPositions?.some(other => canPlayPosition(other.position, role)));
      if (index < 0) continue;
      const [on] = availableOn.splice(index, 1);
      availableOff.splice(i, 1);
      plan.push({ minute: minutes[plan.length], off, on });
    }
  }
  return plan.sort((a, b) => a.minute - b.minute);
}

// Helper to get a random number from an exponential distribution
function randomExponentialInt(): number {
  const ZERO_GOALS_FACTOR = 0.4;
  const lambda = -Math.log(ZERO_GOALS_FACTOR);
  const u = random();

  return Math.floor(-Math.log(1 - u) / lambda);
}

function getExtraTimeGoals(goalDelta: number, count: number, randInt: number) : number {
  if(randInt == 0) {
    return randInt;
  } else {
    if(count % 2 == 0) {
      return Math.min(count, Math.max(goalDelta,randInt * 2));
    } else {
      return Math.min(count, Math.max(goalDelta,randInt % 2 == 0 ? randInt + 1 : randInt));
    }
  }
}

function sampleGoalMinutes(minutes: readonly number[], count: number): number[] {
  // Partial Fisher-Yates. Avoid shuffling 120 minutes for a handful of goals.
  if (!count) return [];
  const pool = minutes.slice();
  for (let i = 0; i < Math.min(count, pool.length); i++) {
    const j = randInt(i, pool.length - 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (let i = minutes.length; i < count; i++) pool.push(pool[i % minutes.length]);
  pool.length = count;
  return pool.sort((a, b) => a - b);
}

/** Within each period, shuffle its minutes and take the first entries, repeating only if necessary. */
function pickGoalMinutes(homeGoals: number, awayGoals: number, isKnockout: boolean): { goalMinutes: number[]; extraTimeGoals: number } {
  const count = homeGoals + awayGoals;
  const goalDelta = Math.abs(homeGoals - awayGoals);
  const randomExpValue = randomExponentialInt();
  const extraTimeGoals = isKnockout ? getExtraTimeGoals(goalDelta, count, randomExpValue) : 0;
  const regulation = sampleGoalMinutes(REGULATION_MINUTES, count - extraTimeGoals);
  const extra = sampleGoalMinutes(EXTRA_TIME_MINUTES, extraTimeGoals);
  return { goalMinutes: [...regulation, ...extra], extraTimeGoals };
}

// Build the participation intervals once, in starter then bench order. Keep
// appearance records in substitution order for caps and nationality commitments.
function participation<P extends MatchPlayer>({ squad, plan, sentOff }: SideDraft<P>, duration: number) {
  const { starters, bench } = squad;
  const players = starters.slice();
  const minutes = new Array<number>(players.length).fill(duration);
  const left = new Array<number>(starters.length + bench.length).fill(Infinity);
  const entered = new Array<number>(bench.length).fill(Infinity);
  for (const { off, on, minute } of plan) {
    const offIndex = starters.indexOf(off);
    left[offIndex] = minutes[offIndex] = minute;
    entered[bench.indexOf(on)] = minute;
    players.push(on);
    minutes.push(duration - minute);
  }
  for (const card of sentOff) {
    const index = players.findIndex(p => p.id === card.playerId);
    const slot = index < starters.length ? index : starters.length + bench.indexOf(players[index]);
    left[slot] = card.minute;
    minutes[index] = card.minute - (index < starters.length ? 0 : plan[index - starters.length].minute);
  }

  function onPitch(minute: number): P[] {
    const result: P[] = [];
    for (let i = 0; i < starters.length; i++) {
      if (minute < left[i]) result.push(starters[i]);
    }
    for (let i = 0; i < bench.length; i++) {
      if (entered[i] < minute && minute < left[starters.length + i]) result.push(bench[i]);
    }
    return result;
  }
  return { players, minutes, onPitch };
}

function pickInvolved<P extends MatchPlayer>(
  candidates: P[],
  weights: Record<Position, number>,
  squad: MatchSquad<P>
): P | null {
  return weightedPickBy(candidates, player => {
    const substituteFactor = squad.starters.includes(player) ? 1 : SUBSTITUTE_FACTOR;
    return weights[player.position] * substituteFactor;
  });
}

interface SideDraft<P extends MatchPlayer> {
  squad: MatchSquad<P>;
  plan: PlannedSubstitution<P>[];
  sentOff: CardEvent[];
  penalty: number;
}

const STRAIGHT_RED_CHANCE = 0.015; // Per side before match intensity.
const SECOND_YELLOW_WEIGHT = 0.075; // Relative booking weight after a first yellow.

const CARD_WEIGHT: Record<Position, number> = {
  GK: 0.15, CB: 1.35, RB: 1.2, LB: 1.2, CDM: 1.5, CM: 1.1, RM: 1, LM: 1,
  CAM: 0.85, RW: 0.75, LW: 0.75, ST: 0.8
};

function planSide<P extends MatchPlayer>(squad: MatchSquad<P>, side: MatchSide, cards: CardEvent[],
  intensity: number): SideDraft<P> {
  const plan = planSubstitutions(squad);
  const draft: SideDraft<P> = { squad, plan, sentOff: [], penalty: 0 };
  const minutes: number[] = [];
  for (let i = 0; i < 6; i++) {
    if (random() < intensity / 3) minutes.push(1 + Math.floor(90 * random() ** 0.8));
  }
  const straight = random() < STRAIGHT_RED_CHANCE * intensity ? randInt(1, 90) : 0;
  if (straight && !minutes.includes(straight)) minutes.push(straight);
  if (!minutes.length) return draft;
  minutes.sort((a, b) => a - b);
  const active = squad.starters.slice();
  const booked: P[] = [];
  let cursor = 0;
  for (const minute of minutes) {
    while (cursor < plan.length && plan[cursor].minute <= minute) {
      const sub = plan[cursor++];
      const index = active.indexOf(sub.off);
      if (index >= 0) active[index] = sub.on;
    }
    if (active.length <= 7) break;
    const red = minute === straight && !draft.sentOff.some(c => c.type === "red");
    const justChanged = cursor > 0 && plan[cursor - 1].minute === minute;
    const player = weightedPickBy(active, p => {
      if (justChanged && plan.some(sub => sub.on === p && sub.minute === minute)) return 0;
      return CARD_WEIGHT[p.position] * (booked.includes(p) ? (red ? 0 : SECOND_YELLOW_WEIGHT) : 1);
    });
    if (!player) continue;
    const type = red ? "red" : booked.includes(player) ? "secondYellow" : "yellow";
    const card: CardEvent = { minute, side, playerId: player.id, type };
    cards.push(card);
    if (type === "yellow") {
      booked.push(player);
      continue;
    }
    draft.sentOff.push(card);
    draft.penalty += 8 * (90 - minute) / 90;
    active.splice(active.indexOf(player), 1);
    const cancel = plan.findIndex(s => s.off === player);
    if (cancel >= 0) plan.splice(cancel, 1);
    if (player.position === "GK") {
      const keeper = squad.bench.find(p => p.position === "GK" && !plan.some(s => s.on === p));
      const off = active.find(p => squad.starters.includes(p) && !plan.some(s => s.off === p));
      if (keeper && off) plan.splice(cursor, 0, { minute, on: keeper, off });
    }
  }
  return draft;
}

export function planMatch<P extends MatchPlayer>(home: MatchSquad<P>, away: MatchSquad<P>,
  friendly: boolean, knockout: boolean, gap = 0) {
  const cards: CardEvent[] = [];
  const rate = friendly ? 0.45 : knockout ? 1.12 : 1;
  const sides = {
    home: planSide(home, "home", cards, rate + Math.min(0.15, Math.max(0, -gap / 150))),
    away: planSide(away, "away", cards, rate + Math.min(0.15, Math.max(0, gap / 150)))
  };
  return { sides, cards };
}

/** Assign kickers without changing the shootout result or consuming further random draws. */
export function assignPenaltyTakers<P extends MatchPlayer>(
  shootout: Shootout, sides: Record<MatchSide, SideDraft<P>>, nameOf: (player: P) => string
): void {
  function eligible(side: SideDraft<P>) {
    // Query just beyond the final whistle to include even a last-minute keeper change.
    return participation(side, EXTRA_TIME_MATCH_MINUTES).onPitch(EXTRA_TIME_MATCH_MINUTES + 1)
      .sort((a, b) => Number(a.position === "GK") - Number(b.position === "GK") || b.overall - a.overall);
  }
  const home = eligible(sides.home);
  const away = eligible(sides.away);
  const count = Math.min(home.length, away.length);
  if (!count) return;

  function order(players: P[], kicks: string[]) {
    // Equalize squad sizes after dismissals, retaining the goalkeeper on each side.
    const keeper = players.at(-1)!;
    if (players.length > count && keeper.position === "GK") players[count - 1] = keeper;
    const takers = players.slice(0, count).map(player => ({ playerId: player.id, name: nameOf(player) }));
    return kicks.map((_, index) => takers[index % count]);
  }
  shootout.takers = { home: order(home, shootout.home), away: order(away, shootout.away) };
}

function bookPenalty<P extends MatchPlayer>(side: MatchSide, minute: number, onPitch: P[], cards: CardEvent[]) {
  // Don't retroactively change a planned dismissal or substitution.
  const candidates = onPitch.filter(p => !cards.some(c => c.side === side && c.playerId === p.id));
  const player = weightedPickBy(candidates, p => CARD_WEIGHT[p.position]);
  if (player) cards.push({ minute, side, playerId: player.id, type: "yellow", penalty: true });
}

/**
 * Works out the story of a played match: when each goal was scored, by whom and who assisted, which
 * substitutions mattered, who played and who kept a clean sheet. Scorers and assisters are always
 * players who are on the pitch at that minute.
 */
export function generateMatchDetails<P extends MatchPlayer>(
  homeGoals: number,
  awayGoals: number,
  home: MatchSquad<P>,
  away: MatchSquad<P>,
  isKnockout: boolean,
  prepared = planMatch(home, away, false, isKnockout),
  shootout = false
): MatchDetails<P> {
  const { sides, cards } = prepared;

  // Each minute goes to one side: a shuffled list of sides (home x homeGoals, away x awayGoals) is paired with the minutes.
  const {goalMinutes, extraTimeGoals} = pickGoalMinutes(homeGoals, awayGoals, isKnockout);
  const homeExtraTimeGoals = Math.max(0,Math.floor((extraTimeGoals + homeGoals - awayGoals)/2));
  const awayExtraTimeGoals = Math.max(0,Math.floor((extraTimeGoals - homeGoals + awayGoals)/2));

  const preExtraTimeGoals = [
    ...Array<MatchSide>(homeGoals - homeExtraTimeGoals).fill("home"),
    ...Array<MatchSide>(awayGoals - awayExtraTimeGoals).fill("away")
  ]
  
  const postExtraTimeGoals = [
    ...Array<MatchSide>(homeExtraTimeGoals).fill("home"),
    ...Array<MatchSide>(awayExtraTimeGoals).fill("away")
  ]

  const goalSides = [...shuffledCopy(preExtraTimeGoals), ...shuffledCopy(postExtraTimeGoals)];

  // Shift some opposition goals into the period with a numerical advantage.
  for (const card of cards) {
    if (card.type === "yellow" || card.minute >= 90) continue;
    for (let i = 0; i < goalMinutes.length; i++) {
      if (goalSides[i] === card.side || goalMinutes[i] >= card.minute || random() >= 0.4) continue;
      const later = randInt(card.minute + 1, 90);
      if (!goalMinutes.includes(later)) goalMinutes[i] = later;
    }
  }
  const duration = shootout || extraTimeGoals > 0 ? EXTRA_TIME_MATCH_MINUTES : MATCH_MINUTES;
  const appearances = {
    home: participation(sides.home, duration),
    away: participation(sides.away, duration)
  };
  const goals: GoalEvent[] = [];
  goalSides.forEach((side, index) => {
    const minute = goalMinutes[index];
    const { squad } = sides[side];
    const opponent = side === "home" ? "away" : "home";
    const onPitch = appearances[side].onPitch(minute);
    if (random() < PENALTY_CHANCE) {
      // Penalties are scored by the best outfield player on the pitch and are never assisted.
      let taker: P | undefined;
      for (const player of onPitch) {
        if (player.position !== "GK" && (!taker || player.overall > taker.overall)) taker = player;
      }
      if (taker) {
        if (random() < 0.4) bookPenalty(opponent, minute, appearances[opponent].onPitch(minute), cards);
        const goal: GoalEvent = { minute, side, scorerId: taker.id, assistId: null, penalty: true };
        goal.details = generateGoalDetails(goal, taker.position);
        goals.push(goal);
        return;
      }
    }
    const scorer = pickInvolved(onPitch, SCORING_WEIGHT, squad) ?? onPitch.find(player => player.position !== "GK") ?? onPitch[0];
    if (!scorer) return;
    // Always draw the potential assister before making the independent set-piece decision.
    const candidate = pickInvolved(onPitch.filter(player => player !== scorer), ASSIST_WEIGHT, squad);
    const kick = seededRandom(seedFromString(`freeKick|${scorer.id}|${candidate?.id}|${minute}|${side}`));
    const assister = kick() < FREE_KICK_CHANCE[scorer.position] ? undefined : candidate;
    const goal: GoalEvent = { minute, side, scorerId: scorer.id, assistId: assister?.id ?? null };
    goal.details = generateGoalDetails(goal, scorer.position, assister?.position);
    goals.push(goal);
  });
  goals.sort((a, b) => a.minute - b.minute || (a.side === b.side ? 0 : a.side === "home" ? -1 : 1));

  cards.sort((a, b) => a.minute - b.minute || Number(!!a.penalty) - Number(!!b.penalty));
  // Filtering belongs to the report so a setting change also affects past games.
  const substitutions: SubstitutionEvent[] = [];
  for (const side of ["home", "away"] as const) {
    for (const { minute, off, on } of sides[side].plan) {
      const event: SubstitutionEvent = { minute, side, offId: off.id, onId: on.id };
      if (on.position === "GK") event.keeperReplacement = true;
      substitutions.push(event);
    }
  }

  const goalkeeperOf = (side: MatchSide) => sides[side].squad.starters.find(player =>
    player.position === "GK" && !sides[side].sentOff.some(card => card.playerId === player.id)) ?? null;

  return {
    duration,
    goals,
    cards,
    substitutions,
    appearances: { home: appearances.home.players, away: appearances.away.players },
    minutesPlayed: { home: appearances.home.minutes, away: appearances.away.minutes },
    cleanSheets: {
      home: awayGoals === 0 ? goalkeeperOf("home") : null,
      away: homeGoals === 0 ? goalkeeperOf("away") : null
    }
  };
}
