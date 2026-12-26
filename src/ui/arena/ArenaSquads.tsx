import { useSearchParams } from "react-router-dom";
import { eligibleSquad } from "../../engine/international/discipline";
import type { SquadFilePlayer } from "../../engine/save/squadFile";
import type { Arena, ArenaTeam } from "../../engine/arena/types";
import { getArenaMatchSquad, setArenaFormation } from "../../engine/arena/squads";
import { getOptimizedViableFormations } from "../../engine/international/squads/squadSelection";
import { Empty, OvrBadge, PageHeader, Panel } from "../components/common";
import { FlagIcon } from "../components/FlagIcon";
import { SquadView } from "../components/SquadView";

export function ArenaSquads({ teams, discipline, youth, canChangeFormations, onChange }: {
  discipline?: Arena["discipline"];
  teams: ReadonlyMap<string, ArenaTeam>; youth?: boolean; canChangeFormations: boolean; onChange: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const sortedTeams = [...teams.values()].sort((a, b) => a.name.localeCompare(b.name));
  const selected = teams.get(params.get("nation") ?? "") ?? sortedTeams.find(team => team.squad) ?? sortedTeams[0];
  if (!selected) return <Empty>No teams loaded.</Empty>;
  const squad = selected.squad;
  const imported = selected.importedSquad?.squad ?? squad;
  const roster = imported && getArenaMatchSquad(imported);
  const team = discipline?.[selected.code];
  const available = squad && eligibleSquad(getArenaMatchSquad(squad), squad.formation, selected.overall, team);
  const banned = roster && [...roster.starters, ...roster.bench].filter(player => team?.bans[player.id]);
  const view = (player: SquadFilePlayer) =>
    ({ ...player, warned: !!team?.warnings.arena?.players[player.id] });
  const viable = roster ? getOptimizedViableFormations([...roster.starters, ...roster.bench], "xi") : [];
  const changeFormation = (formation: string | null) => {
    if (setArenaFormation(selected, formation)) onChange();
  };

  return (
    <>
      <PageHeader title="Squads" right={
        <select aria-label="National team" className="input" value={selected.code}
          onChange={event => setParams({ nation: event.target.value }, { replace: true })}>
          {sortedTeams.map(team => <option key={team.code} value={team.code}>{team.name}</option>)}
        </select>
      } />
      <Panel className="mb-4">
        <div className="flex items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-3">
            <FlagIcon code={selected.code} size={1.5} />
            <div>
              <h2 className="font-semibold">{selected.name}</h2>
              {squad && <p className="text-sm text-navy-300">{squad.formation}</p>}
            </div>
          </div>
          {selected.overall > 0 && <OvrBadge value={available?.overall ?? selected.overall} />}
        </div>
      </Panel>
      {banned?.map(player => <p key={player.id} className="mb-2 text-sm text-red-400">
        {player.name} · Suspended for {team!.bans[player.id].remaining} {team!.bans[player.id].remaining === 1 ? "match" : "matches"}
      </p>)}
      {squad && available ? (
        <SquadView
          formation={squad.formation}
          overall={available.overall}
          viableFormations={new Map(viable.map(option => [option.formation, option.overall]))}
          slots={banned?.length ? available.starters.map(view) : squad.startingXI.map(slot => slot.player && view(slot.player))}
          substitutes={available.bench.map(view)}
          onSelectFormation={canChangeFormations ? changeFormation : undefined}
          reset={canChangeFormations && selected.importedSquad
            ? { label: "Restore Imported XI", onClick: () => changeFormation(null) } : undefined}
          formationNote={canChangeFormations
            ? "Formation changes use players from the uploaded squad and apply to upcoming matches."
            : "Enable Can Change Team Formations in Settings to edit this lineup."}
          linkPlayers={false}
        />
      ) : (
        <Panel><Empty>{youth
          ? "This file has no U20 roster for this team. Matches use its rating from the competition export."
          : "This team has no roster in the uploaded file."}</Empty></Panel>
      )}
    </>
  );
}
