import jerseyColors from "./data/jersey_colors.json";
import { isCustomKitSvg } from "./customKit";

export interface JerseyConfig {
  primary: string;
  secondary: string;
  text: string;
  style: string;
  /** Fixed artwork. The chosen colors describe it for scoreboards and kit selection. */
  customSvg?: string;
}

export interface NationKitsConfig {
  home: JerseyConfig;
  away: JerseyConfig;
  third?: JerseyConfig;
}

export type NationKitOverrides = Partial<Record<string, NationKitsConfig>>;

export const JERSEY_PRESETS = {
  plain: "Plain",
  bar: "Vertical Bar",
  "horiz-bar": "Horizontal Bar",
  stripes: "Stripes",
  pinstripe: "Pinstripes",
  hoops: "Hoops",
  sleeves: "Contrast Sleeves",
  half: "Halves",
  checker: "Checkerboard",
  cross: "Cross",
  sash: "Sash",
  diag: "Diagonal",
  gradient: "Gradient",
  "top-gradient": "Top Gradient",
  quarters: "Quarters",
  "off-center": "Off-Center Stripe",
  chevron: "Chevron",
  "top-panel": "Top Panel"
};

const defaultKits: Partial<Record<string, NationKitsConfig>> = jerseyColors;

export function getNationKits(overrides: NationKitOverrides, code: string): NationKitsConfig | undefined {
  return overrides[code] ?? defaultKits[code];
}

export function sameJersey(a: JerseyConfig | undefined, b: JerseyConfig | undefined): boolean {
  if (!a || !b) return a === b;
  return a.style === b.style && a.customSvg === b.customSvg &&
    a.primary === b.primary && a.secondary === b.secondary && a.text === b.text;
}

export function copyJersey({ style, primary, secondary, text, customSvg }: JerseyConfig): JerseyConfig {
  return { style, primary, secondary, text, ...(style === "custom" && { customSvg }) };
}

function sameKits(a: NationKitsConfig | undefined, b: NationKitsConfig): boolean {
  return !!a && sameJersey(a.home, b.home) && sameJersey(a.away, b.away) && sameJersey(a.third, b.third);
}

export function storeNationKits(overrides: NationKitOverrides, code: string, kits: NationKitsConfig): boolean {
  const defaults = defaultKits[code];
  if (sameKits(defaults, kits)) {
    if (!Object.hasOwn(overrides, code)) return false;
    delete overrides[code];
    return true;
  }
  if (sameKits(overrides[code], kits)) return false;
  overrides[code] = {
    home: copyJersey(kits.home),
    away: copyJersey(kits.away),
    ...(kits.third ? { third: copyJersey(kits.third) } : {})
  };
  return true;
}

function isValidJersey(value: unknown): value is JerseyConfig {
  if (!value || typeof value !== "object") return false;
  const config = value as Partial<JerseyConfig>;
  return typeof config.style === "string" && (config.style === "custom"
    ? isCustomKitSvg(config.customSvg)
    : Object.hasOwn(JERSEY_PRESETS, config.style) && config.customSvg === undefined)
    && [config.primary, config.secondary, config.text].every(color =>
      typeof color === "string" && /^#[\da-f]{6}$/i.test(color)
    );
}

export function isValidNationKits(value: unknown): value is NationKitsConfig {
  if (!value || typeof value !== "object") return false;
  const kits = value as Partial<NationKitsConfig>;
  return isValidJersey(kits.home) && isValidJersey(kits.away)
    && (kits.third === undefined || isValidJersey(kits.third));
}
