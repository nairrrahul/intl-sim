import { getInternationalCupStandings } from "./cupCommon";
import type { InternationalCompetitionEdition, InternationalCompetitionGroup } from "./cupCommon";
import type { TwoLeggedTieWithPenalties } from "./competitionFixtures";

export const REGIONAL_CUP_MAIN_MATCHDAYS = 6;

export interface RegionalCupQualifier {
  id: string;
  mainByes: string[];
  preliminaryTies: TwoLeggedTieWithPenalties[];
  preliminaryComplete: boolean;
  mainGroups: InternationalCompetitionGroup[] | null;
  mainRoundsPlayed: number;
  mainQualifiers: string[];
  completed: boolean;
  seedRanks: Record<string, number>;
}

export function advanceRegionalCupQualifier(
  qualifier: RegionalCupQualifier, stage: "preliminary" | "main", roundNumber: number | undefined,
  finishPreliminary: () => void, finishMain: () => void
): void {
  if (qualifier.completed) return;
  if (stage === "preliminary") {
    if (!qualifier.preliminaryComplete && qualifier.preliminaryTies.every(tie => tie.winner !== null)) {
      finishPreliminary();
    }
    return;
  }

  const expectedRound = qualifier.mainRoundsPlayed + 1;
  if (roundNumber !== undefined && roundNumber < expectedRound) return;
  if (roundNumber !== undefined && roundNumber !== expectedRound) {
    throw new Error(`Main qualifying "${qualifier.id}" expected matchday ${expectedRound} but received ${roundNumber}.`);
  }
  qualifier.mainRoundsPlayed = expectedRound;
  if (expectedRound === REGIONAL_CUP_MAIN_MATCHDAYS) finishMain();
}

export function mainQualifyingEntrants(qualifier: RegionalCupQualifier, name: string): string[] {
  const winners = qualifier.preliminaryTies.flatMap(tie => tie.winner ? [tie.winner] : []);
  if (winners.length !== qualifier.preliminaryTies.length) {
    throw new Error(`${name} preliminary round "${qualifier.id}" cannot complete before every tie is decided.`);
  }
  return [...qualifier.mainByes, ...winners];
}

/** Automatic qualifiers playing in this group occupy a place regardless of their position. */
export function directGroupQualifiers(rows: { code: string }[], places: number, automatic: string[] = []): string[] {
  const candidates = rows.filter(row => !automatic.includes(row.code));
  const reserved = rows.length - candidates.length;
  return candidates.slice(0, Math.max(0, places - reserved)).map(row => row.code);
}

/** A manual draw can put more automatic hosts in a group than it has places.
 * Reserve their berths by dropping the weakest runners-up elsewhere. */
export function displacedRunnersUp(standings: ReturnType<typeof getInternationalCupStandings>[],
  automatic: string[], ranks: Record<string, number>) {
  const surplus = standings.reduce((total, rows) =>
    total + Math.max(0, rows.filter(row => automatic.includes(row.code)).length - 2), 0);
  if (!surplus) return [];
  return standings.filter(rows => !rows.some(row => automatic.includes(row.code)))
    .map(rows => rows[1])
    .sort((a, b) => a.points - b.points || a.goalDifference - b.goalDifference ||
      a.goalsFor - b.goalsFor || ranks[b.code] - ranks[a.code])
    .slice(0, surplus).map(row => row.code);
}

/** Qualifies fixed places in group draw order, then compares the next-placed sides across groups. */
export function selectMainGroupQualifiers(
  qualifier: RegionalCupQualifier, name: string, directPerGroup: number, extraPlaces: number, automatic: string[] = []
): string[] {
  if (!qualifier.mainGroups || qualifier.mainRoundsPlayed !== REGIONAL_CUP_MAIN_MATCHDAYS) {
    throw new Error(`${name} main qualifying "${qualifier.id}" is not complete.`);
  }
  const standings = qualifier.mainGroups.map(group => getInternationalCupStandings(qualifier, group));
  const direct = standings.flatMap(rows => directGroupQualifiers(rows, directPerGroup, automatic));
  if (automatic.length > directPerGroup && directPerGroup === 2) {
    const removed = displacedRunnersUp(standings, automatic, qualifier.seedRanks);
    return direct.filter(code => !removed.includes(code));
  }
  if (extraPlaces === 0) return direct;
  const seededRank = (code: string) => qualifier.seedRanks[code] ?? Number.MAX_SAFE_INTEGER;
  const extra = standings.map(rows => rows[directPerGroup]).sort((a, b) =>
    b.points - a.points || b.goalDifference - a.goalDifference || b.goalsFor - a.goalsFor ||
    seededRank(a.code) - seededRank(b.code)
  );
  return [...direct, ...extra.slice(0, extraPlaces).map(row => row.code)];
}

/** Publishes the finals field once, keeping the original draw if this transition is repeated. */
export function publishRegionalCupFinals(
  qualifier: RegionalCupQualifier, qualifiers: string[], editions: InternationalCompetitionEdition[],
  finalsId: string, draw: () => InternationalCompetitionEdition
): InternationalCompetitionEdition {
  const existing = editions.find(edition => edition.id === finalsId);
  if (existing && qualifier.completed) return existing;
  qualifier.mainQualifiers = qualifiers;
  const finals = existing ?? draw();
  if (!existing) editions.push(finals);
  qualifier.completed = true;
  return finals;
}
