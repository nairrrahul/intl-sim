import assert from "node:assert/strict";
import { chooseMatchKits, matchKits } from "../../src/engine/nations/matchKits";
import { getNationKits, storeNationKits } from "../../src/engine/nations/jerseys";
import type { NationKitOverrides, NationKitsConfig } from "../../src/engine/nations/jerseys";

export function checkMatchKits() {
  const plain = (primary: string) => ({ style: "plain", primary, secondary: "#ffffff", text: "#000000" });
  const france = getNationKits({}, "FRA")!;
  const italy = getNationKits({}, "ITA")!;
  const playedInBlue = matchKits("FRA", "ITA")!;
  assert.deepEqual(playedInBlue, { home: france.home, away: italy.away });
  const edited = { FRA: { ...france, home: plain("#ffffff") } };
  assert.deepEqual(matchKits("FRA", "ITA", edited), { home: edited.FRA.home, away: italy.home });
  assert.deepEqual(playedInBlue, { home: france.home, away: italy.away });

  const spain = getNationKits({}, "ESP")!;
  const england = getNationKits({}, "ENG")!;
  assert.deepEqual(matchKits("ESP", "ENG"), { home: spain.home, away: england.home });

  // Mid-grey clashes with both target shades, but the two shades contrast
  // with one another. Later, higher-contrast options must never jump the queue.
  const slots = ["home", "away", "third"] as const;
  for (const first of slots) for (const second of slots) {
    const home = { home: plain("#888888"), away: plain("#888888"), third: plain("#888888") };
    const away = structuredClone(home);
    home[first] = plain("#555555");
    away[second] = plain("#bbbbbb");
    assert.deepEqual(chooseMatchKits(home, away), { home: home[first], away: away[second] });
  }

  const white = plain("#ffffff"), black = plain("#000000");
  const two: NationKitsConfig = { home: white, away: black };
  assert.deepEqual(chooseMatchKits(two, two), { home: white, away: black });
  assert.deepEqual(chooseMatchKits(two, { home: white, away: white }), { home: black, away: white });
  const stripes = { ...black, style: "stripes" };
  const reversed = { ...white, style: "stripes", secondary: "#000000" };
  assert.deepEqual(chooseMatchKits({ home: stripes, away: white }, { home: reversed, away: black }),
    { home: stripes, away: black });

  // If every pair clashes, keep the most distinct pairing.
  const grey = plain("#cccccc");
  assert.deepEqual(chooseMatchKits({ home: white, away: white }, { home: white, away: grey }),
    { home: white, away: grey });
  const overrides: NationKitOverrides = {};
  storeNationKits(overrides, "ESP", two);
  const played = matchKits("ESP", "ENG", overrides)!;
  assert.deepEqual(played, { home: white, away: england.away });
  storeNationKits(overrides, "ESP", spain);
  assert.deepEqual(played.home, white);
  assert.deepEqual(matchKits("ESP", "ENG", overrides)?.home, spain.home);
  assert.equal(matchKits("UNKNOWN", "ENG"), undefined);
}
