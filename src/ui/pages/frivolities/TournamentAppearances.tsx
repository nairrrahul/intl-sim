import { useState } from "react";
import { useGame } from "../../../store/gameStore";
import historicalDebuts from "../../../engine/international/data/debuts.json";
import historicalLastAppearances from "../../../engine/international/data/last_appearances.json";
import { getActiveWindow, getWindowCalendarYear, LAST_WINDOW_ID } from "../../../engine/international/calendar/windows";
import { CONFED_CUP_INTERVAL } from "../../../engine/international/competitions/confedCup";
import { getNationName } from "../../../engine/nations/nations";
import { NationTag, PageHeader, Panel, Empty, Tabs } from "../../components/common";

type HistoricalCompetition = keyof typeof historicalLastAppearances;

interface DebutRow {
  year: string;
  nations: string[];
  none: boolean;
}

interface CompetitionDefinition {
  id: string;
  title: string;
  historyKey: HistoricalCompetition;
  editionInterval: number;
  droughtExclusions?: readonly string[];
  editions: {
    year: number;
    windowId?: string;
    teams: string[];
  }[];
}

function appearanceYear(edition: CompetitionDefinition["editions"][number]): number {
  // World Cup finals have no window ID on the tournament record and are held in June.
  return getWindowCalendarYear(edition.year, edition.windowId ?? LAST_WINDOW_ID);
}

function buildHistoricalRows(
  debutData: Record<string, number> | undefined
): DebutRow[] {
  if (!debutData) return [];

  const years = new Map<number, string[]>();

  for (const [code, year] of Object.entries(debutData)) {
    const nations = years.get(year) ?? [];
    nations.push(code);
    years.set(year, nations);
  }

  return [...years.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, nations]) => ({
      year: String(year),
      nations: nations.sort(),
      none: false
    }));
}

function buildSimulatedRows(
  editions: CompetitionDefinition["editions"],
  historical: Record<string, number> | undefined
): DebutRow[] {
  const ordered = [...editions].sort((a, b) => a.year - b.year);
  const previouslySeen = new Set<string>(
    Object.keys(historical ?? {})
  );

  const rows: DebutRow[] = [];

  for (const edition of ordered) {
    const debutants = edition.teams
      .filter(code => !previouslySeen.has(code))
      .sort();

    for (const code of edition.teams) {
      previouslySeen.add(code);
    }

    rows.push({
      year: String(appearanceYear(edition)),
      nations: debutants,
      none: debutants.length === 0
    });
  }

  const merged: DebutRow[] = [];

  for (const row of rows) {
    const previous = merged.at(-1);

    if (row.none && previous?.none) {
      previous.year = `${previous.year.split("-")[0]}-${row.year}`;
    } else {
      merged.push({ ...row });
    }
  }

  return merged;
}

