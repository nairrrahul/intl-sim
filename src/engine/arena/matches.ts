import { matchKits } from "../nations/matchKits";
import { assignPenaltyTakers, generateMatchDetails, planMatch } from "../international/matchEvents";
import { createGoalInfo } from "../international/matchInfo";
import { resolveTwoLeggedTie, secondLegShootout, simulateFixtureResult } from "../match/fixtureResult";
import type { InternationalMatch } from "../international/types";
import type { Scoreline } from "../match/types";
import { systemRandom, withRandomSource } from "../shared/random";
import { getArenaMatchSquad } from "./squads";
import { eligibleSquad, recordDiscipline } from "../international/discipline";
import type { Arena, ArenaTeam } from "./types";

export function playSquadMatch(
  match: InternationalMatch, home: ArenaTeam | undefined, away: ArenaTeam | undefined, knockout = false,
  firstLeg?: Scoreline | null, arena?: Arena, quarterFinal = false
): string | undefined {
  if (!home?.overall || !away?.overall) throw new Error("A fixture is missing a team's rating.");
  return withRandomSource(systemRandom, () => {
    const select = (team: ArenaTeam) => team.squad && eligibleSquad(getArenaMatchSquad(team.squad),
      team.squad.formation, team.overall, arena?.discipline?.[team.code]);
    const hosts = select(home);
    const visitors = select(away);
    const prepared = hosts && visitors ? planMatch(hosts, visitors, match.kind === "friendly",
      knockout, hosts.overall - visitors.overall) : null;
    const { score, decider } = simulateFixtureResult(
      { code: home.code, overall: Math.max(1, (hosts?.overall ?? home.overall) - (prepared?.sides.home.penalty ?? 0)) },
      { code: away.code, overall: Math.max(1, (visitors?.overall ?? away.overall) - (prepared?.sides.away.penalty ?? 0)) },
      match.kind, knockout, match.rigged);
    const { homeGoals, awayGoals } = score;
    const tie = firstLeg ? resolveTwoLeggedTie(away, home, firstLeg, score) : null;
    const penalties = tie ? secondLegShootout(tie.shootout) : decider?.shootout;
    const goalInfo = createGoalInfo(homeGoals, awayGoals);
    goalInfo.overallDifference = (hosts?.overall ?? home.overall) - (visitors?.overall ?? away.overall);
    goalInfo.kits = matchKits(match.home, match.away);
    if (prepared && hosts && visitors) {
      if (penalties) assignPenaltyTakers(penalties, prepared.sides, player => player.name);
      goalInfo.startingPositions = { home: hosts.positions, away: visitors.positions };
      const details = generateMatchDetails(homeGoals, awayGoals,
        prepared.sides.home.squad, prepared.sides.away.squad, knockout, prepared, !!penalties);
      goalInfo.duration = details.duration;
      goalInfo.cards = details.cards;
      goalInfo.startingXI = {
        home: prepared.sides.home.squad.starters.map(p => p.id),
        away: prepared.sides.away.squad.starters.map(p => p.id)
      };
      goalInfo.goals = details.goals;
      goalInfo.substitutions = details.substitutions;
    }
    if (arena) {
      for (const side of ["home", "away"] as const) {
        recordDiscipline(arena, match, side, "senior", goalInfo.cards ?? [], quarterFinal);
      }
    }
    match.goalInfo = goalInfo;
    match.homePenalties = penalties?.home;
    match.awayPenalties = penalties?.away;
    match.penaltyTakers = penalties?.takers;
    return (tie ?? decider)?.winner;
  });
}
