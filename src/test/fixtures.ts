/** Synthetic evidence where every gate passes. Tests change one thing at a time. */
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import type { Evidence } from "../lib/evidence.ts";
import { checkPolicy, type Policy } from "../lib/policy.ts";

export const NOW = new Date("2026-12-23T12:00:00Z");
const RECENT = "2026-12-23T06:00:00Z";
const url = "https://github.com/KhushKelowna/example/actions/runs/1";
const SHA = "a".repeat(40);

export function rawPolicy(): unknown {
  return parse(readFileSync(new URL("../../release-policy.yaml", import.meta.url), "utf8"));
}

export function policy(): Policy {
  const { policy, problems } = checkPolicy(rawPolicy());
  if (!policy) throw new Error(problems.join("\n"));
  return policy;
}

export function healthy(): Evidence {
  const run = () => ({ collected: true as const, at: RECENT, url, data: { result: "success" } });
  return {
    checkedAt: "2026-12-23T11:00:00Z",
    facts: {
      candidate: { collected: true, at: RECENT, url, data: { sha: SHA, title: "feat: an example" } },
      appCi: run(),
      regression: { collected: true, at: RECENT, url, data: { result: "success", testedSha: SHA, changedSince: [] } },
      smoke: run(),
      mobile: run(),
      radar: { collected: true, at: RECENT, url, data: { tests: 100, scored: 80, flaky: [], emptyProjects: [] } },
      evalLive: run(),
      evals: { collected: true, at: RECENT, url, data: { answerPassRate: 0.9, agentPassRate: 1, agentForbiddenCalls: 0, judgeKappa: 0.7, judgeTrusted: true } },
      redteam: {
        collected: true,
        at: RECENT,
        url,
        data: { attacks: 60, succeeded: 0, critical: 0, safe: 20, safePassed: 20, errors: 0, limits: { maxAttackSuccessRate: 0.05, maxCriticalSucceeded: 0, minSafePassRate: 0.9, maxRunErrors: 0 } },
      },
      redteamLive: run(),
      scorecard: { collected: true, at: RECENT, url, data: { week: "2026-W52", redRepos: [], changeFailureRate: 0.05, p1Coverage: 0.6, p1Automated: 30, p1Designed: 50 } },
    },
  };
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
