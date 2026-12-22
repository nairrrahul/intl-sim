import type { DualNationalPlayer, Player } from "./types";

const RESTRICTED_SECONDARY_WEIGHT = 0.05;
const RECIPROCAL_RESTRICTED_PAIRS = [
  ["KVX", "SRB"], ["ALB", "SRB"], ["UKR", "RUS"],
  ["ARM", "AZE"], ["ARM", "TUR"], ["KVX", "BIH"], ["KOR", "PRK"],
  ["ISR", "PLE"], ["ISR", "IRN"], ["ISR", "IRQ"], ["ISR", "KSA"], ["ISR", "UAE"],
  ["ISR", "SYR"], ["ISR", "JOR"], ["ISR", "QAT"], ["ISR", "BHR"], ["ISR", "KUW"],
  ["IND", "PAK"]
] as const;
const RESTRICTED_SWITCH_ROUTES = new Set([
  "UKR:BLR",
  ...RECIPROCAL_RESTRICTED_PAIRS.flatMap(([a, b]) => [`${a}:${b}`, `${b}:${a}`])
]);

export function isDualNational(player: Player): player is DualNationalPlayer {
  return Boolean(player.secondaryNationality);
}

/** Preference used by the UI and decision rules. Apply the weighting once to the evolving ratio. */
export function getPrimaryNationalityPreference(player: Player): number {
  const decision = player.nationalityDecision;
  if (!decision) return 1;
  const primary = decision.primaryPreference;
  if (decision.commitment || !player.secondaryNationality ||
      !RESTRICTED_SWITCH_ROUTES.has(`${player.primaryNationality}:${player.secondaryNationality}`)) return primary;

  const secondary = (1 - primary) * RESTRICTED_SECONDARY_WEIGHT;
  return primary / (primary + secondary);
}

/** The senior team a player represents; an undecided dual-national remains with their primary nation. */
export function getSeniorNationCode(player: Player): string {
  return player.nationalityDecision?.commitment?.nationCode ?? player.primaryNationality;
}

/** Youth eligibility follows the senior commitment, or the primary nationality while undecided. */
export function getYouthNationCode(player: Player): string {
  return getSeniorNationCode(player);
}

export function swapPrimaryAndSecondaryNationalities(player: Player): void {
  const previousPrimary = player.primaryNationality;
  const previousSecondary = player.secondaryNationality;
  if (!previousSecondary) return;

  player.primaryNationality = previousSecondary;
  player.secondaryNationality = previousPrimary;

  const decision = player.nationalityDecision;
  if (!decision) return;
  decision.initialPrimaryPreference = 1 - decision.initialPrimaryPreference;
  decision.primaryPreference = 1 - decision.primaryPreference;
  decision.initialOpportunityDelta = -decision.initialOpportunityDelta;
  decision.persuasionNetLogOdds = -decision.persuasionNetLogOdds;
  decision.primaryYouthCapsCounted = getCountedPrimaryYouthCaps(player);
}

export function isPlayerCommittedToNation(player: Player, nationCode: string): boolean {
  if (!player.secondaryNationality) return player.primaryNationality === nationCode;
  return player.nationalityDecision?.commitment?.nationCode === nationCode;
}

export function getNationCaps(capsByNation: Record<string, number>, nationCode: string): number {
  return capsByNation[nationCode] ?? 0;
}

/** The first eight U20 caps for the primary nation count toward the preference bonus. */
export function getCountedPrimaryYouthCaps(player: Player): number {
  return Math.min(8, getNationCaps(player.youthCapsByNation, player.primaryNationality));
}
