/** Combines the published check with one made in the visitor's browser (REQ-SITE-004). */
import type { Evidence, FactName } from "./evidence.ts";

export interface Recheck {
  evidence: Evidence;
  /** Sources the published check could read and this one could not. */
  lost: { name: FactName; reason: string }[];
}

/**
 * A visitor's network or GitHub's anonymous limit must not turn a real answer into "unknown".
 * If the new check lost a source, the published one stays, and the page says so.
 */
export function pickEvidence(published: Evidence, live: Evidence): Recheck {
  const names = Object.keys(live.facts) as FactName[];
  const lost = names.flatMap((name) => {
    const fact = live.facts[name];
    return !fact.collected && published.facts[name].collected ? [{ name, reason: fact.reason }] : [];
  });
  return { evidence: lost.length > 0 ? published : live, lost };
}
