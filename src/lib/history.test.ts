import { describe, expect, it } from "vitest";
import { healthy, NOW, policy, withData } from "../test/fixtures.ts";
import { decide } from "./decide.ts";
import { addDay, parseHistory, type Day } from "./history.ts";

const day = (date: string): Day => ({ date, verdict: "go", blockers: [], candidate: "abc1234" });

describe("addDay", () => {
  it("REQ-HIS-001: records the call, the open blockers and the release candidate", () => {
    expect(addDay([], decide(policy(), withData("smoke", { result: "failure" }), NOW))).toEqual([{ date: "2026-12-23", verdict: "no-go", blockers: ["smoke"], candidate: "aaaaaaa" }]);
  });

  it("REQ-HIS-001: a later check on the same day replaces the earlier one, and days stay in order", () => {
    const history = addDay([day("2026-12-24"), { ...day("2026-12-23"), verdict: "hold" }], decide(policy(), healthy(), NOW));
    expect(history.map((d) => [d.date, d.verdict])).toEqual([["2026-12-23", "go"], ["2026-12-24", "go"]]);
  });

  it("REQ-HIS-001: keeps a limited number of days", () => {
    expect(addDay([day("2026-12-01"), day("2026-12-02")], decide(policy(), healthy(), NOW), 2).map((d) => d.date)).toEqual(["2026-12-02", "2026-12-23"]);
  });

  it("rejects a history file that was edited into another shape", () => {
    expect(() => parseHistory([{ date: "yesterday" }])).toThrow();
  });
});
