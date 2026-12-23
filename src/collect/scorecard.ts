/** Delivery metrics from the scorecard's snapshots, computed with its own code (REQ-EVI-005). Pure. */
import { computeMetrics } from "../../sources/quality-scorecard/src/lib/metrics.ts";
import { checkSnapshot, type Snapshot } from "../../sources/quality-scorecard/src/lib/snapshot.ts";
import type { ScorecardData } from "../lib/evidence.ts";

export interface ScorecardRepos {
  app: string;
  automation: string;
}

export function scorecardData(raw: readonly unknown[], repos: ScorecardRepos): { data: ScorecardData; at: string } {
  const snapshots: Snapshot[] = raw.map((r) => {
    const { snapshot, problems } = checkSnapshot(r);
    if (!snapshot) throw new Error(`a scorecard snapshot is not valid: ${problems[0] ?? "unknown problem"}`);
    return snapshot;
  });
  snapshots.sort((a, b) => a.week.localeCompare(b.week));
  const latest = snapshots.at(-1);
  if (!latest) throw new Error("the scorecard has no snapshots yet");

  // The assumptions only feed test ROI, which the policy does not use.
  const metricsFor = (week: string) =>
    computeMetrics({ week, snapshots, assumptions: { manualMinutesPerCase: 0, upkeepMinutesPerChange: 0 }, appRepo: repos.app, automationRepo: repos.automation });
  const metrics = metricsFor(latest.week);

  const restore = metrics["time-to-restore-hours"];
  const redRepos = Object.keys(restore?.detail ?? {}).flatMap((key) => /^red since \((.+)\)$/.exec(key)?.[1] ?? []);
  const unread = latest.repos.filter((r) => !r.ciRuns.collected).map((r) => r.name);

  // A change's failure is only known a week later, so use the newest week that has a value.
  const failure = [...snapshots].reverse().map((s) => metricsFor(s.week)["change-failure-rate"]);
  const withValue = failure.find((m) => m !== undefined && m.value !== null);
  const pending = failure.find((m) => m !== undefined && m.n > 0)?.note ?? failure[0]?.note;
  const p1 = metrics["p1-automation-coverage"];
  const detail = (key: string): number => (typeof p1?.detail?.[key] === "number" ? p1.detail[key] : 0);

  return {
    at: latest.collectedAt,
    data: {
      week: latest.week,
      redRepos,
      ...(unread.length > 0 ? { redReposNote: `The scorecard could not read CI for ${unread.join(", ")}` } : {}),
      changeFailureRate: withValue?.value ?? null,
      ...(!withValue && pending ? { changeFailureNote: pending } : {}),
      p1Coverage: p1?.value ?? null,
      p1Automated: detail("automated"),
      p1Designed: detail("designed"),
    },
  };
}
