/** Computes every catalogued metric for one week from snapshots (REQ-DORA, REQ-QM). Pure. */
import { METRICS } from "./catalog.ts";
import type { CiConclusion, CiRunFact, PullRequestFact, Snapshot } from "./snapshot.ts";
import { weekEnd, weekStart } from "./week.ts";

export interface MetricValue {
  id: string;
  /** Null when there is nothing to report (REQ-QM-006). */
  value: number | null;
  /** How many items the value is based on. */
  n: number;
  /** REQ-RPT-003: a median over fewer than 3 values or a rate over fewer than 5 items. */
  lowSample: boolean;
  /** Why there is no value, or what the value leaves out. */
  note?: string;
  /** Breakdowns shown next to the value, such as per-repo counts. */
  detail?: Record<string, number | string>;
}

export interface MetricInput {
  week: string;
  /** Every snapshot available, in any order. Later weeks are needed for change failure rate. */
  snapshots: readonly Snapshot[];
  assumptions: { manualMinutesPerCase: number; upkeepMinutesPerChange: number };
  /** Repo names by role. */
  appRepo: string;
  automationRepo: string;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MEDIAN_MIN = 3;
const RATE_MIN = 5;
const FAILED: readonly CiConclusion[] = ["failure", "timed_out", "startup_failure"];

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? null) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** REQ-DORA-003: `fix:`, `fix(scope):` or `Revert …`. */
export function isFixTitle(title: string): boolean {
  return /^(fix(\([^)]*\))?:|Revert\b)/.test(title);
}

export interface RedPeriod {
  start: string;
  /** Null while the branch is still red. */
  end: string | null;
}

