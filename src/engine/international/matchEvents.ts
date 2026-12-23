import { POSITION_GROUP } from "../players/positions";
import { pickRandom, shuffledCopy, weightedPick, weightedPickBy, randInt, random } from "../shared/random";
import type { Player, Position } from "../players/types";
import type { GoalEvent, MatchSide, SubstitutionEvent } from "./types";

type MatchPlayer = Pick<Player, "id" | "position" | "overall">;

/** The players a nation brought to a match: the starting XI and the substitutes' bench. */
export interface MatchSquad<P extends MatchPlayer = Player> {
  starters: P[];
  bench: P[];
}

export interface MatchDetails<P extends MatchPlayer = Player> {
  goals: GoalEvent[];
  /** Substitutions that brought on a goalscorer or an assister (the only ones worth showing). */
  substitutions: SubstitutionEvent[];
  /** Everyone who played: the starters plus every substitute who came on. */
  appearances: Record<MatchSide, P[]>;
  /** Minutes aligned by index with `appearances` for each side. */
  minutesPlayed: Record<MatchSide, number[]>;
  /** The goalkeeper credited with a clean sheet, per side. */
  cleanSheets: Record<MatchSide, P | null>;
}

/** Extra, goal-neutral substitutions per side, grouped into "substitution windows" (several changes in one minute). */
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

/**
 * Plans a side's substitutions. Goalkeepers are never substituted; a player comes off at most once
 * and a substitute goes on at most once. Replacements prefer the same position group.
 */
