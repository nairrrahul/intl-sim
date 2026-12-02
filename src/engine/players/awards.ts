import type { World } from "../world/world";
import type { Player, ProgressionEntry } from "./types";
import { getSeniorNationCode } from "./nationality";

export interface YearlyAwardRecord {
  year: number;
  playerId: string;
}

export interface BallonDorRecord {
  year: number;
  firstPlayerId: string;
  secondPlayerId: string;
  thirdPlayerId: string;
}

export interface YearlyAwards {
  finalizedYears: number[];
  goldenBoot: YearlyAwardRecord[];
  goldenGlove: YearlyAwardRecord[];
  youngTalent: YearlyAwardRecord[];
  ballonDor: BallonDorRecord[];
}

export function createYearlyAwards(): YearlyAwards {
  return {
    finalizedYears: [],
    goldenBoot: [],
    goldenGlove: [],
    youngTalent: [],
    ballonDor: []
  };
}

function playerName(player: Player): string {
  return player.commonName ||
    `${player.firstName} ${player.lastName}`;
}

function getYearlyNationRanks(world: World, year: number): Map<string, number> {
  const snapshots = world.international.rankingHistory
    .filter(snapshot => snapshot.year === year);

  const latest = snapshots.at(-1);
  const ranks = new Map<string, number>();

  latest?.ranks.forEach(([code], index) => {
    ranks.set(code, index + 1);
  });

  return ranks;
}

function ballonDorCalc(playerInfo: {player: Player, season: ProgressionEntry, nationRating: number, nationRank: number}) {
  return playerInfo.player.overall * 0.7 + 0.3 * (
    playerInfo.player.position === "GK" ?
    playerInfo.season.cleanSheets * 1.5 :
    playerInfo.season.goals * 1.5 + playerInfo.season.assists
  ) + playerInfo.season.trophies.length * 1.2;
}

function finalizeYear(world: World, year: number): void {
  const awards = world.yearlyAwards;

  if (awards.finalizedYears.includes(year)) return;

  const ranks = getYearlyNationRanks(world, year);

  const candidates = world.players.flatMap(player => {
    const season = player.progression.at(-1);
    // Progression is chronological; retired players do not receive rows after retirement.
    if (season?.year !== year) return [];

    return [{
      player,
      season,
      nationRating: world.international.nations[getSeniorNationCode(player)]?.overall ?? 0,
      nationRank: ranks.get(getSeniorNationCode(player)) ?? Number.MAX_SAFE_INTEGER
    }];
  });

  const alphabetical = (a: typeof candidates[number], b: typeof candidates[number]) =>
    playerName(a.player).localeCompare(playerName(b.player));

  const best = (items: typeof candidates, compare: (a: typeof candidates[number], b: typeof candidates[number]) => number) =>
    items.reduce<typeof candidates[number] | undefined>(
      (winner, candidate) => !winner || compare(candidate, winner) < 0 ? candidate : winner,
      undefined
    );

  // Golden Boot: goals, player overall, national ranking, alphabetical.
  const goldenBoot = best(candidates, (a, b) =>
      b.season.goals - a.season.goals ||
      b.season.overall - a.season.overall ||
      a.nationRank - b.nationRank ||
      alphabetical(a, b)
  );

  if (goldenBoot) {
    awards.goldenBoot.push({
      year,
      playerId: goldenBoot.player.id
    });
  }

  const ballonDOr: typeof candidates = [];
  const ballonCompare = (a: typeof candidates[number], b: typeof candidates[number]) =>
    ballonDorCalc(b) - ballonDorCalc(a) || b.nationRank - a.nationRank || alphabetical(b, a);
  for (const candidate of candidates) {
    const index = ballonDOr.findIndex(existing => ballonCompare(candidate, existing) < 0);
    ballonDOr.splice(index < 0 ? ballonDOr.length : index, 0, candidate);
    if (ballonDOr.length > 3) ballonDOr.pop();
  }

  if (ballonDOr.length >= 3) {
    awards.ballonDor.push({
      year,
      firstPlayerId: ballonDOr[0].player.id,
      secondPlayerId: ballonDOr[1].player.id,
      thirdPlayerId: ballonDOr[2].player.id
    })
  }

  //console.log(ballonDOr.map(candidate => [candidate.player, ballonDorCalc(candidate)]).slice(0, 10));

  // Golden Glove: clean sheets, player overall, national ranking, alphabetical.
  const goldenGlove = best(candidates.filter(candidate => candidate.player.position === "GK"), (a, b) =>
      b.season.cleanSheets - a.season.cleanSheets ||
      b.season.overall - a.season.overall ||
      a.nationRank - b.nationRank ||
      alphabetical(a, b)
  );

  if (goldenGlove) {
    awards.goldenGlove.push({
      year,
      playerId: goldenGlove.player.id
    });
  }

  // Young Talent: highest-rated eligible U20 player.
  // A previous winner cannot win this award again.
  const previousWinners = new Set(
    awards.youngTalent.map(record => record.playerId)
  );

  const youngTalent = best(candidates.filter(candidate =>
      candidate.season.age <= 20 &&
      !previousWinners.has(candidate.player.id)
    ), (a, b) =>
      b.season.overall - a.season.overall ||
      b.season.caps - a.season.caps ||
      b.season.u20Caps - a.season.u20Caps ||
      (b.season.goals + b.season.cleanSheets) -
        (a.season.goals + a.season.cleanSheets) ||
      b.nationRating - a.nationRating ||
      a.nationRank - b.nationRank ||
      alphabetical(a, b)
  );

  if (youngTalent) {
    awards.youngTalent.push({
      year,
      playerId: youngTalent.player.id
    });
  }

  awards.finalizedYears.push(year);
}

/** Called once when the current season ends. */
export function finalizeYearlyAwards(world: World): void {
  if (!world.yearlyAwards) {
    world.yearlyAwards = createYearlyAwards();
  }

  finalizeYear(world, world.year);
}
