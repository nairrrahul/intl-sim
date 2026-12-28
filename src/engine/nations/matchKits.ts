import { copyJersey, getNationKits, sameJersey } from "./jerseys";
import type { JerseyConfig, NationKitOverrides, NationKitsConfig, JERSEY_PRESETS } from "./jerseys";

// Approximate the visible fraction of the secondary fabric in each preset.
// Numbers and names occupy too little area to decide a kit clash.
const secondaryShare: Record<keyof typeof JERSEY_PRESETS, number> = {
  plain: 0, pinstripe: 0.1, "off-center": 0.15, sash: 0.2, chevron: 0.2,
  bar: 0.25, "horiz-bar": 0.25, sleeves: 0.28, "top-panel": 0.3, cross: 0.3,
  "top-gradient": 0.25, gradient: 0.4, stripes: 0.5, hoops: 0.5, half: 0.5,
  checker: 0.5, diag: 0.5, quarters: 0.5
};

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

// OKLab keeps hue differences meaningful even for similarly bright shirts.
function lab(hex: string) {
  const rgb = parseInt(hex.slice(1), 16);
  const r = linear(rgb >> 16), g = linear((rgb >> 8) & 255), b = linear(rgb & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  };
}

function profile(source: JerseyConfig) {
  const { style, primary, secondary } = source;
  const main = lab(primary);
  const trim = lab(secondary);
  // Treat custom kits as primarily the first color, with contrasting trim.
  const share = style === "custom" ? 0.25 : secondaryShare[style as keyof typeof secondaryShare] ?? 0;
  const a = main.a + share * (trim.a - main.a);
  const b = main.b + share * (trim.b - main.b);
  // Near-neutral shirts have no reliable hue. Compare them by distance alone.
  const chroma = Math.hypot(a, b);
  return {
    // The save graph can share this immutable snapshot across matches, even
    // when a later kit edit replaces the source preset.
    kit: Object.freeze(copyJersey(source)),
    lightness: main.lightness + share * (trim.lightness - main.lightness),
    a, b, chroma
  };
}

type Profile = ReturnType<typeof profile>;
const profiles = new WeakMap<JerseyConfig, Profile>();

function getProfile(source: JerseyConfig): Profile {
  const cached = profiles.get(source);
  if (cached && sameJersey(cached.kit, source)) return cached;
  const result = profile(source);
  profiles.set(source, result);
  return result;
}

export interface MatchKits {
  home: Readonly<JerseyConfig>;
  away: Readonly<JerseyConfig>;
}

const order = ["home", "away", "third"] as const;
// Gameplay threshold for an obvious difference at a distance, in OKLab units.
const MIN_DISTANCE = 0.22;
const SIMILAR_HUE_COSINE = Math.cos(Math.PI / 6);

function contrastSquared(first: Profile, second: Profile): number {
  // Within 30 degrees of hue, require a larger separation. Navy and royal
  // blue can differ in brightness while still reading as two blue shirts.
  const similarHue = first.chroma >= 0.045 && second.chroma >= 0.045 &&
    first.a * second.a + first.b * second.b >= SIMILAR_HUE_COSINE * first.chroma * second.chroma;
  const distance = (first.lightness - second.lightness) ** 2 +
    (first.a - second.a) ** 2 + (first.b - second.b) ** 2;
  return similarHue ? distance * (MIN_DISTANCE / 0.4) ** 2 : distance;
}

export function chooseMatchKits(home: NationKitsConfig, away: NationKitsConfig): MatchKits {
  let bestDistance = -1;
  let best: MatchKits | undefined;
  for (const homeSlot of order) {
    const shirt = home[homeSlot];
    if (!shirt) continue;
    const first = getProfile(shirt);
    for (const awaySlot of order) {
      const other = away[awaySlot];
      if (!other) continue;
      const second = getProfile(other);
      const distance = contrastSquared(first, second);
      if (distance >= MIN_DISTANCE ** 2) return { home: first.kit, away: second.kit };
      if (distance > bestDistance) {
        bestDistance = distance;
        best = { home: first.kit, away: second.kit };
      }
    }
  }
  return best!; // Every valid nation has at least home and away kits.
}

export function matchKits(home: string, away: string, overrides: NationKitOverrides = {}): MatchKits | undefined {
  const hosts = getNationKits(overrides, home);
  const visitors = getNationKits(overrides, away);
  return hosts && visitors ? chooseMatchKits(hosts, visitors) : undefined;
}
