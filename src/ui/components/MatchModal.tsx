import { Link } from "react-router-dom";
import { useGameStore } from "../../store/gameStore";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { formatWindowLabel } from "../../engine/international/calendar/windows";
import { getMatchStage } from "../matchStageLabels";
import { getPlayersById } from "../../engine/players/lookup";
import { getPlayerName } from "../../engine/players/display";
import { getCompetitionNameForKind } from "../competitions";
import { JERSEY_PRESETS } from "../../engine/nations/jerseys";
import type { PenaltyTaker } from "../../engine/match/types";
import type { MatchModalOptions } from "../../engine/world/world";
import type { JerseyConfig } from "../../engine/nations/jerseys";
import { DisciplineCard } from "./DisciplineCard";
import type { CardEvent, GoalEvent, InternationalMatch, MatchSide, SubstitutionEvent } from "../../engine/international/types";
import { Modal, NationLink, PosBadge } from "./common";
import { replayEvents, type ReplayRequest } from "../goalAnimations/replayEvents";

const GoalReplay = lazy(() => import("../goalAnimations/GoalReplay"));

function KitBar({ kit }: { kit?: Readonly<JerseyConfig> }) {
  if (!kit) return null;
  const { style, primary, secondary } = kit;
  const solid = style === "plain" || primary === secondary;
  const preset = JERSEY_PRESETS[style as keyof typeof JERSEY_PRESETS] ?? style;
  const label = `${preset} kit · ${primary}${solid ? "" : " / " + secondary}`;
  return <span role="img" aria-label={label} title={label}
    className="inline-block h-7 w-2.5 shrink-0 ring-1 ring-white/20"
    style={{ background: solid ? primary : `linear-gradient(to bottom, ${primary} 50%, ${secondary} 50%)` }} />;
}

type TimelineEvent =
  | { type: "card"; minute: number; side: MatchSide; card: CardEvent }
  | { type: "substitution"; minute: number; side: MatchSide; substitution: SubstitutionEvent }
  | { type: "goal"; minute: number; side: MatchSide; goal: GoalEvent };

type MatchTimeline = {
  firstHalf: TimelineEvent[];
  secondHalf: TimelineEvent[];
  firstExtraTime: TimelineEvent[];
  secondExtraTime: TimelineEvent[];
  hasExtraTime: boolean;
  totalEvents: number;
};

const countScored = (kicks: string[] | undefined): number => (kicks ?? []).filter(kick => kick === "O").length;
const KICKS_PER_ROW = 8;

