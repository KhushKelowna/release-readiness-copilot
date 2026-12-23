/** The release policy's schema and checks (REQ-POL-001, REQ-POL-002). */
import { z } from "zod";

export const GATE_IDS = [
  "app-ci",
  "regression",
  "smoke",
  "mobile",
  "flaky-rate",
  "scored-share",
  "eval-live",
  "answer-quality",
  "agent-quality",
  "judge-trust",
  "attack-rate",
  "critical-attacks",
  "safe-requests",
  "redteam-live",
  "main-green",
  "change-failure-rate",
  "p1-coverage",
] as const;
export type GateId = (typeof GATE_IDS)[number];

/** Gates that compare a number need a limit in the policy. The red team's limits come from its own repo (REQ-POL-003). */
export const NEEDS_LIMIT: readonly GateId[] = ["flaky-rate", "scored-share", "answer-quality", "agent-quality", "judge-trust", "change-failure-rate", "p1-coverage"];

const repo = z.strictObject({ owner: z.string().min(1), name: z.string().min(1) });
export type Repo = z.infer<typeof repo>;

const gate = z.strictObject({
  id: z.enum(GATE_IDS),
  title: z.string().min(1),
  level: z.enum(["blocker", "warning"]),
  limit: z.number().min(0).max(1).optional(),
  minSample: z.number().int().positive().optional(),
  maxAgeHours: z.number().positive().optional(),
  why: z.string().min(1),
  fix: z.string().min(1),
});
export type Gate = z.infer<typeof gate>;

const station = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, "must be kebab-case"),
  name: z.string().min(1),
  asks: z.string().min(1),
  gates: z.array(gate).min(1),
});

export const policySchema = z.strictObject({
  maxCheckAgeHours: z.number().positive(),
  repos: z.strictObject({ app: repo, automation: repo, evals: repo, redteam: repo, scorecard: repo }),
  radar: z.strictObject({ baseUrl: z.url({ protocol: /^https$/ }), projects: z.array(z.string().min(1)).min(1) }),
  doesNotShip: z.array(z.string().min(1)),
  stations: z.array(station).min(1),
});
export type Policy = z.infer<typeof policySchema>;

function repeated(values: readonly string[]): string[] {
  return [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];
}

export function checkPolicy(raw: unknown): { policy?: Policy; problems: string[] } {
  const parsed = policySchema.safeParse(raw);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => `${i.path.join(".") || "policy"}: ${i.message}`) };
  const gates = parsed.data.stations.flatMap((s) => s.gates);
  const problems = [
    ...repeated(gates.map((g) => g.id)).map((id) => `stations: gate "${id}" appears more than once`),
    ...repeated(parsed.data.stations.map((s) => s.id)).map((id) => `stations: station "${id}" appears more than once`),
    ...GATE_IDS.filter((id) => !gates.some((g) => g.id === id)).map((id) => `stations: gate "${id}" has a rule in code but is missing here`),
    ...gates.filter((g) => NEEDS_LIMIT.includes(g.id) && g.limit === undefined).map((g) => `stations: gate "${g.id}" needs a limit`),
  ];
  return problems.length > 0 ? { problems } : { policy: parsed.data, problems };
}

/** REQ-EVI-004: whether a changed file can reach users. */
export function ships(path: string, doesNotShip: readonly string[]): boolean {
  return !doesNotShip.some((rule) => (rule.endsWith("/") ? path.startsWith(rule) : rule.startsWith("*.") ? path.endsWith(rule.slice(1)) : path === rule));
}
