import { createContext, useContext, useEffect, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useGameStore } from "../../store/gameStore";
import { getNationName } from "../../engine/nations/nations";
import { isPlayed } from "../../engine/international/matchInfo";
import type { InternationalMatch } from "../../engine/international/types";
import { Modal } from "./common";
import { MatchModal } from "./MatchModal";
import type { ActionResult } from "../../engine/game";

interface MatchActions {
  rig: (match: InternationalMatch, homeGoals: number, awayGoals: number) => ActionResult;
  clearRig: (match: InternationalMatch) => ActionResult;
  renderPlayer?: (id: string) => ReactNode;
}

/** Red outline marking a rigged match (an outline, not a fill, so it never reads as a highlight). */
const RIGGED_CLASS = "outline outline-2 -outline-offset-2 outline-red-500 rounded-sm";

/** One fixture, or every leg of a two-legged tie. */
type MatchTarget = InternationalMatch | InternationalMatch[] | undefined;

const toList = (target: MatchTarget): InternationalMatch[] =>
  Array.isArray(target) ? target : target ? [target] : [];

export function getMatchInteractionTargets(target: MatchTarget, rigging: boolean) {
  const matches = toList(target);
  return { played: matches.filter(isPlayed), rigTarget: rigging ? matches.find(match => !isPlayed(match)) : undefined };
}

/** Hover feedback for a fixture that can be opened: clearly visible, and distinct from the red rigged outline. */
const CLICKABLE_CLASS = "cursor-pointer transition-colors hover:!bg-accent-purple/25";

interface MatchInteractionApi {
  /** Extra class names for a fixture element: the red outline when rigged, hover feedback when it can be opened. */
  matchClass: (target: MatchTarget) => string;
  /**
   * Props to spread on a fixture element: clicking a played match (or tie) opens its details, and in
   * God Mode right-clicking an unplayed match opens the rigging menu.
   */
  matchProps: (target: MatchTarget) => {
    onClick?: (event: MouseEvent) => void;
    onContextMenu?: (event: MouseEvent) => void;
    "data-tooltip"?: string;
  };
}

const MatchInteractionContext = createContext<MatchInteractionApi>({ matchClass: () => "", matchProps: () => ({}) });

export const useMatchInteractions = (): MatchInteractionApi => useContext(MatchInteractionContext);

type RigOverlay =
  | { kind: "closed" }
  | { kind: "menu"; match: InternationalMatch; x: number; y: number }
  | { kind: "dialog"; match: InternationalMatch };

function RigDialog(props: { match: InternationalMatch; rig: MatchActions["rig"]; onClose: () => void }) {
  const { match } = props;
  const [home, setHome] = useState(String(match.rigged?.homeGoals ?? 1));
  const [away, setAway] = useState(String(match.rigged?.awayGoals ?? 0));
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const result = props.rig(match, Number(home), Number(away));
    if (result.ok) props.onClose();
    else setError(result.error);
  };

  return (
    <Modal title="Rig match" onClose={props.onClose}>
      <div className="text-sm text-navy-100 space-y-4">
        <p>Choose the result this match will have when it is played. A drawn knockout match goes to a randomized penalty shootout.</p>
        <div className="grid grid-cols-[1fr_5rem_5rem_1fr] items-center gap-3">
          <span className="text-right font-semibold truncate">{getNationName(match.home)}</span>
          <input className="input text-center" inputMode="numeric" value={home} onChange={event => { setHome(event.target.value.replace(/\D/g, "")); setError(null); }} aria-label="Home goals" />
          <input className="input text-center" inputMode="numeric" value={away} onChange={event => { setAway(event.target.value.replace(/\D/g, "")); setError(null); }} aria-label="Away goals" />
          <span className="font-semibold truncate">{getNationName(match.away)}</span>
        </div>
        {error && <p role="alert" className="text-accent-yellow">{error}</p>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-ghost" onClick={props.onClose}>Cancel</button>
        <button className="btn-yellow" disabled={home === "" || away === ""} onClick={save}>Rig match</button>
      </div>
    </Modal>
  );
}

