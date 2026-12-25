export type Rgb = [number, number, number];

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
export const hex = (c: Rgb) => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");

const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => toLin(v / 255)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG 2 contrast ratio. */
export const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

export function toOklch(c: Rgb) {
  const [r, g, b] = c.map((v) => toLin(v / 255)) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

/** OKLCH to sRGB; chroma shrinks until the colour exists on a screen. */
export function fromOklch(L: number, C: number, h: number): Rgb {
  for (let c = C; ; c = c > 0.004 ? c * 0.92 : 0) {
    const a = c * Math.cos(h), b = c * Math.sin(h);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const lin = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (c === 0 || lin.every((v) => v > -0.0005 && v < 1.0005)) return lin.map((v) => toGam(Math.min(1, Math.max(0, v))) * 255) as Rgb;
  }
}

export const worst = (ink: Rgb, grounds: Rgb[]) => Math.min(...grounds.map((g) => contrast(ink, g)));

/** A dark or light tone of a hue that is readable (AA) on every given ground; black or white if no tone is; null if nothing is. */
function tryInk(grounds: Rgb[], hue: { c: number; h: number }): Rgb | null {
  const dark = [0.32, 0.28, 0.24, 0.2, 0.16].map((l) => fromOklch(l, Math.min(hue.c, 0.13), hue.h));
  const light = [0.93, 0.96, 0.985].map((l) => fromOklch(l, Math.min(hue.c, 0.05), hue.h));
  const all: Rgb[] = [...dark, ...light, [0, 0, 0], [255, 255, 255]];
  const pick = all.find((c) => worst(c, grounds) >= 4.7) ?? all.reduce((a, b) => (worst(b, grounds) > worst(a, grounds) ? b : a));
  return worst(pick, grounds) < 4.5 ? null : pick;
}

/** On one flat ground black or white is always readable: the worse case is 4.58. */
export const inkOn = (ground: Rgb, hue: { c: number; h: number }) => tryInk([ground], hue)!;

/** For small text on a stretch of backdrop: an ink, and a shade behind it where the backdrop crosses the middle greys. */
export function inkAndShade(grounds: Rgb[], hue: { c: number; h: number }) {
  const ink = tryInk(grounds, hue);
  return ink ? { ink, veil: grounds[0]!, alpha: 0 } : inkAndVeil(grounds, hue);
}

export const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i]! - v) * t) as Rgb;

/**
 * A studio backdrop runs from light to dark, so one text colour rarely suits all of it. This finds the text colour
 * and the thinnest veil of the same hue over the backdrop that together stay readable (AA) from end to end.
 * On `bare` grounds, where the veil has not come in yet, the text colour does it alone if any colour of the hue can.
 */
export function inkAndVeil(grounds: Rgb[], hue: { c: number; h: number }, bare: Rgb[] = []) {
  // the most colourful ink that needs no help on the bare grounds
  const pick = (chroma: number, ...tones: number[]) => {
    const inks = tones.map((l) => fromOklch(l, Math.min(hue.c, chroma), hue.h));
    return inks.find((c) => worst(c, bare) >= 4.6) ?? inks[0]!;
  };
  const pairs = [
    { ink: pick(0.13, 0.2, 0.17, 0.14, 0.11, 0), veil: fromOklch(0.84, Math.min(hue.c, 0.14), hue.h) },
    { ink: pick(0.03, 0.97, 0.985, 1), veil: fromOklch(0.3, Math.min(hue.c, 0.14), hue.h) },
  ];
  for (let alpha = 0; alpha <= 1; alpha += 0.04)
    for (const { ink, veil } of pairs)
      if (worst(ink, grounds.map((g) => mix(g, veil, alpha))) >= 4.6) return { ink, veil, alpha };
  throw new Error(`no readable text colour on ${grounds.map(hex).join(" ")}`);
}
