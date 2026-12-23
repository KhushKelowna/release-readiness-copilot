/** The weekly snapshot of raw facts (REQ-SNAP-001, REQ-SNAP-002). */
import { z } from "zod";
import { formatIssues } from "./problems.ts";
import { parseWeek } from "./week.ts";

const time = z.iso.datetime();
const sha = z.string().regex(/^[0-9a-f]{40}$/, "must be a full commit SHA");

/** A fact that could not be read is stored with its reason, never as zero (REQ-SNAP-004). */
const notCollected = z.object({ collected: z.literal(false), reason: z.string().min(1) });

function collectable<T extends z.ZodRawShape>(shape: T) {
  return z.discriminatedUnion("collected", [z.object({ collected: z.literal(true), ...shape }), notCollected]);
}

export const ciConclusion = z.enum(["success", "failure", "cancelled", "skipped", "timed_out", "action_required", "neutral", "stale", "startup_failure", "pending", "none"]);
export type CiConclusion = z.infer<typeof ciConclusion>;

const pullRequest = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  createdAt: time,
  mergedAt: time,
  firstCommitAt: time,
  mergeCommitSha: sha,
  /** How the CI workflow ended on the merge commit's push to the default branch. */
  mergeCi: ciConclusion,
});

const ciRun = z.object({
  id: z.number().int().positive(),
  headSha: sha,
  conclusion: ciConclusion,
  startedAt: time,
  updatedAt: time,
});

const issue = z.object({ number: z.number().int().positive(), createdAt: time, closedAt: time.nullable() });

const repoFacts = z.object({
  owner: z.string(),
  name: z.string(),
  role: z.string(),
  pullRequests: collectable({ items: z.array(pullRequest) }),
  ciRuns: collectable({ workflow: z.string(), items: z.array(ciRun) }),
  escapedDefects: z.discriminatedUnion("tracked", [
    z.object({ tracked: z.literal(true), issues: z.array(issue) }),
    z.object({ tracked: z.literal(false) }),
  ]),
});

const radarTest = z.object({
  project: z.string(),
  testId: z.string(),
  score: z.number().nullable(),
  label: z.string().nullable(),
});

const designedCase = z.object({ id: z.string().regex(/^TC-[A-Z]+-\d{3}$/), priority: z.string() });

export const snapshotSchema = z.object({
  week: z.string().refine((w) => parseWeek(w) !== null, "must be an ISO week such as 2026-W51"),
  collectedAt: time,
  /** True while the week is still running (REQ-SNAP-005). */
  partial: z.boolean(),
  repos: z.array(repoFacts),
  radar: collectable({ readAt: time, tests: z.array(radarTest) }),
  automation: collectable({ commit: sha, designed: z.array(designedCase), automated: z.array(z.string()) }),
  evals: collectable({
    commit: sha,
    retrievalHitAt5: z.number(),
    answerPassRate: z.number(),
    agentPassRate: z.number(),
    designerCoverage: z.number(),
    judgeKappa: z.number(),
  }),
});

export type Snapshot = z.infer<typeof snapshotSchema>;
export type RepoFacts = Snapshot["repos"][number];
export type PullRequestFact = z.infer<typeof pullRequest>;
export type CiRunFact = z.infer<typeof ciRun>;
export type RadarFacts = Snapshot["radar"];
export type AutomationFacts = Snapshot["automation"];
export type EvalFacts = Snapshot["evals"];

/** Checks a snapshot, and that its week matches the file it came from when a name is given. */
export function checkSnapshot(raw: unknown, fileWeek?: string): { snapshot?: Snapshot; problems: string[] } {
  const parsed = snapshotSchema.safeParse(raw);
  if (!parsed.success) return { problems: formatIssues(parsed.error) };
  if (fileWeek !== undefined && parsed.data.week !== fileWeek) {
    return { problems: [`week: is ${parsed.data.week} but the file is named ${fileWeek}.json`] };
  }
  return { snapshot: parsed.data, problems: [] };
}