/** REQ-DORA-004: red periods from a branch's CI runs, in any order. */
export function redPeriods(runs: readonly CiRunFact[]): RedPeriod[] {
  const sorted = [...new Map(runs.map((r) => [r.id, r])).values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const periods: RedPeriod[] = [];
  let open: string | null = null;
  for (const run of sorted) {
    if (FAILED.includes(run.conclusion) && open === null) open = run.startedAt;
    else if (run.conclusion === "success" && open !== null) {
      periods.push({ start: open, end: run.updatedAt });
      open = null;
    }
  }
  if (open !== null) periods.push({ start: open, end: null });
  return periods;
}

function none(id: string, note: string, n = 0): MetricValue {
  return { id, value: null, n, lowSample: false, note };
}

function inRange(time: string, start: Date, end: Date): boolean {
  const t = Date.parse(time);
  return t >= start.getTime() && t < end.getTime();
}

interface Deployment extends PullRequestFact {
  repo: string;
}

export function computeMetrics(input: MetricInput): Record<string, MetricValue> {
  const snapshot = input.snapshots.find((s) => s.week === input.week);
  if (!snapshot) throw new Error(`no snapshot for ${input.week}`);
  const start = weekStart(input.week);
  const end = weekEnd(input.week);
  const values: MetricValue[] = [];

  // DORA (REQ-DORA-001 to 004, 006)
  const missingPrs = snapshot.repos.filter((r) => !r.pullRequests.collected).map((r) => r.name);
  const deployments: Deployment[] = snapshot.repos.flatMap((r) =>
    r.pullRequests.collected ? r.pullRequests.items.filter((p) => p.mergeCi === "success").map((p) => ({ ...p, repo: r.name })) : [],
  );
  if (missingPrs.length > 0) {
    const note = `pull requests not collected for ${missingPrs.join(", ")}`;
    values.push(none("deployments", note), none("lead-time-hours", note), none("change-failure-rate", note));
  } else {
    const perRepo = Object.fromEntries(snapshot.repos.map((r) => [r.name, deployments.filter((d) => d.repo === r.name).length]));
    values.push({ id: "deployments", value: deployments.length, n: deployments.length, lowSample: false, detail: perRepo });

    const hours = deployments.map((d) => (Date.parse(d.mergedAt) - Date.parse(d.firstCommitAt)) / HOUR);
    const lead = median(hours);
    values.push(
      lead === null
        ? none("lead-time-hours", "no deployments this week")
        : { id: "lead-time-hours", value: lead, n: hours.length, lowSample: hours.length < MEDIAN_MIN },
    );
    values.push(changeFailureRate(input.snapshots, deployments));
  }
  values.push(timeToRestore(input.snapshots, snapshot, start, end));

  // Test signal (REQ-QM-001)
  if (!snapshot.radar.collected) {
    values.push(none("flaky-rate", snapshot.radar.reason), none("unscored-share", snapshot.radar.reason));
  } else {
    const tests = snapshot.radar.tests;
    const scored = tests.filter((t) => t.score !== null);
    const flaky = scored.filter((t) => t.label === "Flaky").length;
    values.push(
      scored.length === 0
        ? none("flaky-rate", `none of the ${tests.length} tests has a flaky score yet`)
        : { id: "flaky-rate", value: flaky / scored.length, n: scored.length, lowSample: scored.length < RATE_MIN, detail: { flaky } },
    );
    values.push(
      tests.length === 0
        ? none("unscored-share", "the radar has no tests")
        : {
            id: "unscored-share",
            value: (tests.length - scored.length) / tests.length,
            n: tests.length,
            lowSample: tests.length < RATE_MIN,
            detail: { unscored: tests.length - scored.length },
          },
    );
  }

  // Escaped defects (REQ-QM-002)
  const tracked = snapshot.repos.filter((r) => r.escapedDefects.tracked);
  if (tracked.length === 0) values.push(none("escaped-defects", "no repo has an escaped-defect label yet"));
  else {
    const issues = tracked.flatMap((r) => (r.escapedDefects.tracked ? r.escapedDefects.issues : []));
    const opened = issues.filter((i) => inRange(i.createdAt, start, end)).length;
    const stillOpen = issues.filter((i) => Date.parse(i.createdAt) < end.getTime() && (i.closedAt === null || Date.parse(i.closedAt) >= end.getTime())).length;
    const untracked = snapshot.repos.filter((r) => !r.escapedDefects.tracked).map((r) => r.name);
    values.push({
      id: "escaped-defects",
      value: opened,
      n: opened,
      lowSample: false,
      detail: { stillOpen },
      ...(untracked.length > 0 ? { note: `not tracked in ${untracked.join(", ")}` } : {}),
    });
  }

  // Automation coverage (REQ-QM-003)
  const automation = snapshot.automation;
  if (!automation.collected) {
    values.push(none("automation-coverage", automation.reason), none("p1-automation-coverage", automation.reason));
  } else {
    const automated = new Set(automation.automated);
    const coverage = (cases: { id: string }[], id: string): MetricValue => {
      const done = cases.filter((c) => automated.has(c.id)).length;
      return cases.length === 0
        ? none(id, "no designed cases")
        : { id, value: done / cases.length, n: cases.length, lowSample: cases.length < RATE_MIN, detail: { automated: done, designed: cases.length } };
    };
    values.push(coverage(automation.designed, "automation-coverage"));
    values.push(coverage(automation.designed.filter((c) => c.priority === "P1"), "p1-automation-coverage"));
  }

  // AI eval quality (REQ-QM-004)
  const evals = snapshot.evals;
  const evalIds = {
    "retrieval-hit-at-5": "retrievalHitAt5",
    "answer-pass-rate": "answerPassRate",
    "agent-pass-rate": "agentPassRate",
    "designer-coverage": "designerCoverage",
    "judge-kappa": "judgeKappa",
  } as const;
  for (const [id, key] of Object.entries(evalIds)) {
    values.push(evals.collected ? { id, value: evals[key], n: 1, lowSample: false, detail: { commit: evals.commit.slice(0, 7) } } : none(id, evals.reason));
  }

  // Test ROI (REQ-QM-005)
  values.push(...testRoi(input, snapshot, deployments, missingPrs));

  const byId = Object.fromEntries(values.map((v) => [v.id, v]));
  for (const metric of METRICS) if (!(metric.id in byId)) throw new Error(`metric ${metric.id} was not computed`);
  return byId;
}

function changeFailureRate(snapshots: readonly Snapshot[], week: readonly Deployment[]): MetricValue {
  const id = "change-failure-rate";
  if (week.length === 0) return none(id, "no deployments this week");
  const coverage = Math.max(...snapshots.map((s) => Date.parse(s.collectedAt)));
  const lastMerge = Math.max(...week.map((d) => Date.parse(d.mergedAt)));
  if (lastMerge + 7 * DAY > coverage) {
    return none(id, `final once 7 days have passed after the last deployment, on ${new Date(lastMerge + 7 * DAY).toISOString().slice(0, 10)}`, week.length);
  }
  const all = new Map<string, Deployment>();
  for (const s of snapshots) {
    for (const r of s.repos) {
      if (!r.pullRequests.collected) continue;
      for (const p of r.pullRequests.items) if (p.mergeCi === "success") all.set(`${r.name}#${p.number}`, { ...p, repo: r.name });
    }
  }
  const failed = week.filter((d) => {
    const next = [...all.values()]
      .filter((o) => o.repo === d.repo && Date.parse(o.mergedAt) > Date.parse(d.mergedAt))
      .sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt))[0];
    return next !== undefined && isFixTitle(next.title) && Date.parse(next.mergedAt) - Date.parse(d.mergedAt) <= 7 * DAY;
  });
  return { id, value: failed.length / week.length, n: week.length, lowSample: week.length < RATE_MIN, detail: { failed: failed.length } };
}

