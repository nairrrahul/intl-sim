import { getWindowCalendarYear } from "./calendar/windows";
import { getWindowMatchdayCount } from "./lanes";
import { freezeCompletedEditions, isTrackedTournamentMatch } from "./editionInsights";
import { eligibleSquad, recordDiscipline, teamKey } from "./discipline";
import { generateMatchDetails, planMatch } from "./matchEvents";
import type { MatchSquad } from "./matchEvents";
import { getYouthSquad, isKnockoutMatch, matchTeamCategory, playMatch } from "./matchResolution";
import { onRoundPlayed } from "./roundProgression";
import { getMatchdayCallUp, STARTING_XI_SIZE } from "./squads";
import { getPlayersById } from "../players/lookup";
import { getSeniorNationCode } from "../players/nationality";
import { getSeasonRow } from "../players/progression";
import type { World } from "../world/world";
import type { Player, TeamCategory } from "../players/types";
import type { InternationalMatch, ScheduledRound, SquadState, WindowRecord } from "./types";
import { createLiveRanking } from "./rankings";
import type { LiveRanking } from "./rankings";
import { updateTournamentUpsetHistory, updateUpsetHistory } from "./upsets";
import { commitPlayerToNation, initializeNationalityDecision } from "./nationalityCommitment";

type PlayersById = Map<string, Player>;

// Window call-up arrays are replaced on roster edits and discarded at window
// close. Cache only the base squad, never the result of a suspension check.
const calledSquads = new WeakMap<string[], { index: PlayersById; squad: MatchSquad }>();

/** A nation's matchday squad for a window: the starting XI first, then the substitutes. */
function getMatchSquad(window: WindowRecord, code: string, playersById: PlayersById): MatchSquad {
  const ids = window.callUps[code];
  if (!ids) return { starters: [], bench: [] };
  const cached = calledSquads.get(ids);
  if (cached?.index === playersById) return cached.squad;
  const starters: Player[] = [];
  const bench: Player[] = [];
  for (const id of ids) {
    const player = playersById.get(id);
    if (player && getSeniorNationCode(player) === code) {
      (starters.length < STARTING_XI_SIZE ? starters : bench).push(player);
    }
  }
  const squad = { starters, bench };
  calledSquads.set(ids, { index: playersById, squad });
  return squad;
}

function getYouthMatchSquad(squad: SquadState, playersById: PlayersById): MatchSquad {
  const starters: Player[] = [];
  const bench: Player[] = [];
  for (const ids of [squad.startingXI, squad.substitutes]) {
    for (const id of ids) {
      const player = id === null ? undefined : playersById.get(id);
      if (player) (starters.length < STARTING_XI_SIZE ? starters : bench).push(player);
    }
  }
  return { starters, bench };
}

/**
 * Records who played, scored, assisted and kept a clean sheet. Senior matches count towards the players'
 * season history. Olympic appearances are tracked in the edition without awarding senior or U20 caps.
 */
function recordMatchDetails(match: InternationalMatch, window: WindowRecord, world: World, playersById: PlayersById,
  prepared: ReturnType<typeof planMatch<Player>>): void {
  const category = matchTeamCategory(match);
  const youth = category !== "senior";
  const goalInfo = match.goalInfo!;
  const details = generateMatchDetails(
    goalInfo.homeGoals,
    goalInfo.awayGoals,
    prepared.sides.home.squad, prepared.sides.away.squad, isKnockoutMatch(match), prepared,
    !!match.homePenalties?.length
  );
  goalInfo.duration = details.duration;
  goalInfo.cards = details.cards;
  goalInfo.startingXI = {
    home: prepared.sides.home.squad.starters.map(p => p.id),
    away: prepared.sides.away.squad.starters.map(p => p.id)
  };
  goalInfo.goals = details.goals;
  goalInfo.substitutions = details.substitutions;

  // Update caps and the recent-game entry together while the player is in hand.
  for (const side of ["home", "away"] as const) {
    const nationCode = match[side];
    const players = details.appearances[side];
    const minutes = details.minutesPlayed[side];
    recordDiscipline(world.international, match, side, category, details.cards);
    const opponentNationCode = match[side === "home" ? "away" : "home"];
    for (let index = 0; index < players.length; index++) {
      const player = players[index];
      const minutesPlayed = minutes[index];
      if (minutesPlayed > 0) {
        const recent = player.recentGames;
        if (recent.length >= 5) recent.shift();
        recent.push({ opponentNationCode, windowLabel: window.label, minutesPlayed,
          category, competitionKind: match.kind });
      }
      if (category === "olympics") continue;
      const row = getSeasonRow(player.progression, world.year);
      if (youth) {
        player.u20Caps++;
        player.youthCapsByNation[nationCode] = (player.youthCapsByNation[nationCode] ?? 0) + 1;
        if (row) row.u20Caps++;
        continue;
      }
      if (player.secondaryNationality && !player.nationalityDecision?.commitment) {
        if (!player.nationalityDecision) initializeNationalityDecision(world, player);
        commitPlayerToNation(world, player, nationCode, "senior-cap", getWindowCalendarYear(window.year, window.windowId));
      }
      player.caps++;
      player.seniorCapsByNation[nationCode] = (player.seniorCapsByNation[nationCode] ?? 0) + 1;
      if (row) {
        row.caps++;
        if (player === details.cleanSheets[side]) row.cleanSheets++;
      }
    }
  }

  for (const card of details.cards) {
    const player = playersById.get(card.playerId)!;
    const recent = player.recentGames.at(-1);
    if (recent) recent.card = card.type;
    const row = !youth && getSeasonRow(player.progression, world.year);
    if (!row) continue;
    if (card.type !== "red") row.yellowCards = (row.yellowCards ?? 0) + 1;
    if (card.type !== "yellow") row.redCards = (row.redCards ?? 0) + 1;
  }

  // Tournament matches also keep who played and who kept clean sheets, for the competition stats tab.
  if (isTrackedTournamentMatch(match) || match.nationsLeagueInfo?.playoff === "knockout") {
    goalInfo.appearances = {
      home: details.appearances.home.map(player => player.id),
      away: details.appearances.away.map(player => player.id)
    };
    goalInfo.cleanSheets = {};
    if (details.cleanSheets.home) goalInfo.cleanSheets.home = details.cleanSheets.home.id;
    if (details.cleanSheets.away) goalInfo.cleanSheets.away = details.cleanSheets.away.id;
  }

  if (youth) return;
  const season = (player: Player) => getSeasonRow(player.progression, world.year);
  for (const goal of details.goals) {
    const scorerRow = season(playersById.get(goal.scorerId) as Player);
    if (scorerRow) scorerRow.goals += 1;
    const assister = goal.assistId ? playersById.get(goal.assistId) : undefined;
    const assisterRow = assister && season(assister);
    if (assisterRow) assisterRow.assists += 1;
  }
}

