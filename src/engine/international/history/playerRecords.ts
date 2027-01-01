import { seasonDisplay } from "../../config";
import { getSeniorNationCode } from "../../players/nationality";
import { isGoldenBoot } from "../../players/trophies";
import type { Player } from "../../players/types";
import type { World } from "../../world/world";
import { getFinals } from "../matchInfo";
import { COMPETITIONS } from "../tournamentRules";
import { playedMatches, type HistoryMatch } from "./matches";
import type { Leaderboards, RecordLine } from "./nationRecords";

export type PlayerSection = "Careers" | "Tournaments" | "Ages";

interface Career {
  player: Player;
  nation: string;
  caps: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  peak: number;
  peakYear: number;
  trophies: number;
  awards: number;
  tournamentGames: number;
  hatTricks: number;
  worldCupGoals: number;
  debut?: HistoryMatch;
  firstGoal?: HistoryMatch;
  lastGoal?: HistoryMatch;
}

function titleWinners(world: World) {
  const winners = new Map<string, string>();
  for (const rules of Object.values(COMPETITIONS)) {
    if (rules.team !== "senior") continue;
    for (const edition of rules.editions(world.international)) {
      if (edition.completed && edition.winner) winners.set(`${edition.year}:${rules.name}`, edition.winner);
    }
  }
  for (const league of world.international.nationsLeague.editions) {
    const winner = league.playoffs?.finalRanking?.[0];
    if (winner) winners.set(`${league.year}:UEFA Nations League`, winner);
  }
  return winners;
}

/** Career totals come from progression. Split a multiple-association career using the actual match sides. */
export function seniorCareers(world: World, nation?: string, view: PlayerSection | "XI" = "XI") {
  const careers = new Map<string, Career>();
  const winners = titleWinners(world);
  const singleEdition = new Map<string, RecordLine>();
  const split = new Set<string>();
  const annual = world.yearlyAwards;
  for (const player of world.players) {
    const caps = nation ? player.seniorCapsByNation[nation] : player.caps;
    if (!caps) continue;
    const separate = caps !== player.caps;
    if (separate) split.add(player.id);
    const code = nation || Object.keys(player.seniorCapsByNation).find(c => player.seniorCapsByNation[c] === caps) || getSeniorNationCode(player);
    const career: Career = { player, nation: code, caps, goals: 0, assists: 0, cleanSheets: 0, peak: player.overall,
      peakYear: player.progression.at(-1)?.year ?? world.year, trophies: 0, awards: 0, tournamentGames: 0,
      hatTricks: 0, worldCupGoals: 0 };
    for (const row of player.progression) {
      if (row.overall > career.peak || (row.overall === career.peak && row.year < career.peakYear)) {
        career.peak = row.overall;
        career.peakYear = row.year;
      }
      if (!separate) {
        career.goals += row.goals;
        career.assists += row.assists;
        career.cleanSheets += row.cleanSheets;
      }
      for (const trophy of row.trophies) {
        if (isGoldenBoot(trophy)) {
          if (!trophy.startsWith("U20") && !trophy.startsWith("Olympics")) career.awards++;
        } else if (trophy !== "U20 World Cup" && trophy !== "Olympics" &&
          (!nation || (winners.get(`${row.year}:${trophy}`) ?? code) === nation)) career.trophies++;
      }
    }
    careers.set(player.id, career);
  }
  function credit(id: string) {
    const career = careers.get(id);
    if (career) career.awards++;
  }
  for (const record of annual.ballonDor) credit(record.firstPlayerId);
  for (const record of [...annual.goldenGlove, ...annual.goldenBoot, ...annual.youngTalent]) credit(record.playerId);

  const checkLineups = view === "Ages" || view === "XI" || split.size > 0;
  const sides = checkLineups ? ["home", "away"] as const : [];
  for (const row of playedMatches(world.international, "senior", nation)) {
    const { match } = row;
    const info = match.goalInfo;
    const finals = getFinals(match);
    const competition = match.competitionInformation;
    const tournament = finals || match.nationsLeagueInfo?.playoff === "knockout";
    // Progression covers career totals. Only age records need every lineup.
    if (view === "Careers" && !split.size && info.homeGoals < 3 && info.awayGoals < 3) continue;
    if (view === "Tournaments" && !finals) continue;
    if (view === "XI" && !tournament && !split.size) continue;
    for (const side of sides) {
      if (nation && match[side] !== nation) continue;
      const tracked = info.appearances[side];
      const starters = info.startingXI?.[side] ?? [];
      const appeared = (id: string) => {
        const career = careers.get(id);
        if (!career) return;
        career.debut ??= row;
        if (tournament) career.tournamentGames++;
      };
      if (tracked.length) tracked.forEach(appeared);
      else {
        starters.forEach(appeared);
        for (const sub of info.substitutions) if (sub.side === side) appeared(sub.onId);
      }
      if (split.size && (side === "home" ? info.awayGoals : info.homeGoals) === 0) {
        const keeper = info.cleanSheets[side] ?? starters.find(id => split.has(id) && careers.get(id)?.player.position === "GK");
        if (keeper && split.has(keeper) && !info.cards?.some(c => c.playerId === keeper && c.type !== "yellow")) {
          careers.get(keeper)!.cleanSheets++;
        }
      }
    }
    if (view === "XI" && !split.size) continue;
    const counts = new Map<string, number>();
    for (const goal of info.goals) {
      const code = match[goal.side];
      if (nation && code !== nation) continue;
      if (goal.assistId && split.has(goal.assistId)) careers.get(goal.assistId)!.assists++;
      const id = goal.scorerId;
      const career = careers.get(id);
      if (!career) continue;
      if (split.has(id)) career.goals++;
      if (view === "Ages") {
        career.firstGoal ??= row;
        career.lastGoal = row;
      } else if (view === "Careers") {
        const count = (counts.get(id) ?? 0) + 1;
        counts.set(id, count);
        if (count === 3) career.hatTricks++;
      } else if (view === "Tournaments" && competition && competition.competitionName !== "u20Qualifier" && finals) {
        if (competition.competitionName === "worldCup") career.worldCupGoals++;
        const name = COMPETITIONS[competition.competitionName].name;
        const key = `${name}:${finals.editionId ?? row.season}:${id}`;
        const record = singleEdition.get(key) ?? { nation: code, playerId: id, value: 0, detail: `${name} · ${row.year}` };
        record.value++;
        singleEdition.set(key, record);
      }
    }
  }
  return { careers: [...careers.values()], singleEdition: [...singleEdition.values()] };
}

