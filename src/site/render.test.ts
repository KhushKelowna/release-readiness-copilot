import { describe, expect, it } from "vitest";
import { briefFor } from "../lib/brief/brief.ts";
import { decide } from "../lib/decide.ts";
import { healthy, NOW, policy, withData, without } from "../test/fixtures.ts";
import { embed, esc, historyDays, link, renderBrief, renderCall, renderHistory, renderStations, when } from "./render.ts";

const decision = decide(policy(), withData("smoke", { result: "failure" }), NOW);

describe("escaping", () => {
  it("REQ-SITE-005: escapes every character that can open markup", () => {
    expect(esc(`<a href="x" id='y'>&`)).toBe("&lt;a href=&quot;x&quot; id=&#39;y&#39;&gt;&amp;");
    expect(embed({ a: "</script>" })).toBe('{"a":"\\u003c/script>"}');
  });

  it("REQ-SITE-005: only writes https links", () => {
    expect(link("https://example.com/?a=1&b=2", "Run")).toBe('<a href="https://example.com/?a=1&amp;b=2">Run</a>');
    expect(link("javascript:alert(1)", "Run")).toBe("Run");
  });
});

describe("page parts", () => {
  it("REQ-SITE-001: shows the time in the zone it is given", () => {
    expect(when("2026-12-23T11:00:00Z", "UTC")).toContain("Dec 23, 11:00 a.m. UTC");
    expect(when("2026-12-23T11:00:00Z", "America/Toronto")).toContain("6:00 a.m. EST");
  });

  it("REQ-REH-002: a rehearsal replaces the release candidate with its label", () => {
    const html = renderCall(decision, { rehearsal: "CI were still running" });
    expect(html).toContain("Rehearsal with example data");
    expect(html).not.toContain("Release candidate");
  });

  it("REQ-SITE-001: says why there is no release candidate", () => {
    expect(renderCall(decide(policy(), without("candidate"), NOW))).toContain("Release candidate unknown: the source returned 500");
  });

  it("REQ-BRF-004: says who wrote the brief", () => {
    expect(renderBrief(decision, briefFor(decision, null))).toContain("Claude has not explained this exact result");
  });

  it("REQ-VER-003: with nothing open, says so", () => {
    const clear = decide(policy(), healthy(), NOW);
    expect(renderBrief(clear, briefFor(clear, null))).toContain("Nothing is open.");
  });

  it("REQ-SITE-002: names each status in words, and says when there is no evidence to open", () => {
    const html = renderStations(decide(policy(), without("smoke"), NOW));
    for (const word of ["Pass.", "Unknown.", "No evidence"]) expect(html).toContain(word);
  });
});

describe("historyDays", () => {
  const day = (date: string) => ({ date, verdict: "no-go" as const, blockers: ["smoke"], candidate: null });

  it("REQ-HIS-002: fills gaps between the first check and today", () => {
    expect(historyDays([day("2026-12-20"), day("2026-12-22")], "2026-12-23").map((d) => [d.date, d.day !== undefined])).toEqual([
      ["2026-12-20", true],
      ["2026-12-21", false],
      ["2026-12-22", true],
      ["2026-12-23", false],
    ]);
  });

  it("REQ-HIS-002: shows at most the number of days asked for", () => {
    expect(historyDays([day("2026-10-01")], "2026-12-23")).toHaveLength(30);
  });

  it("names open blockers with the policy's words", () => {
    expect(renderHistory([day("2026-12-23")], "2026-12-23", policy())).toContain("Nightly smoke tests on the live app");
  });
});
