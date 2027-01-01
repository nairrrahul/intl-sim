import { getWindowCalendarYear, LAST_WINDOW_ID } from "../../../../engine/international/calendar/windows";
import { THIRD_PLACE_MATCH_ID, type KnockoutFixture, type TwoLeggedTie } from "../../../../engine/international/competitions/competitionFixtures";
import {
  getInternationalCupStandings, type InternationalCompetitionEdition, type InternationalCompetitionGroup as Group
} from "../../../../engine/international/competitions/cupCommon";
import { getNationsLeagueStandings, type NationsLeagueEdition } from "../../../../engine/international/competitions/nationsLeague";
import type { InternationalPlayoffPath } from "../../../../engine/international/competitions/playoffPaths";
import { getU20QualifyingStandings, type U20QualifyingEdition } from "../../../../engine/international/competitions/u20Qualifying";
import { WORLD_CUP_PHASE_NAMES } from "../../../../engine/international/competitions/worldcup/phases";
import type { WorldCupEdition, WorldCupRegionalQualifying, WorldCupTournament } from "../../../../engine/international/competitions/worldcup/types";
import { getStandings } from "../../../../engine/international/competitions/worldcup/utils";
import { isPlayed } from "../../../../engine/international/matchInfo";
import type { InternationalState } from "../../../../engine/international/types";
import { ordinal } from "../../../format";

interface HistoryRow {
  id: string;
  year: number;
  finish: string;
}

const IN_PROGRESS = "In progress";
type Round = { label: string; matches: KnockoutFixture[] };

function playedGroup(groups: Group[], code: string) {
  return groups.find(group => group.teams.includes(code) && group.matches.some(day =>
    day.some(match => (match.home === code || match.away === code) && isPlayed(match))
  ));
}

function qualifyingPlace(group: Group, rows: { code: string }[], code: string, qualified: boolean, round?: string) {
  const place = ordinal(rows.findIndex(row => row.code === code) + 1);
  const stage = round ? `Group ${group.name}, ${round}` : `Group ${group.name}`;
  return `${place} Place in ${stage} - ${qualified ? "Qualified" : "Did Not Qualify"}`;
}

function result(won: boolean, stage: string) {
  return `${won ? "Won" : "Lost"} in ${stage}`;
}

function tieFinish(ties: TwoLeggedTie[], code: string, stage: string) {
  const tie = ties.find(item => item.team1 === code || item.team2 === code);
  if (!tie) return;
  if (tie.winner) return result(tie.winner === code, stage);
  if (isPlayed(tie.firstLeg)) return IN_PROGRESS;
}

function knockoutFinish(rounds: Round[] | null, code: string) {
  const involved = (match: KnockoutFixture) => match.home === code || match.away === code;
  const round = rounds?.findLast(item => item.matches.some(involved));
  const match = round?.matches.find(involved);
  if (!round || !match) return;
  if (!match.winner) return IN_PROGRESS;
  const won = match.winner === code;
  if (match.id === THIRD_PLACE_MATCH_ID) return result(won, "3rd Place Match");
  if (round.label === "Final") return won ? "Champions" : "Lost in Final";
  return won ? IN_PROGRESS : `Knocked out in ${round.label}`;
}

function cupFinish(edition: InternationalCompetitionEdition | WorldCupTournament, code: string) {
  const group = playedGroup(edition.groups, code);
  if (!group) return;
  const knockout = knockoutFinish(edition.knockout, code);
  if (knockout) return knockout;
  if (!edition.knockout?.length) return IN_PROGRESS;
  const rows = getInternationalCupStandings(edition, group);
  return `${ordinal(rows.findIndex(row => row.code === code) + 1)} in Group ${group.name}`;
}

function leaguePlayoffFinish(playoffs: NationsLeagueEdition["playoffs"], code: string) {
  if (!playoffs) return;
  const finish = knockoutFinish(playoffs.knockout, code);
  if (finish) return finish;
  for (const [divisions, ties] of Object.entries(playoffs.ties)) {
    const tie = tieFinish(ties, code, `Division ${divisions[0]}/${divisions[1]} Playoff`);
    if (tie) return tie;
  }
}

