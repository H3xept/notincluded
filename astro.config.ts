import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";
import { siteUrl } from "./src/config";

export default defineConfig({
  site: siteUrl,
  output: "static",
  // one address per page: /about, never /about/ or /about.html
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "always" },
  integrations: [sitemap()],
  devToolbar: { enabled: false },
});
