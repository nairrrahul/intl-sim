import { getCountedPrimaryYouthCaps, getNationCaps, getPrimaryNationalityPreference } from "../players/nationality";
import { POSITION_GROUP } from "../players/positions";
import type { AutomaticCommitmentRule, DualNationalPlayer, NationalityDecision, Player } from "../players/types";
import type { Opportunity, OpportunityComparison } from "./nationalityOpportunity";

const INITIAL_PRIMARY_PRIOR = 0.62;
const GENERAL_PRIMARY_FIT_FLOOR = 0.55;
const HIGH_POTENTIAL_PRIMARY_FLOOR = 0.75;
const HIGH_POTENTIAL_PRIMARY_FLOOR_MIN = 85;
const HIGH_POTENTIAL_PERSUASION_BONUS_MIN = 87;
const PERSUASION_BONUS = 0.1;
const PERSUASION_MIN_SCORE = 0.25;
const PERSUASION_CREDITS_PER_NATION = 3;
const PERSUASION_K = 0.04;
const PERSUASION_HISTORY_LIMIT = 1.2;
const NO_PERSUASION_PRIMARY_DRIFT = 0.015;
const GENERATION_PRIMARY_ONLY_WINDOWS = 4;
const VOLUNTARY_HISTORY_LENGTH = 12;
const VOLUNTARY_QUALIFYING_WINDOWS = 10;
const VOLUNTARY_STRONG_WINDOWS = 5;
const HIGH_PERFORMER_DEADLINE_AGE = 22;
const EARLY_IMMEDIATE_SWITCH_SHARE = 0.884;
const FIRST_STANDARD_SWITCH_AGE = 22;
// Require more conviction in the first eligible seasons so switches don't all land at age 22.
const STANDARD_SWITCH_MIN_SHARES = [0.88, 0.85, 0.78, 0.70, 0.60];
const LAST_STANDARD_SWITCH_AGE = FIRST_STANDARD_SWITCH_AGE + STANDARD_SWITCH_MIN_SHARES.length - 1;

export interface PlayerSnapshot {
  player: DualNationalPlayer;
  decision: NationalityDecision;
  /** The adjusted share at the start of this window, before persuasion. */
  primaryPreference: number;
  primary: Opportunity;
  secondary: Opportunity;
}

