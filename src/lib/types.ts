export interface Seo { title: string; description: string }

export interface ObjectData {
  slug: string;
  collection: string;
  /** The role an everyday thing is hired for ("broom" for a toothbrush); null where the thing plays itself. */
  job: string | null;
  name: string;
  missing: string;
  equation: [string, string];
  /** What it is in plain words, with its article: "a phone stand for your desk". */
  kind: string;
  tagline: string;
  story: string;
  how: string;
  /** Which everyday things fit. */
  fits: string;
  size: string;
  /** What a buyer must know: limits, care, safety. */
  notes: string[];
  seo: Seo;
  mount: string;
  color: { name: string; hex: string; filament: string };
  backdrop: string;
  price_eur: number;
  /** The thing from home, with its article: "any adult sock". */
  everyday: string;
  assembly: string[];
  hardware: string | null;
  /** A real print of it works. */
  printed: boolean;
  images: Record<string, { width: number; height: number }>;
  clip: boolean;
  zip: { file: string; mb: number };
  print: { time_h: number; filament_g: number; parts: number };
  /** Camera of the main picture in degrees; the 3D view starts there. */
  view: { az: number; el: number };
  /** Where parts go when the missing item no longer holds them: GLB node name to a column-major matrix. */
  without?: Record<string, number[]>;
}

/** Written by scripts/derive.ts. Lengths are shares of the 4:5 picture. */
export interface Derived {
  item: null | {
    box: { x: number; y: number; w: number; h: number };
    width: number;
    height: number;
    half: number;
    /** Resting place in a list; `open` is the larger size used where there is room for it, `openY` its height there. */
    rest: { x: number; y: number; turn: number; scale: number; open: number; openY: number };
  };
  edges: { left: string[]; right: string[]; bottom: string[] };
  tones: Record<"base" | "field" | "ink" | "header" | "menu" | "pale" | "deep" | "onBase" | "onField", string>;
  /** Laid over the backdrop behind text. */
  veil: string;
  /** The text colour is readable beside the right edge of the picture without a veil. */
  textRight: boolean;
  /** Behind the name and the menu at the top of the picture; transparent where the text is readable without. */
  shades: Record<"header" | "menu", string>;
  has: { model: boolean };
}
