import { describe, expect, it } from "vitest";
import { rawPolicy } from "../test/fixtures.ts";
import { checkPolicy, ships } from "./policy.ts";

type Raw = { stations: { id: string; gates: Record<string, unknown>[] }[] } & Record<string, unknown>;
const changed = (change: (raw: Raw) => void): string[] => {
  const raw = rawPolicy() as Raw;
  change(raw);
  return checkPolicy(raw).problems;
};

describe("checkPolicy", () => {
  it("REQ-POL-001: accepts the committed policy", () => {
    expect(checkPolicy(rawPolicy()).problems).toEqual([]);
  });

  it("REQ-POL-001: names the path of a problem", () => {
    expect(changed((p) => { p.maxCheckAgeHours = "soon"; })[0]).toMatch(/^maxCheckAgeHours: /);
    expect(changed((p) => { delete p.stations[0]?.gates[0]?.["why"]; })[0]).toMatch(/^stations\.0\.gates\.0\.why: /);
  });

  it("REQ-POL-001: rejects a key it does not know, so a typo can't switch a limit off", () => {
    expect(changed((p) => { Object.assign(p.stations[0]?.gates[0] ?? {}, { maxAgeHuors: 5 }); })).toHaveLength(1);
  });

  it("REQ-POL-002: rejects a gate with no rule, a missing gate and a repeated gate", () => {
    expect(changed((p) => { Object.assign(p.stations[0]?.gates[0] ?? {}, { id: "vibes" }); })).toHaveLength(1);
    expect(changed((p) => { p.stations[0]?.gates.shift(); })).toEqual(['stations: gate "app-ci" has a rule in code but is missing here']);
    expect(changed((p) => { const gates = p.stations[0]?.gates ?? []; gates.push({ ...gates[0] }); })).toEqual(['stations: gate "app-ci" appears more than once']);
  });

  it("REQ-POL-001: rejects a repeated station and a number gate with no limit", () => {
    expect(changed((p) => { if (p.stations[1]) p.stations[1].id = "product"; })).toEqual(['stations: station "product" appears more than once']);
    expect(changed((p) => { delete p.stations[1]?.gates[0]?.["limit"]; })).toEqual(['stations: gate "flaky-rate" needs a limit']);
  });
});

describe("ships", () => {
  const rules = [".github/", "*.md", "LICENSE"];
  it("REQ-EVI-004: leaves out folders, extensions and exact files on the list", () => {
    expect([".github/workflows/ci.yml", "README.md", "mobile/AGENTS.md", "LICENSE"].filter((f) => ships(f, rules))).toEqual([]);
  });
  it("REQ-EVI-004: keeps everything else", () => {
    expect(["src/app/page.tsx", "src/.github-client.ts", "readme.mdx", "LICENSES/x"].every((f) => ships(f, rules))).toBe(true);
  });
});
