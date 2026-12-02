import {
  getNationCaps, getSeniorNationCode, swapPrimaryAndSecondaryNationalities
} from "../players/nationality";
import type { CommitmentRule, NationalityDecision, Player } from "../players/types";
import type { World } from "../world/world";
import {
  getViableFormations, isPlayerSelectedInNationSquad, rankByOverall, refreshAllNationSquads,
  selectBestStartingXI, selectSubstitutes
} from "./squads";
import { POSITION_GROUP } from "../players/positions";

const INITIAL_PRIMARY_PRIOR = 0.62;
const GENERAL_PRIMARY_FIT_FLOOR = 0.55;
const HIGH_POTENTIAL_PRIMARY_FLOOR = 0.75;
export const HIGH_POTENTIAL_PRIMARY_FLOOR_MIN = 85;
const HIGH_POTENTIAL_PERSUASION_BONUS_MIN = 87;
const PERSUASION_BONUS = 0.1;
const PERSUASION_MIN_SCORE = 0.25;
const PERSUASION_CREDITS_PER_NATION = 3;
const PERSUASION_K = 0.04;
const PERSUASION_HISTORY_LIMIT = 1.2;
const GENERATION_PRIMARY_ONLY_WINDOWS = 4;
const VOLUNTARY_HISTORY_LENGTH = 12;
const VOLUNTARY_QUALIFYING_WINDOWS = 10;

interface Opportunity {
  currentFit: boolean;
  potentialFit: boolean;
  score: number;
}

interface PlayerSnapshot {
  player: Player;
  decision: NationalityDecision;
  primaryPreference: number;
  primary: Opportunity;
  secondary: Opportunity;
}

interface ProposedCommitment {
  player: Player;
  nationCode: string;
  rule: CommitmentRule;
  margin: number;
  finalDeadline: boolean;
}

type NationPools = Map<string, Player[]>;
type PoolPlayerState = Pick<Player, "id" | "overall" | "position">;

interface NationOpportunityCache {
  players: PoolPlayerState[];
  rankedPlayers: Player[];
  formation: string | null;
  fits: Map<string, boolean>;
}

const opportunityCacheByWorld = new WeakMap<World, Map<string, NationOpportunityCache>>();

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const logit = (value: number): number => Math.log(clamp(value, 0.0001, 0.9999) / (1 - clamp(value, 0.0001, 0.9999)));
const sigmoid = (value: number): number => 1 / (1 + Math.exp(-value));

function buildActiveNationPools(world: World): NationPools {
  const pools: NationPools = new Map();
  for (const player of world.players) {
    if (player.isRetired) continue;
    const nationCode = getSeniorNationCode(player);
    const pool = pools.get(nationCode) ?? [];
    pool.push(player);
    pools.set(nationCode, pool);
  }

  let nationCaches = opportunityCacheByWorld.get(world);
  if (!nationCaches) {
    nationCaches = new Map();
    opportunityCacheByWorld.set(world, nationCaches);
  }
  for (const nation of Object.values(world.international.nations)) {
    const players = pools.get(nation.code) ?? [];
    const formation = nation.formationLocked ? nation.formation : null;
    const existing = nationCaches.get(nation.code);
    let unchanged = existing?.formation === formation && existing.players.length === players.length;
    if (unchanged && existing) {
      for (let index = 0; index < players.length; index += 1) {
        const player = players[index];
        const previous = existing.players[index];
        if (previous.id !== player.id || previous.overall !== player.overall ||
            previous.position !== player.position) {
          unchanged = false;
          break;
        }
      }
    }
    if (!unchanged) {
      nationCaches.set(nation.code, {
        players: players.map(({ id, overall, position }) => ({ id, overall, position })),
        rankedPlayers: rankByOverall(players),
        formation,
        fits: new Map()
      });
    }
  }
  return pools;
}

function activeNationPlayers(
  pools: NationPools,
  nationCode: string,
  excludedIds: ReadonlySet<string> = new Set()
): Player[] {
  return (pools.get(nationCode) ?? []).filter(player => !excludedIds.has(player.id));
}

