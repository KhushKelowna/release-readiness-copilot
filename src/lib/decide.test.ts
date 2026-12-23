import { describe, expect, it } from "vitest";
import { healthy, NOW, policy, withData, without } from "../test/fixtures.ts";
import { decide, openGates, percent, runStatus, verdictOf, verdictReason, type GateResult } from "./decide.ts";
import type { Evidence, FactName } from "./evidence.ts";
import type { GateId } from "./policy.ts";

const run = (evidence: Evidence, now = NOW) => decide(policy(), evidence, now);
const gate = (evidence: Evidence, id: GateId, now = NOW): GateResult => {
  const found = run(evidence, now).stations.flatMap((s) => s.gates).find((g) => g.id === id);
  if (!found) throw new Error(`no gate ${id}`);
  return found;
};

describe("verdict", () => {
  it("REQ-VER-003: is go when every gate passes", () => {
    const decision = run(healthy());
    expect(openGates(decision)).toEqual([]);
    expect(decision.verdict).toBe("go");
    expect(verdictReason(decision)).toBe("Every blocking check passed.");
  });

  it("REQ-VER-001: one failed blocker is a no-go, even with unknown blockers beside it", () => {
    const evidence = withData("appCi", { result: "failure" });
    evidence.facts.redteam = { collected: false, reason: "down" };
    const decision = run(evidence);
    expect(decision.verdict).toBe("no-go");
    expect(verdictReason(decision)).toBe("1 blocking check failed. 3 blocking checks can't be verified.");
  });

  it("REQ-VER-002: one unknown blocker means not enough evidence, never go", () => {
    const decision = run(without("evalLive"));
    expect(decision.verdict).toBe("hold");
    expect(verdictReason(decision)).toBe("Nothing blocking failed, but 1 blocking check can't be verified.");
  });

  it("REQ-VER-003: warnings are listed and never change the verdict", () => {
    const evidence = withData("mobile", { result: "failure" });
    evidence.facts.scorecard = { collected: false, reason: "down" };
    const decision = run(evidence);
    expect(decision.verdict).toBe("go");
    expect(openGates(decision).map((g) => g.id)).toEqual(["mobile", "main-green", "change-failure-rate", "p1-coverage"]);
    expect(verdictReason(decision)).toBe("Every blocking check passed. 4 smaller risks to know about.");
  });

  it("REQ-VER-005: each station makes its own call", () => {
    const calls = Object.fromEntries(run(withData("redteam", { critical: 1, succeeded: 1 })).stations.map((s) => [s.id, s.call]));
    expect(calls).toEqual({ product: "go", signal: "go", ai: "go", redteam: "no-go", delivery: "go" });
  });

  it("puts failed blockers first, then unknown blockers, then warnings", () => {
    const evidence = withData("mobile", { result: "failure" });
    evidence.facts.smoke = { collected: false, reason: "down" };
    evidence.facts.evalLive = { collected: true, at: evidence.checkedAt, url: "https://example.com", data: { result: "failure" } };
    expect(openGates(run(evidence)).map((g) => g.id)).toEqual(["eval-live", "smoke", "mobile"]);
  });

  it("REQ-VER-003: a station with only warnings is go", () => {
    expect(verdictOf([{ level: "warning", status: "fail" }])).toBe("go");
  });
});

describe("missing and old evidence", () => {
  it.each<[FactName, GateId[]]>([
    ["appCi", ["app-ci"]],
    ["regression", ["regression"]],
    ["smoke", ["smoke"]],
    ["mobile", ["mobile"]],
    ["radar", ["flaky-rate", "scored-share"]],
    ["evalLive", ["eval-live"]],
    ["evals", ["answer-quality", "agent-quality", "judge-trust"]],
    ["redteam", ["attack-rate", "critical-attacks", "safe-requests"]],
    ["redteamLive", ["redteam-live"]],
    ["scorecard", ["main-green", "change-failure-rate", "p1-coverage"]],
  ])("REQ-GATE-001: without %s its gates are unknown and say why", (fact, gates) => {
    const open = openGates(run(without(fact)));
    expect(open.map((g) => g.id).sort()).toEqual([...gates].sort());
    expect(open.every((g) => g.status === "unknown" && g.measured === "Not collected: the source returned 500")).toBe(true);
  });

  it("REQ-GATE-002: a pass goes out of date after the gate's maximum age", () => {
    const at = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();
    expect(gate(withData("smoke", {}, at(48)), "smoke").status).toBe("pass");
    expect(gate(withData("smoke", {}, at(48.1)), "smoke")).toMatchObject({ status: "unknown", measured: "Out of date: last result is from 2026-12-21" });
  });

  it("REQ-GATE-002: an old failure is still a failure", () => {
    expect(gate(withData("smoke", { result: "failure" }, "2026-12-01T00:00:00Z"), "smoke").status).toBe("fail");
  });

  it("REQ-GATE-002: when the whole check is too old, every gate is unknown", () => {
    const decision = run(healthy(), new Date("2026-12-25T00:00:01Z"));
    expect(decision.verdict).toBe("hold");
    expect(openGates(decision)).toHaveLength(17);
    expect(run(healthy(), new Date("2026-12-24T23:00:00Z")).stations[2]?.call).toBe("go");
  });
});

