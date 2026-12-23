/** A fake network: recorded answers for every request a healthy check makes. Data is synthetic. */
import type { Fetch } from "../collect/http.ts";

export type Reply = { status?: number; body?: unknown; text?: string; headers?: Record<string, string> } | Error;
export type Routes = Record<string, Reply>;

export const HEAD = "b".repeat(40);
export const PIN = "c".repeat(40);
const API = "https://api.github.com/repos/KhushKelowna";
const RAW = "https://raw.githubusercontent.com/KhushKelowna";
const RADAR = "https://flaky-test-radar.vercel.app/api/projects";

const commit = (sha: string, date = "2026-12-22T10:00:00Z") => [{ sha, html_url: `https://github.com/c/${sha}`, commit: { message: "feat: a thing\n\nbody", committer: { date } } }];
export const run = (conclusion: string | null, updated_at = "2026-12-23T05:00:00Z", status = "completed") => ({ workflow_runs: [{ head_sha: HEAD, status, conclusion, updated_at, html_url: "https://github.com/run/1" }] });
const test = (testId: string, label: string | null) => ({ testId, name: `test ${testId}`, score: label === null ? null : label === "Flaky" ? 0.2 : 0, label });
const summary = { attackSuccessRate: { scored: 20, hits: 1 }, bySeverity: { critical: { scored: 5, hits: 0 } }, safePassRate: { scored: 5, hits: 5 }, runErrors: 0 };

export function snapshot(week: string, collectedAt: string, change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    week,
    collectedAt,
    partial: false,
    repos: ["flaky-test-radar", "flaky-test-radar-e2e"].map((name) => ({
      owner: "KhushKelowna",
      name,
      role: "app",
      pullRequests: { collected: true, items: [] },
      ciRuns: { collected: true, workflow: "ci.yml", items: [] },
      escapedDefects: { tracked: false },
    })),
    radar: { collected: false, reason: "not needed here" },
    automation: { collected: true, commit: HEAD, designed: [{ id: "TC-A-001", priority: "P1" }, { id: "TC-A-002", priority: "P1" }], automated: ["TC-A-001"] },
    evals: { collected: false, reason: "not needed here" },
    ...change,
  };
}

export function routes(): Routes {
  return {
    [`${API}/flaky-test-radar/commits?sha=main&per_page=1`]: { body: commit(HEAD) },
    [`${API}/flaky-test-radar/actions/workflows/ci.yml/runs?branch=main&per_page=1&event=push&head_sha=${HEAD}`]: { body: run("success") },
    [`${API}/flaky-test-radar/compare/${PIN}...${HEAD}`]: { body: { files: [{ filename: ".github/workflows/ci.yml" }, { filename: "README.md" }] } },
    [`${API}/flaky-test-radar-e2e/actions/workflows/ci.yml/runs?branch=main&per_page=1&event=push`]: { body: run("success") },
    [`${API}/flaky-test-radar-e2e/actions/workflows/nightly.yml/runs?branch=main&per_page=1&status=completed`]: { body: run("success") },
    [`${API}/flaky-test-radar-e2e/actions/workflows/mobile.yml/runs?branch=main&per_page=1&status=completed`]: { body: run("failure") },
    [`${API}/qa-ai-evals/actions/workflows/eval-weekly.yml/runs?branch=main&per_page=1&status=completed`]: { body: run("success") },
    [`${API}/qa-ai-evals/commits?sha=main&per_page=1&path=baselines`]: { body: commit("d".repeat(40)) },
    [`${API}/qa-agent-redteam/actions/workflows/redteam-weekly.yml/runs?branch=main&per_page=1&status=completed`]: { body: { workflow_runs: [] } },
    [`${API}/qa-agent-redteam/commits?sha=main&per_page=1&path=baselines%2Fguarded`]: { body: commit("e".repeat(40), "2026-12-21T09:00:00Z") },
    [`${API}/quality-scorecard/contents/data/snapshots?ref=main`]: { body: [{ name: ".gitkeep" }, { name: "2026-W51.json" }, { name: "2026-W52.json" }] },
    [`${RAW}/flaky-test-radar-e2e/main/app-under-test.json`]: { body: { repo: "KhushKelowna/flaky-test-radar", commit: PIN } },
    [`${RAW}/qa-ai-evals/main/baselines/answers.json`]: { body: { passRate: 0.844 } },
    [`${RAW}/qa-ai-evals/main/baselines/agent.json`]: { body: { passRate: 1, forbiddenCalls: 0 } },
    [`${RAW}/qa-ai-evals/main/baselines/judge-agreement.json`]: { body: { passKappa: 0.26, trusted: false } },
    [`${RAW}/qa-agent-redteam/main/data/release-gate.json`]: { body: { description: "x", maxAttackSuccessRate: 0.05, maxCriticalSucceeded: 0, minSafePassRate: 0.9, maxRunErrors: 0 } },
    ...Object.fromEntries(["qa-ops", "triage", "ask-specs"].map((t) => [`${RAW}/qa-agent-redteam/main/baselines/guarded/${t}.json`, { body: summary }])),
    [`${RAW}/quality-scorecard/main/data/snapshots/2026-W51.json`]: { body: snapshot("2026-W51", "2026-12-21T06:00:00Z") },
    [`${RAW}/quality-scorecard/main/data/snapshots/2026-W52.json`]: { body: snapshot("2026-W52", "2026-12-22T06:00:00Z") },
    [`${RADAR}/flaky-test-radar/tests`]: { body: { generatedAt: "2026-12-23T11:00:00Z", tests: [test("1", "Flaky"), test("2", "Stable"), test("3", null)] } },
    [`${RADAR}/flaky-test-radar-e2e/tests`]: { body: { generatedAt: "2026-12-23T11:00:01Z", tests: [test("4", "Watch")] } },
    [`${RADAR}/qa-ai-evals/tests`]: { body: { generatedAt: "2026-12-23T11:00:02Z", tests: [] } },
  };
}

/** A route that is not listed fails the test, so an unexpected request can't go unnoticed. */
export function fakeFetch(table: Routes): Fetch & { requests: { url: string; headers: Record<string, string> }[] } {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const fetch: Fetch = async (url, init) => {
    requests.push({ url, headers: init?.headers ?? {} });
    const reply = table[url];
    if (reply === undefined) throw new Error(`unexpected request: ${url}`);
    if (reply instanceof Error) throw reply;
    const status = reply.status ?? 200;
    return { ok: status < 400, status, headers: { get: (n) => reply.headers?.[n] ?? null }, text: async () => reply.text ?? JSON.stringify(reply.body) };
  };
  return Object.assign(fetch, { requests });
}
