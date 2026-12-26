import { createContext, useContext } from "react";
import type { MouseEvent } from "react";
import { isPlayed } from "../../engine/international/matchInfo";
import type { InternationalMatch } from "../../engine/international/types";

const RIGGED_CLASS = "outline outline-2 -outline-offset-2 outline-red-500 rounded-sm";
const CLICKABLE_CLASS = "cursor-pointer transition-colors hover:!bg-accent-purple/25";

/** One fixture, or every leg of a two-legged tie. */
type MatchTarget = InternationalMatch | InternationalMatch[] | undefined;

const toList = (target: MatchTarget): InternationalMatch[] =>
  Array.isArray(target) ? target : target ? [target] : [];

export function getMatchInteractionTargets(target: MatchTarget, rigging: boolean) {
  const matches = toList(target);
  return { played: matches.filter(isPlayed), rigTarget: rigging ? matches.find(match => !isPlayed(match)) : undefined };
}

export function getMatchInteractionClass(target: MatchTarget): string {
  const matches = toList(target);
  const classes = [
    matches.some(match => match.rigged) ? RIGGED_CLASS : "",
    matches.some(isPlayed) ? CLICKABLE_CLASS : ""
  ];
  return classes.filter(Boolean).join(" ");
}

export interface MatchInteractionApi {
  matchClass: (target: MatchTarget) => string;
  /**
   * Clicking a played match opens its details. In God Mode, right-clicking
   * an unplayed match opens the rigging menu.
   */
  matchProps: (target: MatchTarget) => {
    onClick?: (event: MouseEvent) => void;
    onContextMenu?: (event: MouseEvent) => void;
    "data-tooltip"?: string;
  };
}

// Keep the context outside the component module so refreshing the provider preserves its identity.
export const MatchInteractionContext = createContext<MatchInteractionApi>({ matchClass: () => "", matchProps: () => ({}) });

export const useMatchInteractions = (): MatchInteractionApi => useContext(MatchInteractionContext);
