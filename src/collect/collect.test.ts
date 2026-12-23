import { describe, expect, it } from "vitest";
import type { Evidence, FactName } from "../lib/evidence.ts";
import { NOW, policy } from "../test/fixtures.ts";
import { fakeFetch, HEAD, PIN, routes, run, type Reply, type Routes } from "../test/routes.ts";
import { collectEvidence } from "./collect.ts";

const key = (part: string): string => {
  const matches = Object.keys(routes()).filter((k) => k.includes(part));
  if (matches.length !== 1 || !matches[0]) throw new Error(`${part} matches ${matches.length} routes`);
  return matches[0];
};
const collect = (changes: Record<string, Reply> = {}, token?: string) => {
  const table: Routes = routes();
  for (const [part, reply] of Object.entries(changes)) table[key(part)] = reply;
  const fetch = fakeFetch(table);
  return collectEvidence({ policy: policy(), fetch, now: NOW, token }).then((evidence) => ({ evidence, fetch }));
};
const dataOf = <K extends FactName>(evidence: Evidence, name: K) => {
  const fact = evidence.facts[name];
  if (!fact.collected) throw new Error(`${name}: ${fact.reason}`);
  return fact.data as Extract<Evidence["facts"][K], { collected: true }>["data"];
};
const missing = (evidence: Evidence) => Object.entries(evidence.facts).flatMap(([name, f]) => (f.collected ? [] : [`${name}: ${f.reason}`]));

describe("collectEvidence", () => {
  it("REQ-EVI-001: reads every source with its time and link", async () => {
    const { evidence } = await collect();
    expect(missing(evidence)).toEqual([]);
    expect(evidence.checkedAt).toBe(NOW.toISOString());
    expect(evidence.facts.candidate).toEqual({ collected: true, at: "2026-12-22T10:00:00.000Z", url: `https://github.com/c/${HEAD}`, data: { sha: HEAD, title: "feat: a thing" } });
    expect(evidence.facts.mobile).toEqual({ collected: true, at: "2026-12-23T05:00:00.000Z", url: "https://github.com/run/1", data: { result: "failure" } });
    expect(dataOf(evidence, "evals")).toEqual({ answerPassRate: 0.844, agentPassRate: 1, agentForbiddenCalls: 0, judgeKappa: 0.26, judgeTrusted: false });
  });

  it("totals the red team's three targets and takes its limits from its own file", async () => {
    const { evidence } = await collect();
    expect(dataOf(evidence, "redteam")).toMatchObject({ attacks: 60, succeeded: 3, critical: 0, safe: 15, safePassed: 15, limits: { maxAttackSuccessRate: 0.05 } });
  });

  it("counts radar tests across projects and names the empty ones", async () => {
    const { evidence } = await collect();
    expect(dataOf(evidence, "radar")).toEqual({
      tests: 4,
      scored: 3,
      flaky: [{ name: "test 1", project: "flaky-test-radar", url: "https://flaky-test-radar.vercel.app/tests/1" }],
      emptyProjects: ["qa-ai-evals"],
    });
    expect(evidence.facts.radar).toMatchObject({ at: "2026-12-23T11:00:00.000Z" });
  });

  it("REQ-EVI-002: one failed source is stored with its reason and the rest are still read", async () => {
    const { evidence } = await collect({ "projects/flaky-test-radar-e2e/tests": { status: 500, text: "" }, "nightly.yml": new Error("socket hang up") });
    expect(missing(evidence)).toEqual(["smoke: socket hang up", "radar: flaky-test-radar.vercel.app returned 500 for /api/projects/flaky-test-radar-e2e/tests"]);
  });

  it("REQ-EVI-002: says so when GitHub's hourly limit is used up", async () => {
    const { evidence } = await collect({ "nightly.yml": { status: 403, headers: { "x-ratelimit-remaining": "0" } }, "mobile.yml": { status: 403 } });
    expect(missing(evidence)).toEqual(["smoke: GitHub's hourly request limit is used up", "mobile: api.github.com returned 403 for /repos/KhushKelowna/flaky-test-radar-e2e/actions/workflows/mobile.yml/runs"]);
  });

  it("REQ-EVI-001: data in the wrong shape or range is not collected", async () => {
    const { evidence } = await collect({ "baselines/answers.json": { body: { passRate: "high" } }, "release-gate.json": { text: "<html>" } });
    expect(missing(evidence)).toEqual(["evals: the source returned data in an unexpected shape", "redteam: the source returned something that is not JSON", "redteamLive: the red team has no weekly run and no committed results"]);
    const outOfRange = await collect({ "baselines/answers.json": { body: { passRate: 84.4 } } });
    expect(missing(outOfRange.evidence)).toEqual(["evals: the source returned a value out of range"]);
  });

  it("REQ-EVI-002: without a release candidate, its checks are unknown and nothing else is", async () => {
    const { evidence } = await collect({ "flaky-test-radar/commits": { status: 502 } });
    expect(missing(evidence)).toEqual([
      "candidate: api.github.com returned 502 for /repos/KhushKelowna/flaky-test-radar/commits",
      "appCi: the release candidate is not known",
      "regression: the release candidate is not known",
    ]);
  });

  it("REQ-GATE-003: a run in progress and a workflow that never ran are told apart", async () => {
    const { evidence } = await collect({ "flaky-test-radar/actions": { body: run(null, undefined, "in_progress") }, "eval-weekly.yml": { body: { workflow_runs: [] } } });
    expect(dataOf(evidence, "appCi")).toEqual({ result: "running" });
    expect(missing(evidence)).toEqual(["evalLive: eval-weekly.yml in qa-ai-evals has not run yet"]);
  });

  it("REQ-EVI-003: sends the token to GitHub's API only", async () => {
    const { fetch } = await collect({}, "secret");
    const withToken = fetch.requests.filter((r) => Object.values(r.headers).some((v) => v.includes("secret")));
    expect(new Set(withToken.map((r) => new URL(r.url).hostname))).toEqual(new Set(["api.github.com"]));
    // Visitors share 60 anonymous API requests an hour, so a check has to stay small.
    expect(withToken.length).toBeLessThanOrEqual(12);
  });
});

