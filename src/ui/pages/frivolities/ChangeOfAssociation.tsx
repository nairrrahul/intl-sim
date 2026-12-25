import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { getNationName } from "../../../engine/nations/nations";
import { getPlayersById } from "../../../engine/players/lookup";
import { useGame } from "../../../store/gameStore";
import { Empty, NationTag, OvrBadge, PageHeader, Panel, PlayerLink } from "../../components/common";
import { computeVirtualWindow } from "../../virtualWindow";

const ROW_HEIGHT = 38;
const OVERSCAN = 8;
const VIRTUALIZE_AFTER = 100;
const DEFAULT_VIEWPORT_HEIGHT = 560;

// Keep filters when navigation unmounts the page, for this app session only.
const useAssociationFilters = create(() => ({ year: "", age: "", originalNation: "", newNation: "" }));

function NationFilter({ label, value, codes, onChange }: {
  label: string;
  value: string;
  codes: string[];
  onChange: (code: string) => void;
}) {
  return (
    <label className="text-xs text-navy-300">
      {label}
      <select className="input mt-1 w-full" value={value} onChange={event => onChange(event.target.value)}>
        <option value="">All nationalities</option>
        {value && !codes.includes(value) && <option value={value}>{getNationName(value)}</option>}
        {codes.map(code => <option key={code} value={code}>{getNationName(code)}</option>)}
      </select>
    </label>
  );
}

function sortedNationCodes(codes: string[]): string[] {
  return [...new Set(codes)].sort((a, b) => getNationName(a).localeCompare(getNationName(b)));
}

export default function ChangeOfAssociation() {
  const { world } = useGame();
  const changes = world.associationChanges;
  const { year, age, originalNation, newNation } = useAssociationFilters();
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { years, ages, originalNations, newNations, orderedChanges } = useMemo(() => ({
    years: [...new Set(changes.map(change => change.year))].sort((a, b) => b - a),
    ages: [...new Set(changes.map(change => change.age))].sort((a, b) => a - b),
    originalNations: sortedNationCodes(changes.map(change => change.originalNation)),
    newNations: sortedNationCodes(changes.map(change => change.newNation)),
    orderedChanges: [...changes].sort((a, b) => b.year - a.year || a.playerName.localeCompare(b.playerName))
  }), [changes, changes.length]);
  const rows = useMemo(() => orderedChanges.filter(change =>
    (!year || change.year === Number(year)) &&
    (!age || change.age === Number(age)) &&
    (!originalNation || change.originalNation === originalNation) &&
    (!newNation || change.newNation === newNation)
  ), [orderedChanges, year, age, originalNation, newNation]);
  const playersById = rows.length ? getPlayersById(world.players) : null;
  const { virtualized, firstRow, visibleCount } = computeVirtualWindow({
    rowCount: rows.length,
    rowHeight: ROW_HEIGHT,
    scrollTop,
    viewportHeight,
    overscan: OVERSCAN,
    virtualizeAfter: VIRTUALIZE_AFTER
  });
  const visibleRows = rows.slice(firstRow, firstRow + visibleCount);
  const bottomRows = rows.length - firstRow - visibleRows.length;

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const measure = () => setViewportHeight(element.clientHeight || DEFAULT_VIEWPORT_HEIGHT);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [year, age, originalNation, newNation]);

  return (
    <div>
      <PageHeader title="Change of Association" />
      <Panel title="Filters">
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs text-navy-300">
            Year
            <select className="input mt-1 w-full" value={year} onChange={event => useAssociationFilters.setState({ year: event.target.value })}>
              <option value="">All years</option>
              {year && !years.includes(Number(year)) && <option value={year}>{year}</option>}
              {years.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="text-xs text-navy-300">
            Age of Switch
            <select className="input mt-1 w-full" value={age} onChange={event => useAssociationFilters.setState({ age: event.target.value })}>
              <option value="">All ages</option>
              {age && !ages.includes(Number(age)) && <option value={age}>{age}</option>}
              {ages.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <NationFilter label="Original Nationality" value={originalNation} codes={originalNations}
            onChange={code => useAssociationFilters.setState({ originalNation: code })} />
          <NationFilter label="New Nationality" value={newNation} codes={newNations}
            onChange={code => useAssociationFilters.setState({ newNation: code })} />
        </div>
      </Panel>
      <Panel className="mt-6">
        <div
          ref={scrollRef}
          className="h-[70vh] min-h-[320px] overflow-auto"
          onScroll={event => setScrollTop(event.currentTarget.scrollTop)}
          role="region"
          aria-label="Nationality switches"
          tabIndex={0}
        >
          <table className="tbl min-w-[760px] table-fixed border-collapse" aria-rowcount={rows.length + 1}>
            <colgroup>
              <col className="w-[26%]" />
              <col className="w-28" />
              <col className="w-16" />
              <col />
              <col />
              <col className="w-16" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-navy-800">
              <tr>
                <th scope="col">Name</th>
                <th scope="col" className="num">Age of Switch</th>
                <th scope="col" className="num">OVR</th>
                <th scope="col">Original Nationality</th>
                <th scope="col">New Nationality</th>
                <th scope="col" className="num">Year</th>
              </tr>
            </thead>
            <tbody>
              {virtualized && firstRow > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={6} style={{ height: firstRow * ROW_HEIGHT, padding: 0, border: 0 }} />
                </tr>
              )}
              {visibleRows.map((change, index) => (
                <tr key={change.playerId} aria-rowindex={firstRow + index + 2} style={{ height: ROW_HEIGHT }}>
                  <td className="truncate" title={change.playerName}>{playersById?.has(change.playerId)
                    ? <PlayerLink id={change.playerId} name={change.playerName} />
                    : change.playerName}</td>
                  <td className="num">{change.age}</td>
                  <td className="num">{change.overall === null ? "—" : <OvrBadge value={change.overall} />}</td>
                  <td className="overflow-hidden"><NationTag code={change.originalNation} label="name" /></td>
                  <td className="overflow-hidden"><NationTag code={change.newNation} label="name" /></td>
                  <td className="num">{change.year}</td>
                </tr>
              ))}
              {virtualized && bottomRows > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={6} style={{ height: bottomRows * ROW_HEIGHT, padding: 0, border: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
          {rows.length === 0 && (
            <Empty>{changes.length ? "No switches match these filters." : "No nationality switches have been recorded."}</Empty>
          )}
        </div>
      </Panel>
    </div>
  );
}