function selectedInCallup(
  world: World,
  pools: NationPools,
  nationCode: string,
  player: Player,
  overall: number
): boolean {
  const cache = opportunityCacheByWorld.get(world)?.get(nationCode);
  const cacheKey = `${player.id}:${player.position}:${overall}`;
  const cached = cache?.fits.get(cacheKey);
  if (cached !== undefined) return cached;

  const nation = world.international.nations[nationCode];
  if (!nation) return false;
  const candidate = { ...player, overall };
  let players: Player[];
  let ranked: Player[];
  if (cache) {
    ranked = [];
    let inserted = false;
    for (const member of cache.rankedPlayers) {
      if (member.id === player.id) continue;
      if (!inserted && member.overall < overall) {
        ranked.push(candidate);
        inserted = true;
      }
      ranked.push(member);
    }
    if (!inserted) ranked.push(candidate);
    players = ranked;
  } else {
    players = activeNationPlayers(pools, nationCode, new Set([player.id]));
    players.push(candidate);
    ranked = rankByOverall(players);
  }
  const selected = isPlayerSelectedInNationSquad(
    players,
    nation.formationLocked ? nation.formation : null,
    player.id,
    ranked
  );
  cache?.fits.set(cacheKey, selected);
  return selected;
}

function getOpportunity(world: World, pools: NationPools, player: Player, nationCode: string): Opportunity {
  const currentFit = selectedInCallup(world, pools, nationCode, player, player.overall);
  const potentialFit = selectedInCallup(world, pools, nationCode, player, player.potential);
  const currentWeight = 0.2 + 0.6 * clamp((player.age - 15) / 15, 0, 1);
  return {
    currentFit,
    potentialFit,
    score: currentWeight * Number(currentFit) + (1 - currentWeight) * Number(potentialFit)
  };
}

function getOpportunityDelta(
  world: World,
  pools: NationPools,
  player: Player
): { primary: Opportunity; secondary: Opportunity; delta: number } {
  if (!player.secondaryNationality) throw new Error(`Player ${player.id} is not dual-national.`);
  const primary = getOpportunity(world, pools, player, player.primaryNationality);
  const secondary = getOpportunity(world, pools, player, player.secondaryNationality);
  return { primary, secondary, delta: primary.score - secondary.score };
}

/** Initializes a newly generated or manually added dual-national after its final generation ratings are set. */
export function initializeNationalityDecision(
  world: World,
  player: Player,
  pools: NationPools = buildActiveNationPools(world)
): void {
  if (!player.secondaryNationality) {
    player.nationalityDecision = null;
    return;
  }
  const opportunity = getOpportunityDelta(world, pools, player);
  let initialPreference = sigmoid(logit(INITIAL_PRIMARY_PRIOR) + 2 * opportunity.delta);
  if (opportunity.primary.potentialFit) {
    initialPreference = Math.max(initialPreference, GENERAL_PRIMARY_FIT_FLOOR);
    if (player.potential >= HIGH_POTENTIAL_PRIMARY_FLOOR_MIN) {
      initialPreference = Math.max(initialPreference, HIGH_POTENTIAL_PRIMARY_FLOOR);
    }
  }
  player.nationalityDecision = {
    generationYear: world.year,
    generationWindowOrdinal: world.international.windows.length,
    generationOverall: player.overall,
    generationPotential: player.potential,
    initialPrimaryPreference: initialPreference,
    primaryPreference: initialPreference,
    initialOpportunityDelta: opportunity.delta,
    persuasionNetLogOdds: 0,
    persuasionAttempts: { [player.primaryNationality]: 0, [player.secondaryNationality]: 0 },
    eligibilityObservations: { [player.primaryNationality]: 0, [player.secondaryNationality]: 0 },
    preferenceHistory: [],
    annualPreferenceLeader: null,
    annualPreferenceLeaderYears: 0,
    primaryYouthCapsCounted: Math.min(3, getNationCaps(player.youthCapsByNation, player.primaryNationality)),
    commitment: null
  };
}

