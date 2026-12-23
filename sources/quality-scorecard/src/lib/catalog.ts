/** Every metric the scorecard reports, with the requirement that defines it (REQ-CI-002). */

export type Unit = "count" | "hours" | "ratio" | "score";

export interface Metric {
  id: string;
  name: string;
  unit: Unit;
  /** Which way is better. */
  better: "up" | "down";
  /** The requirement in docs/requirements.md that defines how the number is made. */
  requirement: string;
}

export const METRICS: readonly Metric[] = [
  { id: "deployments", name: "Deployments", unit: "count", better: "up", requirement: "REQ-DORA-001" },
  { id: "lead-time-hours", name: "Lead time for changes", unit: "hours", better: "down", requirement: "REQ-DORA-002" },
  { id: "change-failure-rate", name: "Change failure rate", unit: "ratio", better: "down", requirement: "REQ-DORA-003" },
  { id: "time-to-restore-hours", name: "Time to restore", unit: "hours", better: "down", requirement: "REQ-DORA-004" },
  { id: "flaky-rate", name: "Flaky rate", unit: "ratio", better: "down", requirement: "REQ-QM-001" },
  { id: "unscored-share", name: "Tests with no flaky score", unit: "ratio", better: "down", requirement: "REQ-QM-001" },
  { id: "escaped-defects", name: "Escaped defects", unit: "count", better: "down", requirement: "REQ-QM-002" },
  { id: "automation-coverage", name: "Automation coverage", unit: "ratio", better: "up", requirement: "REQ-QM-003" },
  { id: "p1-automation-coverage", name: "P1 automation coverage", unit: "ratio", better: "up", requirement: "REQ-QM-003" },
  { id: "retrieval-hit-at-5", name: "Ask the specs: retrieval hit@5", unit: "ratio", better: "up", requirement: "REQ-QM-004" },
  { id: "answer-pass-rate", name: "Ask the specs: answer pass rate", unit: "ratio", better: "up", requirement: "REQ-QM-004" },
  { id: "agent-pass-rate", name: "Triage agent pass rate", unit: "ratio", better: "up", requirement: "REQ-QM-004" },
  { id: "designer-coverage", name: "Test designer coverage", unit: "ratio", better: "up", requirement: "REQ-QM-004" },
  { id: "judge-kappa", name: "LLM judge agreement (kappa)", unit: "score", better: "up", requirement: "REQ-QM-004" },
  { id: "hours-saved", name: "Manual testing hours saved", unit: "hours", better: "up", requirement: "REQ-QM-005" },
  { id: "test-roi", name: "Test automation ROI", unit: "ratio", better: "up", requirement: "REQ-QM-005" },
];

export function metricIds(): string[] {
  return METRICS.map((m) => m.id);
}