export function playerRecords(world: World, section: PlayerSection, nation?: string): Leaderboards {
  const { careers, singleEdition } = seniorCareers(world, nation, section);
  const totals = (key: "caps" | "goals" | "assists" | "cleanSheets" | "trophies" | "peak" | "worldCupGoals" | "hatTricks") =>
    careers.filter(c => c[key] > 0).map(c => ({
      nation: c.nation, playerId: c.player.id, value: c[key],
      detail: key === "peak" ? seasonDisplay(c.peakYear) : undefined
    }));
  const ages = (key: "debut" | "firstGoal" | "lastGoal") => {
    const rows: RecordLine[] = [];
    for (const career of careers) {
      const { player } = career;
      const fixture = career[key];
      const season = player.progression.find(s => s.year === fixture?.season);
      // Early saves may predate lineups. Prefer the season ledger to a later recorded appearance.
      const firstCap = key === "debut" && career.caps === player.caps ? player.progression.find(s => s.caps) : undefined;
      const entry = firstCap ?? season;
      if (entry) rows.push({ nation: career.nation, playerId: player.id, value: entry.age,
        fixture: entry === season ? fixture : undefined, detail: entry === season ? undefined : seasonDisplay(entry.year) });
    }
    return rows;
  };
  if (section === "Ages") {
    const debuts = ages("debut");
    return { "Youngest debutant": debuts, "Oldest debutant": debuts, "Youngest goalscorer": ages("firstGoal"), "Oldest goalscorer": ages("lastGoal") };
  }
  if (section === "Tournaments") {
    return { "Most trophies": totals("trophies"), "Most World Cup goals": totals("worldCupGoals"), "Most goals in one tournament": singleEdition };
  }
  return { "Most caps": totals("caps"), "Most goals": totals("goals"), "Most assists": totals("assists"),
    "Most clean sheets": totals("cleanSheets"), "Most hat-tricks": totals("hatTricks"), "Highest overall": totals("peak") };
}
