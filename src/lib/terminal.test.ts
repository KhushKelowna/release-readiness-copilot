import { describe, expect, it } from "vitest";
import { NOW, policy, withData, without } from "../test/fixtures.ts";
import { decide } from "./decide.ts";
import { exitCode, terminalReport } from "./terminal.ts";

describe("terminalReport", () => {
  it("REQ-CLI-001: leads with the call, then what was measured, required and what to do next", () => {
    const text = terminalReport(decide(policy(), withData("smoke", { result: "failure" }), NOW));
    expect(text.split("\n")[0]).toBe("Can we ship today? No-go.");
    expect(text).toContain("  FAIL    smoke: Failed on 2026-12-23. Needs: Passed in the last 2 days\n          Next: Open the nightly run.");
  });

  it("REQ-CLI-001: says when the release candidate is not known", () => {
    expect(terminalReport(decide(policy(), without("candidate"), NOW))).toContain("Release candidate: unknown (the source returned 500)");
  });
});

describe("exitCode", () => {
  it("REQ-CLI-001: only go exits 0", () => {
    expect([exitCode("go"), exitCode("no-go"), exitCode("hold")]).toEqual([0, 1, 2]);
  });
});