/** Record a trophy on each eligible player’s current season row. */
function awardTrophy(
  world: World, window: WindowRecord, playersById: PlayersById, code: string, trophy: string, team: TeamCategory
): void {
  const squad = getYouthSquad(world.international, team, window.year, code);
  const ids = squad ? getMatchdayCallUp(squad) : window.callUps[code] ?? [];
  for (const id of ids) {
    const player = playersById.get(id);
    const row = player && getSeasonRow(player.progression, world.year);
    if (row) row.trophies.push(trophy);
  }
}

function playRound(
  world: World,
  window: WindowRecord,
  round: ScheduledRound,
  playersById: PlayersById,
  rankings: LiveRanking
): void {
  for (const match of round.matches) {
    const category = matchTeamCategory(match);
    const youth = category !== "senior";
    const state = world.international;
    const select = (code: string) => {
      const squad = getYouthSquad(state, category, window.year, code);
      const preferred = squad ?? state.nations[code];
      const called = squad ? getYouthMatchSquad(squad, playersById) : getMatchSquad(window, code, playersById);
      const team = match.kind === "friendly" ? undefined : state.discipline?.[teamKey(code, category)];
      return eligibleSquad(called, preferred.formation, preferred.overall, team);
    };
    const home = select(match.home);
    const away = select(match.away);
    const prepared = planMatch(home, away, match.kind === "friendly", isKnockoutMatch(match), home.overall - away.overall);
    if (!youth) {
      match.matchChangeInfo = {
        homeRankBefore: rankings.rankOf(match.home),
        awayRankBefore: rankings.rankOf(match.away),
        homeOverallBefore: home.overall,
        awayOverallBefore: away.overall
      };
    }

    playMatch(state, match, {
      homeOverall: home.overall - prepared.sides.home.penalty,
      awayOverall: away.overall - prepared.sides.away.penalty,
      overrides: world.nationKitOverrides,
      prepared,
      noRankingPointsOnKnockoutLoss: world.noRankingPointsOnKnockoutLoss
    });
    if (youth) match.goalInfo!.overallDifference = home.overall - away.overall;
    if (!youth) rankings.update(match.home, match.away);
    match.goalInfo!.startingPositions = { home: home.positions, away: away.positions };
    recordMatchDetails(match, window, world, playersById, prepared);
  }
  // Publish sporting results, downstream fields and trophies before freezing insights and rating effects.
  onRoundPlayed(world.international, window, round, (code, trophy, team) =>
    awardTrophy(world, window, playersById, code, trophy, team));
  freezeCompletedEditions(world.international, playersById);
}

/**
 * Plays the matchday selected by the world lifecycle. Rechecks the schedule after progression
 * because a competition may append new rounds. Returns true when the window can close.
 */
export function simulateMatchday(
  world: World, window: WindowRecord, matchday: number, roundsToPlay: readonly ScheduledRound[]
): boolean {
  const previousRoundCount = window.rounds.length;
  const playersById = getPlayersById(world.players);
  const rankings = createLiveRanking(world.international);
  for (const round of roundsToPlay) playRound(world, window, round, playersById, rankings);
  for (let index = previousRoundCount; index < window.rounds.length; index++) {
    const scheduledDay = window.rounds[index].matchday;
    if (!Number.isSafeInteger(scheduledDay) || scheduledDay <= matchday) {
      throw new Error(`A new round was assigned to matchday ${scheduledDay}. It must follow matchday ${matchday}.`);
    }
  }
  updateUpsetHistory(world.international.upsets, roundsToPlay.flatMap(round => round.matches), window, matchday);
  updateTournamentUpsetHistory(world.international.upsets, world.international);
  window.matchdaysPlayed = matchday;
  return matchday >= getWindowMatchdayCount(window);
}
