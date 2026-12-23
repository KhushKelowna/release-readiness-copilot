import { describe, expect, it } from "vitest";
import { snapshot } from "../test/routes.ts";
import { scorecardData } from "./scorecard.ts";

const REPOS = { app: "flaky-test-radar", automation: "flaky-test-radar-e2e" };
const SHA = "f".repeat(40);
const repo = (name: string, items: unknown[], runs: unknown = { collected: true, workflow: "ci.yml", items: [] }) => ({
  owner: "KhushKelowna", name, role: "app", pullRequests: { collected: true, items }, ciRuns: runs, escapedDefects: { tracked: false },
});
const pull = (number: number, title: string, mergedAt: string) => ({ number, title, createdAt: mergedAt, mergedAt, firstCommitAt: mergedAt, mergeCommitSha: SHA, mergeCi: "success" });

describe("scorecardData", () => {
  it("REQ-EVI-005: takes P1 coverage from the newest week, whatever order the files come in", () => {
    const { data, at } = scorecardData([snapshot("2026-W52", "2026-12-22T06:00:00Z"), snapshot("2026-W51", "2026-12-21T06:00:00Z")], REPOS);
    expect(data).toMatchObject({ week: "2026-W52", p1Coverage: 0.5, p1Automated: 1, p1Designed: 2, redRepos: [] });
    expect(at).toBe("2026-12-22T06:00:00Z");
  });

  it("REQ-EVI-005: change failure rate comes from the newest week that has a value", () => {
    const w50 = snapshot("2026-W50", "2026-12-14T06:00:00Z", { repos: [repo("flaky-test-radar", [pull(1, "feat: a", "2026-12-08T10:00:00Z"), pull(2, "fix: a", "2026-12-08T12:00:00Z")])] });
    const { data } = scorecardData([w50, snapshot("2026-W52", "2026-12-22T06:00:00Z")], REPOS);
    expect(data.changeFailureRate).toBe(0.5);
    expect(data.changeFailureNote).toBeUndefined();
  });

  it("REQ-EVI-005: with no value yet, passes on the scorecard's reason from the week that had changes", () => {
    const w52 = snapshot("2026-W52", "2026-12-22T06:00:00Z", { repos: [repo("flaky-test-radar", [pull(1, "feat: a", "2026-12-21T10:00:00Z")])] });
    expect(scorecardData([w52], REPOS).data).toMatchObject({ changeFailureRate: null, changeFailureNote: "final once 7 days have passed after the last deployment, on 2026-12-28" });
    expect(scorecardData([snapshot("2026-W52", "2026-12-22T06:00:00Z")], REPOS).data.changeFailureNote).toBe("no deployments this week");
  });

  it("REQ-EVI-005: names repos left red, and repos whose CI could not be read", () => {
    const red = { collected: true, workflow: "ci.yml", items: [{ id: 1, headSha: SHA, conclusion: "failure", startedAt: "2026-12-21T01:00:00Z", updatedAt: "2026-12-21T01:05:00Z" }] };
    expect(scorecardData([snapshot("2026-W52", "2026-12-22T06:00:00Z", { repos: [repo("qa-team-kit", [], red)] })], REPOS).data.redRepos).toEqual(["qa-team-kit"]);
    const unread = snapshot("2026-W52", "2026-12-22T06:00:00Z", { repos: [repo("qa-team-kit", [], { collected: false, reason: "502" })] });
    expect(scorecardData([unread], REPOS).data).toMatchObject({ redRepos: [], redReposNote: "The scorecard could not read CI for qa-team-kit" });
  });

  it("REQ-EVI-001: rejects a snapshot that is not valid, and an empty list", () => {
    expect(() => scorecardData([{ week: "2026-W52" }], REPOS)).toThrow(/snapshot is not valid/);
    expect(() => scorecardData([], REPOS)).toThrow("the scorecard has no snapshots yet");
  });
});
