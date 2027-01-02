import { shuffledCopy } from "../../../shared/random";
import type { LeagueSchedule } from "../../../shared/bracketTypes";
import { createMatch } from "../../matchInfo";
import { assignGroupDraw } from "../groupDraw";
import { scheduleSwissNationsLeagueGroup } from "../nationsLeagueSwiss";
import { isForbiddenUefaPairing } from "../uefaDrawRestrictions";

function scheduleLeagueA(teams: string[]): LeagueSchedule<string> {
  const pots = [teams.slice(0, 4), teams.slice(4, 8), teams.slice(8)];
  const rounds: LeagueSchedule<string> = {
    1: pots.flatMap(([a, b, c, d]) => [{ homeTeam: a, awayTeam: b }, { homeTeam: c, awayTeam: d }]),
    6: pots.flatMap(([a, b, c, d]) => [{ homeTeam: b, awayTeam: c }, { homeTeam: d, awayTeam: a }])
  };
  // Each half-pot hosts the opposite half of the next pot twice, swapping opponents
  // between those rounds. Each team hosts and visits twice across the four inter-pot rounds.
  for (let round = 0; round < 4; round++) {
    const homeStart = round < 2 ? 0 : 2;
    const awayStart = 2 - homeStart;
    rounds[round + 2] = pots.flatMap((pot, index) => {
      const away = pots[(index + 1) % pots.length];
      return [0, 1].map(slot => ({
        homeTeam: pot[homeStart + slot],
        awayTeam: away[awayStart + (slot + round) % 2]
      }));
    });
  }
  return rounds;
}

export function drawUefaQualifyingLeague(league: "A" | "B", teams: string[], hosts: string[]) {
  const potSize = league === "A" ? 12 : 6;
  const teamsPerPotPerGroup = potSize / 3;
  const pots = [teams.slice(0, potSize), teams.slice(potSize, 2 * potSize), teams.slice(2 * potSize)];
  const groups = Array.from({ length: 3 }, (_, index) => ({ name: `${league}${index + 1}`, teams: [] as string[] }));
  const hostSet = new Set(hosts);
  assignGroupDraw(groups.map(group => group.teams), pots.map(pot => ({
    teams: shuffledCopy(pot),
    slots: pot.map((_, index) => Math.min(Math.floor(index / teamsPerPotPerGroup), groups.length - 1))
  })), (first, second) =>
    isForbiddenUefaPairing(first, second) || (hostSet.has(first) && hostSet.has(second)));
  const schedule = league === "A" ? scheduleLeagueA : scheduleSwissNationsLeagueGroup;
  return {
    pots,
    groups: groups.map(group => ({
      ...group,
      matches: Object.values(schedule(group.teams)).map(day =>
        day.map(({ homeTeam, awayTeam }) => createMatch(homeTeam, awayTeam, "worldCupQualifier")))
    }))
  };
}