function DebutTable(props: {
  competition: CompetitionDefinition;
}) {
  const debutData = historicalDebuts[props.competition.historyKey];
  const historical = buildHistoricalRows(debutData);

  const simulated = buildSimulatedRows(
    props.competition.editions,
    debutData
  );

  const rows = [...historical, ...simulated];

  return (
    <Panel title={props.competition.title}>
      {rows.length === 0 ? (
        <Empty>No debut records available.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-28">Year</th>
                <th>Debutants</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.year}-${index}`}>
                  <td className="font-semibold tabular-nums">
                    {row.year}
                  </td>
                  <td>
                    {row.none ? (
                      <span className="italic text-navy-300">
                        None
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {row.nations.map(code => (
                          <NationTag
                            key={code}
                            code={code}
                            label="name"
                          />
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function DroughtTable({ competition, currentYear }: { competition: CompetitionDefinition; currentYear: number }) {
  // The saved edition fields already contain each drawn finals field. Combine them with the
  // historical record so old and new saves use the same source of truth for simulated appearances.
  const lastAppearances: Record<string, number> = { ...historicalLastAppearances[competition.historyKey] };
  for (const edition of competition.editions) {
    const year = appearanceYear(edition);
    for (const code of edition.teams) {
      lastAppearances[code] = Math.max(lastAppearances[code] ?? year, year);
    }
  }
  const rows = Object.entries(lastAppearances)
    .map(([code, year]) => ({ code, year, drought: currentYear - year }))
    .filter(row => !competition.droughtExclusions?.includes(row.code) && row.drought > competition.editionInterval)
    .sort((a, b) => b.drought - a.drought || getNationName(a.code).localeCompare(getNationName(b.code)));

  return (
    <Panel title={competition.title}>
      {rows.length === 0 ? <Empty>No current droughts longer than one edition.</Empty> : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Country</th>
                <th scope="col" className="num">Last Appearance Year</th>
                <th scope="col" className="num">Drought Length</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ code, year, drought }) => (
                <tr key={code}>
                  <td><NationTag code={code} label="name" /></td>
                  <td className="num">{year}</td>
                  <td className="num">{drought} years</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export default function TournamentAppearances() {
  const [activeCompetition, setActiveCompetition] = useState("worldCup");
  const [activeTab, setActiveTab] = useState<"debuts" | "droughts">("debuts");
  const { world } = useGame();
  const intl = world.international;
  const window = getActiveWindow(intl.windows) ?? intl.windows.at(-1);
  const currentYear = window ? getWindowCalendarYear(window.year, window.windowId) : world.year;

  const competitions: CompetitionDefinition[] = [
    {
      id: "worldCup",
      title: "World Cup",
      historyKey: "WC",
      editionInterval: 4,
      editions: intl.worldCup.editions.flatMap(edition =>
        edition.tournament
          ? [{
              year: edition.tournament.year,
              teams: edition.tournament.teams
            }]
          : []
      )
    },
    {
      id: "euro",
      title: "EURO",
      historyKey: "EURO",
      editionInterval: 4,
      editions: intl.euro.editions
    },
    {
      id: "copaAmerica",
      title: "Copa América",
      historyKey: "COPA",
      editionInterval: 4,
      droughtExclusions: ["JPN", "QAT"],
      editions: intl.copaAmerica.editions
    },
    {
      id: "goldCup",
      title: "Gold Cup",
      historyKey: "GC",
      editionInterval: 2,
      editions: intl.goldCup.editions
    },
    {
      id: "afcon",
      title: "AFCON",
      historyKey: "AFCON",
      editionInterval: 2,
      editions: intl.afcon.editions
    },
    {
      id: "afcCup",
      title: "Asian Cup",
      historyKey: "AFCCUP",
      editionInterval: 4,
      droughtExclusions: ["ISR"],
      editions: intl.afcCup.editions
    },
    {
      id: "ofcCup",
      title: "OFC Nations Cup",
      historyKey: "OFCCUP",
      editionInterval: 4,
      droughtExclusions: ["AUS"],
      editions: intl.ofcCup.editions
    },
    {
      id: "confedCup",
      title: "Confederations Cup",
      historyKey: "CONFED",
      editionInterval: CONFED_CUP_INTERVAL,
      editions: intl.confedCup.editions
    }
  ];

  const selectedCompetition = competitions.find(
    competition => competition.id === activeCompetition
  ) ?? competitions[0];

  return (
    <div>
      <PageHeader title="Tournament Appearances" />

      <Tabs
        tabs={competitions.map(competition => ({
          id: competition.id,
          label: competition.title
        }))}
        value={activeCompetition}
        onChange={setActiveCompetition}
      />

      <Tabs
        tabs={[{ id: "debuts", label: "Debuts" }, { id: "droughts", label: "Current Droughts" }]}
        value={activeTab}
        onChange={setActiveTab}
      />
      {activeTab === "debuts"
        ? <DebutTable competition={selectedCompetition} />
        : <DroughtTable competition={selectedCompetition} currentYear={currentYear} />}
    </div>
  );
}
