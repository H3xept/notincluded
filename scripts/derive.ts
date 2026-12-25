/**
 * Everything the pages need that can be computed from the exported pictures:
 * cut-outs of the everyday items, edge colours that let a picture run on into its field,
 * readable text colours, and the pictures for link previews.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { example as shown } from "../src/data/example";
import type { Derived } from "../src/lib/types";
import { contrast, fromOklch, hex, inkAndShade, inkAndVeil, inkOn, mix, parse, toOklch, worst, type Rgb } from "./colour";
import { sliceStack } from "./layers";
import { crop, matte } from "./matte";

const root = new URL("..", import.meta.url).pathname;
const src = `${root}public/objects`;
const out = `${root}public/derived`;
const STOPS = 12;

const read = async (name: string) => JSON.parse(await readFile(`${root}src/data/${name}.json`, "utf8"));
const objects: { slug: string; collection: string; name: string; mount: string; color: { hex: string }; backdrop: string }[] = await read("objects");
const collections: { slug: string }[] = await read("collections");

/** A leaf that runs out of the picture is not backdrop: where the hue jumps, the colour goes straight from the backdrop above to the one below. */
function backdropOnly(run: Rgb[]) {
  const ab = run.map((v) => { const { c, h } = toOklch(v); return [c * Math.cos(h), c * Math.sin(h)] as const; });
  const ranked = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.floor(values.length * share)]!;
  const a = ranked(ab.map((v) => v[0]), 0.5), b = ranked(ab.map((v) => v[1]), 0.5), near = Math.ceil(run.length * 0.02);
  const off = ab.map((v) => Math.hypot(v[0] - a, v[1] - b)), jumps = off.map((d) => d > Math.max(0.012, 3 * ranked(off, 0.7)));
  const good = run.map((_, i) => !jumps.slice(Math.max(0, i - near), i + near + 1).includes(true));
  return run.map((v, i) => {
    if (good[i]) return v;
    const up = good.lastIndexOf(true, i), down = good.indexOf(true, i);
    if (up < 0 || down < 0) return run[Math.max(up, down)] ?? v;
    return mix(run[up]!, run[down]!, (i - up) / (down - up));
  });
}

async function edges(file: string) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const at = (cx: number, cy: number): Rgb => {
    // the renderer leaves the outermost pixels a little darker, so stay clear of them
    const r = 3, rim = 8, inside = (c: number, size: number) => Math.min(size - 2 * r - rim, Math.max(rim, c - r));
    const x0 = inside(cx, w), y0 = inside(cy, h);
    const sum = [0, 0, 0];
    for (let y = y0; y < y0 + 2 * r; y++) for (let x = x0; x < x0 + 2 * r; x++) for (let c = 0; c < 3; c++) sum[c]! += data[(y * w + x) * 3 + c]!;
    return sum.map((v) => v / (4 * r * r)) as Rgb;
  };
  const walk = (f: (t: number) => Rgb, steps = STOPS) => Array.from({ length: steps }, (_, i) => f(i / (steps - 1)));
  const FINE = 20;
  const down = (x: number) => backdropOnly(walk((t) => at(x, Math.round(t * h)), (STOPS - 1) * FINE + 1)).filter((_, i) => i % FINE === 0);
  return {
    left: down(0),
    right: down(w),
    bottom: walk((t) => at(Math.round(t * w), h)),
  };
}

/** Where the item waits while it is not included: whole, at the bottom of the picture, smaller if it would hide the object. */
function rest(box: { x: number; y: number; w: number; h: number }) {
  const cx = box.x + box.w / 2, side = cx >= 0.5 ? 1 : -1, turn = 14 * side;
  const sin = Math.sin((14 * Math.PI) / 180), cos = Math.cos((14 * Math.PI) / 180);
  // the turned item in shares of the 4:5 frame
  const w = box.w * cos + box.h * 1.25 * sin, h = box.h * cos + box.w * 0.8 * sin;
  const scale = Math.min(1, 0.66 / w, 0.3 / h), edge = (w * scale) / 2 + 0.03;
  // beside a headline there is room for a larger one, but not below the picture
  const open = Math.min(1, 0.55 / w, 0.54 / h);
  return {
    x: Math.min(1 - edge, Math.max(edge, cx + 0.16 * side)),
    y: 0.98 - (h * scale) / 2,
    turn,
    scale,
    open,
    openY: Math.min(0.79, 0.97 - (h * open) / 2),
  };
}

