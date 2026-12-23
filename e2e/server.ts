/** Builds the site from synthetic evidence into .cache/ and serves it for the browser tests. */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { briefFacts, type StoredBrief } from "../src/lib/brief/brief.ts";
import { decide } from "../src/lib/decide.ts";
import { addDay } from "../src/lib/history.ts";
import { NOW, policy, withData } from "../src/test/fixtures.ts";

const DATA = ".cache/e2e-data";
const OUT = ".cache/e2e-site";
const TYPES: Record<string, string> = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2" };

const evidence = withData("smoke", { result: "failure" });
// A project name that tries to break out of the page (REQ-SITE-005).
if (evidence.facts.radar.collected) evidence.facts.radar.data.emptyProjects = ["</script><img src=x onerror=alert(1)>"];
const decision = decide(policy(), evidence, NOW);
const brief: StoredBrief = {
  createdAt: "2026-12-23T11:05:00.000Z",
  modelUsed: "test",
  facts: briefFacts(decision),
  summary: "Synthetic brief for the browser tests.",
  risks: [{ gate: "smoke", risk: "Synthetic risk.", next: "Synthetic next step." }],
};
mkdirSync(DATA, { recursive: true });
writeFileSync(`${DATA}/evidence.json`, JSON.stringify(evidence));
writeFileSync(`${DATA}/brief.json`, JSON.stringify(brief));
writeFileSync(`${DATA}/history.json`, JSON.stringify(addDay([{ date: "2026-12-21", verdict: "go", blockers: [], candidate: "abc1234" }], decision)));
execFileSync("npx", ["tsx", "scripts/build-site.ts", "--data", DATA, "--out", OUT, "--now", NOW.toISOString()], { stdio: "inherit" });

createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const name = path === "/" ? "index.html" : path.slice(1);
  const type = TYPES[name.split(".").pop() ?? ""];
  try {
    if (!type || !/^[\w.-]+$/.test(name)) throw new Error("not a site file");
    const body = readFileSync(`${OUT}/${name}`);
    response.writeHead(200, { "content-type": type }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(4173);
