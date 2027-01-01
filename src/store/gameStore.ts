import { create } from "zustand";
import {
  createGame, finishSeason,
  simulateNextMatchday, simulateRestOfWindow, simulateWindows, toggleShortlist
} from "../engine/game";
import type { ActionResult, Game } from "../engine/game";
import { actionFailed } from "../engine/actionResult";
import {
  addPlayer, clearRiggedMatch, forcePlayerCommitment, resetNationFormation, rigMatch, setGodMode, setNationFormation, setNationYouthRating,
  setPlayerRatings, setCompetitionHosts, setNationKits
} from "../engine/godMode";
import type { AddPlayerInput, SquadTeam } from "../engine/godMode";
import type { InternationalMatch } from "../engine/international/types";
import { requestGroupDraw, resolveGroupDraw } from "../engine/international/groupRigging";
import type { MatchModalOptions } from "../engine/world/world";
import type { NationKitsConfig } from "../engine/nations/jerseys";
import { createVerifiedSave, gameFromSave, saveFileName } from "../engine/save/saveFile";
import { importNationKits } from "../engine/save/kitFiles";
import type { SaveFile } from "../engine/save/saveFile";

export interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  text: string;
  link?: { to: string; label: string };
}

interface GameStore {
  game: Game | null;
  /** Bumped whenever a different game is started/loaded so every page remounts fresh. */
  gameId: number;
  toasts: Toast[];

  startGame: (realLifeGroups?: boolean, realAfconQualifying?: boolean) => void;
  notify: (kind: Toast["kind"], text: string) => void;
  /** Builds and verifies a save, or raises an error toast. */
  exportSave: () => ActionResult<{ filename: string; json: string }>;
  loadSave: (file: SaveFile) => ActionResult;
  dismissToast: (id: number) => void;

  /** Plays the next matchday of the open window. */
  playMatchday: () => ActionResult;
  /** Plays the rest of the open window. */
  playWindow: () => ActionResult;
  /** Plays several whole windows. */
  playWindows: (count: number) => ActionResult;
  /** Plays windows until the end of the current season. */
  finishSeason: () => ActionResult;
  /** Adds/removes a player from the shortlist (silent). */
  toggleShortlist: (playerId: string) => ActionResult;
  setRealLifeGroups: (enabled: boolean) => ActionResult;
  setRealAfconQualifying: (enabled: boolean) => ActionResult;
  setNoRankingPointsOnKnockoutLoss: (enabled: boolean) => ActionResult;
  setSuperstarRegens: (enabled: boolean) => ActionResult;
  setMatchModalOption: (key: keyof MatchModalOptions, enabled: boolean) => ActionResult;
  setExtraRegens: (enabled: boolean) => ActionResult;
  setExtraRegenNation: (code: string, included: boolean) => ActionResult;
  importKits: (data: unknown) => ActionResult;

  /** God Mode. */
  setGodMode: (enabled: boolean) => ActionResult;
  requestGroupDraw: (stage: string, enabled: boolean) => ActionResult;
  resolveGroupDraw: (stage: string, id: string, groups: string[][] | null) => ActionResult;
  godSetYouthRating: (code: string, rating: number) => ActionResult;
  godSetNationKits: (code: string, kits: NationKitsConfig) => ActionResult;
  godAddPlayer: (input: AddPlayerInput) => ActionResult<{ playerID: string }>;
  godSetFormation: (code: string, formation: string, team: SquadTeam) => ActionResult;
  godResetFormation: (code: string, team: SquadTeam) => ActionResult;
  godSetPlayerRatings: (playerId: string, overall: number, potential: number) => ActionResult;
  godForcePlayerCommitment: (playerId: string, nationCode: string) => ActionResult;
  /** Forces the result of an unplayed match. */
  godRigMatch: (match: InternationalMatch, homeGoals: number, awayGoals: number) => ActionResult;
  godClearRig: (match: InternationalMatch) => ActionResult;
  godSetCompetitionHosts: (competition: string, year: number, hosts: string[], mode: "add" | "edit") => ActionResult;
}

let toastId = 1;

