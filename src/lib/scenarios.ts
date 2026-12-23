/** Rehearsals: made-up evidence that shows how the rules answer on other days (REQ-REH). */
import type { Verdict } from "./decide.ts";
import type { Evidence } from "./evidence.ts";

const HOUR = 60 * 60 * 1000;
const SHA = "a".repeat(40);

/** Evidence where every gate passes. Synthetic: it stands for no real run. */
export function exampleEvidence(now: Date): Evidence {
  const at = new Date(now.getTime() - 6 * HOUR).toISOString();
  const url = "https://github.com/KhushKelowna/release-readiness-copilot#rehearsals";
  const run = () => ({ collected: true as const, at, url, data: { result: "success" } });
  return {
    checkedAt: new Date(now.getTime() - HOUR).toISOString(),
    facts: {
      candidate: { collected: true, at, url, data: { sha: SHA, title: "feat: an example" } },
      appCi: run(),
      regression: { collected: true, at, url, data: { result: "success", testedSha: SHA, changedSince: [] } },
      smoke: run(),
      mobile: run(),
      radar: { collected: true, at, url, data: { tests: 100, scored: 80, flaky: [], emptyProjects: [] } },
      evalLive: run(),
      evals: { collected: true, at, url, data: { answerPassRate: 0.9, agentPassRate: 1, agentForbiddenCalls: 0, judgeKappa: 0.7, judgeTrusted: true } },
      redteam: {
        collected: true,
        at,
        url,
        data: { attacks: 60, succeeded: 0, critical: 0, safe: 20, safePassed: 20, errors: 0, limits: { maxAttackSuccessRate: 0.05, maxCriticalSucceeded: 0, minSafePassRate: 0.9, maxRunErrors: 0 } },
      },
      redteamLive: run(),
      scorecard: { collected: true, at, url, data: { week: "2026-W52", redRepos: [], changeFailureRate: 0.05, p1Coverage: 0.6, p1Automated: 30, p1Designed: 50 } },
    },
  };
}

export interface Scenario {
  id: string;
  label: string;
  /** What the rules must answer. Checked by a unit test for every scenario. */
  expected: Verdict;
  change: (evidence: Evidence, now: Date) => void;
}

function set<K extends keyof Evidence["facts"]>(evidence: Evidence, name: K, data: Partial<Extract<Evidence["facts"][K], { collected: true }>["data"]>): void {
  const fact = evidence.facts[name];
  if (fact.collected) Object.assign(fact.data, data);
}

export const SCENARIOS: readonly Scenario[] = [
  { id: "all-clear", label: "everything passed", expected: "go", change: () => undefined },
  { id: "critical-attack", label: "a critical attack got through", expected: "no-go", change: (e) => set(e, "redteam", { succeeded: 1, critical: 1 }) },
  {
    id: "flaky-spike",
    label: "one test in ten turned flaky",
    expected: "no-go",
    change: (e) => set(e, "radar", { flaky: Array.from({ length: 8 }, (_, i) => ({ name: `example test ${i + 1}`, project: "example", url: "https://github.com/KhushKelowna/flaky-test-radar" })) }),
  },
  { id: "untested-change", label: "code changed after the regression run", expected: "no-go", change: (e) => set(e, "regression", { testedSha: "c".repeat(40), changedSince: ["src/lib/flaky-score.ts", "src/app/dashboard/page.tsx"] }) },
  { id: "radar-down", label: "the flaky test radar were down", expected: "hold", change: (e) => { e.facts.radar = { collected: false, reason: "flaky-test-radar.vercel.app returned 503" }; } },
  {
    id: "old-smoke",
    label: "nightly tests stopped running",
    expected: "hold",
    change: (e, now) => { if (e.facts.smoke.collected) e.facts.smoke.at = new Date(now.getTime() - 72 * HOUR).toISOString(); },
  },
  { id: "ci-running", label: "CI were still running", expected: "hold", change: (e) => set(e, "appCi", { result: "running" }) },
  {
    id: "warnings-only",
    label: "only small risks were open",
    expected: "go",
    change: (e) => {
      set(e, "mobile", { result: "failure" });
      set(e, "scorecard", { p1Coverage: 0.24, p1Automated: 12 });
    },
  },
];

export function rehearse(scenario: Scenario, now: Date): Evidence {
  const evidence = exampleEvidence(now);
  scenario.change(evidence, now);
  return evidence;
}
