import { formatWindowLabel, getWindowCalendarYear, LAST_WINDOW_ID } from "../calendar/windows";
import { COMPETITIONS } from "../tournamentRules";
import type { InternationalState } from "../types";
import { playedMatches, type HistoryMatch } from "./matches";

export interface RecordLine {
  nation: string;
  value: number;
  detail?: string;
  fixture?: HistoryMatch;
  streak?: { first: HistoryMatch; last: HistoryMatch; brokenBy?: HistoryMatch };
  playerId?: string;
}

export type Leaderboards = Record<string, RecordLine[]>;

export function matchRecords(state: InternationalState, nation?: string) {
  const streaks = ["Unbeaten", "Winning", "Losing", "Clean sheets"];
  const runs = new Map<string, { start: HistoryMatch; count: number; best: RecordLine }[]>();
  const shootouts = new Map<string, { wins: number; losses: number }>();
  const victories: RecordLine[] = [], scoring: RecordLine[] = [];
  for (const row of playedMatches(state, "senior", nation)) {
    const { match, penalties, winner } = row;
    const { home, away, goalInfo: { homeGoals, awayGoals } } = match;
    if (homeGoals + awayGoals) scoring.push({ nation: nation || home, value: homeGoals + awayGoals, fixture: row });
    if (winner && homeGoals !== awayGoals && (!nation || nation === winner)) {
      victories.push({ nation: winner, value: Math.abs(homeGoals - awayGoals), fixture: row });
    }

    for (const code of [home, away]) {
      if (nation && code !== nation) continue;
      if (penalties) {
        const total = shootouts.get(code) ?? { wins: 0, losses: 0 };
        const homeWon = penalties.homeGoals > penalties.awayGoals;
        if ((home === code) === homeWon) total.wins++;
        else total.losses++;
        shootouts.set(code, total);
      }
      let team = runs.get(code);
      if (!team) {
        team = streaks.map(() => ({ start: row, count: 0, best: { nation: code, value: 0 } }));
        runs.set(code, team);
      }
      const won = winner === code;
      const conditions = [!winner || won, won, !!winner && !won, (code === home ? awayGoals : homeGoals) === 0];
      team.forEach((run, i) => {
        if (!conditions[i]) {
          const streak = run.best.streak;
          if (run.count && streak?.first === run.start) streak.brokenBy = row;
          run.count = 0;
          return;
        }
        if (!run.count) run.start = row;
        if (++run.count > run.best.value) {
          run.best = { nation: code, value: run.count, streak: { first: run.start, last: row } };
        }
      });
    }
  }
  const series: Leaderboards = {};
  streaks.forEach((name, i) => { series[name] = [...runs.values()].map(team => team[i].best); });
  return {
    Streaks: series,
    Scorelines: { "Biggest victory (margin)": victories, "Highest-scoring match": scoring },
    Shootouts: {
      "Most wins": [...shootouts].map(([nation, record]) => ({ nation, value: record.wins })),
      "Most losses": [...shootouts].map(([nation, record]) => ({ nation, value: record.losses }))
    }
  };
}

export function rankingRecords(state: InternationalState, nation?: string): Leaderboards {
  const best = new Map<string, RecordLine>(), worst = new Map<string, RecordLine>();
  for (const snapshot of state.rankingHistory) {
    snapshot.ranks.forEach(([code, points], i) => {
      if (nation && code !== nation) return;
      const value = i + 1;
      const high = value < (best.get(code)?.value ?? Infinity);
      const low = value > (worst.get(code)?.value ?? 0);
      if (!high && !low) return;
      const detail = `${formatWindowLabel(snapshot.year, snapshot.windowId)} · ${points.toFixed(2)} points`;
      if (high) best.set(code, { nation: code, value, detail });
      if (low) worst.set(code, { nation: code, value, detail });
    });
  }
  return { "Highest rank": [...best.values()], "Lowest rank": [...worst.values()] };
}

interface Edition { year: number; teams: string[]; winner: string | null }

export function tournamentRecords(state: InternationalState, nation?: string): Leaderboards {
  const appearances: RecordLine[] = [], titles: RecordLine[] = [], droughts: RecordLine[] = [];
  const wins = new Map<string, number[]>();
  function competition(name: string, editions: Edition[], countAppearances: boolean) {
    editions.sort((a,b) => a.year - b.year);
    const streak = new Map<string, { index: number; start: number }>();
    let titleStart = 0;
    editions.forEach(({ teams, year, winner }, i) => {
      if (countAppearances) for (const code of teams) {
        if (nation && code !== nation) continue;
        const last = streak.get(code);
        const start = last?.index === i - 1 ? last.start : i;
        streak.set(code, { index: i, start });
        if (!editions[i + 1]?.teams.includes(code)) {
          const period = start === i ? year : `${editions[start].year}–${year}`;
          appearances.push({ nation: code, value: i - start + 1, detail: `${name} · ${period}` });
        }
      }
      if (!winner || (nation && winner !== nation)) return;
      const years = wins.get(winner) ?? [];
      years.push(year);
      wins.set(winner, years);
      if (editions[i - 1]?.winner !== winner) titleStart = i;
      if (editions[i + 1]?.winner !== winner) {
        const period = titleStart === i ? year : `${editions[titleStart].year}–${year}`;
        titles.push({ nation: winner, value: i - titleStart + 1, detail: `${name} · ${period}` });
      }
    });
  }
  for (const rules of Object.values(COMPETITIONS)) {
    if (rules.team !== "senior") continue;
    competition(rules.name, rules.editions(state).filter(e => e.completed).map(e => ({
      year: getWindowCalendarYear(e.year, "windowId" in e ? e.windowId : LAST_WINDOW_ID),
      teams: e.teams, winner: e.winner
    })), true);
  }
  competition("UEFA Nations League", state.nationsLeague.editions.filter(e => e.status === "complete" && e.confederation === "UEFA")
    .map(e => ({ year: e.year + 1, teams: [], winner: e.playoffs?.finalRanking?.[0] ?? null })), false);
  const now = state.windows.at(-1);
  const current = now && getWindowCalendarYear(now.year, now.windowId);
  for (const [code, years] of wins) {
    years.sort((a,b) => a - b);
    years.forEach((year, i) => {
      const end = years[i+1] ?? current;
      if (end && end > year) droughts.push({ nation: code, value: end - year, detail: `${year}–${end}${i === years.length - 1 ? " · ongoing" : ""}` });
    });
  }
  return {
    "Consecutive qualifications": appearances,
    "Consecutive titles": titles,
    "Most trophies": [...wins].map(([nation, years]) => ({ nation, value: years.length })),
    "Longest trophy drought (years)": droughts
  };
}
