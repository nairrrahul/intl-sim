import { createMatch, windowOptions } from "../matchInfo";
import type { InternationalRound, NationsLeagueOptions } from "../types";
import { getKnockoutLosers } from "./competitionFixtures";
import type { KnockoutRound, TwoLeggedTie } from "./competitionFixtures";
import { rankDivisionTeams } from "./nationsLeague";
import type { NationsLeagueEdition } from "./nationsLeague";

export interface NationsLeaguePlayoffs {
  seeds: string[];
  knockout: KnockoutRound[];
  ties: Record<"AB" | "BC", TwoLeggedTie[]>;
  finalRanking?: string[];
}

function fixture(edition: NationsLeagueEdition, home: string, away: string,
  playoff: NonNullable<NationsLeagueOptions["playoff"]>, round: number, label: string) {
  return createMatch(home, away, "nationsLeague", {
    windowInfo: windowOptions(edition.year, edition.playoffWindowId!),
    nationsLeagueInfo: {
      leagueId: edition.id, leagueConfederation: "UEFA", leagueDivision: playoff === "knockout" ? "A" : playoff,
      leagueGroup: label, leagueRound: round, playoff
    }
  });
}

function knockoutRound(edition: NationsLeagueEdition, teams: string[]): InternationalRound {
  const knockout = edition.playoffs!.knockout;
  const label = (["Quarter-Finals", "Semi-Finals", "Final"] as const)[knockout.length];
  const matches = [];
  for (let i = 0; i < teams.length; i += 2) {
    const home = teams[i], away = teams[i + 1];
    matches.push({
      id: `${edition.id}-${label}-${i / 2 + 1}`, home, away, winner: null,
      fixture: fixture(edition, home, away, "knockout", knockout.length + 1, label)
    });
  }
  knockout.push({ label, matches });
  return {
    kind: "nationsLeague", playoff: "knockout", leftOut: null,
    label: `UEFA Nations League · ${label}`, matches: matches.map(match => match.fixture)
  };
}

export function startNationsLeaguePlayoffs(edition: NationsLeagueEdition): InternationalRound[] {
  if (edition.matches.some(match => !match.goalInfo)) throw new Error("Nations League group stage is unfinished.");
  const a = rankDivisionTeams(edition, "A");
  const b = rankDivisionTeams(edition, "B");
  const c = rankDivisionTeams(edition, "C");
  const seeds = a.slice(0, 8).map(row => row.code);
  function pair(key: "AB" | "BC", incumbents: typeof a, challengers: typeof a): TwoLeggedTie[] {
    return incumbents.map(({ code: team2 }, index) => {
      const team1 = challengers[incumbents.length - 1 - index].code;
      const id = `${edition.id}-${key}-${index + 1}`;
      return {
        id, team1, team2, winner: null,
        firstLeg: fixture(edition, team1, team2, key, 1, id),
        secondLeg: fixture(edition, team2, team1, key, 2, id)
      };
    });
  }
  const swiss = edition.format === "swiss";
  const ties = {
    AB: pair("AB", swiss ? a.filter(row => row.groupPosition === 5) : a.slice(-4, -2),
      b.filter(row => row.groupPosition === 2)),
    BC: pair("BC", b.filter(row => row.groupPosition === (swiss ? 5 : 4)),
      c.filter(row => row.groupPosition === 2))
  };
  edition.playoffs = { seeds, knockout: [], ties };
  const all = [...ties.AB, ...ties.BC];
  return [
    knockoutRound(edition, [1, 8, 4, 5, 2, 7, 3, 6].map(seed => seeds[seed - 1])),
    ...(["firstLeg", "secondLeg"] as const).map((leg, index) => ({
      kind: "nationsLeague" as const, playoff: "ties" as const, leftOut: null,
      label: `UEFA Nations League · Promotion and relegation · Leg ${index + 1}`,
      matches: all.map(tie => tie[leg])
    }))
  ];
}

export function advanceNationsLeagueKnockout(edition: NationsLeagueEdition): InternationalRound | null {
  const playoffs = edition.playoffs!;
  const { knockout, seeds } = playoffs;
  const winners = knockout.at(-1)!.matches.map(match => {
    if (!match.winner) throw new Error("Unresolved Nations League knockout match.");
    return match.winner;
  });
  if (winners.length > 1) return knockoutRound(edition, winners);
  // Earlier group seeding separates teams knocked out in the same round.
  playoffs.finalRanking = [...winners, ...[...knockout].reverse().flatMap(round =>
    getKnockoutLosers(round.matches).sort((a, b) => seeds.indexOf(a) - seeds.indexOf(b))
  )];
  return null;
}
