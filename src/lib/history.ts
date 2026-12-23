/** One call per day, so the page can show how readiness moved (REQ-HIS). */
import { z } from "zod";
import { openGates, type Decision } from "./decide.ts";

const daySchema = z.strictObject({
  date: z.iso.date(),
  verdict: z.enum(["go", "no-go", "hold"]),
  /** Blockers that did not pass. */
  blockers: z.array(z.string()),
  candidate: z.string().nullable(),
});
export type Day = z.infer<typeof daySchema>;

export function parseHistory(raw: unknown): Day[] {
  return z.array(daySchema).parse(raw);
}

/** REQ-HIS-001: the last check of a UTC day is that day's call. */
export function addDay(history: readonly Day[], decision: Decision, keep = 180): Day[] {
  const day: Day = {
    date: decision.checkedAt.slice(0, 10),
    verdict: decision.verdict,
    blockers: openGates(decision).filter((g) => g.level === "blocker").map((g) => g.id),
    candidate: decision.candidate.collected ? decision.candidate.data.sha.slice(0, 7) : null,
  };
  return [...history.filter((d) => d.date !== day.date), day].sort((a, b) => a.date.localeCompare(b.date)).slice(-keep);
}
