import { createConfedCupState } from "../international/competitions/confedCup";
import { createU20WorldCupState } from "../international/competitions/u20WorldCup";
import { COMPETITIONS } from "../international/editionInsights";
import { createEmptySquadState, getMatchdaySquads, refreshAllNationSquads } from "../international/squads";
import { getPlayerName } from "../players/display";
import { migrateLegacyMatches } from "./legacyMatches";
import { migrateLegacyRounds } from "./legacyRounds";
import type { World } from "../world/world";
import { createExtraRegensSettings, createMatchModalOptions } from "../world/world";
import { createU20QualifyingState } from "../international/competitions/u20Qualifying";
import { createYearlyAwards } from "../players/awards";
import { createUpsetHistory } from "../international/upsets";
import {
  createFixedCompetitionHosts, recordInternationalCompetitionHosts
} from "../international/competitions/fixedHosts";
import { FIRST_WINDOW_ID, getActiveWindow } from "../international/calendar/windows";
import { getInternationalWindowType, getNextCompetitionWindow } from "../international/calendar/windowCalendar";
import { createLegacyPrimaryDecision, refreshNationalitySquads } from "../international/nationalityCommitment";
import { getSeniorNationCode, swapPrimaryAndSecondaryNationalities } from "../players/nationality";
import type { InternationalState } from "../international/types";

function backfillWorldDefaults(world: World): void {
  world.associationChanges ??= [];
  world.groupDrawRequests ??= [];
  world.realLifeGroups ??= true;
  world.realAfconQualifying ??= false;
  world.noRankingPointsOnKnockoutLoss ??= false;
  world.superstarRegens ??= true;
  world.extraRegens ??= createExtraRegensSettings();
  world.matchModalOptions ??= createMatchModalOptions();
  world.matchModalOptions.generateMatchMomentumGraph ??= false;
  world.nationKitOverrides ??= {};
  world.yearlyAwards ??= createYearlyAwards();
  const state = world.international;
  state.fixedCompetitionHosts ??= createFixedCompetitionHosts();
  state.fixedCompetitionHosts.OLY ??= createFixedCompetitionHosts().OLY;
  state.olympics ??= { editions: [] };
  state.confedCup ??= createConfedCupState();
  state.u20WorldCup ??= createU20WorldCupState();
  state.u20Qualifying ??= createU20QualifyingState();
  state.upsets ??= createUpsetHistory();
}

function restoreCompetitionHosts(state: InternationalState): void {
  for (const edition of state.afcon.qualifyingEditions) {
    edition.hostsInGroups ??= false;
    if (!Number.isInteger(edition.tournamentYear)) {
      edition.tournamentYear = getNextCompetitionWindow(edition.year, FIRST_WINDOW_ID, (year, windowId) =>
        getInternationalWindowType("CAF", year, windowId) === `AFCON${edition.suffix}`
      ).year + 1;
    }
  }
  for (const edition of state.afcCup.qualifyingEditions) {
    if (!Number.isInteger(edition.tournamentYear)) {
      edition.tournamentYear = getNextCompetitionWindow(edition.year, FIRST_WINDOW_ID, (year, windowId) =>
        getInternationalWindowType("AFC", year, windowId) === "AFCCUP"
      ).year + 1;
    }
  }
  for (const edition of state.ofcCup.qualifyingEditions) {
    if (!Number.isInteger(edition.tournamentYear)) {
      edition.tournamentYear = getNextCompetitionWindow(edition.year, FIRST_WINDOW_ID, (year, windowId) =>
        getInternationalWindowType("OFC", year, windowId) === "OFCCUP"
      ).year + 1;
    }
  }
  const recordHosts = (competition: string, year: number, hosts: string[]) => {
    if (Number.isInteger(year) && hosts.length > 0) {
      recordInternationalCompetitionHosts(state.fixedCompetitionHosts, competition, year, hosts);
    }
  };
  for (const edition of state.worldCup.editions) {
    edition.afcFormat ??= "threeRounds";
    edition.concacafRound2GroupSize ??= 5;
    recordHosts("WC", edition.year + 1, edition.hosts);
  }
  for (const edition of state.afcon.qualifyingEditions) {
    recordHosts("AFCON", edition.tournamentYear, edition.hosts);
  }
  for (const edition of state.afcon.editions) {
    recordHosts("AFCON", edition.year + 1, edition.hosts);
  }
  for (const edition of state.afcCup.qualifyingEditions) {
    recordHosts("AFCCUP", edition.tournamentYear, edition.hosts);
  }
  for (const edition of state.afcCup.editions) {
    recordHosts("AFCCUP", edition.year + 1, edition.hosts);
  }
  for (const edition of state.ofcCup.qualifyingEditions) {
    recordHosts("OFCCUP", edition.tournamentYear, edition.hosts);
  }
  for (const edition of state.ofcCup.editions) {
    recordHosts("OFCCUP", edition.year + 1, edition.hosts);
  }
  for (const edition of state.euroQualifiers.editions) {
    recordHosts("EURO", edition.tournamentYear + 1, edition.hosts);
  }
  for (const edition of state.euro.editions) {
    recordHosts("EURO", edition.year + 1, edition.hosts);
  }
  for (const edition of state.olympics.editions) {
    recordHosts("OLY", edition.year + 1, edition.hosts);
  }
  for (const edition of state.copaAmerica.editions) {
    recordHosts("COPA", edition.year + 1, edition.hosts);
  }
}

