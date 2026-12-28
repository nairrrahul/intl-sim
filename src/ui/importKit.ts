import { isCustomKitSvg, KIT_FRAME, kitViewBox, MAX_KIT_BYTES } from "../engine/nations/customKit";
import { svgImageUrl } from "./jerseyImage";

function normalizeSvg(source: string) {
  if (/<!ENTITY/i.test(source)) throw new Error("Choose a self-contained SVG without XML entities.");
  const parser = new DOMParser();
  const doc = parser.parseFromString(source, "image/svg+xml");
  const root = doc.documentElement;
  if (doc.querySelector("parsererror") || root.localName !== "svg" ||
    (root.namespaceURI && root.namespaceURI !== "http://www.w3.org/2000/svg")) {
    throw new Error("This file could not be read as an SVG.");
  }
  const box = kitViewBox(root.getAttribute("viewBox"), root.getAttribute("width"), root.getAttribute("height"));
  // Keep the original coordinate system, including nonzero origins, inside the standard kit frame.
  root.setAttribute("viewBox", box);
  root.setAttribute("width", "56");
  root.setAttribute("height", "70");
  root.removeAttribute("x");
  root.removeAttribute("y");
  if (root instanceof SVGSVGElement) {
    root.style.removeProperty("width");
    root.style.removeProperty("height");
  }
  // Text is supplied by the kit preview. Discard editor metadata and embedded lettering.
  root.querySelectorAll("metadata, namedview, text, tspan, textPath").forEach(node => node.remove());
  const drawing = new XMLSerializer().serializeToString(root);
  const framed = KIT_FRAME + drawing + "</svg>";
  if (!isCustomKitSvg(framed)) {
    throw new Error("Choose a static SVG without scripts, animations or external references.");
  }
  return framed;
}

/** Suggest the most frequent colors, grouping nearby shades and skipping transparent pixels. */
function kitColors(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = 80;
  canvas.height = 100;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const colors = new Map<number, { rgb: number; count: number }>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const rgb = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    const key = rgb & 0xf0f0f0;
    const entry = colors.get(key) ?? { rgb, count: 0 };
    entry.count += pixels[i + 3];
    colors.set(key, entry);
  }
  const [primary, secondary = primary] = [...colors.values()].sort((a, b) => b.count - a.count)
    .slice(0, 2).map(({ rgb }) => "#" + rgb.toString(16).padStart(6, "0"));
  if (!primary) throw new Error("The SVG has no visible artwork. Add a design without text.");
  return { primary, secondary };
}

export async function importKit(file: File) {
  if (!/\.svg$/i.test(file.name)) throw new Error("Choose an .svg file.");
  if (file.size > MAX_KIT_BYTES) throw new Error("Choose an SVG of 2 MB or less.");
  const customSvg = normalizeSvg(await file.text());
  const image = new Image();
  image.src = svgImageUrl(customSvg);
  try {
    await image.decode();
  } catch {
    throw new Error("The browser could not display this SVG. Try exporting it as a plain SVG.");
  }
  return { style: "custom", customSvg, ...kitColors(image) };
}
