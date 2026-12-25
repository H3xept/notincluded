/** Advance widths of the display face (Special Gothic Expanded One) in hundredths of an em. */
const WIDTHS: Record<string, number> = {
  " ": 22, "-": 48, "'": 25, "&": 90, ".": 28, 0: 91, 1: 48, 2: 79, 3: 82, 4: 86, 5: 81, 6: 83, 7: 72, 8: 87, 9: 83,
  A: 90, B: 82, C: 90, D: 89, E: 76, F: 71, G: 94, H: 87, I: 32, J: 53, K: 82, L: 70, M: 120, N: 85, O: 91, P: 79, Q: 91, R: 81,
  S: 83, T: 80, U: 85, V: 90, W: 130, X: 90, Y: 95, Z: 83,
  a: 69, b: 78, c: 72, d: 78, e: 74, f: 56, g: 72, h: 72, i: 30, j: 30, k: 70, l: 30, m: 107, n: 72, o: 76, p: 78, q: 78, r: 51,
  s: 69, t: 57, u: 72, v: 71, w: 109, x: 65, y: 70, z: 67,
};
const SPACING = -2.5;

/** Width of a line in em, at the letter spacing of the headlines. */
export const em = (s: string) => [...s].reduce((sum, c) => sum + (WIDTHS[c] ?? 90) + SPACING, 0) / 100;

/** Width of the longer line when a text is set in two lines, or of the one line if it is a single word. */
export function inTwo(s: string) {
  const words = s.split(" ");
  return Math.min(em(s), ...words.slice(1).map((_, i) => Math.max(em(words.slice(0, i + 1).join(" ")), em(words.slice(i + 1).join(" ")))));
}
