/**
 * Reads the built site the way a search engine does and stops on what would hurt it there: missing or doubled titles,
 * dead links, pictures without a description, pages outside the sitemap.
 * With --live it also stops when something in src/config.ts has to be filled in before the site is public.
 */
import { Glob } from "bun";
import { address, contact, links, siteUrl } from "../src/config";

const dist = `${new URL("..", import.meta.url).pathname}dist/`;
const HOST_LIMIT = 100 * 2 ** 20; // GitHub takes no larger file
const problems: string[] = [];
const files = new Set<string>();
for await (const f of new Glob("**/*").scan(dist)) {
  files.add(f);
  if (Bun.file(dist + f).size > HOST_LIMIT) problems.push(`${f}: larger than the 100 MB that the host allows`);
}

interface Read { path: string; title: string; description: string; h1: number; hidden: boolean; canonical: string; ids: Set<string>; targets: string[]; data: string }

async function read(file: string): Promise<Read> {
  const page: Read = { path: `/${file.replace(/(index)?\.html$/, "")}`, title: "", description: "", h1: 0, hidden: false, canonical: "", ids: new Set(), targets: [], data: "" };
  const at = (name: string) => ({ element: (e: HTMLRewriterTypes.Element) => { const v = e.getAttribute(name); if (v) page.targets.push(v); } });
  await new HTMLRewriter()
    .on("head > title", { text: (t) => { page.title += t.text; } })
    .on('meta[name="description"]', { element: (e) => { page.description = e.getAttribute("content") ?? ""; } })
    .on('meta[name="robots"]', { element: (e) => { page.hidden = e.getAttribute("content")!.includes("noindex"); } })
    .on('link[rel="canonical"]', { element: (e) => { page.canonical = e.getAttribute("href")!; } })
    .on('meta[property="og:image"]', at("content"))
    .on('script[type="application/ld+json"]', { text: (t) => { page.data += t.text; } })
    .on("h1", { element: () => { page.h1++; } })
    .on("[id]", { element: (e) => { page.ids.add(e.getAttribute("id")!); } })
    .on("[href]", at("href")).on("[src]", at("src")).on("[data-src]", at("data-src"))
    .on("[srcset]", { element: (e) => { page.targets.push(...e.getAttribute("srcset")!.split(", ").map((s) => s.split(" ")[0]!)); } })
    .on("img", { element: (e) => { if (!e.hasAttribute("alt")) problems.push(`${page.path}: picture without alt text: ${e.getAttribute("src")}`); } })
    .transform(new Response(Bun.file(dist + file))).text();
  return page;
}

const pages = await Promise.all([...files].filter((f) => f.endsWith(".html")).map(read));
if (!files.has("index.html")) problems.push("dist/ holds no finished build");
const byPath = new Map(pages.map((p) => [p.path, p]));
const decode = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const seen = new Map<string, string>();
const mapped = new Set<string>();
for (const f of files) if (/^sitemap-\d+\.xml$/.test(f)) for (const [, loc] of (await Bun.file(dist + f).text()).matchAll(/<loc>(.*?)<\/loc>/g)) mapped.add(loc!);

for (const p of pages) {
  const say = (s: string) => problems.push(`${p.path}: ${s}`);
  if (p.h1 !== 1) say(`${p.h1} main headings, should be 1`);
  const words = [...p.data.matchAll(/"(https?:[^"]+)"/g)].map((m) => m[1]!);
  try { if (p.data) JSON.parse(p.data); } catch { say("the structured data is not valid JSON"); }
  for (const t of new Set([...p.targets, ...words])) {
    if (/^(mailto|data):/.test(t)) continue;
    const url = new URL(decode(t), siteUrl + p.path);
    if (url.origin !== new URL(siteUrl).origin) continue;
    const goal = byPath.get(url.pathname);
    if (!goal && !files.has(decodeURIComponent(url.pathname.slice(1)))) say(`dead link: ${t}`);
    else if (goal && url.hash && !p.data.includes(t) && !goal.ids.has(url.hash.slice(1))) say(`no such place on the page: ${t}`);
  }
  if (p.path === "/404") continue;
  const title = decode(p.title), text = decode(p.description);
  if (title.length < 25 || title.length > 70) say(`title has ${title.length} characters, should be 25 to 70`);
  if (text.length < 110 || text.length > 160) say(`description has ${text.length} characters, should be 110 to 160`);
  for (const s of [title, text]) {
    if (seen.has(s)) say(`same title or description as ${seen.get(s)}`);
    seen.set(s, p.path);
  }
  const full = new URL(p.path, siteUrl).href;
  if (!mapped.delete(full)) say("not in the sitemap");
  if (address ? p.hidden || p.canonical !== full : !p.hidden) say("wrong robots or canonical tag");
}
for (const url of mapped) problems.push(`sitemap: ${url} is not a page`);

const open = [
  !address && "address: the public address of the site",
  address && !address.startsWith("https://") && "address: it has to start with https://",
  links.shop && !contact.name && "contact.name: a site that sells must say who runs it",
  links.shop && !contact.email && "contact.email: a site that sells must say where people can write to",
  links.shop && !contact.postal && "contact.postal: a site that sells must show a postal address",
].filter((s) => typeof s === "string");

console.log(`${pages.length} pages, ${files.size} files: ${problems.length ? `${problems.length} problems` : "no problems"}`);
for (const p of problems) console.log(`  ${p}`);
if (open.length) console.log(`Fill in src/config.ts before the site goes live:\n${open.map((s) => `  ${s}`).join("\n")}`);
process.exit(problems.length || (process.argv.includes("--live") && open.length) ? 1 : 0);
