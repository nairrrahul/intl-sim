import { getInternationalDisplayName } from "../engine/international/calendar/windowCalendar";
import { getPhaseDetails } from "../engine/international/matchInfo";
import type { InternationalMatch } from "../engine/international/types";

const KNOCKOUT_ROUND_NAMES: [string, string][] = [
  ["R32", "Round of 32"], ["R16", "Round of 16"], ["QF", "Quarter-Finals"], ["SF", "Semi-Finals"], ["Third Place", "Third Place"]
];
const SHORT_KNOCKOUT_ROUND_NAMES: [string, string][] = [["QF", "QF"], ["SF", "SF"], ["Third Place", "Third Place"]];

/** Round name from a knockout match ID such as "QF2" or "F". */
function knockoutRoundName(matchId: string | undefined, short = false): string {
  if (matchId === "F") return "Final";
  const names = short ? SHORT_KNOCKOUT_ROUND_NAMES : KNOCKOUT_ROUND_NAMES;
  return names.find(([prefix]) => matchId?.startsWith(prefix))?.[1] ?? "Knockout";
}

function worldCupPhaseLabel(phase?: string): string {
  return getInternationalDisplayName(phase ?? "").replace(/^World Cup /, "") || "Qualifying";
}

/** Cups with a group stage and knockout, keyed by match kind prefix: display name and field prefix. */
const CUPS = {
  goldCup: { name: "Gold Cup", groupName: "GS", shortKnockout: true },
  copaAmerica: { name: "Copa América", groupName: "GS", shortKnockout: true },
  confedCup: { name: "Confederations Cup", groupName: "Group Stage", shortKnockout: false },
  olympics: { name: "Olympics", groupName: "Group Stage", shortKnockout: false },
  u20WorldCup: { name: "U20 World Cup", groupName: "Group Stage", shortKnockout: false },
  afcon: { name: "AFCON", groupName: "Group Stage", shortKnockout: false },
  afcCup: { name: "Asian Cup", groupName: "Group Stage", shortKnockout: false },
  ofcCup: { name: "OFC Cup", groupName: "Group Stage", shortKnockout: false },
  euro: { name: "EURO", groupName: "Group Stage", shortKnockout: false }
} as const;

type CupKey = keyof typeof CUPS;

/** Formats the stage metadata for a match report or upcoming fixture. */
export function getMatchStage(match: InternationalMatch, scheduled = false): string | undefined {
  const info = match.nationsLeagueInfo;
  if (info?.playoff === "knockout") return `UEFA Nations League · ${info.leagueGroup}`;
  if (info?.playoff) return `League ${info.playoff.split("").join("/")} playoff · Leg ${info.leagueRound}`;
  return scheduled ? scheduledStage(match) : playedStage(match);
}

function playedStage(match: InternationalMatch): string | undefined {
  const kind = match.kind;
  const dash = "—";
  const details = getPhaseDetails(match);

  for (const key of Object.keys(CUPS) as CupKey[]) {
    const cup = CUPS[key];
    if (kind === `${key}Group`) {
      if (cup.groupName === "GS") return `${cup.name} GS`;
      if (key === "afcon") return `AFCON ${details.stage === "group" ? "Group Stage" : "Group"} · Matchday ${details.round ?? dash}`;
      return `${cup.name} Group Stage · Matchday ${details.round ?? dash}`;
    }
    if (kind === `${key}Knockout`) {
      return `${cup.name} ${knockoutRoundName(details.knockoutMatchId, cup.shortKnockout)}`;
    }
  }

  switch (kind) {
    case "goldCupPlayoff": return `Gold Cup Playoff · Leg ${details.leg ?? dash}`;
    case "afconQualifier":
      return details.stage === "preliminary"
        ? `AFCON Preliminary · Leg ${details.leg ?? dash}`
        : `AFCON Qualifying · Matchday ${details.round ?? dash}`;
    case "afcCupQualifier":
      return details.stage === "preliminary"
        ? `Asian Cup Preliminary · Leg ${details.leg ?? dash}`
        : `Asian Cup Qualifying · Matchday ${details.round ?? dash}`;
    case "ofcCupQualifier": return `OFC Cup Qualifying · Matchday ${details.round ?? dash}`;
    case "euroQualifier":
      return details.stage === "playoff"
        ? `EURO Play-off · Path ${details.path ?? dash} · ${details.pathRound === 1 ? "Semi-final" : "Final"}`
        : `EURO Qualifying · Matchday ${details.round ?? dash}`;
    case "worldCupQualifier": {
      const phase = worldCupPhaseLabel(details.stage);
      const detail = details.path
        ? ` · Path ${details.path} · Round ${details.pathRound ?? dash}`
        : details.tieId
          ? ` · Leg ${details.leg ?? dash}`
          : ` · Matchday ${details.round ?? dash}`;
      return `World Cup ${phase}${detail}`;
    }
    case "worldCupGroup": return `World Cup Group Stage · Matchday ${details.round ?? dash}`;
    case "worldCupKnockout": return `World Cup ${knockoutRoundName(details.knockoutMatchId)}`;
    case "u20Qualifier": return u20QualifierStage(match);
    default: return undefined;
  }
}

function u20QualifierStage(match: InternationalMatch): string {
  const details = getPhaseDetails(match);
  const where = details.confederation === "ICPO" ? "Intercontinental Playoff" : details.confederation;
  const detail = details.stage === "group" ? `Matchday ${details.round}`
    : details.stage === "tie" ? `Leg ${details.leg}`
    : knockoutRoundName(details.knockoutMatchId);
  return `U20 World Cup Qualifiers · ${where} · ${detail}`;
}

/** Stage label of a fixture that has not been played yet (shows raw knockout IDs). */
function scheduledStage(match: InternationalMatch): string | undefined {
  const kind = match.kind;
  const dash = "—";
  const details = getPhaseDetails(match);

  if (kind === "u20Qualifier") return u20QualifierStage(match);
  if (kind === "nationsLeague") return `${match.nationsLeagueInfo?.leagueDivision ?? "Nations League"} · Matchday ${match.nationsLeagueInfo?.leagueRound ?? dash}`;
  if (kind === "goldCupPlayoff") return `Gold Cup Playoff · Leg ${details.leg ?? dash}`;
  if (kind === "worldCupQualifier") {
    return `World Cup ${worldCupPhaseLabel(details.stage)} · Matchday ${details.round ?? details.leg ?? dash}`;
  }
  if (kind === "euroQualifier") return `EURO Qualifying · Matchday ${details.round ?? details.pathRound ?? dash}`;
  if (kind === "worldCupGroup") return `World Cup Group Stage · Matchday ${details.round ?? dash}`;
  if (kind === "worldCupKnockout") return `World Cup ${details.knockoutMatchId ?? "Knockout"}`;

  for (const key of Object.keys(CUPS) as CupKey[]) {
    const cup = CUPS[key];
    if (kind === `${key}Group`) return `${cup.name} Group Stage · Matchday ${details.round ?? dash}`;
    if (kind === `${key}Knockout`) return `${cup.name} ${details.knockoutMatchId ?? "Knockout"}`;
  }
  const qualifierNames: Record<string, string> = {
    afconQualifier: "AFCON", afcCupQualifier: "Asian Cup", ofcCupQualifier: "OFC Cup"
  };
  const qualifier = qualifierNames[kind];
  return qualifier ? `${qualifier} Qualifying · Matchday ${details.round ?? details.leg ?? dash}` : undefined;
}
