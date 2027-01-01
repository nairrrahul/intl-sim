import fixedCompetitionHostsRaw from "../data/intl_competition_hosts.json";
import { getConfederation, getAllNationCodes } from "../../nations/nations";
import type { InternationalState } from "../types";

/** Hosts fixed in advance for specific competition editions (competition code -> year -> "A|B"). */
export type FixedCompetitionHosts = Record<string, Record<string, string>>;

const initialHosts = fixedCompetitionHostsRaw as FixedCompetitionHosts;
const hostRules: Record<string, {
  total: number;
  perConfederation?: number;
  confederation?: string;
  cycle: number;
}> = {
  OLY: { total: 1, cycle: 4 },
  WC: { total: 6, perConfederation: 3, cycle: 4 },
  COPA: { total: 2, confederation: "CONMEBOL", cycle: 4 },
  AFCON: { total: 3, confederation: "CAF", cycle: 2 },
  AFCCUP: { total: 3, confederation: "AFC", cycle: 4 },
  OFCCUP: { total: 1, confederation: "OFC", cycle: 4 },
  EURO: { total: 3, confederation: "UEFA", cycle: 4 }
};

export function createFixedCompetitionHosts(): FixedCompetitionHosts {
  return Object.fromEntries(Object.entries(initialHosts).map(([competition, years]) => [
    competition, { ...years }
  ]));
}

export function getFixedInternationalCompetitionHosts(
  competition: string,
  year: number,
  fixedHosts: FixedCompetitionHosts
): string[] | null {
  const configuredHosts = fixedHosts[competition]?.[String(year)];
  if (!configuredHosts) return null;
  const hosts = configuredHosts.split("|");
  if (hosts.some(host => !host) || new Set(hosts).size !== hosts.length) {
    throw new Error(`Invalid fixed host configuration for ${competition} ${year}.`);
  }
  return hosts;
}

export function recordInternationalCompetitionHosts(
  fixedHosts: FixedCompetitionHosts,
  competition: string,
  year: number,
  hosts: string[]
): void {
  fixedHosts[competition] ??= {};
  fixedHosts[competition][String(year)] = hosts.join("|");
}

export function validateFixedCompetitionHosts(
  competition: string,
  year: number,
  hosts: string[],
  fixedHosts: FixedCompetitionHosts
): string[] {
  const rules = hostRules[competition];
  if (!rules) return [`Unknown competition "${competition}".`];
  const errors: string[] = [];
  if (!Number.isInteger(year) || year < new Date().getFullYear()) {
    errors.push("Enter a valid future year.");
  }
  const configuredYears = Object.keys(fixedHosts[competition] ?? {}).map(Number);
  const cycleStart = configuredYears.length ? Math.min(...configuredYears) : new Date().getFullYear();
  if (Number.isInteger(year) && (year - cycleStart) % rules.cycle !== 0) {
    errors.push(`The year must follow the ${rules.cycle}-year competition cycle (starting in ${cycleStart}).`);
  }
  if (hosts.length === 0) errors.push("Add at least one host.");
  if (hosts.length > rules.total) errors.push(`Too many hosts (maximum ${rules.total}).`);
  const duplicateHosts = hosts.filter((host, index) => hosts.indexOf(host) !== index);
  if (duplicateHosts.length) errors.push(`Duplicate host(s): ${[...new Set(duplicateHosts)].join(", ")}.`);

  const knownNations = new Set(getAllNationCodes());
  for (const host of hosts) {
    if (!knownNations.has(host)) errors.push(`Unknown nation code ${host}.`);
    else {
      const confederation = getConfederation(host);
      if (rules.confederation && confederation !== rules.confederation) {
        errors.push(`${host} belongs to ${confederation ?? "an unknown confederation"}; ${competition} hosts must belong to ${rules.confederation}.`);
      }
    }
  }

  if (rules.perConfederation) {
    const confederationCounts = new Map<string, number>();
    for (const host of hosts) {
      const confederation = getConfederation(host);
      if (!confederation) continue;
      const count = (confederationCounts.get(confederation) ?? 0) + 1;
      confederationCounts.set(confederation, count);
      if (count > rules.perConfederation) {
        errors.push(`${competition} allows at most ${rules.perConfederation} hosts from ${confederation}.`);
      }
    }
  }

  const adjacentYears = [year - rules.cycle, year + rules.cycle]
    .filter(candidate => Object.prototype.hasOwnProperty.call(fixedHosts[competition] ?? {}, String(candidate)));
  for (const adjacentYear of adjacentYears) {
    const adjacentHosts = (fixedHosts[competition]?.[String(adjacentYear)] ?? "").split("|").filter(Boolean);
    const consecutiveHosts = hosts.filter(host => adjacentHosts.includes(host));
    if (consecutiveHosts.length) {
      const direction = adjacentYear < year ? "previous" : "next";
      errors.push(`${[...new Set(consecutiveHosts)].join(", ")} also host the ${direction} ${competition} edition (${adjacentYear}); hosts cannot be back-to-back.`);
    }
  }

  if (competition === "WC") {
    const nearbyYears = [-2, -1, 1, 2]
      .map(offset => year + offset * rules.cycle)
      .filter(nearbyYear => Object.prototype.hasOwnProperty.call(fixedHosts[competition] ?? {}, String(nearbyYear)));
    const nearbyHosts = nearbyYears.flatMap(nearbyYear =>
      (fixedHosts[competition]?.[String(nearbyYear)] ?? "").split("|").filter(Boolean)
    );
    const nearbyConfederations = new Set(nearbyHosts.map(getConfederation).filter(Boolean));
    const blocked = [...new Set(hosts
      .map(host => getConfederation(host))
      .filter((confederation): confederation is string => !!confederation && nearbyConfederations.has(confederation)))];
    if (blocked.length) {
      errors.push(`The following confederation(s) cannot host within two World Cup editions: ${blocked.join(", ")}.`);
    }
  }
  return [...new Set(errors)];
}

/** Once a competition draw/qualifier has been created, its selected hosts are already in use. */
export function isCompetitionHostSelectionLocked(
  state: InternationalState,
  competition: string,
  year: number
): boolean {
  switch (competition) {
    case "OLY":
      return state.olympics.editions.some(edition => edition.year + 1 === year);
    case "WC":
      return state.worldCup.editions.some(edition => edition.year + 1 === year);
    case "EURO":
      return state.euroQualifiers.editions.some(edition => edition.tournamentYear + 1 === year) ||
        state.euro.editions.some(edition => edition.year + 1 === year);
    case "AFCON":
      return state.afcon.qualifyingEditions.some(edition => edition.tournamentYear === year) ||
        state.afcon.editions.some(edition => edition.year + 1 === year);
    case "AFCCUP":
      return state.afcCup.qualifyingEditions.some(edition => edition.tournamentYear === year) ||
        state.afcCup.editions.some(edition => edition.year + 1 === year);
    case "OFCCUP":
      return state.ofcCup.qualifyingEditions.some(edition => edition.tournamentYear === year) ||
        state.ofcCup.editions.some(edition => edition.year + 1 === year);
    case "COPA":
      return state.copaAmerica.editions.some(edition => edition.year + 1 === year);
    case "GC":
      return state.goldCup.editions.some(edition => edition.year + 1 === year);
    default:
      return false;
  }
}

