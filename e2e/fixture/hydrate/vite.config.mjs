// Builds this folder into dist/<its name>, rendered with react-dom/server. e2e/scripts/prepare.mjs also copies it as
// `react18`, with React 18 installed inside: there the same files get that version, on the server and in the browser.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { defineConfig } from "vite";

const here = import.meta.dirname;
const name = basename(here);

/** The HTML of the page. React warns through console.error, which here is a failure. */
async function serverHtml() {
  process.env.NODE_ENV = "development"; // Vite sets production, which has no warnings.
  const { app } = await import(pathToFileURL(join(here, "app.mjs")).href);
  const { renderToString } = createRequire(join(here, "app.mjs"))("react-dom/server");
  const warnings = [];
  const { error } = console;
  console.error = (...args) => warnings.push(args.join(" "));
  try {
    return renderToString(app(JSON.parse(readFileSync(join(here, "../public/sequence/manifest.json"), "utf8"))));
  } finally {
    console.error = error;
    if (warnings.length > 0) throw new Error(`React warned on the server:\n${warnings.join("\n")}`);
  }
}

export default defineConfig({
  base: `/${name}/`,
  publicDir: false,
  build: { outDir: `../dist/${name}`, emptyOutDir: true },
  // The development build of React reports what differs between the server's HTML and the browser's.
  define: { "process.env.NODE_ENV": JSON.stringify("development") },
  plugins: [{ name: "server-render", transformIndexHtml: async (html) => html.replace("<!--app-->", await serverHtml()) }],
});
