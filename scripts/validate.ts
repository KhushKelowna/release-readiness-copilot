/** Checks the committed policy and data (REQ-POL-001, REQ-EVI-001). */
import { EVIDENCE_FILE, loadEvidence, loadPolicy } from "./load.ts";

try {
  const policy = await loadPolicy();
  const gates = policy.stations.flatMap((s) => s.gates);
  console.log(`release-policy.yaml: ${policy.stations.length} stations, ${gates.length} gates (${gates.filter((g) => g.level === "blocker").length} blockers)`);
  const evidence = await loadEvidence();
  console.log(`${EVIDENCE_FILE}: checked at ${evidence.checkedAt}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
