import { useMemo, useRef, useState } from "react";
import { playSquadMatch } from "../../engine/arena/matches";
import type { ArenaTeam } from "../../engine/arena/types";
import { getInternationalCupStandings } from "../../engine/international/competitions/cupCommon";
import { createMatch } from "../../engine/international/matchInfo";
import type { InternationalMatch } from "../../engine/international/types";
import { getConfederation } from "../../engine/nations/nations";
import { ConfirmDialog, PageHeader, Panel } from "../components/common";
import { readSimulatorSquads, SimulatorSquadInput } from "../components/SimulatorFileInput";
import { SquadSimulatorLayout } from "../components/SquadSimulatorLayout";
import { InternationalGroupTable } from "../components/tables";
import { parseMatchEntries } from "./matchEntries";
import { StandaloneMatch } from "./StandaloneMatch";

const root = "/standalone-match-simulator";
const title = "Standalone Match Simulator";

export default function StandaloneMatchSimulator() {
  const squadInput = useRef<HTMLInputElement>(null);
  const [loadedSquads, setLoadedSquads] = useState<{ filename: string; teams: Map<string, ArenaTeam> } | null>(null);
  const [matches, setMatches] = useState<InternationalMatch[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<ReturnType<typeof parseMatchEntries> | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [skipClearConfirmation, setSkipClearConfirmation] = useState(false);
  const [generateStandings, setGenerateStandings] = useState(false);
  const teams = loadedSquads?.teams;
  const unplayedMatches = matches.filter(match => !match.goalInfo);
  const standings = useMemo(() => {
    if (!generateStandings) return null;
    const groupMatches = matches.filter(match => match.home !== match.away);
    if (!groupMatches.some(match => match.goalInfo)) return null;
    const groupTeams = [...new Set(groupMatches.flatMap(match => [match.home, match.away]))].sort();
    return getInternationalCupStandings({ seedRanks: {} }, {
      name: "Standings",
      teams: groupTeams,
      matches: [groupMatches]
    });
  }, [generateStandings, matches]);

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    const file = squadInput.current?.files?.[0];
    if (!file) return;
    setError("");
    setLoading(true);
    try {
      const { filename, data } = await readSimulatorSquads(file);
      setLoadedSquads({
        filename,
        teams: new Map(data.squads.map(squad => [squad.nationCode, {
          code: squad.nationCode, name: squad.nationName, confederation: getConfederation(squad.nationCode),
          overall: squad.overall, squad
        }]))
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to load the squad file.");
    } finally {
      setLoading(false);
    }
  }

  function addMatches(pairs: ReturnType<typeof parseMatchEntries>["pairs"]) {
    if (pairs.length) {
      setMatches(current => [...current, ...pairs.map(({ home, away }) => createMatch(home, away, "friendly"))]);
      setDraft("");
    }
    setPending(null);
  }

  function submitMatches(event: React.FormEvent) {
    event.preventDefault();
    if (!teams || !draft.trim()) return;
    const entries = parseMatchEntries(draft, teams);
    if (entries.issues.length) setPending(entries);
    else addMatches(entries.pairs);
  }

  function simulate(fixtures: InternationalMatch[]) {
    setError("");
    try {
      for (const match of fixtures) {
        const simulated = { ...match };
        playSquadMatch(simulated, teams?.get(match.home), teams?.get(match.away));
        match.goalInfo = simulated.goalInfo;
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to simulate the match.");
    }
    setMatches(current => [...current]);
  }

  function clearMatches() {
    setMatches([]);
    setError("");
    setConfirmClear(false);
  }

  return (
    <SquadSimulatorLayout
      root={root}
      title={title}
      mainLabel="Matches"
      teams={teams}
      getMatches={() => matches}
      onChange={() => setMatches(current => [...current])}
      settings={<>
        <label className="flex cursor-pointer items-center gap-3 border-t border-navy-700 p-4">
          <input type="checkbox" className="accent-accent-yellow" checked={skipClearConfirmation}
            onChange={event => setSkipClearConfirmation(event.target.checked)} />
          <span className="text-sm font-semibold">No Clear Match Popup</span>
        </label>
        <label className="flex cursor-pointer items-center gap-3 border-t border-navy-700 p-4">
          <input type="checkbox" className="accent-accent-yellow" checked={generateStandings}
            onChange={event => setGenerateStandings(event.target.checked)} />
          <span className="text-sm font-semibold">Generate Group Standings From Matches</span>
        </label>
      </>}
      main={<>
        <PageHeader title={title} subtitle={loadedSquads?.filename} />
        {!teams ? (
          <Panel title="Load squads" className="max-w-3xl">
            <form className="space-y-5 p-4 sm:p-6" onSubmit={upload}>
              <SimulatorSquadInput inputRef={squadInput} />
              {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
              <button type="submit" className="btn-yellow" disabled={loading}>{loading ? "Loading…" : "Load Squads"}</button>
            </form>
          </Panel>
        ) : (
          <div className="space-y-4">
            <Panel title="Enter matches">
              <form className="space-y-3 p-4" onSubmit={submitMatches}>
                <label htmlFor="standalone-match-entries" className="block text-sm text-navy-200">
                  Enter one match per line. Separate the home and away teams with a comma. Use country names or three-letter codes.
                </label>
                <textarea
                  id="standalone-match-entries"
                  className="input block w-full resize-y"
                  rows={5}
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                  placeholder={"USA, France\nKEN, SOM\nBLR, BLR\nUKR, American Samoa"}
                />
                <button type="submit" className="btn-yellow" disabled={!draft.trim()}>Submit Matches</button>
              </form>
            </Panel>
            {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
            {matches.length > 0 && (
              <Panel title="Matches" right={
                <span className="flex flex-wrap justify-end gap-2">
                  <button type="button" className="btn-ghost btn-sm" onClick={skipClearConfirmation ? clearMatches : () => setConfirmClear(true)}>
                    Clear Matches
                  </button>
                  <button type="button" className="btn-yellow btn-sm"
                    onClick={() => simulate(unplayedMatches.length ? unplayedMatches : matches)}>
                    {unplayedMatches.length ? "Simulate All" : "Resimulate All"}
                  </button>
                </span>
              }>
                {matches.map((match, index) => <StandaloneMatch key={index} match={match} onSimulate={() => simulate([match])} />)}
              </Panel>
            )}
            {standings && (
              <Panel title="Group Standings">
                <InternationalGroupTable rows={standings} />
              </Panel>
            )}
          </div>
        )}
        {confirmClear && <ConfirmDialog
          title="Clear matches?"
          message="This removes the matches in the panel and their results."
          confirmLabel="Clear Matches"
          onCancel={() => setConfirmClear(false)}
          onConfirm={clearMatches}
        />}
        {pending && <ConfirmDialog
          title="Check your match entries"
          confirmLabel="Continue"
          cancelLabel="Go Back"
          onCancel={() => setPending(null)}
          onConfirm={() => addMatches(pending.pairs)}
          message={<div className="space-y-3">
            <p>{pending.pairs.length > 0
              ? `Continue to add the ${pending.pairs.length} valid ${pending.pairs.length === 1 ? "match" : "matches"}, or go back to edit these lines.`
              : "No valid matches were found. Go back to edit these lines."}</p>
            <ul className="space-y-2">
              {pending.issues.map(issue => <li key={issue.line} className="rounded border border-navy-700 p-2">
                <div className="break-words font-semibold">Line {issue.line} · {issue.entry}</div>
                <div className="text-navy-300">{issue.reason}</div>
              </li>)}
            </ul>
          </div>}
        />}
      </>}
    />
  );
}