function planSubstitutions<P extends MatchPlayer>(squad: MatchSquad<P>): PlannedSubstitution<P>[] {
  const count = weightedPick(SUBSTITUTION_COUNTS) ?? 3;
  const availableOff = squad.starters.filter(player => player.position !== "GK");
  const availableOn = squad.bench.filter(player => player.position !== "GK");
  const minutes = Array.from({ length: Math.min(count, availableOff.length, availableOn.length) }, () =>
    FIRST_SUBSTITUTION_MINUTE + Math.floor(random() * (LAST_SUBSTITUTION_MINUTE - FIRST_SUBSTITUTION_MINUTE + 1))
  ).sort((a, b) => a - b);

  const plan: PlannedSubstitution<P>[] = [];
  for (const minute of minutes) {
    const on = pickRandom(availableOn);
    availableOn.splice(availableOn.indexOf(on), 1);
    const group = POSITION_GROUP[on.position];
    const off = weightedPickBy(availableOff, player => POSITION_GROUP[player.position] === group ? 3 : 1) ?? availableOff[0];
    availableOff.splice(availableOff.indexOf(off), 1);
    plan.push({ minute, off, on });
  }
  return plan;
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
  if (count === 0) {
    // Advance the stream by the same number of draws as a full shuffle.
    for (let index = minutes.length - 1; index > 0; index--) random();
    return [];
  }
  const shuffled = shuffledCopy(minutes);
  return Array.from({ length: count }, (_, index) => shuffled[index % shuffled.length]).sort((a, b) => a - b);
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

/**
 * Whether `player` is on the pitch at `minute`: a starter until the minute they are replaced, a
 * substitute only after the minute they come on. (A substitution always happens strictly before any
 * goal its substitute is credited with, and a replaced player never scores after leaving.)
 */
function isOnPitch<P extends MatchPlayer>(player: P, minute: number, squad: MatchSquad<P>, plan: PlannedSubstitution<P>[]): boolean {
  if (squad.starters.includes(player)) {
    const replacedAt = plan.find(substitution => substitution.off === player)?.minute;
    return replacedAt === undefined || minute < replacedAt;
  }
  const cameOnAt = plan.find(substitution => substitution.on === player)?.minute;
  return cameOnAt !== undefined && minute > cameOnAt;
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
}

/**
 * Adds up to 3 more substitutions once the goals are known, in 1-2 windows. They cannot change who scored
 * or assisted: the players coming on are unused bench players (who cannot have been in a goal), and a
 * starter is only taken off after the last goal or assist he was involved in.
 */
function planExtraSubstitutions<P extends MatchPlayer>(
  squad: MatchSquad<P>,
  plan: PlannedSubstitution<P>[],
  goals: GoalEvent[],
  side: MatchSide
): PlannedSubstitution<P>[] {
  // Keep both random draws even when this squad makes no extra substitutions.
  const requested = randInt(0, MAX_EXTRA_SUBSTITUTIONS);
  const windowCount = randInt(1, MAX_EXTRA_WINDOWS);
  if (requested === 0) return [];

  const usedOn = new Set(plan.map(substitution => substitution.on));
  const usedOff = new Set(plan.map(substitution => substitution.off));
  const benchLeft = squad.bench.filter(player => player.position !== "GK" && !usedOn.has(player));
  const startersLeft = squad.starters.filter(player => player.position !== "GK" && !usedOff.has(player));
  const count = Math.min(requested, benchLeft.length, startersLeft.length);
  if (count === 0) return [];

  const lastInvolved = new Map<string, number>(); // player ID -> last minute he scored or assisted
  for (const goal of goals) {
    if (goal.side !== side) continue;
    for (const id of [goal.scorerId, goal.assistId]) {
      if (id) lastInvolved.set(id, Math.max(lastInvolved.get(id) ?? 0, goal.minute));
    }
  }

  const windows = Array.from(
    { length: Math.min(windowCount, count) },
    () => randInt(EXTRA_WINDOW_FIRST_MINUTE, EXTRA_WINDOW_LAST_MINUTE)
  ).sort((a, b) => a - b);

  const extras: PlannedSubstitution<P>[] = [];
  for (let index = 0; index < count; index++) {
    const minute = windows[index % windows.length];
    const offCandidates = startersLeft.filter(player => (lastInvolved.get(player.id) ?? 0) < minute);
    if (offCandidates.length === 0) continue;
    const on = pickRandom(benchLeft);
    const off = pickRandom(offCandidates);
    benchLeft.splice(benchLeft.indexOf(on), 1);
    startersLeft.splice(startersLeft.indexOf(off), 1);
    extras.push({ minute, off, on });
  }
  return extras;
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
  isKnockout: boolean
): MatchDetails<P> {
  const sides: Record<MatchSide, SideDraft<P>> = {
    home: { squad: home, plan: planSubstitutions(home) },
    away: { squad: away, plan: planSubstitutions(away) }
  };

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

  const goals: GoalEvent[] = [];
  goalSides.forEach((side, index) => {
    const minute = goalMinutes[index];
    const { squad, plan } = sides[side];
    const onPitch: P[] = [];
    for (const player of squad.starters) {
      if (isOnPitch(player, minute, squad, plan)) onPitch.push(player);
    }
    for (const player of squad.bench) {
      if (isOnPitch(player, minute, squad, plan)) onPitch.push(player);
    }
    if (random() < PENALTY_CHANCE) {
      // Penalties are scored by the best outfield player on the pitch and are never assisted.
      let taker: P | undefined;
      for (const player of onPitch) {
        if (player.position !== "GK" && (!taker || player.overall > taker.overall)) taker = player;
      }
      if (taker) {
        goals.push({ minute, side, scorerId: taker.id, assistId: null, penalty: true });
        return;
      }
    }
    const scorer = pickInvolved(onPitch, SCORING_WEIGHT, squad) ?? onPitch.find(player => player.position !== "GK") ?? onPitch[0];
    if (!scorer) return;
    const assister = pickInvolved(onPitch.filter(player => player !== scorer), ASSIST_WEIGHT, squad);
    goals.push({ minute, side, scorerId: scorer.id, assistId: assister?.id ?? null });
  });
  goals.sort((a, b) => a.minute - b.minute || (a.side === b.side ? 0 : a.side === "home" ? -1 : 1));

  const extraPlans: Record<MatchSide, PlannedSubstitution<P>[]> = {
    home: planExtraSubstitutions(home, sides.home.plan, goals, "home"),
    away: planExtraSubstitutions(away, sides.away.plan, goals, "away")
  };

  const involvedIds = new Set(goals.flatMap(goal => [goal.scorerId, goal.assistId]));
  const substitutions: SubstitutionEvent[] = [];
  for (const side of ["home", "away"] as MatchSide[]) {
    for (const substitution of sides[side].plan) {
      if (involvedIds.has(substitution.on.id)) {
        substitutions.push({ minute: substitution.minute, side, offId: substitution.off.id, onId: substitution.on.id });
      }
    }
  }
  
  //currently, let's not show all substitutions in the matchModal. However, this will be enabled in a future toggle
  // const substitutions: SubstitutionEvent[] = (["home", "away"] as MatchSide[])
  //   .flatMap(side => [...sides[side].plan, ...extraPlans[side]].map(substitution => ({
  //     minute: substitution.minute, side, offId: substitution.off.id, onId: substitution.on.id
  //   })))
  //   .sort((a, b) => a.minute - b.minute);
  // substitutions.sort((a, b) => a.minute - b.minute);

  const matchMinutes = extraTimeGoals > 0 ? EXTRA_TIME_MATCH_MINUTES : MATCH_MINUTES;
  const appearanceInfoOf = (side: MatchSide): { players: P[]; minutes: number[] } => {
    const plans = [...sides[side].plan, ...extraPlans[side]];
    const players = [...sides[side].squad.starters];
    const minutes = new Array<number>(players.length).fill(matchMinutes);
    for (const { on, minute } of plans) {
      players.push(on);
      minutes.push(matchMinutes - minute);
    }
    for (const substitution of plans) {
      const offIndex = players.findIndex(player => player.id === substitution.off.id);
      if (offIndex >= 0) minutes[offIndex] = substitution.minute;
    }
    return { players, minutes };
  };
  const homeAppearances = appearanceInfoOf("home");
  const awayAppearances = appearanceInfoOf("away");
  const goalkeeperOf = (side: MatchSide) => sides[side].squad.starters.find(player => player.position === "GK") ?? null;

  return {
    goals,
    substitutions,
    appearances: { home: homeAppearances.players, away: awayAppearances.players },
    minutesPlayed: { home: homeAppearances.minutes, away: awayAppearances.minutes },
    cleanSheets: {
      home: awayGoals === 0 ? goalkeeperOf("home") : null,
      away: homeGoals === 0 ? goalkeeperOf("away") : null
    }
  };
}
