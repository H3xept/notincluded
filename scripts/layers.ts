import { readFile } from "node:fs/promises";

/** Reads positions and triangles of the largest printed part from a GLB (Y up, metres). */
async function largestPart(file: string) {
  const b = await readFile(file);
  const len = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + len).toString()) as {
    nodes: { name: string; mesh: number; matrix?: number[] }[];
    meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
    accessors: { bufferView: number; byteOffset?: number; count: number }[];
    bufferViews: { byteOffset?: number }[];
  };
  const bin = 20 + len + 8;
  const at = (i: number) => { const a = g.accessors[i]!; return { start: bin + (g.bufferViews[a.bufferView]!.byteOffset ?? 0) + (a.byteOffset ?? 0), count: a.count }; };
  let best: { v: Float64Array; f: Uint32Array; size: number } | null = null;
  for (const n of g.nodes) {
    if (!n.name.startsWith("part:") || n.mesh === undefined) continue;
    const p = g.meshes[n.mesh]!.primitives[0]!, vs = at(p.attributes.POSITION), fs = at(p.indices);
    const m = n.matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const v = new Float64Array(vs.count * 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < vs.count; i++) {
      const [x, y, z] = [0, 4, 8].map((o) => b.readFloatLE(vs.start + i * 12 + o)) as [number, number, number];
      for (let k = 0; k < 3; k++) {
        const q = m[k]! * x + m[4 + k]! * y + m[8 + k]! * z + m[12 + k]!;
        v[i * 3 + k] = q; lo[k] = Math.min(lo[k]!, q); hi[k] = Math.max(hi[k]!, q);
      }
    }
    const f = new Uint32Array(fs.count);
    for (let i = 0; i < fs.count; i++) f[i] = b.readUInt32LE(fs.start + i * 4);
    const size = (hi[0]! - lo[0]!) * (hi[1]! - lo[1]!) * (hi[2]! - lo[2]!);
    if (!best || size > best.size) best = { v, f, size };
  }
  return best!;
}

/** Outlines of evenly spaced slices, drawn as a stack seen from above at an angle. */
export async function sliceStack(file: string, printedOnBack: boolean, count = 30) {
  const { v, f } = await largestPart(file);
  const n = v.length / 3;
  // bed coordinates in mm: a on the bed to the right, b on the bed away from the viewer, h up
  const P = new Float64Array(n * 3);
  let hMin = 1e9, hMax = -1e9;
  for (let i = 0; i < n; i++) {
    const x = v[i * 3]! * 1000, y = v[i * 3 + 1]! * 1000, z = v[i * 3 + 2]! * 1000;
    P[i * 3] = x; P[i * 3 + 1] = printedOnBack ? y : -z;
    const h = (P[i * 3 + 2] = printedOnBack ? z : y);
    hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
  }
  const paths: string[] = [];
  const box = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  const SCALE = 5, SQUASH = 0.62, LIFT = 1.15;
  for (let l = 0; l < count; l++) {
    const h = hMin + ((l + 0.5) / count) * (hMax - hMin) + 1e-5;
    const next = new Map<number, number[]>(), pt = new Map<number, [number, number]>();
    const cross = (i: number, j: number) => {
      const [a, b] = i < j ? [i, j] : [j, i], key = a * n + b;
      if (!pt.has(key)) {
        const t = (h - P[a * 3 + 2]!) / (P[b * 3 + 2]! - P[a * 3 + 2]!);
        const x = P[a * 3]! + t * (P[b * 3]! - P[a * 3]!), y = P[a * 3 + 1]! + t * (P[b * 3 + 1]! - P[a * 3 + 1]!);
        pt.set(key, [x * SCALE, -(y * SQUASH + (h - hMin) * LIFT) * SCALE]);
      }
      return key;
    };
    for (let t = 0; t < f.length; t += 3) {
      const tri = [f[t]!, f[t + 1]!, f[t + 2]!], up = tri.map((i) => P[i * 3 + 2]! > h);
      const ends: number[] = [];
      for (let e = 0; e < 3; e++) if (up[e] !== up[(e + 1) % 3]) ends.push(cross(tri[e]!, tri[(e + 1) % 3]!));
      if (ends.length === 2) for (const [p, q] of [[ends[0]!, ends[1]!], [ends[1]!, ends[0]!]] as const) next.set(p, [...(next.get(p) ?? []), q]);
    }
    let d = "";
    const seen = new Set<number>();
    for (const start of next.keys()) {
      if (seen.has(start)) continue;
      const loop: [number, number][] = [];
      for (let at: number | undefined = start; at !== undefined && !seen.has(at); at = next.get(at)!.find((k) => !seen.has(k))) { seen.add(at); loop.push(pt.get(at)!); }
      const thin = simplify(loop, 1.1);
      if (thin.length < 4) continue;
      for (const [x, y] of thin) { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y); }
      d += "M" + thin.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join("L") + "Z";
    }
    if (d) paths.push(d);
  }
  const pad = 4;
  return { paths, box: [box.x0 - pad, box.y0 - pad, box.x1 - box.x0 + 2 * pad, box.y1 - box.y0 + 2 * pad].map(Math.round).join(" ") };
}

/** Ramer-Douglas-Peucker. */
function simplify(p: [number, number][], eps: number): [number, number][] {
  if (p.length < 3) return p;
  const [ax, ay] = p[0]!, [bx, by] = p.at(-1)!, len = Math.hypot(bx - ax, by - ay);
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const [x, y] = p[i]!;
    const d = len < 1e-6 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len;
    if (d > far) { far = d; at = i; }
  }
  return far <= eps ? [p[0]!, p.at(-1)!] : [...simplify(p.slice(0, at + 1), eps).slice(0, -1), ...simplify(p.slice(at), eps)];
}
