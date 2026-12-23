/**
 * Answers "can we ship today?" in the terminal (REQ-CLI-001).
 *   npm run check                       read every source and print the call
 *   npm run check -- --saved            use data/evidence.json instead of the network
 *   npm run check -- --gate             exit 1 on no-go and 2 on not enough evidence
 *   npm run check -- --json             print the decision as JSON
 *   npm run check -- --write            save the evidence to data/evidence.json
 */
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { collectEvidence } from "../src/collect/collect.ts";
import { withRetry } from "../src/collect/http.ts";
import { decide } from "../src/lib/decide.ts";
import { exitCode, terminalReport } from "../src/lib/terminal.ts";
import { EVIDENCE_FILE, loadEvidence, loadPolicy } from "./load.ts";

const { values } = parseArgs({ options: { saved: { type: "boolean" }, gate: { type: "boolean" }, json: { type: "boolean" }, write: { type: "boolean" } } });
const policy = await loadPolicy();
const now = new Date();
const evidence = values.saved ? await loadEvidence() : await collectEvidence({ policy, fetch: withRetry(fetch, (ms) => sleep(ms)), now, token: process.env.GITHUB_TOKEN });
if (values.write) {
  await mkdir("data", { recursive: true });
  await writeFile(EVIDENCE_FILE, `${JSON.stringify(evidence, null, 2)}\n`);
}
const decision = decide(policy, evidence, now);
console.log(values.json ? JSON.stringify(decision, null, 2) : terminalReport(decision));
if (values.gate) process.exitCode = exitCode(decision.verdict);