/** Provides match details (click) and God Mode rigging (right-click) to every fixture rendered beneath it. */
export function MatchInteractionsProvider(props: { godMode: boolean; actions?: MatchActions; children: ReactNode }) {
  const gameRig = useGameStore(s => s.godRigMatch);
  const gameClearRig = useGameStore(s => s.godClearRig);
  const [rigOverlay, setRigOverlay] = useState<RigOverlay>({ kind: "closed" });
  // A report can coexist with rigging the unplayed leg of a tie.
  const [report, setReport] = useState<InternationalMatch[] | null>(null);
  const location = useLocation();
  const closeRig = () => setRigOverlay({ kind: "closed" });

  // Moving to another page (by any link, e.g. a nation or a player in the report) dismisses open dialogs.
  useEffect(() => {
    setReport(null);
    setRigOverlay({ kind: "closed" });
  }, [location.pathname]);

  useEffect(() => {
    if (!props.godMode) setRigOverlay({ kind: "closed" });
  }, [props.godMode]);

  useEffect(() => {
    if (rigOverlay.kind !== "menu") return;
    const close = () => setRigOverlay(current => current.kind === "menu" ? { kind: "closed" } : current);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [rigOverlay]);

  const api: MatchInteractionApi = {
    matchClass: target => {
      const matches = toList(target);
      const classes = [
        matches.some(match => match.rigged) ? RIGGED_CLASS : "",
        matches.some(isPlayed) ? CLICKABLE_CLASS : ""
      ];
      return classes.filter(Boolean).join(" ");
    },
    matchProps: target => {
      // Only a tie can have both a played and an unplayed leg; this adds right-click rigging for the unplayed one.
      const { played, rigTarget: unplayedLeg } = getMatchInteractionTargets(target, props.godMode);
      const rigMenu = unplayedLeg
        ? (event: MouseEvent) => {
            event.preventDefault();
            setRigOverlay({ kind: "menu", match: unplayedLeg, x: event.clientX, y: event.clientY });
          }
        : undefined;

      if (played.length > 0) {
        return {
          // Links inside a fixture (nations, players) keep their own behaviour.
          onClick: event => {
            if ((event.target as HTMLElement).closest("a")) return;
            setReport(played);
          },
          ...(rigMenu ? { onContextMenu: rigMenu } : {}),
          "data-tooltip": rigMenu ? "Click for match details · Right-click to rig the next leg" : "Click for match details"
        };
      }
      if (!rigMenu || !unplayedLeg) return {};
      return {
        onContextMenu: rigMenu,
        "data-tooltip": unplayedLeg.rigged
          ? `Rigged ${unplayedLeg.rigged.homeGoals}-${unplayedLeg.rigged.awayGoals} (right-click to change)`
          : "Right-click to rig this match"
      };
    }
  };

  return (
    <MatchInteractionContext.Provider value={api}>
      {props.children}
      {report && <MatchModal matches={report} renderPlayer={props.actions?.renderPlayer} onClose={() => setReport(null)} />}
      {rigOverlay.kind === "menu" && (
        <div
          className="fixed z-50 min-w-40 rounded-md border border-navy-600 bg-navy-800 py-1 shadow-xl text-sm"
          style={{ left: rigOverlay.x, top: rigOverlay.y }}
        >
          <button className="block w-full px-3 py-1.5 text-left hover:bg-navy-700"
            onClick={() => setRigOverlay({ kind: "dialog", match: rigOverlay.match })}>
            Rig match…
          </button>
          {rigOverlay.match.rigged && (
            <button className="block w-full px-3 py-1.5 text-left hover:bg-navy-700" onClick={() => {
              (props.actions?.clearRig ?? gameClearRig)(rigOverlay.match);
              closeRig();
            }}>
              Clear rig
            </button>
          )}
        </div>
      )}
      {rigOverlay.kind === "dialog" && <RigDialog match={rigOverlay.match} rig={props.actions?.rig ?? gameRig} onClose={closeRig} />}
    </MatchInteractionContext.Provider>
  );
}
