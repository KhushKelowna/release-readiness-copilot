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

const DATA_DIR = "data";
export const EVIDENCE_FILE = `${DATA_DIR}/evidence.json`;

export async function loadEvidence(dir = DATA_DIR): Promise<Evidence> {
  return parseEvidence(JSON.parse(await readFile(`${dir}/evidence.json`, "utf8")));
}

export const BRIEF_FILE = `${DATA_DIR}/brief.json`;
export const HISTORY_FILE = `${DATA_DIR}/history.json`;

/** Null when the file does not exist yet. A file that exists has to be valid. */
async function optional(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? null : JSON.parse(text);
}

export async function loadBrief(dir = DATA_DIR): Promise<StoredBrief | null> {
  const raw = await optional(`${dir}/brief.json`);
  return raw === null ? null : parseStoredBrief(raw);
}

export async function loadHistory(dir = DATA_DIR): Promise<Day[]> {
  const raw = await optional(`${dir}/history.json`);
  return raw === null ? [] : parseHistory(raw);
}