export const useGameStore = create<GameStore>()((set, get) => {
  const pushToast = (kind: Toast["kind"], text: string, link?: Toast["link"]) => {
    const toast: Toast = { id: toastId++, kind, text, link };
    set(state => ({ toasts: [...state.toasts.slice(-3), toast] }));
  };

  /** Runs a mutation, refreshes subscribers and surfaces the result as a toast. */
  const act = <Payload extends object>(fn: (game: Game) => ActionResult<Payload>, quiet = false): ActionResult<Payload> => {
    const game = get().game;
    if (!game) return actionFailed("No game in progress.");
    const result = fn(game);
    const toast = result.ok
      ? !quiet && result.message ? { kind: "success" as const, text: result.message, link: result.link } : null
      : { kind: "error" as const, text: result.error };
    if (result.changed || toast) {
      set(state => ({
        game: result.changed ? { world: game.world, revision: game.revision + 1 } : game,
        toasts: toast ? [...state.toasts.slice(-3), { id: toastId++, ...toast }] : state.toasts
      }));
    }
    return result;
  };

  return {
    game: null,
    gameId: 0,
    toasts: [],

    startGame: (realLifeGroups, realAfconQualifying) => {
      const game = createGame(undefined, { realLifeGroups, realAfconQualifying });
      set(state => ({ game, gameId: state.gameId + 1, toasts: [] }));
    },
    notify: (kind, text) => pushToast(kind, text),
    exportSave: () => {
      const game = get().game;
      if (!game) return actionFailed("No game in progress.");
      try {
        const { json } = createVerifiedSave(game);
        return { ok: true, changed: false, filename: saveFileName(game), json };
      } catch (error) {
        const message = `Save cancelled: ${error instanceof Error ? error.message : String(error)}`;
        pushToast("error", message);
        return actionFailed(message);
      }
    },
    loadSave: file => {
      try {
        const game = gameFromSave(file);
        const text = `Loaded season ${file.meta.season}${file.meta.window ? ` — ${file.meta.window}` : ""}.`;
        set(state => ({ game, gameId: state.gameId + 1, toasts: [{ id: toastId++, kind: "success", text }] }));
        return { ok: true, changed: true };
      } catch (error) {
        return actionFailed(error instanceof Error ? error.message : String(error));
      }
    },
    dismissToast: id => set(state => ({ toasts: state.toasts.filter(toast => toast.id !== id) })),

    playMatchday: () => act(simulateNextMatchday),
    playWindow: () => act(simulateRestOfWindow),
    playWindows: count => act(game => simulateWindows(game, count)),
    finishSeason: () => act(finishSeason),
    toggleShortlist: playerId => act(game => toggleShortlist(game, playerId), true),

    setRealLifeGroups: enabled => act(({ world }) => {
      const changed = world.realLifeGroups !== enabled;
      world.realLifeGroups = enabled;
      return { ok: true, changed };
    }, true),
    setRealAfconQualifying: enabled => act(({ world }) => {
      const changed = world.realAfconQualifying !== enabled;
      world.realAfconQualifying = enabled;
      return { ok: true, changed };
    }, true),
    setNoRankingPointsOnKnockoutLoss: enabled => act(({ world }) => {
      const changed = world.noRankingPointsOnKnockoutLoss !== enabled;
      world.noRankingPointsOnKnockoutLoss = enabled;
      return { ok: true, changed };
    }, true),
    setSuperstarRegens: enabled => act(game => {
      const changed = game.world.superstarRegens !== enabled;
      game.world.superstarRegens = enabled;
      return { ok: true, changed };
    }, true),
    setMatchModalOption: (key, enabled) => act(({ world }) => {
      const changed = world.matchModalOptions[key] !== enabled;
      world.matchModalOptions = { ...world.matchModalOptions, [key]: enabled };
      return { ok: true, changed };
    }, true),
    setExtraRegens: enabled => act(({ world }) => {
      const changed = world.extraRegens.enabled !== enabled;
      world.extraRegens.enabled = enabled;
      return { ok: true, changed };
    }, true),
    setExtraRegenNation: (code, included) => act(({ world }) => {
      if (!Object.hasOwn(world.international.nations, code)) return actionFailed("Unknown nation.");
      const { nationCodes } = world.extraRegens;
      if (nationCodes.includes(code) === included) return { ok: true, changed: false };
      world.extraRegens.nationCodes = included ? [...nationCodes, code] : nationCodes.filter(nation => nation !== code);
      return { ok: true, changed: true };
    }, true),
    importKits: data => act(game => {
      try {
        const { count, changed } = importNationKits(game.world, data);
        return { ok: true, changed, message: `Imported kits for ${count} ${count === 1 ? "nation" : "nations"}.` };
      } catch (error) {
        return actionFailed(error instanceof Error ? error.message : String(error));
      }
    }),
    setGodMode: enabled => act(game => setGodMode(game, enabled), true),
    requestGroupDraw: (stage, enabled) => act(({ world }) => requestGroupDraw(world, stage, enabled)),
    resolveGroupDraw: (stage, id, groups) => act(({ world }) => resolveGroupDraw(world, stage, id, groups)),
    godSetYouthRating: (code, rating) => act(game => setNationYouthRating(game, code, rating), true),
    godSetNationKits: (code, kits) => act(game => setNationKits(game, code, kits)),
    godAddPlayer: input => act(game => addPlayer(game, input)),
    godSetFormation: (code, formation, team) => act(game => setNationFormation(game, code, formation, team), true),
    godResetFormation: (code, team) => act(game => resetNationFormation(game, code, team), true),
    godSetPlayerRatings: (playerId, overall, potential) => act(game => setPlayerRatings(game, playerId, overall, potential)),
    godForcePlayerCommitment: (playerId, nationCode) => act(game => forcePlayerCommitment(game, playerId, nationCode)),
    godRigMatch: (match, homeGoals, awayGoals) => act(game => rigMatch(game, match, homeGoals, awayGoals), true),
    godClearRig: match => act(game => clearRiggedMatch(game, match), true),
    godSetCompetitionHosts: (competition, year, hosts, mode) =>
      act(game => setCompetitionHosts(game, competition, year, hosts, mode), true)
  };
});

/** Subscribes to world replacement and to actions that changed the current world. */
export function useGame(): Game {
  const game = useGameStore(state => state.game);
  if (!game) throw new Error("No game in progress.");
  return game;
}
