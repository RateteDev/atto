import { join } from "node:path";

const VECTOR = join(import.meta.dir, "..", "..", "android", "app", "src", "main", "res", "drawable", "ic_launcher.xml");

const ATTRIBUTES: Record<string, string> = {
  pathData: "d",
  fillColor: "fill",
  strokeColor: "stroke",
  strokeWidth: "stroke-width",
  strokeLineCap: "stroke-linecap",
  strokeLineJoin: "stroke-linejoin",
};

function color(value: string): string {
  const argb = /^#([0-9a-f]{2})([0-9a-f]{6})$/i.exec(value);
  if (!argb) return value;
  const [, alpha, rgb] = argb;
  if (alpha === "00") return "none";
  if (alpha?.toLowerCase() === "ff") return `#${rgb}`;
  throw new Error(`The app icon uses a translucent colour, which the web icon does not take: ${value}`);
}

export async function appIconSvg(): Promise<string> {
  const xml = await Bun.file(VECTOR).text();
  const box = /android:viewportWidth="([\d.]+)"\s+android:viewportHeight="([\d.]+)"/.exec(xml);
  if (!box) throw new Error(`The app icon has no viewport: ${VECTOR}`);
  const paths = [...xml.matchAll(/<path\s([^>]*?)\/>/g)].map(([, body]) => {
    const attributes = [...(body ?? "").matchAll(/android:(\w+)="([^"]*)"/g)].map(([, name, value]) => {
      const svg = ATTRIBUTES[name ?? ""];
      if (!svg || value === undefined) throw new Error(`The app icon has an attribute the web icon does not take: ${name}`);
      return `${svg}="${svg === "fill" || svg === "stroke" ? color(value) : value}"`;
    });
    return `<path ${attributes.join(" ")}/>`;
  });
  if (paths.length === 0) throw new Error(`The app icon has no path: ${VECTOR}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box[1]} ${box[2]}">${paths.join("")}</svg>`;
}
