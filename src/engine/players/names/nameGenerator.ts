import baseProbsRaw from "./data/base_probs.json";
import dualNatsRaw from "./data/dual_nats.json";
import nationInfoRaw from "../../nations/data/nation_info.json";
import { fullMappings } from "./data/groups";
import firstNamesRaw from "fifa-name-generator/first_names.json";
import lastNamesRaw from "fifa-name-generator/last_names.json";
import doubleBarrelRatesRaw from "fifa-name-generator/double_barrel.json";
import { pickRandom, random } from "../../shared/random";

const BASE_PROBS = baseProbsRaw as Record<string, number>;
const DUAL_NATIONALITIES = dualNatsRaw as unknown as Record<string, Record<string, number>>;
const NATION_INFO = nationInfoRaw as unknown as Record<string, { threeLetterCode: string }>;
const FULL_MAPPINGS = fullMappings;
const firstNames: Record<string, string[]> = firstNamesRaw;
const lastNames: Record<string, string[]> = lastNamesRaw;
const doubleBarrelRates: Record<string, number> = doubleBarrelRatesRaw;

const NATION_BY_CODE = new Map(Object.entries(NATION_INFO).map(([name, info]) => [info.threeLetterCode, [name, info] as [string, { threeLetterCode: string }]]));

function getNationByCode(code: string): [string, { threeLetterCode: string }] | null {
  return NATION_BY_CODE.get(code) ?? null;
}

function getRandomNationality(probabilities: Record<string, number> | undefined): string | null {
  const entries = Object.entries(probabilities ?? {});
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);

  if (total <= 0) {
    return null;
  }

  let draw = random() * total;

  for (const [code, weight] of entries) {
    if (draw < weight) {
      return code;
    }

    draw -= weight;
  }

  return entries[entries.length - 1][0];
}

export function getRandomNationCode(): string {
  const codes = Object.values(NATION_INFO)
    .map(info => info.threeLetterCode);

  return pickRandom(codes);
}

export function getSecondaryNationality(primaryCode: string): string | null {
  const probabilities = DUAL_NATIONALITIES[primaryCode];

  if (!probabilities) {
    return null;
  }

  const selected = getRandomNationality(probabilities);

  if (!selected) {
    return null;
  }

  // Direct three-letter nationality code.
  if (selected.length === 3) {
    return selected === primaryCode ? null : selected;
  }

  // GENERAL means any nationality other than the primary nationality.
  if (selected === "GENERAL") {
    let secondary = getRandomNationCode();

    while (secondary === primaryCode) {
      secondary = getRandomNationCode();
    }

    return secondary;
  }

  // Continent/group mapping.
  const group = FULL_MAPPINGS[primaryCode]?.[selected];

  if (!group) {
    throw new Error(
      `No nationality mapping found for ${primaryCode} -> ${selected}.`
    );
  }

  const secondary = getRandomNationality(group);

  if (!secondary || secondary === primaryCode) {
    throw new Error(
      `Invalid secondary nationality generated for ${primaryCode}: ${secondary}`
    );
  }

  return secondary;
}

/**
 * Uses the name data and sampling order of fifa-name-generator 1.0.8 (ISC),
 * with draws from the current simulation source.
 */
function sampleNames(primary: string, secondary: string | null) {
  const nationalityDraw = secondary ? random() : 1;
  let firstName = pickRandom(firstNames[primary]);
  let surnamePool = lastNames[primary];
  if (secondary && nationalityDraw < 0.8) {
    surnamePool = lastNames[secondary];
    if (random() < 0.2) firstName = pickRandom(firstNames[secondary]);
  }

  let surnameIndex: number;
  let lastName: string;
  do {
    surnameIndex = Math.floor(random() * surnamePool.length);
    lastName = surnamePool[surnameIndex];
  } while (lastName.length === 0 || lastName === firstName);

  if (Object.hasOwn(doubleBarrelRates, primary)) {
    const combine = random();
    if (combine < doubleBarrelRates[primary]) {
      let other: string;
      if (secondary && nationalityDraw > 0.8 && combine < 0.2) {
        other = pickRandom(lastNames[secondary]);
      } else {
        // The original sampler indexes the primary pool using the current surname pool's size.
        let index = Math.floor(random() * surnamePool.length);
        if (index === surnameIndex) index = (index + 1) % surnamePool.length;
        other = lastNames[primary][index];
      }
      lastName = random() > 0.5 ? `${lastName}-${other}` : `${other}-${lastName}`;
    }
  }
  return { firstName, lastName };
}

/** Generates a name using exactly the supplied nationalities, without selecting another secondary nationality. */
export function generateNameForNationalities(
  primaryCode: string,
  secondaryCode: string | null = null
): { firstName: string; lastName: string } {
  const primary = primaryCode.toUpperCase();
  if (!getNationByCode(primary)) throw new Error(`Unknown nationality code: ${primary}.`);
  const secondary = secondaryCode?.toUpperCase() ?? null;
  if (secondary && (!getNationByCode(secondary) || secondary === primary)) {
    throw new Error(`Invalid secondary nationality code: ${secondary}.`);
  }
  return sampleNames(primary, secondary);
}

export interface GeneratedName {
  firstName: string;
  lastName: string;
  primaryNationality: string;
  secondaryNationality: string | null;
}

export function getBaseDualNationalityRate(primaryCode: string): number {
  return BASE_PROBS[primaryCode.toUpperCase()] ?? 0;
}

export function generatePlayerName(primaryCode: string, dualNationalityRate?: number): GeneratedName {
  if (typeof primaryCode !== "string") {
    throw new Error("Primary nationality must be a three-letter code.");
  }

  const nationality = primaryCode.toUpperCase();
  const nation = getNationByCode(nationality);

  if (!nation) {
    throw new Error(`Unknown nationality code: ${nationality}.`);
  }

  const secondaryNationality =
    random() <= (dualNationalityRate ?? getBaseDualNationalityRate(nationality))
      ? getSecondaryNationality(nationality)
      : null;

  return {
    ...sampleNames(nationality, secondaryNationality),
    primaryNationality: nationality,
    secondaryNationality
  };
}
