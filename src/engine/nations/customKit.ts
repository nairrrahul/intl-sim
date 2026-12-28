export const KIT_FRAME = '<svg xmlns="http://www.w3.org/2000/svg" width="56mm" height="70mm" viewBox="0 0 56 70">';
export const MAX_KIT_BYTES = 2 * 1024 * 1024;

/** A kit file can also arrive through a JSON export. Only accept our framed, static image format.
 * Always render as an image, never as inline markup. */
export function isCustomKitSvg(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_KIT_BYTES
    && value.startsWith(KIT_FRAME + "<svg ") && value.endsWith("</svg></svg>")
    && !/<(?:!DOCTYPE|!ENTITY|\?|(?:[\w.-]+:)?(?:script|foreignObject|animate\w*|set|text|tspan|textPath)\b)/i.test(value)
    && !/\son[\w.-]+\s*=|@import\b|\burl\(\s*["']?(?!["'#\s])|(?:\s|:)href="(?!#|data:image\/(?:png|jpeg|webp);base64,)/i.test(value);
}

/** A viewBox supplies the drawing coordinates. For SVGs without one, use absolute CSS lengths. */
export function kitViewBox(viewBox: string | null, width: string | null, height: string | null): string {
  const units: Record<string, number> = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16 };
  function pixels(length: string | null) {
    const match = length?.trim().match(/^(\d*\.?\d+(?:e[+-]?\d+)?)(px|mm|cm|in|pt|pc)?$/i);
    return match ? Number(match[1]) * units[match[2]?.toLowerCase() ?? "px"] : NaN;
  }
  const box = viewBox === null ? [0, 0, pixels(width), pixels(height)]
    : viewBox.trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    throw new Error("The SVG needs a valid viewBox or a width and height.");
  }
  if (Math.abs(box[2] / box[3] - 4 / 5) > 0.000001) {
    throw new Error("Choose a portrait SVG with a 4:5 aspect ratio, such as 800 × 1000.");
  }
  return box.join(" ");
}