/** Initializes a season intake against one shared nation-pool snapshot. */
export function initializeNationalityDecisions(world: World, players: Player[]): void {
  const pools = buildActiveNationPools(world);
  for (const player of players) initializeNationalityDecision(world, player, pools);
}

/** Preserves pre-feature behavior for dual nationals already present in an older save. */
export function createLegacyPrimaryDecision(player: Player, year: number, windowOrdinal: number): NationalityDecision | null {
  if (!player.secondaryNationality) return null;
  return {
    generationYear: year,
    generationWindowOrdinal: windowOrdinal,
    generationOverall: player.overall,
    generationPotential: player.potential,
    initialPrimaryPreference: 1,
    primaryPreference: 1,
    initialOpportunityDelta: 0,
    persuasionNetLogOdds: 0,
    persuasionAttempts: { [player.primaryNationality]: 0, [player.secondaryNationality]: 0 },
    eligibilityObservations: { [player.primaryNationality]: 0, [player.secondaryNationality]: 0 },
    preferenceHistory: [],
    annualPreferenceLeader: player.primaryNationality,
    annualPreferenceLeaderYears: 0,
    primaryYouthCapsCounted: Math.min(3, getNationCaps(player.youthCapsByNation, player.primaryNationality)),
    commitment: { nationCode: player.primaryNationality, year: null, age: null, rule: "legacy" }
  };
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

/** Reconciles position-specific opportunity and real primary U20 appearances once per season. */
export function updateAnnualNationalityPreferences(world: World): void {
  if (world.international.nationalityDecisionsUpdatedYear === world.year) return;
  const pools = buildActiveNationPools(world);
  for (const player of world.players) {
    const decision = player.nationalityDecision;
    if (!decision || decision.commitment || !player.secondaryNationality) continue;

    const opportunity = getOpportunityDelta(world, pools, player);
    const primaryYouthCaps = Math.min(3, getNationCaps(player.youthCapsByNation, player.primaryNationality));
    decision.primaryYouthCapsCounted = Math.max(decision.primaryYouthCapsCounted, primaryYouthCaps);
    const targetLogOdds =
      logit(decision.initialPrimaryPreference) +
      2 * (opportunity.delta - decision.initialOpportunityDelta) +
      clamp(decision.persuasionNetLogOdds, -PERSUASION_HISTORY_LIMIT, PERSUASION_HISTORY_LIMIT) +
      0.25 * decision.primaryYouthCapsCounted;
    const progress = annualUpdateRate(player.age);
    decision.primaryPreference = clamp(
      sigmoid(logit(decision.primaryPreference) * (1 - progress) + targetLogOdds * progress),
      0.01,
      0.99
    );

    const leader = decision.primaryPreference >= 0.5 ? player.primaryNationality : player.secondaryNationality;
    if (leader === decision.annualPreferenceLeader) {
      decision.annualPreferenceLeaderYears += 1;
    } else {
      decision.annualPreferenceLeader = leader;
      decision.annualPreferenceLeaderYears = 1;
    }
  }
  world.international.nationalityDecisionsUpdatedYear = world.year;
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
      snapshot.player.secondaryNationality!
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

function earlySecondaryBlocked(snapshot: PlayerSnapshot): boolean {
  return snapshot.player.age < 22 && snapshot.primary.score >= 0.65;
}

function chooseCurrentLeader(snapshot: PlayerSnapshot): string {
  return snapshot.primaryPreference >= 0.5
    ? snapshot.player.primaryNationality
    : snapshot.player.secondaryNationality!;
}

function getProposal(snapshot: PlayerSnapshot, world: World): ProposedCommitment | null {
  const { player, decision, primary, secondary } = snapshot;
  const primaryCode = player.primaryNationality;
  const secondaryCode = player.secondaryNationality!;
  const primaryShare = snapshot.primaryPreference;
  const secondaryShare = 1 - primaryShare;
  const leaderCode = chooseCurrentLeader(snapshot);
  const leaderShare = Math.max(primaryShare, secondaryShare);
  const generationHighPerformer = decision.generationPotential >= 87 || decision.generationOverall >= 80;
  const currentlyHighPerformer = player.potential >= 87 || player.overall >= 80;

  const propose = (nationCode: string, rule: CommitmentRule, finalDeadline = false): ProposedCommitment | null => {
    if (nationCode === secondaryCode && earlySecondaryBlocked(snapshot)) return null;
    const margin = nationCode === primaryCode ? primaryShare - secondaryShare : secondaryShare - primaryShare;
    return { player, nationCode, rule, margin, finalDeadline };
  };

  if (player.age >= 18 && player.age <= 20) {
    if (primary.potentialFit !== secondary.potentialFit) {
      const nationCode = primary.potentialFit ? primaryCode : secondaryCode;
      const share = nationCode === primaryCode ? primaryShare : secondaryShare;
      if (share >= 0.7) {
        const proposal = propose(nationCode, "clear-path");
        if (proposal) return proposal;
      }
    }
    const primaryOverall = world.international.nations[primaryCode]?.overall ?? 0;
    const secondaryOverall = world.international.nations[secondaryCode]?.overall ?? 0;
    if (primaryOverall - secondaryOverall >= 25 &&
        player.potential <= primaryOverall - 30 && secondaryShare >= 0.66) {
      const proposal = propose(secondaryCode, "clear-path");
      if (proposal) return proposal;
    }
    if (secondaryOverall - primaryOverall >= 25 &&
        player.potential <= secondaryOverall - 30 && primaryShare >= 0.66) {
      return propose(primaryCode, "clear-path");
    }
  }

  if (player.age >= 18 && currentlyHighPerformer) {
    if (primary.currentFit && secondary.currentFit) {
      if (primaryShare >= 0.6) return propose(primaryCode, "high-performer");
      if (primaryShare <= 0.4) return propose(secondaryCode, "high-performer");
    } else if (primary.currentFit && primaryShare >= 0.6) {
      return propose(primaryCode, "high-performer");
    } else if (secondary.currentFit && secondaryShare >= 0.6) {
      const proposal = propose(secondaryCode, "high-performer");
      if (proposal) return proposal;
    }
  }

  if (generationHighPerformer && player.age >= 22) {
    if (primary.currentFit !== secondary.currentFit) {
      if (secondary.currentFit && primaryShare >= 0.8) return propose(primaryCode, "high-performer-deadline");
      return propose(primary.currentFit ? primaryCode : secondaryCode, "high-performer-deadline");
    }
    return propose(leaderCode, "high-performer-deadline");
  }

  if (player.age >= 18 && player.age <= 24 && decision.preferenceHistory.length >= VOLUNTARY_HISTORY_LENGTH) {
    const primaryWindows = decision.preferenceHistory.filter(code => code === primaryCode).length;
    const secondaryWindows = decision.preferenceHistory.filter(code => code === secondaryCode).length;
    const primaryHasAttempt = (decision.persuasionAttempts[primaryCode] ?? 0) > 0 ||
      getNationCaps(player.youthCapsByNation, primaryCode) > 0;
    const secondaryHasAttempt = (decision.persuasionAttempts[secondaryCode] ?? 0) > 0;
    if (primaryWindows >= VOLUNTARY_QUALIFYING_WINDOWS &&
        (primaryHasAttempt || player.age >= 21)) return propose(primaryCode, "voluntary");
    if (secondaryWindows >= VOLUNTARY_QUALIFYING_WINDOWS &&
        (secondaryHasAttempt || player.age >= 21)) return propose(secondaryCode, "voluntary");
  }

  if (player.age >= 18 && player.age <= 24) {
    const eligible = primary.currentFit || secondary.currentFit;
    const primaryAttempts = decision.persuasionAttempts[primaryCode] ?? 0;
    const secondaryAttempts = decision.persuasionAttempts[secondaryCode] ?? 0;
    if (eligible && leaderShare >= 0.6) {
      if (primaryShare < 0.35 && secondary.currentFit &&
          secondaryAttempts >= 3 && decision.eligibilityObservations[secondaryCode] >= 3) {
        return propose(secondaryCode, "expedited");
      }
      const secondaryOnlyThreshold =
        !primary.currentFit && secondary.currentFit && player.age >= 21 && primary.score < 0.65;
      if (secondaryOnlyThreshold && primaryShare < 0.385 &&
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

function hasSafePrimaryRoster(
  world: World,
  pools: NationPools,
  nationCode: string,
  removedIds: ReadonlySet<string>
): boolean {
  const players = activeNationPlayers(pools, nationCode, removedIds);
  const viable = getViableFormations(players);
  if (viable.length === 0) return false;
  const nation = world.international.nations[nationCode];
  const formation = nation?.formationLocked && viable.some(option => option.formation === nation.formation)
    ? nation.formation
    : viable[0].formation;
  const startingXI = selectBestStartingXI(players, formation);
  if (!startingXI) return false;
  const substitutes = selectSubstitutes(players, startingXI);
  if (substitutes.length !== 7) return false;
  const quotaCounts = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const player of substitutes) quotaCounts[POSITION_GROUP[player.position]] += 1;
  return quotaCounts.GK >= 1 && quotaCounts.DEF >= 2 &&
    quotaCounts.MID >= 2 && quotaCounts.FWD >= 2;
}

function applyProposal(world: World, proposal: ProposedCommitment): void {
  const decision = proposal.player.nationalityDecision;
  if (!decision) throw new Error(`Player ${proposal.player.id} has no nationality decision state.`);
  if (proposal.nationCode === proposal.player.secondaryNationality) {
    swapPrimaryAndSecondaryNationalities(proposal.player);
  }
  decision.commitment = {
    nationCode: proposal.nationCode,
    year: world.year,
    age: proposal.player.age,
    rule: proposal.rule
  };
}

/** Runs persuasion and decisions once per window from a frozen player/squad snapshot. */
export function processNationalityCommitmentWindow(world: World, windowOrdinal: number): number {
  const pools = buildActiveNationPools(world);
  const snapshots = world.players.flatMap(player => {
    const decision = player.nationalityDecision;
    if (!decision || decision.commitment || !player.secondaryNationality || player.isRetired) return [];
    const opportunities = getOpportunityDelta(world, pools, player);
    return [{
      player,
      decision,
      primaryPreference: decision.primaryPreference,
      primary: opportunities.primary,
      secondary: opportunities.secondary
    }];
  });

  for (const snapshot of snapshots) {
    for (const [nationCode, opportunity] of [
      [snapshot.player.primaryNationality, snapshot.primary],
      [snapshot.player.secondaryNationality!, snapshot.secondary]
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

    const byNation = allocations.get(snapshot.player.id) ?? {};
    const primaryCredits = byNation[snapshot.player.primaryNationality] ?? 0;
    const secondaryCredits = byNation[snapshot.player.secondaryNationality!] ?? 0;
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
      decision.persuasionAttempts[snapshot.player.secondaryNationality!] =
        (decision.persuasionAttempts[snapshot.player.secondaryNationality!] ?? 0) + secondaryCredits;
    }
  }

  const proposals = snapshots
    .map(snapshot => getProposal(snapshot, world))
    .filter((proposal): proposal is ProposedCommitment => proposal !== null)
    .sort((a, b) => b.margin - a.margin || a.player.id.localeCompare(b.player.id));
  const removedByNation = new Map<string, Set<string>>();
  const accepted: ProposedCommitment[] = [];

  for (const proposal of proposals) {
    if (proposal.nationCode === proposal.player.primaryNationality) {
      accepted.push(proposal);
      continue;
    }
    const primaryNation = proposal.player.primaryNationality;
    const removed = removedByNation.get(primaryNation) ?? new Set<string>();
    const candidateRemoved = new Set(removed);
    candidateRemoved.add(proposal.player.id);
    if (hasSafePrimaryRoster(world, pools, primaryNation, candidateRemoved)) {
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

  const assignmentsChanged = accepted.some(proposal => proposal.nationCode !== proposal.player.primaryNationality);
  for (const proposal of accepted) applyProposal(world, proposal);
  if (assignmentsChanged) {
    refreshAllNationSquads(world);
  }
  return accepted.length;
}