const BESIDE = { width: 64, height: 400 };

/**
 * The backdrop beside a picture, as wide as whatever space there is: next to the picture its own outermost columns,
 * softer with every step away from it. A shadow that falls over the edge of the picture fades out; the horizon stays.
 */
async function beside(file: string, side: "left" | "right") {
  const { width: W, height: H } = BESIDE;
  const { width: w, height: h } = await sharp(file).metadata();
  const from = Math.round(w! * 0.005), cols = Math.round(w! * 0.025);
  const { data } = await sharp(file).removeAlpha()
    .extract({ left: side === "left" ? from : w! - from - cols, top: 0, width: cols, height: h! }).raw().toBuffer({ resolveWithObject: true });
  const rows = backdropOnly(Array.from({ length: H }, (_, y) => {
    const y0 = Math.floor((y / H) * h!), y1 = Math.floor(((y + 1) / H) * h!), sum = [0, 0, 0];
    for (let i = y0 * cols * 3; i < y1 * cols * 3; i++) sum[i % 3]! += data[i]!;
    return sum.map((v) => v / ((y1 - y0) * cols)) as Rgb;
  }));
  // a shadow has lighter backdrop both above and below it, a horizon only on one side
  const reach = Math.round(H * 0.5);
  const lightest = (from: number, to: number, c: number) => rows.slice(Math.max(0, from), to).reduce((m, v) => Math.max(m, v[c]!), 0);
  const bare = rows.map((_, y) => [0, 1, 2].map((c) => Math.min(lightest(y - reach, y + 1, c), lightest(y, y + reach, c))) as Rgb);
  const px = Buffer.alloc(W * H * 3);
  for (let x = 0; x < W; x++) {
    const away = side === "left" ? 1 - (x + 0.5) / W : (x + 0.5) / W;
    const sigma = 0.8 + 0.09 * H * away ** 1.5, r = Math.ceil(3 * sigma);
    const t = Math.min(1, away / 0.35), column = rows.map((v, y) => mix(v, bare[y]!, t * t * (3 - 2 * t)));
    const weight = Array.from({ length: r + 1 }, (_, d) => Math.exp(-(d * d) / (2 * sigma * sigma)));
    const total = 2 * weight.reduce((a, b) => a + b) - 1;
    for (let y = 0; y < H; y++) for (let c = 0; c < 3; c++) {
      let v = 0;
      for (let d = -r; d <= r; d++) v += column[Math.min(H - 1, Math.max(0, y + d))]![c]! * weight[Math.abs(d)]!;
      px[(y * W + x) * 3 + c] = Math.round(v / total);
    }
  }
  return { rows, image: sharp(px, { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true, effort: 6 }) };
}

const rgba = (c: Rgb, alpha: number) => `rgb(${c.map(Math.round).join(" ")} / ${alpha.toFixed(2)})`;

await rm(out, { recursive: true, force: true });
const result: Record<string, Derived> = {};