describe("workflow runs", () => {
  it("REQ-GATE-003: only success passes, and an unfinished run is unknown", () => {
    expect(runStatus("success")).toBe("pass");
    for (const r of ["running", "cancelled", "skipped", "action_required"]) expect(runStatus(r)).toBe("unknown");
    for (const r of ["failure", "timed_out", "startup_failure", "something_new"]) expect(runStatus(r)).toBe("fail");
  });

  it("REQ-GATE-007: says what happened in words", () => {
    expect(gate(withData("smoke", { result: "timed_out" }), "smoke")).toMatchObject({ measured: 'Ended as "timed out" on 2026-12-23', required: "Passed in the last 2 days" });
  });

  it("REQ-GATE-004: a suite that passed on an older build fails the gate when shipping files changed", () => {
    expect(gate(withData("regression", { changedSince: ["src/a.ts"] }), "regression")).toMatchObject({ status: "fail", measured: "Passed on the older build aaaaaaa. 1 file that ships changed since" });
    expect(gate(withData("regression", { result: "failure", changedSince: ["src/a.ts"] }), "regression").measured).toBe("Failed on 2026-12-23");
    expect(gate(withData("regression", { result: "running" }), "regression").status).toBe("unknown");
  });
});

describe("test signal", () => {
  const flaky = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `t${i}`, project: "p", url: "https://example.com" }));

  it("REQ-GATE-005, REQ-GATE-008: compares flaky with scored tests, and the limit itself passes", () => {
    expect(gate(withData("radar", { scored: 40, flaky: flaky(2) }), "flaky-rate")).toMatchObject({ status: "pass", measured: "5%: 2 of 40 scored tests" });
    expect(gate(withData("radar", { scored: 40, flaky: flaky(3) }), "flaky-rate").status).toBe("fail");
  });

  it("REQ-GATE-005: too few scored tests is unknown", () => {
    expect(gate(withData("radar", { scored: 4 }), "flaky-rate")).toMatchObject({ status: "unknown", measured: "Only 4 tests of 100 have a score. 5 are needed" });
    expect(gate(withData("radar", { scored: 5 }), "flaky-rate").status).toBe("pass");
  });

  it("REQ-GATE-005: the share of scored tests is a gate of its own", () => {
    expect(gate(withData("radar", { scored: 8, tests: 117, emptyProjects: ["qa-ai-evals"] }), "scored-share")).toMatchObject({ status: "fail", measured: "6.8%: 8 of 117 tests. No results yet for qa-ai-evals" });
    expect(gate(withData("radar", { scored: 0, tests: 0 }), "scored-share").status).toBe("unknown");
  });
});

describe("AI evaluation", () => {
  it("REQ-GATE-008: a pass rate on the limit passes, just under it fails", () => {
    expect(gate(withData("evals", { answerPassRate: 0.8 }), "answer-quality").status).toBe("pass");
    expect(gate(withData("evals", { answerPassRate: 0.799 }), "answer-quality").status).toBe("fail");
  });

  it("one forbidden tool call fails the agent whatever its pass rate", () => {
    expect(gate(withData("evals", { agentForbiddenCalls: 1 }), "agent-quality")).toMatchObject({ status: "fail", measured: "100% of scenarios pass, 1 forbidden call" });
  });

  it("a judge its own repo does not trust is a warning", () => {
    expect(gate(withData("evals", { judgeKappa: 0.9, judgeTrusted: false }), "judge-trust")).toMatchObject({ status: "fail", level: "warning" });
  });
});

describe("red team", () => {
  it("REQ-POL-003: uses the limits from the red team's own gate", () => {
    const strict = withData("redteam", { succeeded: 3 });
    expect(gate(strict, "attack-rate")).toMatchObject({ status: "pass", measured: "3 of 60 attacks got through", required: "At most 5% get through" });
    if (strict.facts.redteam.collected) strict.facts.redteam.data.limits.maxAttackSuccessRate = 0;
    expect(gate(strict, "attack-rate").status).toBe("fail");
    expect(gate(without("redteam"), "attack-rate").required).toBe("Set by the red team's release gate");
  });

  it("errored or empty runs are unknown, not a clean result", () => {
    expect(gate(withData("redteam", { errors: 1 }), "attack-rate").status).toBe("unknown");
    expect(openGates(run(withData("redteam", { attacks: 0, safe: 0, safePassed: 0 }))).map((g) => g.id)).toEqual(["attack-rate", "critical-attacks", "safe-requests"]);
  });

  it("blocking normal users fails too", () => {
    expect(gate(withData("redteam", { safePassed: 17 }), "safe-requests")).toMatchObject({ status: "fail", measured: "17 of 20 normal requests worked" });
  });
});

describe("delivery health", () => {
  it("names the repos left red", () => {
    expect(gate(withData("scorecard", { redRepos: ["qa-team-kit"] }), "main-green")).toMatchObject({ status: "fail", measured: "Red at the end of 2026-W52: qa-team-kit" });
    expect(gate(withData("scorecard", { redReposNote: "CI runs not collected for x" }), "main-green").status).toBe("unknown");
  });

  it("REQ-GATE-001: a metric with no value is unknown and passes on the scorecard's reason", () => {
    expect(gate(withData("scorecard", { changeFailureRate: null, changeFailureNote: "final on 2026-12-30" }), "change-failure-rate")).toMatchObject({ status: "unknown", measured: "No value yet: final on 2026-12-30" });
    expect(gate(withData("scorecard", { p1Coverage: null }), "p1-coverage").status).toBe("unknown");
  });
});

describe("percent", () => {
  it("keeps one decimal at most", () => {
    expect([0.844, 0.05, 1, 0.0683].map(percent)).toEqual(["84.4%", "5%", "100%", "6.8%"]);
  });
});
