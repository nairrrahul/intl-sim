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

// The kit sampler also works on touch devices and browsers without screen color capture.
function KitSampler({ image, onPick }: { image: string; onPick: (hex: string) => void }) {
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const EyeDropper = (window as Window & {
    EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> };
  }).EyeDropper;

  async function pickScreen() {
    if (!EyeDropper) return;
    try {
      const result = await new EyeDropper().open();
      onPick(result.sRGBHex);
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError("Screen sampling is unavailable. Pick a color from the kit.");
      }
    }
  }

  return (
    <div className="flex items-center gap-3 text-xs text-navy-200">
      <button type="button" className="relative w-32 shrink-0 cursor-crosshair overflow-hidden rounded-md"
        aria-label="Pick a color from the kit" onClick={event => {
          const surface = canvas.current!;
          const bounds = surface.getBoundingClientRect();
          const x = event.detail ? (event.clientX - bounds.left) / bounds.width : 0.5;
          const y = event.detail ? (event.clientY - bounds.top) / bounds.height : 0.5;
          const [r, g, b, a] = surface.getContext("2d")!.getImageData(
            Math.min(surface.width - 1, Math.floor(clamp(x) * surface.width)),
            Math.min(surface.height - 1, Math.floor(clamp(y) * surface.height)), 1, 1
          ).data;
          if (!a) return setError("Choose a colored area of the kit.");
          onPick("#" + [r, g, b].map(value => value.toString(16).padStart(2, "0")).join(""));
        }}>
        <canvas ref={canvas} width={256} height={320} className="block w-full" />
        <img hidden alt="" src={image} onLoad={event => {
          const surface = canvas.current!;
          const ctx = surface.getContext("2d")!;
          ctx.clearRect(0, 0, surface.width, surface.height);
          ctx.drawImage(event.currentTarget, 0, 0, surface.width, surface.height);
        }} />
      </button>
      <div className="space-y-2">
        <p>Pick a color from the kit.</p>
        {EyeDropper && <button type="button" className="btn-ghost btn-sm" onClick={pickScreen}>Pick from screen</button>}
        {error && <p role="alert" className="text-red-300">{error}</p>}
      </div>
    </div>
  );
}

function ColorControls({ color, primaryColor, sampleImage, onChange, onClose }: {
  color: string;
  primaryColor?: string;
  sampleImage: string | null;
  onChange: (color: string) => void;
  onClose: () => void;
}) {
  const [hsv, setHsv] = useState(() => fromHex(color));
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [sampling, setSampling] = useState(false);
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
      {sampling && sampleImage && <KitSampler image={sampleImage} onPick={hex => {
        selectColor(fromHex(hex, hsv.hue));
        setSampling(false);
      }} />}
      <div hidden={sampling} role="group" tabIndex={0}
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
      <div className="flex flex-wrap items-center gap-2 text-xs text-navy-200">
        <label htmlFor={hexId}>Hex</label>
        <input id={hexId} className="input w-24 font-mono uppercase" spellCheck={false} maxLength={7}
          value={hexDraft ?? color} onChange={event => editHex(event.target.value)} onBlur={() => setHexDraft(null)}
          onKeyDown={event => { if (event.key === "Enter") onClose(); }} />
        {sampleImage && <button type="button" aria-pressed={sampling}
          className={`btn-sm ${sampling ? "btn-primary" : "btn-ghost"}`}
          onClick={() => setSampling(!sampling)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m14 5 3-3a3 3 0 0 1 4 4l-3 3m-7-4 8 8m-6-6-10 10-1 5 5-1 10-10" />
          </svg>
          Eyedropper
        </button>}
        <button type="button" className="btn-ghost btn-sm ml-auto" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

export function ColorPicker({ label, value, primaryColor, sampleImage, open, onToggle, onChange }: {
  label: string;
  value: string;
  primaryColor?: string;
  sampleImage: string | null;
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
          <ColorControls color={value} primaryColor={primaryColor} sampleImage={sampleImage} onChange={onChange} onClose={close} />
        </div>
      )}
    </div>
  );
}