for (const o of objects) {
  const dir = `${out}/${o.slug}`, pic = (name: string) => `${src}/${o.slug}/${name}-1600.webp`;
  await mkdir(dir, { recursive: true });

  const cut = existsSync(pic("item")) ? await crop(pic("item")) : await matte(pic("hero"), pic("without"), 1600);
  let item: Derived["item"] = null;
  if (cut) {
    const meta = await sharp(cut.image).metadata();
    const width = meta.width!, height = meta.height!, half = Math.round(width / 2);
    await writeFile(`${dir}/item-${width}.webp`, cut.image);
    await sharp(cut.image).resize({ width: half }).webp({ quality: 82, effort: 6 }).toFile(`${dir}/item-${half}.webp`);
    item = { box: cut.box, width, height, half, rest: rest(cut.box) };
  }

  const e = await edges(pic("without"));
  const [left, right] = await Promise.all([beside(pic("without"), "left"), beside(pic("without"), "right")]);
  await Promise.all([left.image.toFile(`${dir}/left.webp`), right.image.toFile(`${dir}/right.webp`)]);
  const base = parse(o.color.hex), hue = toOklch(base);
  const field = parse(o.backdrop);
  const { ink, veil, alpha } = inkAndVeil([...left.rows, ...right.rows.slice(BESIDE.height * 0.15), ...e.bottom], hue, [left, right].flatMap((s) => s.rows.slice(BESIDE.height * 0.85)));
  // name top left and menu top right, on the bare backdrop
  const header = inkAndShade(e.left.slice(0, 2), hue), menu = inkAndShade(e.right.slice(0, 2), hue);
  const pale = fromOklch(0.955, Math.min(hue.c, 0.03), hue.h);
  const deep = fromOklch(0.24, Math.min(hue.c, 0.09), hue.h);
  // the plate picture and the 3D view sit on the plain backdrop colour
  const tones = {
    base, field, ink, header: header.ink, menu: menu.ink, pale, deep,
    onBase: inkOn(base, hue), onField: inkOn(field, hue),
  };
  if (contrast(pale, deep) < 7) throw new Error(`${o.slug}: pale and deep are too close`);

  // link preview: without on the left, with on the right
  const half = (name: string) => sharp(pic(name)).resize(600, 630, { fit: "cover", position: "centre" }).toBuffer();
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: o.backdrop } })
    .composite([{ input: await half("without"), left: 0, top: 0 }, { input: await half("hero"), left: 600, top: 0 }])
    .jpeg({ quality: 84, mozjpeg: true }).toFile(`${dir}/og.jpg`);

  result[o.slug] = {
    item,
    edges: { left: e.left.map(hex), right: e.right.map(hex), bottom: e.bottom.map(hex) },
    tones: Object.fromEntries(Object.entries(tones).map(([k, v]) => [k, hex(v)])) as Derived["tones"],
    veil: rgba(veil, alpha),
    // text on the right begins at the picture, where the veil has not come in yet
    textRight: worst(ink, right.rows.slice(BESIDE.height * 0.4)) >= 4.6,
    shades: { header: rgba(header.veil, header.alpha), menu: rgba(menu.veil, menu.alpha) },
    has: { model: existsSync(`${src}/${o.slug}/model.glb`) },
  };
  console.log(`derived ${o.slug}: item ${item ? `${Math.round(cut!.image.length / 1024)} kB` : "none"}, ink ${hex(ink)}, veil ${alpha.toFixed(2)}`);
}
// link preview of a collection: its first object large, the next four in a square
await mkdir(`${out}/collections`, { recursive: true });
for (const { slug } of collections) {
  const five = objects.filter((o) => o.collection === slug).slice(0, 5);
  if (five.length === 0) continue;
  const input = await Promise.all(five.map((o, i) =>
    sharp(`${src}/${o.slug}/hero-1600.webp`).resize(i ? 300 : five.length > 1 ? 600 : 1200, i ? 315 : 630, { fit: "cover" }).toBuffer()));
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: five[0]!.backdrop } })
    .composite(input.map((image, i) => ({ input: image, left: i ? 600 + 300 * ((i - 1) % 2) : 0, top: i > 2 ? 315 : 0 })))
    .jpeg({ quality: 84, mozjpeg: true }).toFile(`${out}/collections/${slug}.jpg`);
}

const example = objects.find((o) => o.slug === shown);
if (!example) throw new Error(`src/data/example.ts names ${shown}, which is not exported`);
await writeFile(`${root}src/data/layers.json`, JSON.stringify(await sliceStack(`${src}/${example.slug}/model.glb`, example.mount === "wall")));
// home screens and some search engines do not read an SVG icon
await sharp(await readFile(`${root}public/favicon.svg`), { density: 432 }).resize(180).png().toFile(`${out}/icon-180.png`);
await writeFile(`${root}src/data/derived.json`, JSON.stringify(result, null, 1));