export interface ProposedCommitment {
  player: DualNationalPlayer;
  nationCode: string;
  rule: AutomaticCommitmentRule;
  margin: number;
  finalDeadline: boolean;
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const logit = (value: number): number => Math.log(clamp(value, 0.0001, 0.9999) / (1 - clamp(value, 0.0001, 0.9999)));
const sigmoid = (value: number): number => 1 / (1 + Math.exp(-value));

export function getInitialPrimaryPreference(
  player: Pick<Player, "position" | "potential">,
  { primary, secondary, delta }: OpportunityComparison,
  cutoff: number | undefined,
  teamStrengthGap: number
): number {
  const potentialMargin = cutoff === undefined ? 0 : player.potential - cutoff;
  const strengthAdvantage = clamp((teamStrengthGap - 15) / 5, 0, 1);

  // A defender rating can clear the group cutoff without clearing the bar at their own position.
  const marginalHeadroom = POSITION_GROUP[player.position] === "DEF" ? 2 : 0;
  const marginalPrimaryFit = cutoff !== undefined && potentialMargin <= marginalHeadroom && player.position !== "ST" &&
    teamStrengthGap >= 6 && player.potential <= 80;
  const plausiblePrimaryPath = primary.potentialFit ||
    (cutoff !== undefined && potentialMargin >= -2 && player.potential >= 83 && strengthAdvantage > 0);
  if (secondary.potentialFit && (!plausiblePrimaryPath || marginalPrimaryFit)) {
    // An easier second-team path starts with a lean. Near-call-up prospects retain more
    // attachment to their primary team, especially goalkeepers with a plausible bench path.
    const proximity = cutoff === undefined ? 0 : clamp(1 + potentialMargin / 8, 0, 1);
    const prospectStrength = clamp((player.potential - 68) / 12, 0, 1);
    const nearCallUpBonus = player.position === "GK" ? 0.30 : 0.16;
    return sigmoid(logit(0.38) + proximity * prospectStrength * nearCallUpBonus);
  }

  let basePreference = sigmoid(logit(INITIAL_PRIMARY_PRIOR) + 2 * delta);
  if (!plausiblePrimaryPath) return basePreference;
  basePreference = Math.max(basePreference, player.potential >= HIGH_POTENTIAL_PRIMARY_FLOOR_MIN
    ? HIGH_POTENTIAL_PRIMARY_FLOOR
    : GENERAL_PRIMARY_FIT_FLOOR);
  if (!secondary.potentialFit || strengthAdvantage === 0) return basePreference;

  // When both paths are viable, a substantial team-strength gap rewards the stronger primary
  // team. The bonus grows with room above its call-up cutoff and with elite potential.
  const callUpHeadroom = clamp((potentialMargin - 7) / 4, 0, 1);
  const elitePotential = clamp((player.potential - HIGH_POTENTIAL_PRIMARY_FLOOR_MIN) * 0.12, 0, 0.36);
  const primaryPull = 0.85 + 0.75 * callUpHeadroom + elitePotential;
  const target = sigmoid(logit(Math.max(basePreference, INITIAL_PRIMARY_PRIOR)) + primaryPull);
  return basePreference + strengthAdvantage * (target - basePreference);
}

function annualUpdateRate(age: number): number {
  const anchors: [number, number][] = [[15, 0.33], [20, 0.225], [25, 0.135], [30, 0.05]];
  if (age <= anchors[0][0]) return anchors[0][1];
  for (let index = 1; index < anchors.length; index++) {
    const [upperAge, upperRate] = anchors[index];
    const [lowerAge, lowerRate] = anchors[index - 1];
    if (age <= upperAge) {
      const progress = (age - lowerAge) / (upperAge - lowerAge);
      return lowerRate + (upperRate - lowerRate) * progress;
    }
  }
  return anchors[anchors.length - 1][1];
}

/** Updates one undecided player's annual preference and tracks its adjusted leader. */
export function updateAnnualPreference(player: DualNationalPlayer, decision: NationalityDecision, opportunityDelta: number): void {
  const primaryYouthCaps = getCountedPrimaryYouthCaps(player);
  decision.primaryYouthCapsCounted = Math.max(decision.primaryYouthCapsCounted, primaryYouthCaps);
  const targetLogOdds =
    logit(decision.initialPrimaryPreference) +
    2 * (opportunityDelta - decision.initialOpportunityDelta) +
    clamp(decision.persuasionNetLogOdds, -PERSUASION_HISTORY_LIMIT, PERSUASION_HISTORY_LIMIT) +
    0.45 * decision.primaryYouthCapsCounted;
  const progress = annualUpdateRate(player.age);
  decision.primaryPreference = clamp(
    sigmoid(logit(decision.primaryPreference) * (1 - progress) + targetLogOdds * progress),
    0.01,
    0.99
  );

  const leader = getPrimaryNationalityPreference(player) >= 0.5 ? player.primaryNationality : player.secondaryNationality;
  if (leader === decision.annualPreferenceLeader) {
    decision.annualPreferenceLeaderYears += 1;
  } else {
    decision.annualPreferenceLeader = leader;
    decision.annualPreferenceLeaderYears = 1;
  }
}

function preferenceFor(snapshot: PlayerSnapshot, nationCode: string): number {
  return nationCode === snapshot.player.primaryNationality
    ? snapshot.primaryPreference
    : 1 - snapshot.primaryPreference;
}

function persuasionScore(snapshot: PlayerSnapshot, nationCode: string, windowOrdinal: number): number {
  const { player, decision } = snapshot;
  if (nationCode === player.secondaryNationality &&
      windowOrdinal - decision.generationWindowOrdinal < GENERATION_PRIMARY_ONLY_WINDOWS) return 0;
  const opportunity = nationCode === player.primaryNationality ? snapshot.primary : snapshot.secondary;
  const fitScore = opportunity.currentFit ? 1 : opportunity.potentialFit ? 0.9 : 0;
  if (fitScore === 0) return 0;
  const highPotentialBonus = decision.generationPotential >= HIGH_POTENTIAL_PERSUASION_BONUS_MIN &&
    opportunity.potentialFit ? PERSUASION_BONUS : 0;
  const score = preferenceFor(snapshot, nationCode) * fitScore + highPotentialBonus;
  return score >= PERSUASION_MIN_SCORE ? score : 0;
}

function allocatePersuasionCredits(snapshots: PlayerSnapshot[], windowOrdinal: number): Map<string, Record<string, number>> {
  const allocations = new Map<string, Record<string, number>>();
  const candidatesByNation = new Map<string, { snapshot: PlayerSnapshot; score: number }[]>();
  for (const snapshot of snapshots) {
    const nationCodes = new Set([
      snapshot.player.primaryNationality,
      snapshot.player.secondaryNationality
    ]);
    for (const nationCode of nationCodes) {
      const score = persuasionScore(snapshot, nationCode, windowOrdinal);
      if (score <= 0) continue;
      const candidates = candidatesByNation.get(nationCode) ?? [];
      candidates.push({ snapshot, score });
      candidatesByNation.set(nationCode, candidates);
    }
  }

  for (const [nationCode, candidates] of candidatesByNation) {
    const allocatedByPlayer = new Map<string, number>();
    for (let credit = 0; credit < PERSUASION_CREDITS_PER_NATION; credit++) {
      let selected: { snapshot: PlayerSnapshot; score: number; priority: number } | null = null;
      for (const candidate of candidates) {
        const priority = candidate.score /
          (1 + (allocatedByPlayer.get(candidate.snapshot.player.id) ?? 0));
        if (!selected || priority > selected.priority ||
            (priority === selected.priority &&
              candidate.snapshot.player.id.localeCompare(selected.snapshot.player.id) < 0)) {
          selected = { ...candidate, priority };
        }
      }
      if (!selected) break;
      const id = selected.snapshot.player.id;
      allocatedByPlayer.set(id, (allocatedByPlayer.get(id) ?? 0) + 1);
      const byNation = allocations.get(id) ?? {};
      byNation[nationCode] = (byNation[nationCode] ?? 0) + 1;
      allocations.set(id, byNation);
    }
  }
  return allocations;
}

function getStandardSwitchMinimumShare(age: number): number {
  if (age < FIRST_STANDARD_SWITCH_AGE) return Infinity;
  return STANDARD_SWITCH_MIN_SHARES[age - FIRST_STANDARD_SWITCH_AGE] ?? 0;
}

function chooseCurrentLeader(snapshot: PlayerSnapshot): string {
  return snapshot.primaryPreference >= 0.5
    ? snapshot.player.primaryNationality
    : snapshot.player.secondaryNationality;
}

function updateStrongPreferenceStreak(snapshot: PlayerSnapshot): void {
  const { player, decision } = snapshot;
  const share = getPrimaryNationalityPreference(player);
  const nationCode = share > 0.9 ? player.primaryNationality
    : share < 0.1 ? player.secondaryNationality
    : null;
  if (!nationCode) {
    delete decision.strongPreferenceStreak;
    return;
  }
  const streak = decision.strongPreferenceStreak;
  if (streak?.nationCode === nationCode) streak.windows += 1;
  else decision.strongPreferenceStreak = { nationCode, windows: 1 };
}

function getStrongVoluntaryProposal(
  snapshot: PlayerSnapshot, afterPersuasion: number, earlySwitchEligible: boolean
): ProposedCommitment | null {
  const { player, decision, primaryPreference: beforePersuasion } = snapshot;
  // An annual update or persuasion can cross the immediate threshold during this window.
  const primaryPeak = Math.max(beforePersuasion, afterPersuasion);
  const secondaryPeak = Math.min(beforePersuasion, afterPersuasion);
  const streak = decision.strongPreferenceStreak;
  const secondaryThreshold = earlySwitchEligible ? 1 - EARLY_IMMEDIATE_SWITCH_SHARE : 0.05;
  const nationCode = primaryPeak > 0.95 ? player.primaryNationality
    : secondaryPeak < secondaryThreshold ? player.secondaryNationality
    : streak && streak.windows >= VOLUNTARY_STRONG_WINDOWS ? streak.nationCode
    : null;
  if (!nationCode) return null;
  const share = nationCode === player.primaryNationality ? primaryPeak : 1 - secondaryPeak;
  return { player, nationCode, rule: "voluntary", margin: 2 * share - 1, finalDeadline: player.age >= 28 };
}

/** Applies the commitment rules in precedence order. */
export function evaluateCommitmentProposal(
  snapshot: PlayerSnapshot, afterPersuasion: number, primaryOverall: number, secondaryOverall: number
): ProposedCommitment | null {
  const { player, decision, primary, secondary } = snapshot;
  const primaryCode = player.primaryNationality;
  const secondaryCode = player.secondaryNationality;
  const primaryShare = snapshot.primaryPreference;
  const secondaryShare = 1 - primaryShare;
  const minSwitchShare = getStandardSwitchMinimumShare(player.age);
  const canSwitch = secondaryShare >= minSwitchShare;
  const earlySwitchEligible = player.age >= 20 && player.age < FIRST_STANDARD_SWITCH_AGE &&
    secondary.currentFit && !primary.currentFit && !primary.potentialFit;
  const strongVoluntary = getStrongVoluntaryProposal(snapshot, afterPersuasion, earlySwitchEligible);
  if (strongVoluntary) {
    const strongShare = (1 + strongVoluntary.margin) / 2;
    if (strongVoluntary.nationCode === primaryCode || strongShare >= minSwitchShare || earlySwitchEligible) {
      return strongVoluntary;
    }
  }
  const leaderCode = chooseCurrentLeader(snapshot);
  const leaderShare = Math.max(primaryShare, secondaryShare);
  const generationHighPerformer = decision.generationPotential >= 87 || decision.generationOverall >= 80;
  const currentlyHighPerformer = player.potential >= 87 || player.overall >= 80;

  const propose = (nationCode: string, rule: AutomaticCommitmentRule, finalDeadline = false): ProposedCommitment | null => {
    if (nationCode === secondaryCode) {
      // High performers keep their earlier decision rules and primary-path protection.
      const switchAllowed = rule === "high-performer" ? player.age >= HIGH_PERFORMER_DEADLINE_AGE || primary.score < 0.65
        : rule === "high-performer-deadline" || canSwitch;
      if (!switchAllowed) return null;
    }
    const margin = nationCode === primaryCode ? primaryShare - secondaryShare : secondaryShare - primaryShare;
    return { player, nationCode, rule, margin, finalDeadline };
  };

  if (player.age >= 18 && player.age <= 20) {
    if (primary.potentialFit && !secondary.potentialFit && primaryShare >= 0.7) {
      return propose(primaryCode, "clear-path");
    }
    if (secondaryOverall - primaryOverall >= 25 &&
        player.potential <= secondaryOverall - 30 && primaryShare >= 0.66) {
      return propose(primaryCode, "clear-path");
    }
  }

  if (player.age >= 18 && currentlyHighPerformer) {
    if (primary.currentFit && primaryShare >= 0.6) {
      return propose(primaryCode, "high-performer");
    }
    if (secondary.currentFit && secondaryShare >= 0.6) {
      const proposal = propose(secondaryCode, "high-performer");
      if (proposal) return proposal;
    }
  }

  if (generationHighPerformer && player.age >= HIGH_PERFORMER_DEADLINE_AGE) {
    const deadlineNation = primary.currentFit === secondary.currentFit ? leaderCode
      : primary.currentFit || primaryShare >= 0.75 ? primaryCode
      : secondaryCode;
    return propose(deadlineNation, "high-performer-deadline");
  }

  if (player.age >= FIRST_STANDARD_SWITCH_AGE && player.age <= LAST_STANDARD_SWITCH_AGE &&
      secondary.currentFit && canSwitch &&
      (!primary.potentialFit ||
        (primaryOverall - secondaryOverall >= 25 && player.potential <= primaryOverall - 30))) {
    return propose(secondaryCode, "clear-path");
  }

  if (player.age >= 18 && player.age <= 24 && decision.preferenceHistory.length >= VOLUNTARY_HISTORY_LENGTH) {
    const primaryWindows = decision.preferenceHistory.filter(code => code === primaryCode).length;
    const secondaryWindows = decision.preferenceHistory.filter(code => code === secondaryCode).length;
    const primaryHasAttempt = (decision.persuasionAttempts[primaryCode] ?? 0) > 0 ||
      getNationCaps(player.youthCapsByNation, primaryCode) > 0;
    if (primaryWindows >= VOLUNTARY_QUALIFYING_WINDOWS &&
        (primaryHasAttempt || player.age >= 21)) return propose(primaryCode, "voluntary");
    if (secondaryWindows >= VOLUNTARY_QUALIFYING_WINDOWS && canSwitch) return propose(secondaryCode, "voluntary");
  }

  if (player.age >= 18 && player.age <= 24) {
    const eligible = primary.currentFit || secondary.currentFit;
    const primaryAttempts = decision.persuasionAttempts[primaryCode] ?? 0;
    const secondaryAttempts = decision.persuasionAttempts[secondaryCode] ?? 0;
    if (eligible && leaderShare >= 0.6) {
      const secondaryThreshold = !primary.currentFit && primary.score < 0.65 ? 0.385 : 0.35;
      if (canSwitch && secondary.currentFit && primaryShare < secondaryThreshold &&
          secondaryAttempts >= 3 && decision.eligibilityObservations[secondaryCode] >= 3) {
        return propose(secondaryCode, "expedited");
      }
      if (primaryShare >= 0.6 && primaryAttempts >= 3 &&
          decision.eligibilityObservations[primaryCode] >= 3) {
        return propose(primaryCode, "expedited");
      }
    }
  }

  if (player.age === 24 && primary.currentFit) {
    if (!secondary.currentFit) return propose(primaryCode, "age-24-eligibility");
    return propose(leaderCode, "age-24-eligibility");
  }

  if (player.age === 24 && !primary.currentFit && !primary.potentialFit &&
      decision.generationPotential <= 49 && decision.annualPreferenceLeaderYears >= 2 &&
      leaderShare >= 0.6) {
    return propose(leaderCode, "age-24-fringe");
  }

  if ((player.age === 25 || player.age === 26) && !primary.currentFit &&
      decision.annualPreferenceLeaderYears >= 2 && leaderShare >= 0.6 && primary.score < 0.6) {
    return propose(leaderCode, "late-review");
  }

  if (player.age === 27) {
    if (primary.currentFit !== secondary.currentFit) {
      return propose(primary.currentFit ? primaryCode : secondaryCode, "age-27-fallback");
    }
    return propose(leaderCode, "age-27-fallback");
  }

  if (player.age >= 28) {
    if (primary.currentFit !== secondary.currentFit) {
      return propose(primary.currentFit ? primaryCode : secondaryCode, "age-28-deadline", true);
    }
    return propose(leaderCode, "age-28-deadline", true);
  }

  return null;
}

/** Eligibility is observed before persuasion. History uses the pre-persuasion share and streaks use the new share. */
export function updateWindowPreferences(snapshots: PlayerSnapshot[], windowOrdinal: number): void {
  for (const snapshot of snapshots) {
    for (const [nationCode, opportunity] of [
      [snapshot.player.primaryNationality, snapshot.primary],
      [snapshot.player.secondaryNationality, snapshot.secondary]
    ] as const) {
      if (opportunity.currentFit) {
        snapshot.decision.eligibilityObservations[nationCode] =
          (snapshot.decision.eligibilityObservations[nationCode] ?? 0) + 1;
      }
    }
  }

  const allocations = allocatePersuasionCredits(snapshots, windowOrdinal);
  for (const snapshot of snapshots) {
    const qualifiedNation = snapshot.primaryPreference >= 0.78
      ? snapshot.player.primaryNationality
      : snapshot.primaryPreference <= 0.22
        ? snapshot.player.secondaryNationality
        : null;
    snapshot.decision.preferenceHistory.push(qualifiedNation);
    if (snapshot.decision.preferenceHistory.length > VOLUNTARY_HISTORY_LENGTH) {
      snapshot.decision.preferenceHistory.shift();
    }

    const byNation = allocations.get(snapshot.player.id);
    const primaryCredits = byNation?.[snapshot.player.primaryNationality] ?? 0;
    const secondaryCredits = byNation?.[snapshot.player.secondaryNationality] ?? 0;
    if (primaryCredits + secondaryCredits > 0) {
      const decision = snapshot.decision;
      const previousNet = decision.persuasionNetLogOdds;
      const nextNet = clamp(
        previousNet + (primaryCredits * 1.05 - secondaryCredits) * PERSUASION_K,
        -PERSUASION_HISTORY_LIMIT,
        PERSUASION_HISTORY_LIMIT
      );
      decision.persuasionNetLogOdds = nextNet;
      decision.primaryPreference = clamp(
        sigmoid(logit(decision.primaryPreference) + nextNet - previousNet),
        0.01,
        0.99
      );
      decision.persuasionAttempts[snapshot.player.primaryNationality] =
        (decision.persuasionAttempts[snapshot.player.primaryNationality] ?? 0) + primaryCredits;
      decision.persuasionAttempts[snapshot.player.secondaryNationality] =
        (decision.persuasionAttempts[snapshot.player.secondaryNationality] ?? 0) + secondaryCredits;
    } else {
      snapshot.decision.primaryPreference = clamp(
        sigmoid(logit(snapshot.decision.primaryPreference) + NO_PERSUASION_PRIMARY_DRIFT),
        0.01,
        0.99
      );
    }
    updateStrongPreferenceStreak(snapshot);
  }
}

/** Selects moves against the original pools, accounting for every previously accepted departure. */
export function arbitrateCommitmentProposals(
  proposals: readonly ProposedCommitment[],
  hasSafeRoster: (nationCode: string, removedIds: ReadonlySet<string>) => boolean
): ProposedCommitment[] {
  const ordered = [...proposals].sort((a, b) => b.margin - a.margin || a.player.id.localeCompare(b.player.id));
  const removedByNation = new Map<string, Set<string>>();
  const accepted: ProposedCommitment[] = [];

  for (const proposal of ordered) {
    if (proposal.nationCode === proposal.player.primaryNationality) {
      accepted.push(proposal);
      continue;
    }
    const primaryNation = proposal.player.primaryNationality;
    const removed = removedByNation.get(primaryNation) ?? new Set<string>();
    const candidateRemoved = new Set(removed);
    candidateRemoved.add(proposal.player.id);
    if (hasSafeRoster(primaryNation, candidateRemoved)) {
      removedByNation.set(primaryNation, candidateRemoved);
      accepted.push(proposal);
    } else if (proposal.finalDeadline) {
      accepted.push({
        ...proposal,
        nationCode: primaryNation,
        rule: "age-28-roster-safety"
      });
    }
  }
  return accepted;
}
