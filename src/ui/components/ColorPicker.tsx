import { useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

interface HSV {
  hue: number;
  saturation: number;
  value: number;
}

function fromHex(hex: string, fallbackHue = 0): HSV {
  const rgb = Number.parseInt(hex.slice(1), 16);
  const red = (rgb >> 16) / 255;
  const green = ((rgb >> 8) & 255) / 255;
  const blue = (rgb & 255) / 255;
  const value = Math.max(red, green, blue);
  const chroma = value - Math.min(red, green, blue);
  if (chroma === 0) return { hue: fallbackHue, saturation: 0, value };

  const sector = value === red ? (green - blue) / chroma
    : value === green ? (blue - red) / chroma + 2
    : (red - green) / chroma + 4;
  return { hue: (sector * 60 + 360) % 360, saturation: chroma / value, value };
}

function toHex({ hue, saturation, value }: HSV): string {
  const channel = (offset: number) => {
    const position = (offset + hue / 60) % 6;
    const level = value * (1 - saturation * Math.max(0, Math.min(position, 4 - position, 1)));
    return Math.round(level * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));

function ColorControls({ color, primaryColor, onChange, onClose }: {
  color: string;
  primaryColor?: string;
  onChange: (color: string) => void;
  onClose: () => void;
}) {
  const [hsv, setHsv] = useState(() => fromHex(color));
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const hexId = useId();

  function selectColor(next: HSV) {
    setHsv(next);
    setHexDraft(null);
    onChange(toHex(next));
  }

  function selectPoint(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    selectColor({
      ...hsv,
      saturation: clamp((event.clientX - bounds.left) / bounds.width),
      value: clamp(1 - (event.clientY - bounds.top) / bounds.height)
    });
  }

  function movePoint(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.01;
    const { saturation, value } = hsv;
    switch (event.key) {
      case "ArrowLeft": selectColor({ ...hsv, saturation: clamp(saturation - step) }); break;
      case "ArrowRight": selectColor({ ...hsv, saturation: clamp(saturation + step) }); break;
      case "ArrowDown": selectColor({ ...hsv, value: clamp(value - step) }); break;
      case "ArrowUp": selectColor({ ...hsv, value: clamp(value + step) }); break;
      default: return;
    }
    event.preventDefault();
  }

  function editHex(input: string) {
    setHexDraft(input);
    if (!/^#?[0-9a-f]{6}$/i.test(input)) return;
    const normalized = `#${input.replace(/^#/, "").toLowerCase()}`;
    setHsv(fromHex(normalized, hsv.hue));
    onChange(normalized);
  }

  return (
    <div className="mt-2 space-y-3 rounded-md border border-navy-600 bg-navy-950 p-3">
      {primaryColor && (
        <button type="button" className="btn-ghost w-full text-xs"
          disabled={color.toLowerCase() === primaryColor.toLowerCase()}
          onClick={() => selectColor(fromHex(primaryColor, hsv.hue))}>
          <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded border border-white/25"
            style={{ backgroundColor: primaryColor }} />
          Use primary color
          <span className="ml-auto font-mono uppercase text-navy-200">{primaryColor}</span>
        </button>
      )}
      <div role="group" tabIndex={0}
        aria-label="Color spectrum. Use left and right to adjust saturation, up and down to adjust brightness."
        className="relative h-28 touch-none cursor-crosshair rounded-md border border-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-purple"
        style={{
          backgroundColor: `hsl(${hsv.hue} 100% 50%)`,
          backgroundImage: "linear-gradient(to top, black, transparent), linear-gradient(to right, white, transparent)"
        }}
        onKeyDown={movePoint}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          selectPoint(event);
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) selectPoint(event);
        }}>
        <span aria-hidden="true" className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ring-1 ring-black"
          style={{ left: `${hsv.saturation * 100}%`, top: `${(1 - hsv.value) * 100}%`, backgroundColor: color }} />
      </div>
      <label className="flex items-center gap-2 text-xs text-navy-200">
        Hue
        <input type="range" min={0} max={359} value={Math.round(hsv.hue) % 360}
          className="color-picker-hue min-w-0 flex-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-purple"
          onChange={event => selectColor({ ...hsv, hue: event.target.valueAsNumber })} />
      </label>
      <div className="flex items-center gap-2 text-xs text-navy-200">
        <label htmlFor={hexId}>Hex</label>
        <input id={hexId} className="input w-24 font-mono uppercase" spellCheck={false} maxLength={7}
          value={hexDraft ?? color} onChange={event => editHex(event.target.value)} onBlur={() => setHexDraft(null)}
          onKeyDown={event => { if (event.key === "Enter") onClose(); }} />
        <button type="button" className="btn-ghost btn-sm ml-auto" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

export function ColorPicker({ label, value, primaryColor, open, onToggle, onChange }: {
  label: string;
  value: string;
  primaryColor?: string;
  open: boolean;
  onToggle: () => void;
  onChange: (value: string) => void;
}) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    onToggle();
    trigger.current?.focus();
  }

  return (
    <div className="text-sm" onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    }}>
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined}
        className="input flex w-full items-center gap-2 text-left hover:border-navy-400 focus-visible:border-accent-purple"
        onClick={onToggle}>
        <span aria-hidden="true" className="h-5 w-5 shrink-0 rounded border border-white/25" style={{ backgroundColor: value }} />
        <span>{label}</span>
        <span className="ml-auto font-mono text-xs uppercase text-navy-200">{value}</span>
      </button>
      {open && (
        <div id={panelId}>
          <ColorControls color={value} primaryColor={primaryColor} onChange={onChange} onClose={close} />
        </div>
      )}
    </div>
  );
}
