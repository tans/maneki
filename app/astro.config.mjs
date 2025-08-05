// @ts-check
import { defineConfig } from "astro/config";
import dotenv from "dotenv";
import node from "@astrojs/node";
import react from "@astrojs/react";
import remarkToc from "remark-toc";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";

import tailwindcss from "@tailwindcss/vite";

let parsedEnv = dotenv.config({ path: "../.env" }).parsed;

// https://astro.build/config
export default defineConfig({
  markdown: {
    remarkPlugins: [[remarkToc, { heading: "contents" }]],
    rehypePlugins: [
      rehypeSlug,
      [rehypeAutolinkHeadings, { behavior: "append" }],
    ],
  },

  base: parsedEnv?.HOME_PAGE || "/",
  output: "server",
  adapter: node({
    mode: "standalone",
  }),
  server: { port: 25715 },
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    server: {
      allowedHosts: ["caidan2.com"],
      port: 25515,
    },
  },
});
