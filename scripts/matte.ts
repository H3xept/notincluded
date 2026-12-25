import sharp from "sharp";

type Raw = { data: Buffer; width: number; height: number };

const LIN = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const load = async (file: string, width: number): Promise<Raw> => {
  const { data, info } = await sharp(file).resize({ width }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};

/** Roughly perceived lightness; the offset stops near-black noise from counting as a colour. */
const tone = (v: number) => Math.cbrt(v + 0.012);

export interface Matte {
  image: Buffer;
  /** Bounding box of the item in shares of the picture. */
  box: { x: number; y: number; w: number; h: number };
}

/**
 * Cuts the everyday item out of the aligned pair. A shadow is the same colour, only darker (H = k * W);
 * the item is whatever cannot be explained that way.
 */
export async function matte(hero: string, without: string, width: number): Promise<Matte | null> {
  const [h, w] = await Promise.all([load(hero, width), load(without, width)]);
  const n = h.width * h.height;
  const score = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const hr = LIN[h.data[p]!]!, hg = LIN[h.data[p + 1]!]!, hb = LIN[h.data[p + 2]!]!;
    const wr = LIN[w.data[p]!]!, wg = LIN[w.data[p + 1]!]!, wb = LIN[w.data[p + 2]!]!;
    const k = Math.min(1.1, (hr * wr + hg * wg + hb * wb) / (wr * wr + wg * wg + wb * wb + 1e-4));
    score[i] = Math.hypot(tone(hr) - tone(k * wr), tone(hg) - tone(k * wg), tone(hb) - tone(k * wb));
  }

  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = score[i]! > 0.1 ? 1 : 0;
  keepLarge(solid, h.width, h.height, n * 0.0004);
  fillHoles(solid, h.width, h.height, n * 0.004);

  let x0 = h.width, y0 = h.height, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) if (solid[i]) {
    const x = i % h.width, y = (i / h.width) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;

  // half a pixel of softness and a slightly tightened edge keep the old backdrop out of the outline
  const soft = await sharp(Buffer.from(solid.map((v) => v * 255)), { raw: { width: h.width, height: h.height, channels: 1 } })
    .blur(1.1).linear(2, -160).raw().toColourspace("b-w").toBuffer();
  const rgba = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    rgba[i * 4] = h.data[i * 3]!; rgba[i * 4 + 1] = h.data[i * 3 + 1]!; rgba[i * 4 + 2] = h.data[i * 3 + 2]!; rgba[i * 4 + 3] = soft[i]!;
  }
  const pad = 2;
  const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
  const cw = Math.min(h.width, x1 + pad + 1) - left, ch = Math.min(h.height, y1 + pad + 1) - top;
  const image = await sharp(rgba, { raw: { width: h.width, height: h.height, channels: 4 } })
    .extract({ left, top, width: cw, height: ch }).webp({ quality: 84, alphaQuality: 90, effort: 6 }).toBuffer();
  return { image, box: { x: left / h.width, y: top / h.height, w: cw / h.width, h: ch / h.height } };
}

/** The pipeline's own picture of the item on transparency, cropped to what is visible. */
export async function crop(file: string): Promise<Matte> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3]! > 8) {
    const x = i % w, y = (i / w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const width = x1 - x0 + 1, height = y1 - y0 + 1;
  const image = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: x0, top: y0, width, height }).webp({ quality: 86, alphaQuality: 90, effort: 6 }).toBuffer();
  return { image, box: { x: x0 / w, y: y0 / h, w: width / w, h: height / h } };
}

/** Visits 4-connected regions of `value`; `visit` gets the pixels and whether the region touches the border. */
function regions(m: Uint8Array, w: number, h: number, value: number, visit: (px: Int32Array, border: boolean) => void) {
  const seen = new Uint8Array(m.length), stack = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (seen[s] || m[s] !== value) continue;
    let head = 0, tail = 0, border = false;
    stack[tail++] = s; seen[s] = 1;
    while (head < tail) {
      const i = stack[head++]!, x = i % w, y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      const push = (j: number) => { if (!seen[j] && m[j] === value) { seen[j] = 1; stack[tail++] = j; } };
      if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w);
    }
    visit(stack.subarray(0, tail), border);
  }
}

const keepLarge = (m: Uint8Array, w: number, h: number, min: number) =>
  regions(m, w, h, 1, (px) => { if (px.length < min) for (const i of px) m[i] = 0; });

const fillHoles = (m: Uint8Array, w: number, h: number, max: number) =>
  regions(m, w, h, 0, (px, border) => { if (!border && px.length < max) for (const i of px) m[i] = 1; });
