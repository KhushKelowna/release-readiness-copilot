/** The risk brief: what Claude is told, what it may say back, and the fallback the rules write (REQ-BRF). */
import { z } from "zod";
import { openGates, VERDICT_LABEL, verdictReason, type Decision } from "../decide.ts";

export interface Brief {
  summary: string;
  risks: { gate: string; risk: string; next: string }[];
}

export interface StoredBrief extends Brief {
  createdAt: string;
  modelUsed: string | null;
  /** The facts it was written from, kept so anyone can check it. */
  facts: string;
}

export const SYSTEM_PROMPT = [
  "You explain a software release decision to the person who has to stand behind it. They are smart, busy and not an engineer.",
  "Fixed rules have already made the decision. Never question it, change it or suggest an exception.",
  'Answer with one JSON object and nothing else: {"summary": string, "risks": [{"gate": string, "risk": string, "next": string}]}.',
  "summary: one or two sentences on what stands out and what to do first. Don't repeat the verdict word.",
  "risks: exactly one entry for each open check, in the order given, with its id as gate. If there are no open checks, use an empty list.",
  "risk: one or two sentences on what could go wrong for users or the team if we shipped with this open. Say when the honest answer is that we don't know.",
  "next: one sentence with the first concrete step.",
  "Use only the facts you are given. Every number and date you write must appear in the facts exactly as written there. Never work out a new number.",
  "Write plain text in everyday words: no markdown, no HTML, no jargon the facts don't explain.",
].join("\n");

/** REQ-BRF-002: written so it only changes when the open checks change, which keeps the number of model calls low. */
export function briefFacts(decision: Decision): string {
  const open = openGates(decision);
  const station = (id: string): string => decision.stations.find((s) => s.gates.some((g) => g.id === id))?.name ?? "";
  const passed = decision.stations.flatMap((s) => s.gates).filter((g) => g.status === "pass");
  return [
    `Decision made by the rules: ${VERDICT_LABEL[decision.verdict]}. ${verdictReason(decision)}`,
    "",
    open.length === 0 ? "Open checks: none" : "Open checks:",
    ...open.flatMap((g) => [
      `- id: ${g.id}`,
      `  check: ${g.title} (${station(g.id)})`,
      `  weight: ${g.level === "blocker" ? "blocks the release" : "smaller risk, does not block"}`,
      `  result: ${g.status === "fail" ? "failed" : "unknown"}`,
      `  found: ${g.measured}`,
      `  needed: ${g.required}`,
      `  why it matters: ${g.why}`,
      `  usual next step: ${g.fix}`,
    ]),
    "",
    passed.length === 0 ? "Passed checks: none" : "Passed checks:",
    ...passed.map((g) => `- ${g.title}`),
  ].join("\n");
}

const text = (max: number) => z.string().trim().min(1).max(max);
const briefSchema = z.strictObject({ summary: text(500), risks: z.array(z.strictObject({ gate: z.string(), risk: text(500), next: text(300) })) });

/** Dates are one value, so a changed year is caught. */
const NUMBER = /\d{4}-\d{2}-\d{2}|\d{4}-W\d{1,2}|\d+(?:\.\d+)?/g;
const numbersIn = (s: string): string[] => [...s.replace(/(\d),(\d{3})\b/g, "$1$2").matchAll(NUMBER)].map((m) => (/^\d+(\.\d+)?$/.test(m[0]) ? String(Number(m[0])) : m[0]));

export function unsupportedNumbers(said: string, facts: string): string[] {
  const allowed = new Set(numbersIn(facts));
  return [...new Set(numbersIn(said).filter((n) => !allowed.has(n)))];
}

const SAYS_SHIP = /\b(safe|ready|clear(ed)?|good|okay|ok|fine) to (ship|release|go|launch)\b|\bship it\b|\bgo ahead\b/i;
const NEGATED = /\b(not|never|isn't|aren't|before|until|n't)\b[^.]*$/i;

function claimsReady(said: string): boolean {
  const match = SAYS_SHIP.exec(said);
  return match !== null && !NEGATED.test(said.slice(0, match.index));
}

/** REQ-BRF-003: reads Claude's answer and returns every reason it can't be published. */
export function checkBrief(answer: string, decision: Decision): { brief: Brief; problems: [] } | { brief?: undefined; problems: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return { problems: ["the answer is not one JSON object"] };
  }
  const parsed = briefSchema.safeParse(raw);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => `${i.path.join(".") || "answer"}: ${i.message}`) };
  const brief = parsed.data;
  const said = [brief.summary, ...brief.risks.flatMap((r) => [r.risk, r.next])];
  const problems: string[] = [];

  const expected = openGates(decision).map((g) => g.id as string);
  const given = brief.risks.map((r) => r.gate);
  if (expected.join() !== given.join()) problems.push(`risks must cover exactly these checks in this order: ${expected.join(", ") || "none"}`);
  const numbers = unsupportedNumbers(said.join("\n"), briefFacts(decision));
  if (numbers.length > 0) problems.push(`these numbers are not in the facts: ${numbers.join(", ")}`);
  if (said.some((s) => /[<>`]|\*\*|^\s*([#*-]|\d+\.)\s|\]\(/m.test(s))) problems.push("use plain text without markdown or HTML");
  if (decision.verdict !== "go" && said.some(claimsReady)) problems.push("the text says it is fine to ship, and the decision is not go");
  return problems.length > 0 ? { problems } : { brief, problems: [] };
}

/** REQ-BRF-004: the same brief from the policy's own words, for when Claude has not written one for these facts. */
export function ruleBrief(decision: Decision): Brief {
  return { summary: verdictReason(decision), risks: openGates(decision).map((g) => ({ gate: g.id, risk: g.why, next: g.fix })) };
}

const storedSchema = briefSchema.extend({ createdAt: z.iso.datetime(), modelUsed: z.string().nullable(), facts: z.string() });

export function parseStoredBrief(raw: unknown): StoredBrief {
  return storedSchema.parse(raw);
}

/** REQ-BRF-004: Claude's brief is only used for the facts it was written from, and is checked again before use. */
export function briefFor(decision: Decision, stored: StoredBrief | null): { brief: Brief; by: "claude" | "rules"; stored?: StoredBrief } {
  if (stored && stored.facts === briefFacts(decision)) {
    const checked = checkBrief(JSON.stringify({ summary: stored.summary, risks: stored.risks }), decision);
    if (checked.brief) return { brief: checked.brief, by: "claude", stored };
  }
  return { brief: ruleBrief(decision), by: "rules" };
}
