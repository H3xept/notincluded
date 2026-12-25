/**
 * Everything to fill in before the site goes live. `bun run audit --live` lists what is missing.
 * A null value shows nothing on the pages. Fill it in and it appears everywhere it belongs.
 */

/** The public address. While it is null, the pages ask search engines to stay away. */
export const address: string | null = "https://notincluded.fyi";

/** Who runs the site. The About page and the footer show it. A site that sells must name all three. */
export const contact: Record<"name" | "email" | "postal", string | null> = {
  name: null,
  email: null,
  postal: null,
};

/** With a shop address, objects that are marked `printed: true` in their object.yaml show the price and a Buy button. */
export const links: Record<"shop" | "kofi" | "makerworld" | "printables" | "instagram" | "tiktok", string | null> = {
  shop: null,
  kofi: "https://ko-fi.com/notincluded",
  makerworld: null,
  printables: null,
  instagram: null,
  tiktok: null,
};

export const siteUrl = address ?? "http://localhost:4321";

export const licence = { name: "CC BY-NC-SA 4.0", url: "https://creativecommons.org/licenses/by-nc-sa/4.0/" };
