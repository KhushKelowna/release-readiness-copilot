import { describe, expect, it } from "vitest";
import { healthy, withData, without } from "../test/fixtures.ts";
import { pickEvidence } from "./recheck.ts";

describe("pickEvidence", () => {
  it("REQ-SITE-004: uses the new check when it read everything, good news or bad", () => {
    const live = withData("smoke", { result: "failure" });
    expect(pickEvidence(healthy(), live)).toEqual({ evidence: live, lost: [] });
  });

  it("REQ-SITE-004: keeps the published check when the new one lost a source", () => {
    const published = healthy();
    expect(pickEvidence(published, without("smoke"))).toEqual({ evidence: published, lost: [{ name: "smoke", reason: "the source returned 500" }] });
  });

  it("REQ-SITE-004: a source that was already missing doesn't block the new check", () => {
    const live = without("smoke");
    expect(pickEvidence(without("smoke", "radar"), live)).toEqual({ evidence: live, lost: [] });
  });
});