function leagueFinish(edition: NationsLeagueEdition, code: string) {
  for (const [division, groups] of Object.entries(edition.divisions)) {
    const group = groups.find(item => item.teams.includes(code));
    if (!group) continue;
    const row = getNationsLeagueStandings(edition, division, group).find(item => item.code === code);
    if (!row?.played) return;
    const place = `${ordinal(row.position)} in Group ${group.name}, Division ${division}`;
    const playoff = leaguePlayoffFinish(edition.playoffs, code);
    if (playoff) return `${place} - ${playoff}`;
    if (edition.status !== "complete") return IN_PROGRESS;
    if (edition.promoted[division]?.includes(code)) return `${place} - Promoted`;
    if (edition.relegated[division]?.includes(code)) return `${place} - Relegated`;
    return place;
  }
}

function pathFinish(paths: (InternationalPlayoffPath & { name: string })[], code: string, stage: string) {
  const path = paths.find(item => item.teams.includes(code));
  if (!path) return;
  const { rounds } = path.bracket;
  for (let i = rounds.length - 1; i >= 0; i--) {
    const match = rounds[i].find(item => item.player1?.team && item.player2?.team &&
      (item.player1.team === code || item.player2.team === code));
    if (!match?.winner) continue;
    const final = i === rounds.length - 1;
    const won = match.winner === code;
    if (won && !final) return IN_PROGRESS;
    const label = stage === "Intercontinental" && !won ? `Round ${i + 1}` : final ? "Final" : "Semi-Final";
    return result(won, `${stage} Playoff ${label}, Path ${path.name}`);
  }
}

// Check the intercontinental bracket first, then work back through the regional rounds.
// A berth in another round is not yet a World Cup qualification.
const latestFirst = [...WORLD_CUP_PHASE_NAMES].reverse();

function worldCupQualifyingFinish(edition: WorldCupEdition, region: WorldCupRegionalQualifying, code: string) {
  if (region.intercontinental.includes(code)) {
    return pathFinish(edition.intercontinental.phases.ICPO?.paths ?? [], code, "Intercontinental") ?? IN_PROGRESS;
  }

  const qualified = region.qualified.includes(code) || edition.hosts.includes(code);
  for (const stage of latestFirst) {
    const phase = region.phases[stage];
    if (!phase) continue;
    const round = /[1-5]$/.test(stage) ? `Round ${stage.at(-1)}` : "Main Round";
    const group = playedGroup(phase.groups, code);
    if (group) {
      if (!phase.completed || (!qualified && (phase.playoffTeams.includes(code) || phase.qualifiers.includes(code)))) {
        return IN_PROGRESS;
      }
      const modernAfc = region.confederation === "AFC" && edition.afcFormat === "fiveRounds";
      const ranks = modernAfc ? phase.seedRanks ?? edition.seedRanks : edition.seedRanks;
      return qualifyingPlace(group, getStandings(group, ranks), code, qualified, round);
    }
    const tieStage = stage === "CAFWCQ1" ? "Preliminary Round" : stage === "CAFWCQP" ? "CAF Playoff" : round;
    const tie = tieFinish(phase.ties, code, tieStage);
    if (tie) return !qualified && phase.qualifiers.includes(code) ? IN_PROGRESS : tie;
    const label = stage.startsWith("OFC") ? `OFC ${round}` : region.confederation;
    const path = pathFinish(phase.paths, code, label);
    if (path) return stage === "OFCWCQ1" && phase.qualifiers.includes(code) ? IN_PROGRESS : path;
  }
}

// CONMEBOL entrants can be drawn straight into a semi-final before playing any matches.
function youthPlayoffFinish(rounds: Round[] | null, code: string, region: string) {
  const match = rounds?.flatMap(round => round.matches).findLast(item =>
    item.winner && (item.home === code || item.away === code)
  );
  if (!match) return;
  const final = match.id === "F";
  const won = match.winner === code;
  if (won && !final) return IN_PROGRESS;
  return result(won, `${region} Playoff ${final ? "Final" : "Semi-Final"}`);
}

function youthQualifyingFinish(edition: U20QualifyingEdition, code: string) {
  const playoff = youthPlayoffFinish(edition.playoff, code, "Intercontinental");
  if (playoff) return playoff;
  for (const region of Object.values(edition.confederations)) {
    if (!region.teams.includes(code)) continue;
    if (region.playoffTeam === code) return IN_PROGRESS;
    const group = playedGroup(region.groups, code);
    if (group) {
      if (!region.completed) return IN_PROGRESS;
      return qualifyingPlace(group, getU20QualifyingStandings(group), code, region.qualified.includes(code));
    }
    return youthPlayoffFinish(region.knockout, code, region.confederation)
      ?? tieFinish(region.ties, code, `${region.confederation} Playoff`);
  }
}

