import { useState } from "react";
import { useGame } from "../../../store/gameStore";
import { getNationName } from "../../../engine/nations/nations";
import { getPlayerName } from "../../../engine/players/display";
import { getFormationRequirements } from "../../../engine/players/formations";
import { getPlayersById } from "../../../engine/players/lookup";
import type { OlympicsEdition } from "../../../engine/international/competitions/olympics";
import { teamKey } from "../../../engine/international/discipline";
import { NationTag, OvrBadge, Panel, PlayerLink, PosBadge } from "../../components/common";
import InternationalCupPage from "./InternationalCupPage";

function OlympicSquads({ edition }: { edition: OlympicsEdition }) {
  const { world } = useGame();
  const season = edition.year;
  const [code, setCode] = useState(edition.hosts[0]);
  const squad = edition.squads[code];
  const teams = [...edition.teams].sort((a, b) => getNationName(a).localeCompare(getNationName(b)));
  const players = getPlayersById(world.players);
  const slots = getFormationRequirements(squad.formation);
  const bans = !edition.completed && world.international.discipline?.[teamKey(code, "olympics")]?.bans;
  const fixtures = [
    ...edition.groups.flatMap(group => group.matches.flat()),
    ...(edition.knockout ?? []).flatMap(round => round.matches.map(match => match.fixture))
  ].filter(match => match.home === code || match.away === code);

  function roster(title: string, ids: (string | null)[], starters = false) {
    return (
      <Panel title={title} bodyClassName="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr><th>Pos</th><th>Player</th><th className="num">Age</th><th>OVR</th><th className="num">Apps</th></tr>
          </thead>
          <tbody>
            {ids.map((id, index) => {
              const player = id && players.get(id);
              if (!player) return null;
              const row = player.progression.find(entry => entry.year === season);
              const age = row?.age ?? player.age;
              const appearances = fixtures.filter(match =>
                match.goalInfo?.appearances[match.home === code ? "home" : "away"].includes(player.id)
              ).length;
              return (
                <tr key={id}>
                  <td><PosBadge position={starters ? slots[index] : player.position} /></td>
                  <td>
                    <PlayerLink id={player.id} name={getPlayerName(player)} />
                    {age >= 23 && <span className="ml-2 rounded bg-amber-400/15 px-1.5 py-0.5 text-xs text-accent-yellow">Overage</span>}
                    {bans && bans[player.id] && <span className="ml-2 text-xs text-red-300">Suspended</span>}
                  </td>
                  <td className="num">{age}</td>
                  <td><OvrBadge value={row?.overall ?? player.overall} /></td>
                  <td className="num">{appearances}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-4 p-4">
          <select aria-label="Olympic team" className="input" value={code} onChange={event => setCode(event.target.value)}>
            {teams.map(team => <option key={team} value={team}>{getNationName(team)}</option>)}
          </select>
          <NationTag code={code} />
          <span className="text-sm text-navy-200">{squad.formation}</span>
          <OvrBadge value={squad.overall} />
          <span className="text-sm text-navy-300">U23 with up to three overage players. Senior call-ups are excluded.</span>
        </div>
      </Panel>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {roster("Starting XI", squad.startingXI, true)}
        {roster("Substitutes", squad.substitutes)}
      </div>
    </div>
  );
}

export default function OlympicsPage() {
  const editions = useGame().world.international.olympics.editions;
  return (
    <InternationalCupPage
      competition="olympics"
      title="Olympics"
      subtitle="U23 football · Every four years from June 2028 · 16 teams"
      editions={editions}
      groupQualifiedByConfederation
      renderSquads={edition => <OlympicSquads key={edition.id} edition={edition} />}
    />
  );
}
