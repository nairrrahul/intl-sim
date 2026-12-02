import type { Player } from "./types";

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
