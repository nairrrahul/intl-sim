import { getInternationalWindowIndex, getInternationalWindowLocation, getInternationalWindowTypeAt } from "../../calendar/windowCalendar";
import { chooseWorldCupHosts } from "./hosts";
import { recordInternationalCompetitionHosts } from "../fixedHosts";
import { assertWorldCupAllocations } from "./allocations";
import {
  createAfricaRegion, createSouthAmericaRegion, createConcacafRegion,
  createAsiaRegion, createOceaniaRegion, createEuropeRegion
} from "./regions";
import { createIntercontinentalRegion } from "./intercontinental";
import { isWorldCupWindowType } from "./phases";
import type { WorldCupWindowType } from "./phases";
import type { WorldCupConfederation, WorldCupEdition, WorldCupState } from "./types";
import type { FixedCompetitionHosts } from "../fixedHosts";

const CONFEDERATIONS: WorldCupConfederation[] = ["UEFA", "CONCACAF", "CONMEBOL", "OFC", "AFC", "CAF"];

export function createWorldCupState(): WorldCupState {
  assertWorldCupAllocations();
  return { editions: [] };
}

export function usesLegacyQualifyingCalendar(edition: WorldCupEdition, confederation: string): boolean {
  return (confederation === "AFC" && edition.afcFormat === "threeRounds") ||
    (confederation === "CONCACAF" && edition.concacafRound2GroupSize === 5);
}

export function getWorldCupWindowType(confederation: string, year: number, windowId: string, state?: WorldCupState): WorldCupWindowType | null {
  const legacy = (confederation === "AFC" || confederation === "CONCACAF") && state?.editions.some(edition =>
    year >= edition.year - 3 && year <= edition.year && usesLegacyQualifyingCalendar(edition, confederation));
  const type = getInternationalWindowTypeAt(confederation, getInternationalWindowIndex(year, windowId), legacy);
  return isWorldCupWindowType(type) ? type : null;
}

export function getWorldCupSeasonForWindow(year: number, windowId: string): number {
  const currentType = CONFEDERATIONS.map(confed => getWorldCupWindowType(confed, year, windowId))
    .find(type => type === "WC");
  if (currentType) return year;
  const currentIndex = getInternationalWindowIndex(year, windowId);
  for (let offset = 1; offset <= 24; offset++) {
    const location = getInternationalWindowLocation(currentIndex + offset);
    if (getWorldCupWindowType("UEFA", location.year, location.windowId) === "WC") return location.year;
  }
  throw new Error(`Could not find the next World Cup window after ${year} ${windowId}.`);
}

export function ensureWorldCupEdition(
  state: WorldCupState,
  year: number,
  worldRanks: Record<string, number>,
  fixedCompetitionHosts: FixedCompetitionHosts
): WorldCupEdition {
  const existing = state.editions.find(edition => edition.year === year);
  if (existing) {
    existing.seedRanks = { ...worldRanks };
    return existing;
  }
  const previous = [...state.editions].sort((a, b) => a.year - b.year);
  const hostSelection = chooseWorldCupHosts(year, previous, fixedCompetitionHosts);
  const regions = {
    UEFA: createEuropeRegion(),
    CONCACAF: createConcacafRegion(),
    CONMEBOL: createSouthAmericaRegion(),
    OFC: createOceaniaRegion(),
    AFC: createAsiaRegion(),
    CAF: createAfricaRegion()
  };
  const edition: WorldCupEdition = {
    afcFormat: "fiveRounds",
    concacafRound2GroupSize: 4,
    id: `WCQ-${year}`,
    year,
    hosts: hostSelection.hosts,
    blockedConfederations: hostSelection.blockedConfederations,
    seedRanks: { ...worldRanks },
    regions,
    intercontinental: createIntercontinentalRegion(),
    tournament: null
  };
  state.editions.push(edition);
  recordInternationalCompetitionHosts(fixedCompetitionHosts, "WC", year + 1, edition.hosts);
  return edition;
}

export function isFirstWorldCupEdition(state: WorldCupState, edition: WorldCupEdition): boolean {
  return state.editions.reduce((first, candidate) => Math.min(first, candidate.year), edition.year) === edition.year;
}

export function findWorldCupEdition(state: WorldCupState, year: number): WorldCupEdition | null {
  return state.editions.find(edition => edition.year === year) ?? null;
}

export function getWorldCupEdition(state: WorldCupState, id: string): WorldCupEdition {
  const edition = state.editions.find(item => item.id === id || item.tournament?.id === id);
  if (!edition) throw new Error(`Unknown World Cup edition "${id}".`);
  return edition;
}
