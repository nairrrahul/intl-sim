import { isWorldCupPhaseName } from "../international/competitions/worldcup/phases";
import { getFinals, getPlayoff, getQualifying } from "../international/matchInfo";
import type { InternationalState } from "../international/types";

/** Backfills v14's explicit metadata without replacing any shared fixture or bracket objects. */
export function migrateLegacyRounds(state: InternationalState): void {
  for (const edition of state.worldCup.editions) {
    for (const region of [...Object.values(edition.regions), edition.intercontinental]) {
      for (const phase of Object.values(region.phases)) {
        if (Object.hasOwn(phase, "format")) continue;
        Object.assign(phase, {
          format: phase.groups.length ? "groups" : phase.ties.length ? "ties" : phase.paths.length ? "paths" :
            phase.completed ? "bye" : "ties"
        });
      }
    }
  }

  for (const window of state.windows) {
    for (const round of window.rounds) {
      const [fixture] = round.matches;
      switch (round.kind) {
        case undefined:
          Object.assign(round, { kind: "friendly" });
          break;
        case "goldCupPlayoff": {
          const playoff = fixture && getPlayoff(fixture, "goldCup");
          round.playoffId ??= playoff?.playoffId ?? state.goldCup.playoffEditions.find(
            edition => edition.year === window.year && edition.windowId === window.windowId
          )?.id ?? "";
          round.leg ??= playoff?.leg ?? (round.matchday === 2 ? 2 : 1);
          break;
        }
        case "u20Qualifier": {
          if (Object.hasOwn(round, "stage")) break;
          const qualifying = fixture && getQualifying(fixture, "u20Qualifier");
          const playoff = fixture && getPlayoff(fixture, "u20Qualifier");
          if (!fixture) {
            // Older empty rounds had no region or edition and never dispatched.
            Object.assign(round, { stage: "empty", confederation: "" });
          } else {
            Object.assign(round, {
              stage: playoff ? "playoff" : qualifying?.stage,
              editionId: qualifying?.qualifierId ?? playoff?.playoffId,
              confederation: qualifying?.confederation ?? playoff?.confederation
            });
          }
          break;
        }
        case "goldCup":
        case "copaAmerica":
        case "confedCup":
        case "olympics":
        case "u20WorldCup":
        case "afcon":
        case "afcCup":
        case "ofcCup":
        case "euro": {
          const { kind } = round;
          const finals = fixture && getFinals(fixture, kind);
          if (!Object.hasOwn(round, "editionId")) {
            round.editionId = finals?.editionId ?? state[kind].editions.find(
              edition => edition.year === window.year && edition.windowId === window.windowId
            )?.id ?? "";
          }
          round.stage ??= finals?.stage ?? "group";
          break;
        }
        case "worldCupQualifier":
          if (!round.worldCupPhase && isWorldCupPhaseName(round.worldCupStage)) round.worldCupPhase = round.worldCupStage;
          break;
      }
    }
  }
}
