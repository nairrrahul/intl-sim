import assert from "node:assert/strict";
import { chooseMatchKits, matchKits } from "../../src/engine/nations/matchKits";
import { KIT_FRAME, kitViewBox } from "../../src/engine/nations/customKit";
import { getNationKits, isValidNationKits, storeNationKits } from "../../src/engine/nations/jerseys";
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

  assert.equal(kitViewBox("10,20,800,1000", null, null), "10 20 800 1000");
  assert.equal(kitViewBox(null, "128px", "160"), "0 0 128 160");
  assert.throws(() => kitViewBox(null, null, null));
  assert.throws(() => kitViewBox("0 0 0 0", "80", "100"));
  assert.throws(() => kitViewBox("0 0 100 80", null, null), /4:5/);
  const customSvg = KIT_FRAME + '<svg viewBox="0 0 4 5"><rect width="4" height="5" fill="white"/></svg></svg>';
  const custom = { ...two, home: { ...white, style: "custom", customSvg } };
  assert.ok(isValidNationKits(custom));
  for (const invalid of [undefined, "not an SVG", customSvg.replace("<rect", '<rect onload="bad()"')]) {
    assert.ok(!isValidNationKits({ ...custom, home: { ...custom.home, customSvg: invalid } }));
  }
  assert.ok(storeNationKits(overrides, "ESP", custom));
  const snapshot = matchKits("ESP", "ENG", overrides)!;
  assert.deepEqual(snapshot.home, custom.home);
  custom.home.customSvg = customSvg.replace("white", "ivory");
  assert.ok(storeNationKits(overrides, "ESP", custom), "A change to artwork alone must be saved");
  assert.equal(snapshot.home.customSvg, customSvg, "Past replays keep the original artwork");
  assert.deepEqual(matchKits("ESP", "ENG", overrides)?.home, custom.home);
  assert.ok(storeNationKits(overrides, "ESP", spain));
  assert.equal(overrides.ESP, undefined);
}
