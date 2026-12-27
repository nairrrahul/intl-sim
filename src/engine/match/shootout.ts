/** In the initial five rounds, a team that can still draw gets its next kick. */
export function shootoutDecided(homeGoals: number, awayGoals: number, homeTaken: number, awayTaken: number) {
  return homeGoals > awayGoals + (5 - awayTaken) || awayGoals > homeGoals + (5 - homeTaken);
}

function tally(home: string[], away: string[]) {
  const score = (kicks: string[]) => kicks.filter(kick => kick === "O").length;
  return { home, away, homeGoals: score(home), awayGoals: score(away) };
}

/** Older saves could record one extra kick by the first team after the
 * second team clinched round three or four. Keep the saved arrays intact. */
export function recordedShootout(home: string[], away: string[]) {
  const rounds = Math.min(home.length, away.length);
  if (rounds < 5 && Math.abs(home.length - away.length) === 1) {
    const paired = tally(home.slice(0, rounds), away.slice(0, rounds));
    if (shootoutDecided(paired.homeGoals, paired.awayGoals, rounds, rounds)) return paired;
  }
  return tally(home, away);
}