export function getTournamentHistory(state: InternationalState, code: string) {
  const history = new Map<string, HistoryRow[]>();
  function add(name: string, id: string, year: number, finish: string | undefined) {
    if (!finish) return;
    const rows = history.get(name) ?? [];
    rows.push({ id, year, finish });
    history.set(name, rows);
  }

  const cups: [string, (InternationalCompetitionEdition | WorldCupTournament)[]][] = [
    ["World Cup", state.worldCup.editions.flatMap(edition => edition.tournament ?? [])],
    ["EURO", state.euro.editions],
    ["Copa América", state.copaAmerica.editions],
    ["AFCON", state.afcon.editions],
    ["Asian Cup", state.afcCup.editions],
    ["Gold Cup", state.goldCup.editions],
    ["OFC Cup", state.ofcCup.editions],
    ["Confederations Cup", state.confedCup.editions],
    ["U20 World Cup", state.u20WorldCup.editions],
    ["Olympics", state.olympics.editions]
  ];
  for (const [name, editions] of cups) {
    for (const edition of editions) {
      const year = getWindowCalendarYear(edition.year, "windowId" in edition ? edition.windowId : LAST_WINDOW_ID);
      add(name, edition.id, year, cupFinish(edition, code));
    }
  }
  for (const edition of state.nationsLeague.editions) {
    add(`${edition.confederation} Nations League`, edition.id, edition.year + 1, leagueFinish(edition, code));
  }

  // Qualifiers are listed under the calendar year of their finals.
  for (const edition of state.worldCup.editions) {
    const region = Object.values(edition.regions).find(item => item.teams.includes(code));
    if (region) {
      add(`${region.confederation} World Cup Qualifiers`, edition.id, edition.year + 1,
        worldCupQualifyingFinish(edition, region, code));
    }
  }
  for (const edition of state.euroQualifiers.editions) {
    const group = playedGroup(edition.groups, code);
    if (!group) continue;
    const finish = pathFinish(edition.playoffPaths, code, "UEFA") ??
      (edition.completed && !edition.playoffTeams.includes(code)
        ? qualifyingPlace(group, getInternationalCupStandings(edition, group), code, edition.directQualifiers.includes(code))
        : IN_PROGRESS);
    add("EURO Qualifiers", edition.id, edition.tournamentYear + 1, finish);
  }
  for (const [name, editions] of [
    ["AFCON Qualifiers", state.afcon.qualifyingEditions],
    ["Asian Cup Qualifiers", state.afcCup.qualifyingEditions]
  ] as const) {
    for (const edition of editions) {
      const group = playedGroup(edition.mainGroups ?? [], code);
      if (group) {
        const qualified = edition.mainQualifiers.includes(code) || edition.hosts.includes(code);
        add(name, edition.id, edition.tournamentYear, edition.completed
          ? qualifyingPlace(group, getInternationalCupStandings(edition, group), code, qualified, "Main Round")
          : IN_PROGRESS);
      } else {
        const tie = tieFinish(edition.preliminaryTies, code, "Preliminary Round");
        const advanced = edition.mainGroups?.some(item => item.teams.includes(code));
        add(name, edition.id, edition.tournamentYear, advanced && tie ? IN_PROGRESS : tie);
      }
    }
  }
  for (const edition of state.ofcCup.qualifyingEditions) {
    const group = playedGroup(edition.groups, code);
    if (!group) continue;
    add("OFC Cup Qualifiers", edition.id, edition.tournamentYear, edition.completed
      ? qualifyingPlace(group, getInternationalCupStandings(edition, group), code, edition.qualifiers.includes(code))
      : IN_PROGRESS);
  }
  for (const edition of state.goldCup.playoffEditions) {
    add("Gold Cup Playoff", edition.id, edition.year + 1, tieFinish(edition.ties, code, "Gold Cup Playoff"));
  }
  for (const edition of state.u20Qualifying.editions) {
    add("U20 World Cup Qualifiers", edition.id, edition.year + 1, youthQualifyingFinish(edition, code));
  }
  for (const rows of history.values()) rows.sort((a, b) => b.year - a.year);
  return history;
}
