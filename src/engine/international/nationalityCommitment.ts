import { getPlayerName } from "../players/display";
import {
  getCountedPrimaryYouthCaps, getPrimaryNationalityPreference, getSeniorNationCode, isDualNational,
  swapPrimaryAndSecondaryNationalities
} from "../players/nationality";
import type { InternationalCommitment, LiveCommitmentRule, NationalityDecision, Player, DualNationalPlayer } from "../players/types";
import type { AssociationChange, World } from "../world/world";
import {
  activeNationPlayers, buildActiveNationPools, getActiveRoster, getCallUpCutoff, getOpportunityComparison, invalidateNationalityOpportunityCache
} from "./nationalityOpportunity";
import type { NationPools } from "./nationalityOpportunity";
import {
  arbitrateCommitmentProposals, evaluateCommitmentProposal, getInitialPrimaryPreference, updateAnnualPreference, updateWindowPreferences
} from "./nationalityPolicy";
import type { PlayerSnapshot, ProposedCommitment } from "./nationalityPolicy";
import { buildNationSquad, getMatchdayCallUp, refreshNationSquad, SENIOR_SUBSTITUTE_COUNT } from "./squads";
import type { WindowRecord } from "./types";

function createDecision(
  player: DualNationalPlayer, year: number, windowOrdinal: number, primaryPreference: number,
  opportunityDelta: number, commitment: InternationalCommitment | null
): NationalityDecision {
  const { primaryNationality, secondaryNationality } = player;
  return {
    generationYear: year,
    generationWindowOrdinal: windowOrdinal,
    generationOverall: player.overall,
    generationPotential: player.potential,
    initialPrimaryPreference: primaryPreference,
    primaryPreference,
    initialOpportunityDelta: opportunityDelta,
    persuasionNetLogOdds: 0,
    persuasionAttempts: { [primaryNationality]: 0, [secondaryNationality]: 0 },
    eligibilityObservations: { [primaryNationality]: 0, [secondaryNationality]: 0 },
    preferenceHistory: [],
    annualPreferenceLeader: commitment ? primaryNationality : null,
    annualPreferenceLeaderYears: 0,
    primaryYouthCapsCounted: getCountedPrimaryYouthCaps(player),
    commitment
  };
}

/** Initializes a newly generated or manually added dual-national after its final generation ratings are set. */
export function initializeNationalityDecision(
  world: World, player: Player, pools = buildActiveNationPools(world)
): void {
  if (!isDualNational(player)) {
    player.nationalityDecision = null;
    return;
  }
  const opportunity = getOpportunityComparison(world, pools, player);
  const { nations } = world.international;
  const primary = nations[player.primaryNationality];
  const secondary = nations[player.secondaryNationality];
  const strengthGap = primary && secondary ? primary.overall - secondary.overall : 0;
  const cutoff = getCallUpCutoff(world, player, player.primaryNationality);
  const preference = getInitialPrimaryPreference(player, opportunity, cutoff, strengthGap);
  player.nationalityDecision = createDecision(
    player, world.year, world.international.windows.length, preference, opportunity.delta, null
  );
}

/** Initializes a season intake against one shared nation-pool snapshot. */
export function initializeNationalityDecisions(world: World, players: Player[]): void {
  const pools = buildActiveNationPools(world);
  for (const player of players) initializeNationalityDecision(world, player, pools);
}

/** Preserves pre-feature behavior for dual nationals already present in an older save. */
export function createLegacyPrimaryDecision(player: Player, year: number, windowOrdinal: number): NationalityDecision | null {
  if (!isDualNational(player)) return null;
  return createDecision(player, year, windowOrdinal, 1, 0, {
    nationCode: player.primaryNationality, year: null, age: null, rule: "legacy"
  });
}

/** Reconciles position-specific opportunity and real primary U20 appearances once per season. */
export function updateAnnualNationalityPreferences(world: World): void {
  if (world.international.nationalityDecisionsUpdatedYear === world.year) return;
  const pools = buildActiveNationPools(world);
  for (const player of world.players) {
    const decision = player.nationalityDecision;
    if (!decision || decision.commitment || !isDualNational(player)) continue;
    updateAnnualPreference(player, decision, getOpportunityComparison(world, pools, player).delta);
  }
  world.international.nationalityDecisionsUpdatedYear = world.year;
}

export interface NationalityCommitmentResult {
  previousNation: string;
  nationCode: string;
  associationChange: AssociationChange | null;
  /** Nation codes whose senior and U20 squads lost or gained an eligible player. */
  affectedSquads: readonly string[];
}

