import type { JerseyConfig } from "../engine/nations/jerseys";

const patterns = import.meta.glob<string>("../images/jersey_patterns/*.svg", {
  eager: true, query: "?raw", import: "default"
});

export function jerseyImage(config: Readonly<JerseyConfig>) {
  const source = patterns[`../images/jersey_patterns/${config.style}.svg`];
  if (!source) return null;
  const svg = source.replace(/#1c9551|#ff7f2a/gi, color =>
    color.toLowerCase() === "#1c9551" ? config.primary : config.secondary
  );
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
