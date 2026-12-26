import { useState } from "react";
import type { NationsLeagueEdition } from "../../../engine/international/competitions/nationsLeague";
import { seasonDisplay } from "../../../engine/config";
import { internationalTieSnapshot, knockoutSnapshot } from "../../competitionSnapshots";
import { CupBracketTree, EuroTieCard } from "../../components/brackets";
import { Empty, NationLink, Panel, Tabs } from "../../components/common";

type Stage = "knockout" | "AB" | "BC";

function rules(stage: Stage, swiss: boolean) {
  if (stage === "knockout") return swiss
    ? "League A group winners, runners-up and the two best third-place teams qualify."
    : "League A group winners and runners-up qualify.";
  if (swiss) return `Fifth-place teams in League ${stage[0]} face the runners-up in League ${stage[1]}.`;
  return stage === "AB"
    ? "The two best fourth-place teams in League A face the two best runners-up in League B."
    : "League B fourth-place teams face the group runners-up in League C.";
}

export function NationsLeaguePlayoffs({ edition }: { edition: NationsLeagueEdition }) {
  const [stage, setStage] = useState<Stage>("knockout");
  const { playoffs } = edition;
  const ranking = playoffs?.finalRanking;
  const round = playoffs && stage !== "knockout" ? {
    key: stage, label: `League ${stage[0]}/${stage[1]}`, matchdays: [1, 2],
    ties: playoffs.ties[stage].map(internationalTieSnapshot)
  } : null;
  if (!edition.playoffWindowId) return <Panel><Empty>This edition predates the playoffs.</Empty></Panel>;
  return (
    <div className="space-y-4">
      <Tabs<Stage> tabs={[
        { id: "knockout", label: "Knockout bracket" },
        { id: "AB", label: "League A/B playoffs" },
        { id: "BC", label: "League B/C playoffs" }
      ]} value={stage} onChange={setStage} />
      <Panel title={`${seasonDisplay(edition.year)} · ${stage === "knockout" ? "UEFA Nations League" : "Promotion and relegation"}`}
        right={stage === "knockout" && ranking && <span className="text-accent-yellow">Champion <NationLink code={ranking[0]} /></span>}>
        <p className="p-4 text-sm text-navy-200">
          {rules(stage, edition.format === "swiss")}{" "}
          {stage === "knockout"
            ? "Teams eliminated in the same round keep their relative group-stage ranking."
            : `After two legs, winners play in League ${stage[0]} and losers in League ${stage[1]}.`}
        </p>
        {!playoffs ? <Empty>Fixtures will appear when the group stage ends.</Empty> : round ? (
          <div className="flex flex-wrap justify-center gap-5 p-4">
            {round.ties.map((tie, index) => (
              <div key={tie.id} className="space-y-2">
                <div className="text-xs font-semibold text-navy-300">Tie {index + 1}</div>
                <EuroTieCard tie={tie} round={round} />
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4">
            <CupBracketTree showFlag cup={knockoutSnapshot({
              teams: playoffs.seeds, knockout: playoffs.knockout, completed: !!ranking,
              winner: ranking?.[0] ?? null, runnerUp: ranking?.[1] ?? null
            }, 1)} />
          </div>
        )}
      </Panel>
      {stage === "knockout" && playoffs && (
        <Panel title={ranking ? "Final ranking" : "Knockout seeds"}>
          <ol className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
            {(ranking ?? playoffs.seeds).map((code, i) => (
              <li key={code} className="flex items-center gap-3 text-sm">
                <span className="tabular-nums text-navy-300">{i + 1}</span><NationLink code={code} />
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </div>
  );
}
