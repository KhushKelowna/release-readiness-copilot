import { describe, expect, it } from "vitest";
import { checkModelEnv, cleanToken, claudeArgs, explainFailure, parseClaudeOutput } from "./claude-cli.ts";

describe("claudeArgs", () => {
  it("REQ-BRF-001: makes one tool-less call with JSON output and the prompt on stdin", () => {
    const args = claudeArgs({ model: "sonnet", systemPrompt: "Be brief." });
    expect(args.slice(0, 5)).toEqual(["-p", "--output-format", "json", "--model", "sonnet"]);
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args).toEqual(expect.arrayContaining(["--system-prompt", "Be brief.", "--strict-mcp-config"]));
  });

  it("REQ-BRF-001: never passes --bare, which ignores the OAuth token", () => {
    expect(claudeArgs({ model: "sonnet", systemPrompt: "x" })).not.toContain("--bare");
  });
});

describe("parseClaudeOutput", () => {
  it("REQ-BRF-001: returns the answer and the model used", () => {
    const out = JSON.stringify({ is_error: false, result: " Fine. ", modelUsage: { "claude-sonnet-5-6": {} } });
    expect(parseClaudeOutput(out)).toEqual({ ok: true, text: "Fine.", modelUsed: "claude-sonnet-5-6" });
  });

  it("REQ-BRF-001: reports errors, empty answers and output that is not JSON", () => {
    expect(parseClaudeOutput(JSON.stringify({ is_error: true, subtype: "error_max_turns" }))).toEqual({ ok: false, message: "Claude returned an error (error_max_turns):" });
    expect(parseClaudeOutput(JSON.stringify({ is_error: false, result: "" }))).toEqual({ ok: false, message: "Claude returned an empty answer" });
    expect(parseClaudeOutput("Usage limit reached").ok).toBe(false);
  });
});

describe("checkModelEnv", () => {
  it("REQ-BRF-001: refuses an API key and needs the OAuth token", () => {
    expect(checkModelEnv({ ANTHROPIC_API_KEY: "k", CLAUDE_CODE_OAUTH_TOKEN: "t" }).ok).toBe(false);
    expect(checkModelEnv({})).toEqual({ ok: false, message: "CLAUDE_CODE_OAUTH_TOKEN is not set, so Claude did not write a brief. The rules write one instead." });
    expect(checkModelEnv({ CLAUDE_CODE_OAUTH_TOKEN: "t" })).toEqual({ ok: true });
  });
});

describe("cleanToken", () => {
  it("REQ-BRF-001: removes line breaks and spaces that came along when the token was copied", () => {
    expect(cleanToken(" abc-\n  def\n")).toBe("abc-def");
  });
});

describe("explainFailure", () => {
  it("REQ-BRF-005: says how to fix a refused token, and passes other failures on", () => {
    expect(explainFailure("Claude returned an error (success): Failed to authenticate. API Error: 401 Invalid bearer token")).toContain("claude setup-token");
    expect(explainFailure("Claude returned an empty answer")).toBe("Claude returned an empty answer");
  });
});
