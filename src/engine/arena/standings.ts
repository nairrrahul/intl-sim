import { tallyGroupStandings } from "../international/competitions/cupCommon";
import { directGroupQualifiers } from "../international/competitions/regionalCupQualifying";
import { rankUefaLeague, selectUefaQualifiers } from "../international/competitions/worldcup/europe";
import type { StandingCriterion } from "../save/competitionFile";
import type { ArenaStage } from "./types";

type Standing = ReturnType<typeof tallyGroupStandings>[number] & { drawOrder: number };

const defaultOrder: StandingCriterion[] = ["points", "goalDifference", "goalsFor", "seedRank", "drawOrder"];

export function compareStandings(stage: ArenaStage, a: Standing, b: Standing, criteria = defaultOrder): number {
  const ranks = stage.definition.seeding?.standingsRanks ?? stage.definition.seeding?.ranks;
  for (const criterion of criteria) {
    switch (criterion) {
      case "points": if (a.points !== b.points) return b.points - a.points; break;
      case "goalDifference": if (a.goalDifference !== b.goalDifference) return b.goalDifference - a.goalDifference; break;
      case "goalsFor": if (a.goalsFor !== b.goalsFor) return b.goalsFor - a.goalsFor; break;
      case "seedRank": {
        const diff = (ranks?.[a.code] ?? Number.MAX_SAFE_INTEGER) - (ranks?.[b.code] ?? Number.MAX_SAFE_INTEGER);
        if (diff) return diff;
        break;
      }
      case "countryCode": if (a.code !== b.code) return a.code.localeCompare(b.code); break;
      case "drawOrder": if (a.drawOrder !== b.drawOrder) return a.drawOrder - b.drawOrder; break;
    }
  }
  return 0;
}

export function arenaTables(stage: ArenaStage) {
  const rules = stage.definition.rules;
  const criteria = rules.tieBreakers ?? defaultOrder;
  return stage.groups.map(group => ({
    name: group.name,
    rows: tallyGroupStandings({
      ...group, matches: stage.days.map(day => day.matches.filter(match => match.group === group.name))
    }, rules.points).map((row, drawOrder) => ({ ...row, drawOrder }))
      .sort((a, b) => compareStandings(stage, a, b, criteria))
  }));
}

export function bestPlaced(stage: ArenaStage, place: number, criteria?: StandingCriterion[]) {
  return arenaTables(stage).flatMap(table => table.rows[place - 1] ? [{ ...table.rows[place - 1], group: table.name }] : [])
    .sort((a, b) => compareStandings(stage, a, b, criteria));
}

export function finishGroupStage(stage: ArenaStage, hosts: string[]): void {
  const rules = stage.definition.rules;
  const places = rules.qualifies;
  const tables = arenaTables(stage);
  const groupOrder = tables.flatMap(group => group.rows.map((row, index) => ({ row, index })))
    .sort((a, b) => a.index - b.index || compareStandings(stage, a.row, b.row));
  stage.winners = tables.map(group => group.rows[0].code);
  stage.runnersUp = bestPlaced(stage, 2).map(row => row.code);
  if (rules.uefaLeagues) {
    const { A, B, direct: directCount } = rules.uefaLeagues;
    const ranks = stage.definition.seeding?.standingsRanks ?? stage.definition.seeding?.ranks ?? {};
    const league = (groups: string[]) => rankUefaLeague(
      tables.filter(table => groups.includes(table.name)), ranks
    ).map(row => row.code);
    const { direct, playoffA, playoffB } = selectUefaQualifiers(league(A), league(B), hosts, directCount);
    stage.qualified = direct;
    stage.playoffs = [...playoffA, ...playoffB];
    return;
  }
  if (places) {
    if (places.top !== undefined) {
      stage.qualified = groupOrder.slice(0, places.top).map(entry => entry.row.code);
      const next = places.nextToRound ?? places.nextToIntercontinental ?? 0;
      stage.playoffs = groupOrder.slice(places.top, places.top + next).map(entry => entry.row.code);
    } else {
      stage.qualified = [
        ...(places.autoQualified ?? []),
        ...tables.flatMap(group => directGroupQualifiers(group.rows, places.perGroup ?? (places.groupWinners ? 1 : 0), places.autoQualified)),
        ...stage.runnersUp.slice(0, places.runnersUp ?? places.bestRunnersUp ?? 0),
        ...bestPlaced(stage, 3).slice(0, places.bestThirds ?? 0).map(row => row.code),
        ...bestPlaced(stage, 4).slice(0, places.bestFourthPlaces ?? 0).map(row => row.code)
      ];
    }
  }
  if (rules.bestRunnerUpTo) {
    stage.playoffs = bestPlaced(stage, 2, ["points", "goalsFor", "goalDifference", "countryCode"]).slice(0, 1).map(row => row.code);
  }
  if (typeof rules.promotion === "number" && rules.promotion > 0) {
    stage.promoted = groupOrder.slice(0, rules.promotion).map(entry => entry.row.code);
  }
  if (typeof rules.relegation === "number" && rules.relegation > 0) {
    stage.relegated = groupOrder.slice(-rules.relegation).map(entry => entry.row.code);
  }
}
