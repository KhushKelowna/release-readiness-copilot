import { z } from "zod";

export interface ClaudeCall {
  model: string;
  systemPrompt: string;
}

/** CLI arguments for one isolated, tool-less call (REQ-BRF-001). The prompt goes on stdin. */
export function claudeArgs(call: ClaudeCall): string[] {
  return [
    "-p",
    "--output-format",
    "json",
    "--model",
    call.model,
    "--system-prompt",
    call.systemPrompt,
    "--tools",
    "",
    "--strict-mcp-config",
    "--no-session-persistence",
  ];
}

const OutputSchema = z.object({
  is_error: z.boolean(),
  subtype: z.string().optional(),
  result: z.string().optional(),
  modelUsage: z.record(z.string(), z.unknown()).optional(),
});

export type ClaudeResult = { ok: true; text: string; modelUsed: string | null } | { ok: false; message: string };

/** Validates the CLI's JSON output (REQ-BRF-001). */
export function parseClaudeOutput(stdout: string): ClaudeResult {
  let data: unknown;
  try {
    data = JSON.parse(stdout);
  } catch {
    return { ok: false, message: `Claude's output is not JSON: ${stdout.trim().slice(0, 200)}` };
  }
  const parsed = OutputSchema.safeParse(data);
  if (!parsed.success) return { ok: false, message: "Claude's JSON output has an unexpected shape" };
  const { is_error, subtype, result, modelUsage } = parsed.data;
  if (is_error) return { ok: false, message: `Claude returned an error (${subtype ?? "unknown"}): ${result ?? ""}`.trim() };
  const text = (result ?? "").trim();
  if (text === "") return { ok: false, message: "Claude returned an empty answer" };
  return { ok: true, text, modelUsed: Object.keys(modelUsage ?? {})[0] ?? null };
}

/** REQ-BRF-001: the brief runs on the owner's plan through CLAUDE_CODE_OAUTH_TOKEN, never an API key. */
export function checkModelEnv(env: Readonly<Record<string, string | undefined>>): { ok: true } | { ok: false; message: string } {
  if (env["ANTHROPIC_API_KEY"]) return { ok: false, message: "ANTHROPIC_API_KEY is set. The brief runs on CLAUDE_CODE_OAUTH_TOKEN only; unset the key." };
  if (!env["CLAUDE_CODE_OAUTH_TOKEN"]) return { ok: false, message: "CLAUDE_CODE_OAUTH_TOKEN is not set, so Claude did not write a brief. The rules write one instead." };
  return { ok: true };
}

/** A token copied from a terminal can carry a line break where the window wrapped. Tokens never contain spaces. */
export function cleanToken(token: string): string {
  return token.replace(/\s+/g, "");
}

/** Says what to do about a refused token, which otherwise reads as a problem with the model. */
export function explainFailure(message: string): string {
  if (!/\b401\b|authenticate|bearer token/i.test(message)) return message;
  return "Claude refused CLAUDE_CODE_OAUTH_TOKEN. Run `claude setup-token`, save the new value as the repository secret, and run this workflow again.";
}
