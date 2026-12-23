import { describe, expect, it } from "vitest";
import { NOW, policy } from "../test/fixtures.ts";
import { decide } from "./decide.ts";
import { parseEvidence } from "./evidence.ts";
import { exampleEvidence, rehearse, SCENARIOS } from "./scenarios.ts";

describe("rehearsals", () => {
  it.each(SCENARIOS.map((s) => [s.label, s] as const))("REQ-REH-001: %s gets the answer the rules promise", (_, scenario) => {
    const evidence = rehearse(scenario, NOW);
    expect(() => parseEvidence(evidence)).not.toThrow();
    expect(decide(policy(), evidence, NOW).verdict).toBe(scenario.expected);
  });

  it("REQ-REH-001: covers all three answers, and one change never leaks into the next rehearsal", () => {
    expect(new Set(SCENARIOS.map((s) => s.expected))).toEqual(new Set(["go", "no-go", "hold"]));
    for (const s of SCENARIOS) rehearse(s, NOW);
    expect(decide(policy(), exampleEvidence(NOW), NOW).verdict).toBe("go");
  });
});