export function commitPlayerToNation(
  world: World, player: Player, nationCode: string, rule: LiveCommitmentRule, calendarYear: number
): NationalityCommitmentResult {
  const decision = player.nationalityDecision;
  if (!decision || decision.commitment || !isDualNational(player)) {
    throw new Error(`Player ${player.id} has no open nationality decision.`);
  }
  if ((nationCode !== player.primaryNationality && nationCode !== player.secondaryNationality) ||
      !world.international.nations[nationCode]) {
    throw new Error(`Player ${player.id} is not eligible for ${nationCode}.`);
  }
  if (player.caps > 0 && (player.seniorCapsByNation[nationCode] ?? 0) !== player.caps) {
    throw new Error(`Player ${player.id} already has senior caps for another nation.`);
  }

  const previousNation = getSeniorNationCode(player);
  const associationChange = nationCode === previousNation ? null : {
    playerId: player.id,
    playerName: getPlayerName(player),
    age: player.age,
    overall: player.overall,
    originalNation: previousNation,
    newNation: nationCode,
    year: calendarYear
  };
  // Capture the adjusted preference before swapping nationality order.
  decision.primaryPreference = getPrimaryNationalityPreference(player);
  if (associationChange) {
    swapPrimaryAndSecondaryNationalities(player);
    world.associationChanges.push(associationChange);
  }
  decision.commitment = { nationCode, year: world.year, age: player.age, rule };

  return {
    previousNation, nationCode, associationChange,
    affectedSquads: associationChange ? [previousNation, nationCode] : []
  };
}

/** Rebuilds affected squads. An existing window's call-ups are replaced only when the caller supplies that window. */
export function refreshNationalitySquads(
  world: World, codes: Iterable<string>, { window, pools }: {
    window?: WindowRecord;
    pools?: NationPools;
  } = {}
): void {
  const affected = new Set(codes);
  if (!affected.size) return;
  for (const code of affected) {
    const nation = world.international.nations[code];
    if (!nation) continue;
    refreshNationSquad(world, nation, pools ? pools.get(code) ?? [] : undefined);
    if (window) {
      const callUp = getMatchdayCallUp(nation);
      if (callUp.length) window.callUps[code] = callUp;
      else delete window.callUps[code];
    }
  }
  invalidateNationalityOpportunityCache(world);
}

function movePlayerBetweenPools(pools: NationPools, player: Player, previousNation: string, nextNation: string): void {
  const previousPool = pools.get(previousNation);
  const previousIndex = previousPool?.findIndex(member => member.id === player.id) ?? -1;
  if (previousPool && previousIndex >= 0) previousPool.splice(previousIndex, 1);
  const nextPool = pools.get(nextNation) ?? [];
  const nextIndex = nextPool.findIndex(member => member.id.localeCompare(player.id) > 0);
  nextPool.splice(nextIndex < 0 ? nextPool.length : nextIndex, 0, player);
  pools.set(nextNation, nextPool);
}

/** Runs persuasion and arbitrates proposals against pre-switch squads before applying any commitments. */
export function processNationalityCommitmentWindow(world: World, windowOrdinal: number, calendarYear: number): number {
  const { pools, dualNationals } = getActiveRoster(world);
  const snapshots: PlayerSnapshot[] = [];
  for (const player of dualNationals) {
    const decision = player.nationalityDecision;
    if (!decision || decision.commitment || !isDualNational(player) || player.isRetired || player.caps > 0) continue;
    const { primary, secondary } = getOpportunityComparison(world, pools, player);
    snapshots.push({ player, decision, primaryPreference: getPrimaryNationalityPreference(player), primary, secondary });
  }

  updateWindowPreferences(snapshots, windowOrdinal);

  const { nations } = world.international;
  const proposals: ProposedCommitment[] = [];
  for (const snapshot of snapshots) {
    const { player } = snapshot;
    const proposal = evaluateCommitmentProposal(
      snapshot, getPrimaryNationalityPreference(player),
      nations[player.primaryNationality]?.overall ?? 0, nations[player.secondaryNationality]?.overall ?? 0
    );
    if (proposal) proposals.push(proposal);
  }
  const accepted = arbitrateCommitmentProposals(proposals, (code, removedIds) => {
    const nation = nations[code];
    const squad = buildNationSquad(activeNationPlayers(pools, code, removedIds), nation?.formationLocked ? nation.formation : null);
    return squad.startingXI.every(Boolean) && squad.substitutes.length === SENIOR_SUBSTITUTE_COUNT;
  });

  const changedNations = new Set<string>();
  for (const proposal of accepted) {
    const result = commitPlayerToNation(world, proposal.player, proposal.nationCode, proposal.rule, calendarYear);
    for (const code of result.affectedSquads) changedNations.add(code);
    if (result.associationChange) {
      movePlayerBetweenPools(pools, proposal.player, result.previousNation, result.nationCode);
    }
  }
  refreshNationalitySquads(world, changedNations, { pools });
  return accepted.length;
}
