import { createHash } from "node:crypto";
import { tallyGroupStandings } from "../../src/engine/international/competitions/cupCommon";
import type { InternationalCompetitionGroup } from "../../src/engine/international/competitions/cupCommon";
import type { InternationalMatch, WindowRecord } from "../../src/engine/international/types";
import type { World } from "../../src/engine/world/world";

export const BASELINE_SEED = 42;
// Include the 2030 World Cup and the rollover that opens the next season.
export const FINAL_SEASON = 2030;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function matchResult(match: InternationalMatch) {
  const result = match.goalInfo;
  return [match.home, match.away, result?.homeGoals ?? null, result?.awayGoals ?? null,
    result?.homeChange ?? null, result?.awayChange ?? null, match.homePenalties ?? null, match.awayPenalties ?? null,
    result?.cards, result?.startingXI];
}

function groupResults(groups: InternationalCompetitionGroup[] | null) {
  // Keep the draw and results alongside the standard table. Qualifications below
  // separately capture the outcome of each competition's own tiebreak rules.
  return groups?.map(group => [
    group.name, group.teams, tallyGroupStandings(group), group.matches.map(day => day.map(matchResult))
  ]) ?? null;
}

export function seasonSnapshot(world: World, windows: WindowRecord[]) {
  const state = world.international;
  const editions = Object.entries({
    worldCup: state.worldCup.editions.flatMap(edition => edition.tournament ? [edition.tournament] : []),
    euro: state.euro.editions,
    copaAmerica: state.copaAmerica.editions,
    goldCup: state.goldCup.editions,
    afcon: state.afcon.editions,
    afcCup: state.afcCup.editions,
    ofcCup: state.ofcCup.editions,
    confedCup: state.confedCup.editions,
    olympics: state.olympics.editions,
    u20WorldCup: state.u20WorldCup.editions
  });
  const finals = editions.map(([key, tournaments]) => [key, tournaments.map(edition => [
    edition.id, edition.hosts, edition.teams, groupResults(edition.groups),
    edition.knockout?.map(round => [round.label, round.matches.map(match => [match.winner, matchResult(match.fixture)])]),
    edition.completed, edition.winner, edition.runnerUp, edition.thirdPlace,
    edition.predictedRanking, edition.actualRanking, edition.statLeaders
  ])]);
  const qualifiers = {
    goldCup: state.goldCup.playoffEditions.map(edition => [
      edition.id, edition.directQualifiers, edition.qualifiers, edition.ties.map(tie => tie.winner)
    ]),
    africanAndAsianCups: [state.afcon, state.afcCup].map(cup => cup.qualifyingEditions.map(edition => [
      edition.id, edition.mainQualifiers, groupResults(edition.mainGroups), edition.preliminaryTies.map(tie => tie.winner)
    ])),
    ofc: state.ofcCup.qualifyingEditions.map(edition => [edition.id, edition.qualifiers, groupResults(edition.groups)]),
    euro: state.euroQualifiers.editions.map(edition => [
      edition.id, edition.directQualifiers, groupResults(edition.groups),
      edition.playoffPaths.map(path => path.bracket.rounds.map(round => round.map(match => match.winner)))
    ]),
    worldCup: state.worldCup.editions.map(edition => [edition.id,
      [...Object.values(edition.regions), edition.intercontinental].map(region => [
        region.confederation, region.qualified, region.intercontinental,
        Object.entries(region.phases).map(([key, phase]) => [
          key, phase.completed, phase.qualifiers, groupResults(phase.groups), phase.ties.map(tie => tie.winner),
          phase.paths.map(path => path.bracket.rounds.map(round => round.map(match => match.winner)))
        ])
      ])
    ]),
    youth: state.u20Qualifying.editions.map(edition => [
      edition.id, edition.qualified,
      Object.values(edition.confederations).map(region => [
        region.confederation, region.qualified, region.playoffTeam, groupResults(region.groups), region.ties.map(tie => tie.winner)
      ]),
      edition.playoff?.map(round => round.matches.map(match => match.winner))
    ]),
    nationsLeague: state.nationsLeague.editions.map(edition => [
      edition.id, edition.status, edition.promoted, edition.relegated
    ])
  };
  return {
    year: windows[0].year,
    windows: windows.map(window => ({ id: window.windowId, matchdays: window.matchdaysPlayed })),
    players: world.players.length,
    completedFinals: Object.fromEntries(editions.map(([key, tournaments]) => [
      key, tournaments.filter(edition => edition.completed).map(edition => [edition.id, edition.winner])
    ])),
    fixtures: digest(windows.map(window => window.rounds.map(round => [
      round.matchday, round.matches.map(matchResult)
    ]))),
    scoring: digest(windows.flatMap(window => window.rounds.flatMap(round =>
      round.matches.map(match => match.goalInfo?.goals.map(g => [g.minute, g.side, g.scorerId, !!g.penalty]))))),
    finals: digest(finals),
    qualifiers: digest(qualifiers),
    careers: digest([
      world.players.map(player => [
        player.id, player.age, player.overall, player.potential, player.primaryNationality, player.secondaryNationality,
        player.isRetired, player.retirementYear, player.seniorCapsByNation, player.youthCapsByNation,
        player.nationalityDecision?.commitment ?? null, player.progression
      ]),
      world.associationChanges, world.yearlyAwards
    ])
  };
}