describe("regression evidence", () => {
  const changed = async (files: unknown) => (await collect({ "/compare/": { body: { files } } })).evidence;

  it("REQ-EVI-004: leaves out files that don't ship", async () => {
    expect(dataOf((await collect()).evidence, "regression")).toEqual({ result: "success", testedSha: PIN, changedSince: [] });
    expect(dataOf(await changed([{ filename: "README.md" }, { filename: "src/lib/score.ts" }]), "regression").changedSince).toEqual(["src/lib/score.ts"]);
  });

  it("REQ-EVI-004: moving a file out of the shipped code counts as a change", async () => {
    expect(dataOf(await changed([{ filename: "docs/score.md", previous_filename: "src/score.ts" }]), "regression").changedSince).toEqual(["docs/score.md"]);
  });

  it("REQ-EVI-004: a cut-off list of files is not collected", async () => {
    expect(missing(await changed(Array.from({ length: 300 }, (_, i) => ({ filename: `docs/${i}.md` }))))).toEqual(["regression: too many files changed for GitHub to list them all"]);
    expect(missing(await changed(undefined))).toEqual(["regression: GitHub did not list the changed files"]);
  });
});

describe("live red-team evidence", () => {
  it("REQ-GATE-006: uses the recording date before the first weekly run", async () => {
    expect((await collect()).evidence.facts.redteamLive).toMatchObject({ at: "2026-12-21T09:00:00.000Z", data: { result: "success" } });
  });

  it("REQ-GATE-006: the weekly run wins once there is one, pass or fail", async () => {
    expect((await collect({ "redteam-weekly.yml": { body: run("failure") } })).evidence.facts.redteamLive).toMatchObject({ at: "2026-12-23T05:00:00.000Z", data: { result: "failure" } });
  });

  it("REQ-EVI-002: a failed read of the weekly run is not covered up by the recording date", async () => {
    expect(missing((await collect({ "redteam-weekly.yml": { status: 500 } })).evidence)).toHaveLength(1);
  });
});
