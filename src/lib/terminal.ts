/** The decision as plain text for a terminal or a CI log (REQ-CLI-001). */
import { VERDICT_LABEL, verdictReason, type Decision, type Status, type Verdict } from "./decide.ts";

const MARK: Record<Status, string> = { pass: "PASS   ", fail: "FAIL   ", unknown: "UNKNOWN" };

export function terminalReport(decision: Decision): string {
  const c = decision.candidate;
  const lines = [`Can we ship today? ${VERDICT_LABEL[decision.verdict]}.`, verdictReason(decision), `Release candidate: ${c.collected ? c.data.sha.slice(0, 7) : `unknown (${c.reason})`}`];
  for (const station of decision.stations) {
    lines.push("", `${station.name}: ${VERDICT_LABEL[station.call]}`);
    for (const g of station.gates) {
      lines.push(`  ${MARK[g.status]} ${g.id}${g.level === "warning" ? " (warning)" : ""}: ${g.measured}. Needs: ${g.required}`);
      if (g.status !== "pass") lines.push(`          Next: ${g.fix}`);
    }
  }
  return lines.join("\n");
}

export function exitCode(verdict: Verdict): 0 | 1 | 2 {
  return verdict === "go" ? 0 : verdict === "no-go" ? 1 : 2;
}
