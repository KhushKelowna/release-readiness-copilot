/** Builds the static site into site/ from the committed policy, evidence, brief and history (REQ-SITE-001). */
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { build, type Plugin } from "esbuild";
import { briefFor } from "../src/lib/brief/brief.ts";
import { decide, VERDICT_LABEL } from "../src/lib/decide.ts";
import type { PageData } from "../src/site/main.ts";
import { renderPage } from "../src/site/render.ts";
import { loadBrief, loadEvidence, loadHistory, loadPolicy } from "./load.ts";

// The options let the browser tests build from their own data at a fixed time.
const { values } = parseArgs({ options: { data: { type: "string", default: "data" }, out: { type: "string", default: "site" }, now: { type: "string" } } });
const OUT = values.out;
const [policy, evidence, brief, history] = await Promise.all([loadPolicy(), loadEvidence(values.data), loadBrief(values.data), loadHistory(values.data)]);
const now = values.now ? new Date(values.now) : new Date();
const decision = decide(policy, evidence, now);

/** zod ships its messages in 50 languages. The page shows none of them, so they stay out of the download. */
const withoutLocales: Plugin = {
  name: "without-zod-locales",
  setup(b) {
    b.onLoad({ filter: /zod[\\/]v4[\\/]locales[\\/]index\.js$/ }, () => ({ contents: "export {};" }));
  },
};

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await build({ entryPoints: ["src/site/main.ts"], outfile: `${OUT}/app.js`, bundle: true, minify: true, format: "iife", target: "es2022", legalComments: "none", logLevel: "warning", plugins: [withoutLocales] });
await copyFile("src/site/style.css", `${OUT}/style.css`);
await copyFile("src/site/fonts/archivo.woff2", `${OUT}/archivo.woff2`);
const version = createHash("sha256").update(await readFile(`${OUT}/app.js`)).update(await readFile(`${OUT}/style.css`)).digest("hex").slice(0, 10);

const data: PageData = { policy, evidence, brief };
await writeFile(`${OUT}/index.html`, renderPage({ policy, decision, written: briefFor(decision, brief), history, today: now.toISOString().slice(0, 10), data, version }));
console.log(`${OUT}/index.html: ${VERDICT_LABEL[decision.verdict]}, from the check of ${evidence.checkedAt}`);
