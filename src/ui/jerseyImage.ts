import type { JerseyConfig } from "../engine/nations/jerseys";
import { isCustomKitSvg } from "../engine/nations/customKit";

const patterns = import.meta.glob<string>("../images/jersey_patterns/*.svg", {
  eager: true, query: "?raw", import: "default"
});

export function svgImageUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function jerseyImage(config: Readonly<JerseyConfig>) {
  if (config.style === "custom") {
    return isCustomKitSvg(config.customSvg) ? svgImageUrl(config.customSvg) : null;
  }
  const source = patterns[`../images/jersey_patterns/${config.style}.svg`];
  if (!source) return null;
  const svg = source.replace(/#1c9551|#ff7f2a/gi, color =>
    color.toLowerCase() === "#1c9551" ? config.primary : config.secondary
  );
  return svgImageUrl(svg);
}
