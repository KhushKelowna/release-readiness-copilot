/** File I/O shared by the scripts. */
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { parseStoredBrief, type StoredBrief } from "../src/lib/brief/brief.ts";
import { parseEvidence, type Evidence } from "../src/lib/evidence.ts";
import { parseHistory, type Day } from "../src/lib/history.ts";
import { checkPolicy, type Policy } from "../src/lib/policy.ts";

export async function loadPolicy(): Promise<Policy> {
  const { policy, problems } = checkPolicy(parse(await readFile("release-policy.yaml", "utf8")));
  if (!policy) throw new Error(`release-policy.yaml is not valid:\n${problems.join("\n")}`);
  return policy;
}

export const EVIDENCE_FILE = "data/evidence.json";

export async function loadEvidence(): Promise<Evidence> {
  return parseEvidence(JSON.parse(await readFile(EVIDENCE_FILE, "utf8")));
}

export const BRIEF_FILE = "data/brief.json";
export const HISTORY_FILE = "data/history.json";

/** Null when the file does not exist yet. A file that exists has to be valid. */
async function optional(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? null : JSON.parse(text);
}

export async function loadBrief(): Promise<StoredBrief | null> {
  const raw = await optional(BRIEF_FILE);
  return raw === null ? null : parseStoredBrief(raw);
}

export async function loadHistory(): Promise<Day[]> {
  const raw = await optional(HISTORY_FILE);
  return raw === null ? [] : parseHistory(raw);
}
