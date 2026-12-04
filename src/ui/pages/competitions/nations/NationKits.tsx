import { useMemo, useState } from "react";
import { getNationKits, JERSEY_PRESETS } from "../../../../engine/nations/jerseys";
import type { JerseyConfig, NationKitsConfig } from "../../../../engine/nations/jerseys";
import { getNationName } from "../../../../engine/nations/nations";
import { useGame, useGameStore } from "../../../../store/gameStore";
import { ColorPicker } from "../../../components/ColorPicker";
import { Modal, Tabs } from "../../../components/common";

type KitSlot = keyof NationKitsConfig;

const kitTabs: { id: KitSlot; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "away", label: "Away" },
  { id: "third", label: "Third" }
];

const kitColors = [
  { key: "primary", label: "Primary Color" },
  { key: "secondary", label: "Secondary Color" },
  { key: "text", label: "Text Color" }
] as const;

const jerseyPatterns = import.meta.glob(
  "../../../../images/jersey_patterns/*.svg",
  {
    eager: true,
    query: "?raw",
    import: "default"
  }
) as Record<string, string>;

function getJerseySvg(config: JerseyConfig): string | null {
  const path = `../../../../images/jersey_patterns/${config.style}.svg`;
  const source = jerseyPatterns[path];

  if (!source) return null;

  return source.replace(/#1c9551|#ff7f2a/gi, color =>
    color.toLowerCase() === "#1c9551" ? config.primary : config.secondary
  );
}

function JerseyPreview({ config }: { config: JerseyConfig }) {
  const imageUrl = useMemo(() => {
    const svg = getJerseySvg(config);

    return svg
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
      : null;
  }, [config]);

  if (!imageUrl) return null;

  return (
    <div className="relative w-[125px] aspect-[55.4532/69.7485] rounded-lg overflow-hidden border border-navy-700 ring-2 ring-white/10">
      <img
        src={imageUrl}
        alt="Jersey"
        className="absolute inset-0 w-full h-full object-contain"
      />

      <svg
        viewBox="0 0 55.4532 69.7485"
        className="absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        <text
          x="27.73"
          y="50"
          textAnchor="middle"
          fontFamily="VarsityBold, sans-serif"
          fontSize="40"
          fontWeight="500"
          fill={config.text}
          stroke={config.primary}
          strokeWidth="2"
          strokeLinejoin="round"
          paintOrder="stroke fill"
        >
          10
        </text>
      </svg>
    </div>
  );
}

function KitEditor({ code, kits, initialTab, onClose }: {
  code: string;
  kits: NationKitsConfig;
  initialTab: KitSlot;
  onClose: () => void;
}) {
  const [tab, setTab] = useState(initialTab);
  const [draft, setDraft] = useState(kits);
  const [openColor, setOpenColor] = useState<(typeof kitColors)[number]["key"] | null>(null);
  const saveKits = useGameStore(state => state.godSetNationKits);
  const config = draft[tab]!;

  function updateKit(field: keyof JerseyConfig, value: string) {
    setDraft(current => ({ ...current, [tab]: { ...config, [field]: value } }));
  }

  return (
    <Modal title={`Edit ${getNationName(code)} Kits`} onClose={onClose}>
      <Tabs tabs={kitTabs.filter(kit => draft[kit.id])} value={tab} onChange={next => {
        setTab(next);
        setOpenColor(null);
      }} />
      <div className="grid items-center justify-items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
        <JerseyPreview config={config} />
        <div className="w-full space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block text-navy-200">Preset</span>
            <select className="input block w-full" value={config.style}
              onChange={event => updateKit("style", event.target.value)}>
              {Object.entries(JERSEY_PRESETS).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>
              )}
            </select>
          </label>
          {kitColors.map(({ key, label }) => (
            <ColorPicker key={key} label={label} value={config[key]} open={openColor === key}
              onToggle={() => setOpenColor(current => current === key ? null : key)}
              onChange={value => updateKit(key, value)} />
          ))}
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn-yellow" onClick={() => {
          if (saveKits(code, draft).ok) onClose();
        }}>Save Kits</button>
      </div>
    </Modal>
  );
}

export default function NationKits({ code }: { code: string }) {
  const { world } = useGame();
  const [editing, setEditing] = useState<KitSlot | null>(null);
  const kits = getNationKits(world.nationKitOverrides, code);

  if (!kits) {
    return (
      <div className="text-center text-sm text-navy-300 py-8">
        No jersey configurations available.
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-wrap justify-center items-center min-w-0 gap-6 p-8">
        {kitTabs.map(({ id, label }) => {
          const config = kits[id];
          if (!config) return null;
          return (
            <div key={id} className="flex flex-col items-center gap-2">
              <JerseyPreview config={config} />
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-navy-200">{label}</span>
                {world.godMode && (
                  <button type="button" className="btn-ghost p-1" aria-label={`Edit ${label.toLowerCase()} kit`}
                    onClick={() => setEditing(id)}>
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor"
                      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m15 5 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4l-12 12L4 20Z" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {world.godMode && editing && (
        <KitEditor code={code} kits={kits} initialTab={editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
