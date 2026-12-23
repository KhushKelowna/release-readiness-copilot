/**
 * Has Claude explain the saved evidence (REQ-BRF-001 to REQ-BRF-005). `npm run brief`.
 * Needs CLAUDE_CODE_OAUTH_TOKEN. Without it, or when the facts have not changed, nothing is called.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { briefFacts, briefFor, checkBrief, SYSTEM_PROMPT, type StoredBrief } from "../src/lib/brief/brief.ts";
import { checkModelEnv, cleanToken, claudeArgs, explainFailure, parseClaudeOutput, type ClaudeResult } from "../src/lib/brief/claude-cli.ts";
import { decide } from "../src/lib/decide.ts";
import { BRIEF_FILE, loadBrief, loadEvidence, loadPolicy } from "./load.ts";

const MODEL = process.env.BRIEF_MODEL ?? "sonnet";
const TIMEOUT_MS = 180_000;
const TRIES = 3;

async function ask(prompt: string): Promise<ClaudeResult> {
  // An empty folder, so no CLAUDE.md or project settings reach the model.
  const cwd = await mkdtemp(join(tmpdir(), "release-brief-"));
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn(process.env.CLAUDE_BIN ?? "claude", claudeArgs({ model: MODEL, systemPrompt: SYSTEM_PROMPT }), { cwd, env: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: cleanToken(process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "") }, stdio: ["pipe", "pipe", "inherit"] });
      let out = "";
      const timer = setTimeout(() => child.kill("SIGTERM"), TIMEOUT_MS);
      child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
      child.on("error", reject);
      child.on("close", () => {
        clearTimeout(timer);
        resolve(out);
      });
      child.stdin.end(prompt);
    });
    return parseClaudeOutput(stdout);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const [policy, evidence, saved] = await Promise.all([loadPolicy(), loadEvidence(), loadBrief()]);
  const decision = decide(policy, evidence, new Date());
  if (briefFor(decision, saved).by === "claude") {
    console.log("The saved brief still matches the evidence. Claude was not called.");
    return;
  }
  const env = checkModelEnv(process.env);
  if (!env.ok) {
    if (process.env.ANTHROPIC_API_KEY) throw new Error(env.message);
    console.log(`Skipped: ${env.message}`);
    return;
  }

  const facts = briefFacts(decision);
  let prompt = `Here are the facts.\n\n${facts}`;
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const result = await ask(prompt);
    if (!result.ok) throw new Error(explainFailure(result.message));
    const { brief, problems } = checkBrief(result.text, decision);
    if (brief) {
      const stored: StoredBrief = { createdAt: new Date().toISOString(), modelUsed: result.modelUsed, ...brief, facts };
      await writeFile(BRIEF_FILE, `${JSON.stringify(stored, null, 2)}\n`);
      console.log(`Brief written by ${result.modelUsed ?? MODEL} on attempt ${attempt}.\n\n${brief.summary}`);
      return;
    }
    console.log(`Attempt ${attempt} was rejected:\n${problems.map((p) => `- ${p}`).join("\n")}\n\n${result.text}\n`);
    prompt = `Here are the facts.\n\n${facts}\n\nYour last answer was rejected for these reasons. Fix them and answer again.\n${problems.map((p) => `- ${p}`).join("\n")}`;
  }
  throw new Error(`Claude's brief was rejected ${TRIES} times. The rules' own words are used instead.`);
}

await main().catch((error: unknown) => {
  // REQ-BRF-005: the page never waits for the model, so this warns instead of failing the refresh.
  console.log(`::warning::${error instanceof Error ? error.message : String(error)}`);
});
