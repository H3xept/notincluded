import type { APIRoute } from "astro";
import { address } from "../config";
import { absolute } from "../lib/objects";

/** Without a public address the pages carry "noindex", which a crawler must be allowed to read. */
export const GET: APIRoute = () => new Response(`User-agent: *\nAllow: /\n${address ? `\nSitemap: ${absolute("/sitemap-index.xml")}\n` : ""}`);
