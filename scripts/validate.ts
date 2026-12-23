/** Checks the committed policy and data (REQ-POL-001). */
import { loadPolicy } from "./load.ts";

try {
  const policy = await loadPolicy();
  const gates = policy.stations.flatMap((s) => s.gates);
  console.log(`release-policy.yaml: ${policy.stations.length} stations, ${gates.length} gates (${gates.filter((g) => g.level === "blocker").length} blockers)`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
