import objectsJson from "../data/objects.json";
import collectionsJson from "../data/collections.json";
import derivedJson from "../data/derived.json";
import { example as shown } from "../data/example";
import { siteUrl } from "../config";
import type { Derived, ObjectData, Seo } from "./types";

/** `noun` is the word in "... not included": the role where the thing is hired for one, else the thing itself. */
export type Item = ObjectData & Derived & { noun: string };

export interface Collection { slug: string; name: string; line: string; about: string; seo: Seo; url: string; objects: Item[] }

const derived = derivedJson as unknown as Record<string, Derived>;

/** All finished objects, in the order the pipeline exports them. */
export const objects: Item[] = (objectsJson as unknown as ObjectData[]).map((o) => ({
  ...o,
  ...derived[o.slug]!,
  noun: capital(o.job ?? o.equation[1]),
  hardware: o.hardware && typeset(o.hardware),
  everyday: typeset(o.everyday),
  assembly: o.assembly.map(typeset),
}));

/** Newest first. A collection appears as soon as it has a finished object. */
export const collections: Collection[] = collectionsJson
  .map((c) => ({ ...c, url: `/collections/${c.slug}`, objects: objects.filter((o) => o.collection === c.slug) }))
  .filter((c) => c.objects.length > 0);

export const example = objects.find((o) => o.slug === shown)!;

/** A path as a full address, for link previews and search engines. */
export const absolute = (path: string) => new URL(path, siteUrl).href;

export function capital(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const picture = (o: Item, name: string) => {
  const url = `/objects/${o.slug}/${name}`;
  return { src: `${url}-800.webp`, srcset: `${url}-800.webp 800w, ${url}-1600.webp 1600w`, ...o.images[name]! };
};

export const zipUrl = (o: Item) => `/objects/${o.slug}/${o.zip.file}`;

/** Print time to the half hour: 3.86 -> "4 hours", 1.6 -> "1.5 hours" */
export const hours = (h: number) => plural(Math.max(1, Math.round(h * 2) / 2), "hour");

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
export const spell = (n: number) => NUMBERS[n] ?? String(n);
/** ["a", "b", "c"] -> "a, b and c" */
export const inWords = (list: string[]) => new Intl.ListFormat("en-GB").format(list);
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "6-8 mm" with the dash that a reader expects. */
function typeset(s: string) {
  return s.replace(/(\d)-(?=\d)/g, "$1–");
}

const gradient = (dir: string, stops: string[]) => `linear-gradient(${dir},${stops.join(",")})`;

/** The colours of one object as custom properties. */
export function toneStyle(o: Item) {
  return Object.entries(o.tones).map(([k, v]) => `--${k}:${v}`).join(";");
}

/** Tones plus the edge colours that continue a picture into the space around it. */
export function fieldStyle(o: Item) {
  const { left, right, bottom } = o.edges;
  return [
    toneStyle(o),
    `--veil:${o.veil}`,
    `--edge-top:${gradient("to right", [o.edges.left[0]!, o.edges.right[0]!])}`,
    `--edge-left:${gradient("to bottom", left)}`,
    `--edge-right:${gradient("to bottom", right)}`,
    `--beside-left:url(/derived/${o.slug}/left.webp)`,
    `--beside-right:url(/derived/${o.slug}/right.webp)`,
    `--edge-bottom:${gradient("to right", bottom)}`,
    `--corner-left:${left.at(-1)}`,
    `--corner-right:${right.at(-1)}`,
  ].join(";");
}
