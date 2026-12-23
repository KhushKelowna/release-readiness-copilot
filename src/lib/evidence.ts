/** The raw facts a check is based on (REQ-EVI-001, REQ-EVI-002). */
import { z } from "zod";

const time = z.iso.datetime();
const link = z.url({ protocol: /^https$/ });
const share = z.number().min(0).max(1);
const count = z.number().int().min(0);

/** `at` is when the source produced the fact, not when it was read. */
function fact<T extends z.ZodType>(data: T) {
  return z.discriminatedUnion("collected", [
    z.object({ collected: z.literal(true), at: time, url: link, data }),
    z.object({ collected: z.literal(false), reason: z.string().min(1) }),
  ]);
}
export type Fact<T> = { collected: true; at: string; url: string; data: T } | { collected: false; reason: string };

/** A workflow run's GitHub conclusion, or "running". */
const run = z.object({ result: z.string().min(1) });
export type Run = z.infer<typeof run>;

const candidate = z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/), title: z.string() });
const regression = z.object({ result: z.string().min(1), testedSha: z.string().regex(/^[0-9a-f]{40}$/), changedSince: z.array(z.string()) });
const radar = z.object({
  tests: count,
  scored: count,
  flaky: z.array(z.object({ name: z.string(), project: z.string(), url: link })),
  emptyProjects: z.array(z.string()),
});
const evals = z.object({ answerPassRate: share, agentPassRate: share, agentForbiddenCalls: count, judgeKappa: z.number().min(-1).max(1), judgeTrusted: z.boolean() });
const redteam = z.object({
  attacks: count,
  succeeded: count,
  critical: count,
  safe: count,
  safePassed: count,
  errors: count,
  limits: z.object({ maxAttackSuccessRate: share, maxCriticalSucceeded: count, minSafePassRate: share, maxRunErrors: count }),
});
const scorecard = z.object({
  week: z.string(),
  redRepos: z.array(z.string()),
  /** Set when the scorecard could not read every repo's CI. */
  redReposNote: z.string().optional(),
  changeFailureRate: share.nullable(),
  changeFailureNote: z.string().optional(),
  p1Coverage: share.nullable(),
  p1Automated: count,
  p1Designed: count,
});

export const evidenceSchema = z.object({
  checkedAt: time,
  facts: z.object({
    candidate: fact(candidate),
    appCi: fact(run),
    regression: fact(regression),
    smoke: fact(run),
    mobile: fact(run),
    radar: fact(radar),
    evalLive: fact(run),
    evals: fact(evals),
    redteam: fact(redteam),
    redteamLive: fact(run),
    scorecard: fact(scorecard),
  }),
});
export type Evidence = z.infer<typeof evidenceSchema>;
export type FactName = keyof Evidence["facts"];
export type RadarData = z.infer<typeof radar>;
export type RedteamData = z.infer<typeof redteam>;
export type ScorecardData = z.infer<typeof scorecard>;

export function parseEvidence(raw: unknown): Evidence {
  const parsed = evidenceSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new Error(`evidence is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
}
