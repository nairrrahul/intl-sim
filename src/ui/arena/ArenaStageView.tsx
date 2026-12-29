import { pathMatchId } from "../../engine/arena/draw";
import { arenaTables } from "../../engine/arena/standings";
import { afconQualifyingHighlights } from "../afconQualifyingHighlights";
import type { ArenaMatch, ArenaStage } from "../../engine/arena/types";
import type { CupMatchSnap, CupRoundSnap, CupSnap, TeamRef } from "../bracketTypes";
import { CupBracketTree, EuroTieCard, SeededPlayoffPath } from "../components/brackets";
import { Panel } from "../components/common";
import { InternationalGroupMatchdays } from "../components/InternationalGroupMatchdays";
import { InternationalGroupTable } from "../components/tables";
import { scoreSnapshot, twoLeggedTieSnapshot } from "../competitionSnapshots";

export function ArenaStageView({ stage }: { stage: ArenaStage }) {
  const teamIds = new Map(stage.teams.map((code, index) => [code, index + 1]));
  const teamRef = (code: string): TeamRef => ({ id: teamIds.get(code)!, name: code, countrycode: code });
  const bracketMatch = (match: ArenaMatch): CupMatchSnap => ({
    id: match.thirdPlace ? "Third Place" : match.id,
    home: teamRef(match.home), away: teamRef(match.away), score: scoreSnapshot(match),
    winner: match.winner ? teamRef(match.winner) : null, bye: false, fixture: match
  });
  const cupSnapshot = (rounds: CupRoundSnap[], winner?: string): CupSnap => ({
    rounds, complete: stage.status === "completed", winner: winner ? teamRef(winner) : null, runnerUp: null
  });

  if (stage.groups.length) {
    const { matchKind, qualifies } = stage.definition.rules;
    const hosts = matchKind === "afconQualifier" && qualifies?.perGroup === 2 ? qualifies.autoQualified : undefined;
    return <div className="grid gap-4 xl:grid-cols-2">
      {arenaTables(stage).map(({ name, rows }) => (
        <Panel key={name} title={`Group ${name}`}>
          <InternationalGroupTable rows={rows} highlights={hosts && afconQualifyingHighlights(rows, hosts)} />
          <InternationalGroupMatchdays rounds={stage.days.map(day => day.matches.filter(match => match.group === name))} />
        </Panel>
      ))}
    </div>;
  }
  if (stage.definition.kind === "series") {
    const secondLegs = new Map(stage.days[1].matches.map(match => [match.tie, match]));
    const ties = stage.days[0].matches.map(first => {
      const second = secondLegs.get(first.tie)!;
      return twoLeggedTieSnapshot(first.tie!, first, second, teamRef(first.home), teamRef(first.away), second.winner);
    });
    const round = { key: stage.definition.id, label: stage.definition.label, matchdays: [1, 2], ties };
    return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {ties.map((tie, index) => (
        <Panel key={tie.id} title={`Tie ${index + 1}`}>
          <div className="flex justify-center p-3"><EuroTieCard tie={tie} round={round} /></div>
        </Panel>
      ))}
    </div>;
  }
  if (stage.paths) {
    const matches = new Map(stage.days.flatMap(day => day.matches).map(match => [match.id, match]));
    return <div className="space-y-4">
      {stage.paths.map(path => {
        const rounds = path.rounds.map((round, index) => ({
          round: index + 1, matchday: index + 1, label: `Round ${index + 1}`,
          matches: round.map(slot => {
            const id = pathMatchId(stage, path.name, slot.id);
            const fixture = matches.get(id);
            if (fixture) return bracketMatch(fixture);
            const [home, away] = index === 0 ? [slot.home, slot.away] :
              slot.sources.map(source => stage.pathWinners.get(pathMatchId(stage, path.name, source)));
            const winner = stage.pathWinners.get(id);
            return { id, home: home ? teamRef(home) : null, away: away ? teamRef(away) : null,
              score: null, winner: winner ? teamRef(winner) : null, bye: index === 0 && (!home || !away) };
          })
        }));
        const final = path.rounds.at(-1)?.[0];
        const winner = final && stage.pathWinners.get(pathMatchId(stage, path.name, final.id));
        return <SeededPlayoffPath key={path.name} title={`Path ${path.name}`} teams={path.teams}
          bottomSeeds={stage.pathBottomSeeds}
          bottomSeedLabel={stage.definition.rules.take === "uefaPlayoffTeams" ? "League B" : undefined}
          cup={cupSnapshot(rounds, winner)} />;
      })}
    </div>;
  }
  return <CupBracketTree cup={cupSnapshot(stage.days.map((day, index) => ({
    round: index + 1, matchday: index + 1, label: day.label, matches: day.matches.map(bracketMatch)
  })), stage.winners[0])} showFlag />;
}