function PenaltyKicks({ kicks, side, takers }: { kicks: string[]; side: MatchSide; takers?: PenaltyTaker[] }) {
  const rows = Array.from({ length: Math.ceil(kicks.length / KICKS_PER_ROW) }, (_, row) =>
    kicks.slice(row * KICKS_PER_ROW, (row + 1) * KICKS_PER_ROW)
  );

  return (
    <div>
      {rows.map((row, rowIndex) => (
        <div key={rowIndex} className={`flex flex-wrap gap-x-1 ${side === "home" ? "justify-end" : "justify-start"}`}>
          {row.map((kick, index) => {
            const taker = takers?.[rowIndex * KICKS_PER_ROW + index]?.name || "?";
            return (
              <span key={index} data-tooltip={taker} aria-label={`${taker} · ${kick === "X" ? "Missed" : "Scored"}`}
                className={`cursor-help text-lg font-bold ${kick === "X" ? "text-red-500" : "text-green-500"}`}>
                {kick === "X" ? "✕" : "○"}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Filter only at display time. Stable sorting keeps bookings before penalty goals. */
function buildTimeline(match: InternationalMatch, options: MatchModalOptions): MatchTimeline {
  const goals = match.goalInfo?.goals ?? [];
  const cards = (match.goalInfo?.cards ?? []).filter(card => options.viewYellowCards || card.type !== "yellow");
  const substitutions = (match.goalInfo?.substitutions ?? []).filter(sub =>
    options.viewAllSubstitutions || sub.keeperReplacement ||
    goals.some(goal => goal.side === sub.side && (goal.scorerId === sub.onId || goal.assistId === sub.onId)) ||
    cards.some(card => card.side === sub.side && card.playerId === sub.onId)
  );
  const events: TimelineEvent[] = [
    ...substitutions.map(substitution => ({ type: "substitution" as const, minute: substitution.minute, side: substitution.side, substitution })),
    ...cards.map(card => ({ type: "card" as const, minute: card.minute, side: card.side, card })),
    ...goals.map(goal => ({ type: "goal" as const, minute: goal.minute, side: goal.side, goal }))
  ].sort((a, b) => a.minute - b.minute);
  const firstHalf = events.filter(e => e.minute >= 1 && e.minute <= 45);
  const secondHalf = events.filter(e => e.minute >= 46 && e.minute <= 90);
  const firstExtraTime = events.filter(e => e.minute >= 91 && e.minute <= 105);
  const secondExtraTime = events.filter(e => e.minute >= 106);

  return {
    firstHalf,
    secondHalf,
    firstExtraTime,
    secondExtraTime,
    hasExtraTime: match.goalInfo?.duration === 120 || !!match.homePenalties?.length ||
      firstExtraTime.length > 0 || secondExtraTime.length > 0,
    totalEvents: events.length
  };
}

function renderMinute(event: TimelineEvent): string {
  return event.type === "goal"
    ? event.goal.displayMinute ?? String(event.minute)
    : String(event.minute);
}

/** One match's report: team names either side, events running down the page by minute. */
function MatchReport(props: { match: InternationalMatch; options: MatchModalOptions; heading?: string; onReplay: (request: ReplayRequest) => void; renderPlayer: (id: string) => ReactNode }) {
  const { match, options } = props;
  const playerLink = props.renderPlayer;
  const events = replayEvents(match);
  const play = (start: ReplayRequest["start"]) => props.onReplay({ match, events, start });

  const {firstHalf, secondHalf, firstExtraTime, secondExtraTime, hasExtraTime, totalEvents} = buildTimeline(match, options);
  // Matches from saves that predate goal recording have a score but no goal events.
  const hasDetails = match.goalInfo !== null && (match.goalInfo.goals.length > 0 || match.goalInfo.homeGoals + match.goalInfo.awayGoals === 0);
  const homePens = countScored(match.homePenalties);
  const awayPens = countScored(match.awayPenalties);
  const shootout = match.homePenalties && match.awayPenalties;
  const stage = getMatchStage(match);
  const totals = (side: MatchSide) => {
    const cards = match.goalInfo?.cards?.filter(card => card.side === side) ?? [];
    return <span className="text-xs tabular-nums">
      <DisciplineCard type="yellow" />{cards.filter(c => c.type !== "red").length}
      <DisciplineCard type="red" />{cards.filter(c => c.type !== "yellow").length}
    </span>;
  };

  const renderEvent = (event: TimelineEvent) => {
    const align = event.side === "home" ? "text-right" : "text-left";
    if (event.type === "card") {
      const { card } = event;
      return <div className={align}>
        <DisciplineCard type={card.type} />{playerLink(card.playerId)}
        {card.penalty && <div className="text-xs text-navy-300">Conceded penalty</div>}
        {card.ban && <div className="text-xs text-red-400">{card.ban}-match suspension</div>}
      </div>;
    }
    if (event.type === "goal") {
      return (
        <div className={align}>
          <div className="font-semibold">
            {events.includes(event.goal) ? <button type="button" aria-label={`Watch goal replay at ${renderMinute(event)} minutes`}
              title="Watch goal replay" onClick={() => play(event.goal)}
              className="inline-block rounded-full transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-accent-yellow">⚽</button> : "⚽"}{" "}
            {playerLink(event.goal.scorerId)}
            {event.goal.penalty && <span className="ml-1 text-xs font-normal text-navy-300">(P)</span>}
          </div>
          {event.goal.assistId && (
            <div className="text-xs text-navy-300">Assist: {playerLink(event.goal.assistId)}</div>
          )}
        </div>
      );
    }
    return (
      <div className={`${align} text-xs text-navy-300`}>
        <span className="text-green-400">▲</span> {playerLink(event.substitution.onId)}
        <span className="mx-1">for</span>
        <span className="text-red-400">▼</span> {playerLink(event.substitution.offId)}
      </div>
    );
  };

  return (
    <section>
      {props.heading && <h3 className="text-center text-sm font-bold uppercase tracking-wider text-accent-yellow mb-1">{props.heading}</h3>}
      <div className="text-center text-xs text-navy-300 mb-4">
        {[stage, match.windowInfo ? formatWindowLabel(match.windowInfo.windowYear, match.windowInfo.windowId) : null]
          .filter(Boolean).join(" · ")}
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-4 gap-y-2 mb-5">
        <div className="flex items-center justify-end gap-2 text-right text-lg font-semibold">
          <KitBar kit={match.goalInfo?.kits?.home} />
          <NationLink code={match.home} />
        </div>
        <div className="text-center">
          <div className="text-3xl font-bold tabular-nums">{match.goalInfo?.homeGoals} – {match.goalInfo?.awayGoals}</div>
          {shootout && <div className="text-xs text-navy-300">{homePens} – {awayPens} on penalties</div>}
        </div>
        <div className="flex items-center gap-2 text-left text-lg font-semibold">
          <NationLink code={match.away} />
          <KitBar kit={match.goalInfo?.kits?.away} />
        </div>
        {!!match.goalInfo?.cards?.length && <>
          <div className="text-right">{totals("home")}</div>
          <div className="text-center text-xs text-navy-300">Cards</div>
          <div>{totals("away")}</div>
        </>}
        {((match.goalInfo?.homeGoals != match.goalInfo?.awayGoals) && hasExtraTime) && 
          <div className="col-start-2 text-center text-[12px] uppercase tracking-widest text-navy-200 font-bold">A.E.T.</div>
        }
      </div>

      {events.length > 0 && (
        <div className="mb-3 text-center">
          <button type="button" className="btn-yellow btn-sm" onClick={() => play("all")}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              <path d="M3 1l12 7L3 15z" />
            </svg>
            Play all goals
          </button>
        </div>
      )}
      {match.goalInfo?.startingXI && <details className="mb-3 text-sm">
        <summary className="cursor-pointer text-center text-navy-200">Starting lineups</summary>
        <div className="grid grid-cols-2 gap-5 py-2">
          {(["home", "away"] as const).map(side => <div key={side} className={side === "home" ? "text-right" : ""}>
            {match.goalInfo!.startingXI![side].map((id, index) => {
              const position = match.goalInfo?.startingPositions?.[side][index];
              return <div key={id} className={`flex items-center gap-2 py-0.5 ${side === "home" ? "flex-row-reverse" : ""}`}>
                {position && <PosBadge position={position} />}
                <span className="min-w-0">{playerLink(id)}</span>
              </div>;
            })}
          </div>)}
        </div>
      </details>}
      {!hasDetails ? (
        <p className="text-center text-sm text-navy-300 py-6">Match details are not available for this match.</p>
      ) : (
        <div className="border-t border-navy-700 pt-3">
          {totalEvents === 0 && <p className="text-center text-sm text-navy-300 py-4">No goals.</p>}
          {firstHalf.map((event, index) => (
            <div key={index} className="grid grid-cols-[1fr_3.5rem_1fr] items-start gap-3 py-1.5">
              <div>{event.side === "home" && renderEvent(event)}</div>
              <div className="text-center">
                <span className="inline-block rounded bg-navy-700 px-2 py-0.5 text-xs font-bold tabular-nums">{renderMinute(event)}'</span>
              </div>
              <div>{event.side === "away" && renderEvent(event)}</div>
            </div>
          ))}
          {totalEvents !== 0 && 
          <div className="grid grid-cols-[1fr_4.5rem_1fr] gap-3 pt-2">
            <div />
            <div className="text-center text-[10px] uppercase tracking-widest text-navy-400">Half time</div>
            <div />
          </div>
          }
          {secondHalf.map((event, index) => (
            <div key={index} className="grid grid-cols-[1fr_3.5rem_1fr] items-start gap-3 py-1.5">
              <div>{event.side === "home" && renderEvent(event)}</div>
              <div className="text-center">
                <span className="inline-block rounded bg-navy-700 px-2 py-0.5 text-xs font-bold tabular-nums">{renderMinute(event)}'</span>
              </div>
              <div>{event.side === "away" && renderEvent(event)}</div>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_9.5rem_1fr] gap-3 pt-2">
            <div />
            <div className="text-center text-[12px] uppercase tracking-widest text-navy-400">{hasExtraTime ? "End Regulation Time" : "Full time"}</div>
            <div />
          </div>

          {hasExtraTime && 
          <>
            {firstExtraTime.map((event, index) => (
              <div key={index} className="grid grid-cols-[1fr_3.5rem_1fr] items-start gap-3 py-1.5">
                <div>{event.side === "home" && renderEvent(event)}</div>
                <div className="text-center">
                  <span className="inline-block rounded bg-navy-700 px-2 py-0.5 text-xs font-bold tabular-nums">{renderMinute(event)}'</span>
                </div>
                <div>{event.side === "away" && renderEvent(event)}</div>
              </div>
            ))}
            <div className="grid grid-cols-[1fr_8.5rem_1fr] gap-3 pt-2">
              <div />
              <div className="text-center text-[10px] uppercase tracking-widest text-navy-400">E.T. Half Time</div>
              <div />
            </div>
            {secondExtraTime.map((event, index) => (
              <div key={index} className="grid grid-cols-[1fr_3.5rem_1fr] items-start gap-3 py-1.5">
                <div>{event.side === "home" && renderEvent(event)}</div>
                <div className="text-center">
                  <span className="inline-block rounded bg-navy-700 px-2 py-0.5 text-xs font-bold tabular-nums">{renderMinute(event)}'</span>
                </div>
                <div>{event.side === "away" && renderEvent(event)}</div>
              </div>
            ))}
            <div className="grid grid-cols-[1fr_7.5rem_1fr] gap-3 pt-2">
              <div />
              <div className="text-center text-[12px] uppercase tracking-widest text-navy-400">Full Time</div>
              <div />
            </div>
          </>
          }
        </div>
      )}
      {match.homePenalties && match.awayPenalties && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3 py-2 sm:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)]">
          <PenaltyKicks kicks={match.homePenalties} side="home" takers={match.penaltyTakers?.home} />
          <div className="flex flex-col items-center gap-1">
            <div className="text-xs font-bold uppercase leading-7 tracking-widest text-navy-400">Penalties</div>
            {events.includes(null) && (
              <button type="button" className="btn-ghost btn-sm" title="Watch penalty shootout"
                aria-label="Watch penalty shootout" onClick={() => play(null)}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                  <path d="M3 1l12 7L3 15z" />
                </svg>
                Play
              </button>
            )}
          </div>
          <PenaltyKicks kicks={match.awayPenalties} side="away" takers={match.penaltyTakers?.away} />
        </div>
      )}
    </section>
  );
}

const LEG_HEADINGS = ["First leg", "Second leg"];

/** The report for a match, or for each leg of a two-legged tie. */
export function MatchModal(props: { matches: InternationalMatch[]; options: MatchModalOptions; renderPlayer?: (id: string) => ReactNode; onClose: () => void }) {
  const [replay, setReplay] = useState<ReplayRequest | null>(null);
  const [first] = props.matches;
  const multiple = props.matches.length > 1;
  const players = useGameStore(state => props.renderPlayer ? undefined : state.game?.world.players);
  const playersById = players && getPlayersById(players);
  const playerName = (id: string, compact = false) => {
    const player = playersById?.get(id);
    if (player) {
      const name = getPlayerName(player);
      if (!compact || name.length <= 11 || player.commonName) return name;
      const surname = player.lastName.trim();
      return surname ? surname.charAt(0).toUpperCase() + surname.slice(1) : name;
    }
    const name = props.renderPlayer?.(id);
    return typeof name === "string" ? name : "?";
  };
  const renderPlayer = props.renderPlayer ?? (id => {
    const player = playersById?.get(id);
    return player
      ? <Link to={`/player/${id}`} className="link" onClick={props.onClose}>{getPlayerName(player)}</Link>
      : <span className="text-navy-300">Unknown player</span>;
  });
  return (
    <Modal title={getCompetitionNameForKind(first.kind)} onClose={props.onClose} wide>
      <div className="space-y-8">
        {props.matches.map((match, index) => (
          <MatchReport key={index} options={props.options} match={match} onReplay={setReplay}
            heading={multiple ? LEG_HEADINGS[index] ?? `Leg ${index + 1}` : undefined} renderPlayer={renderPlayer} />
        ))}
      </div>
      {replay && <Suspense fallback={<div role="status" className="text-center text-sm">Loading replay…</div>}>
        <GoalReplay {...replay} playerName={playerName} onClose={() => setReplay(null)} />
      </Suspense>}
    </Modal>
  );
}