function restoreSeniorCapCommitments(world: World): void {
  const changedNations = new Set<string>();
  for (const player of world.players) {
    if (!player.secondaryNationality || player.caps === 0) continue;
    // Cap entries are inserted when first earned. In an old save with caps for both teams,
    // the first recorded nation keeps the player going forward.
    const nationCode = Object.keys(player.seniorCapsByNation).find(code =>
      player.seniorCapsByNation[code] > 0 && (code === player.primaryNationality || code === player.secondaryNationality)
    );
    if (!nationCode || player.nationalityDecision?.commitment?.nationCode === nationCode) continue;

    const previousNation = getSeniorNationCode(player);
    const decision = player.nationalityDecision ?? createLegacyPrimaryDecision(
      player, world.year, world.international.windows.length
    );
    if (!decision) continue;
    player.nationalityDecision = decision;
    if (nationCode === player.secondaryNationality) swapPrimaryAndSecondaryNationalities(player);
    decision.commitment = { nationCode, age: null, year: null, rule: "senior-cap" };
    if (!player.isRetired && previousNation !== nationCode) {
      changedNations.add(previousNation);
      changedNations.add(nationCode);
    }
  }

  const activeWindow = getActiveWindow(world.international.windows);
  if (activeWindow) activeWindow.callUps ??= {};
  refreshNationalitySquads(world, changedNations, { window: activeWindow ?? undefined });
}

function migratePlayerNationalities(world: World, version: number): void {
  for (const player of world.players) {
    player.u20Caps ??= 0;
    player.secondPositions ??= [];
    if (player.seniorCapsByNation === undefined) {
      player.seniorCapsByNation = player.caps > 0 ? { [player.primaryNationality]: player.caps } : {};
    }
    if (player.youthCapsByNation === undefined) {
      player.youthCapsByNation = player.u20Caps > 0 ? { [player.primaryNationality]: player.u20Caps } : {};
    }
    player.recentGames ??= [];
    if (player.nationalityDecision === undefined) {
      player.nationalityDecision = createLegacyPrimaryDecision(
        player,
        world.year,
        world.international.windows.length
      );
    }
    if (version < 9) {
      const decision = player.nationalityDecision;
      const commitment = decision?.commitment;
      if (!decision || !commitment || commitment.year == null || commitment.age == null) continue;

      // Before v7 the primary nationality was never swapped. Later saves preserve original
      // nationality order in the persuasion records, even when the player fields are swapped.
      const originalNation = version < 7 ? player.primaryNationality : Object.keys(decision.persuasionAttempts)[0];
      if (!originalNation || originalNation === commitment.nationCode ||
          (originalNation !== player.primaryNationality && originalNation !== player.secondaryNationality)) continue;
      if (world.associationChanges.some(change => change.playerId === player.id &&
          change.year === commitment.year && change.originalNation === originalNation && change.newNation === commitment.nationCode)) continue;
      world.associationChanges.push({
        playerId: player.id,
        playerName: getPlayerName(player),
        age: commitment.age,
        overall: player.progression.find(season => season.year === commitment.year)?.overall ?? null,
        originalNation,
        newNation: commitment.nationCode,
        year: commitment.year
      });
    }
  }
  if (version < 7) {
    for (const player of world.players) {
      const commitment = player.nationalityDecision?.commitment;
      if (commitment && commitment.nationCode === player.secondaryNationality) {
        swapPrimaryAndSecondaryNationalities(player);
      }
    }
  }
  if (version < 10) restoreSeniorCapCommitments(world);
}

function normalizeProgressionRows(world: World): void {
  for (const player of world.players) {
    for (const season of player.progression) {
      season.caps ??= 0;
      season.goals ??= 0;
      season.assists ??= 0;
      season.cleanSheets ??= 0;
      season.u20Caps ??= 0;
      season.trophies ??= [];
    }
  }
}

function normalizeKnockoutLabels(state: InternationalState): void {
  // Earlier editions used these labels, and may already have been re-saved in a newer format.
  for (const { editions } of Object.values(COMPETITIONS)) {
    for (const edition of editions(state)) {
      for (const round of edition.knockout ?? []) {
        const legacyLabel = String(round.label);
        if (legacyLabel === "Quarter-finals") round.label = "Quarter-Finals";
        if (legacyLabel === "Semi-finals") round.label = "Semi-Finals";
      }
    }
  }
}

/** Upgrade the decoded graph in place so shared fixtures keep their identity. */
export function migrateSavedWorld(world: World, version: number): void {
  backfillWorldDefaults(world);
  if (version < 3) migrateLegacyMatches(world.international);
  if (version < 14) migrateLegacyRounds(world.international);
  normalizeKnockoutLabels(world.international);
  restoreCompetitionHosts(world.international);

  let missingU20 = false;
  for (const nation of Object.values(world.international.nations)) {
    if (nation.u20 == null) {
      nation.u20 = createEmptySquadState();
      missingU20 = true;
    }
    nation.goldenGeneration ??= null;
  }

  // Association history is restored before nationality swaps and senior-cap locks.
  migratePlayerNationalities(world, version);
  if (missingU20 || version < 11) refreshAllNationSquads(world);
  if (version < 15) delete world.international.squadsSeason;
  if (version < 11) {
    const activeWindow = getActiveWindow(world.international.windows);
    if (activeWindow) activeWindow.callUps = getMatchdaySquads(world.international.nations);
  }
  normalizeProgressionRows(world);
}