function timeToRestore(snapshots: readonly Snapshot[], snapshot: Snapshot, start: Date, end: Date): MetricValue {
  const id = "time-to-restore-hours";
  const missing = snapshot.repos.filter((r) => !r.ciRuns.collected).map((r) => r.name);
  if (missing.length > 0) return none(id, `CI runs not collected for ${missing.join(", ")}`);
  const durations: number[] = [];
  const detail: Record<string, string> = {};
  for (const repo of snapshot.repos) {
    const runs = snapshots.flatMap((s) => s.repos.filter((r) => r.name === repo.name).flatMap((r) => (r.ciRuns.collected ? r.ciRuns.items : [])));
    for (const period of redPeriods(runs)) {
      if (period.end !== null && inRange(period.end, start, end)) durations.push((Date.parse(period.end) - Date.parse(period.start)) / HOUR);
      const stillRed = period.end === null || Date.parse(period.end) >= end.getTime();
      if (Date.parse(period.start) < end.getTime() && stillRed) detail[`red since (${repo.name})`] = period.start;
    }
  }
  const value = median(durations);
  if (value === null) return { ...none(id, "no red period ended this week"), ...(Object.keys(detail).length > 0 ? { detail } : {}) };
  return { id, value, n: durations.length, lowSample: durations.length < MEDIAN_MIN, ...(Object.keys(detail).length > 0 ? { detail } : {}) };
}

function testRoi(input: MetricInput, snapshot: Snapshot, deployments: readonly Deployment[], missingPrs: readonly string[]): MetricValue[] {
  const automation = snapshot.automation;
  const automationRepo = snapshot.repos.find((r) => r.name === input.automationRepo);
  const reason =
    missingPrs.length > 0 ? `pull requests not collected for ${missingPrs.join(", ")}` : !automation.collected ? automation.reason : null;
  if (reason !== null || !automation.collected || !automationRepo?.pullRequests.collected) {
    const note = reason ?? "automation repo not collected";
    return [none("hours-saved", note), none("test-roi", note)];
  }
  const appDeployments = deployments.filter((d) => d.repo === input.appRepo).length;
  const saved = (appDeployments * automation.automated.length * input.assumptions.manualMinutesPerCase) / 60;
  const changes = automationRepo.pullRequests.items.length;
  const spent = (changes * input.assumptions.upkeepMinutesPerChange) / 60;
  const detail = { appDeployments, automatedCases: automation.automated.length, automationChanges: changes, hoursSpent: spent };
  return [
    { id: "hours-saved", value: saved, n: appDeployments, lowSample: false, detail },
    spent === 0
      ? none("test-roi", "nothing was spent on automation this week")
      : { id: "test-roi", value: (saved - spent) / spent, n: changes, lowSample: false, detail },
  ];
}
