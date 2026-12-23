/** Synthetic evidence where every gate passes. Tests change one thing at a time. */
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import type { Evidence } from "../lib/evidence.ts";
import { exampleEvidence } from "../lib/scenarios.ts";
import { checkPolicy, type Policy } from "../lib/policy.ts";

export const NOW = new Date("2026-12-23T12:00:00Z");

export function rawPolicy(): unknown {
  return parse(readFileSync(new URL("../../release-policy.yaml", import.meta.url), "utf8"));
}

export function policy(): Policy {
  const { policy, problems } = checkPolicy(rawPolicy());
  if (!policy) throw new Error(problems.join("\n"));
  return policy;
}

/** checkedAt is 11:00 and every fact is from 06:00. */
export function healthy(): Evidence {
  return exampleEvidence(NOW);
}

/** Healthy evidence with one fact's data changed. */
export function withData<K extends keyof Evidence["facts"]>(name: K, data: Partial<Extract<Evidence["facts"][K], { collected: true }>["data"]>, at?: string): Evidence {
  const evidence = healthy();
  const fact = evidence.facts[name];
  if (!fact.collected) throw new Error(`${name} is not collected`);
  Object.assign(fact.data, data);
  if (at) fact.at = at;
  return evidence;
}

export function without(...names: (keyof Evidence["facts"])[]): Evidence {
  const evidence = healthy();
  for (const name of names) evidence.facts[name] = { collected: false, reason: "the source returned 500" };
  return evidence;
}
