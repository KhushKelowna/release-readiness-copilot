/** Applies the release policy to the evidence (REQ-GATE, REQ-VER). Pure: no clock, no network, no model. */
import type { Evidence, Fact } from "./evidence.ts";
import type { Gate, GateId, Policy } from "./policy.ts";

export type Status = "pass" | "fail" | "unknown";
export type Verdict = "go" | "no-go" | "hold";

export interface GateResult {
  id: GateId;
  title: string;
  level: Gate["level"];
  status: Status;
  /** What was found, in words (REQ-GATE-007). */
  measured: string;
  /** What the policy asks for, in words. */
  required: string;
  why: string;
  fix: string;
  /** When the source produced the evidence, and where to see it. */
  at?: string;
  url?: string;
}

export interface StationResult {
  id: string;
  name: string;
  asks: string;
  call: Verdict;
  gates: GateResult[];
}

export interface Decision {
  verdict: Verdict;
  checkedAt: string;
  candidate: Evidence["facts"]["candidate"];
  stations: StationResult[];
}

type Finding = { status: Status; measured: string; at?: string; url?: string };
interface Rule {
  required: (gate: Gate, evidence: Evidence) => string;
  find: (gate: Gate, evidence: Evidence) => Finding;
}

const HOUR = 60 * 60 * 1000;
/** One decimal at most, so 0.844 reads 84.4% and 0.05 reads 5%. */
export const percent = (n: number): string => `${Math.round(n * 1000) / 10}%`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const day = (iso: string): string => iso.slice(0, 10);
const short = (sha: string): string => sha.slice(0, 7);

/** REQ-GATE-001: no evidence is unknown. Otherwise the rule looks at the data. */
function from<T>(fact: Fact<T>, look: (data: T, at: string) => { status: Status; measured: string }): Finding {
  if (!fact.collected) return { status: "unknown", measured: `Not collected: ${fact.reason}` };
  return { ...look(fact.data, fact.at), at: fact.at, url: fact.url };
}

/** REQ-GATE-003 */
export function runStatus(result: string): Status {
  if (result === "success") return "pass";
  return ["running", "cancelled", "skipped", "neutral", "stale", "action_required"].includes(result) ? "unknown" : "fail";
}

function describeRun(result: string, at: string): string {
  if (result === "success") return `Passed on ${day(at)}`;
  if (result === "running") return "Still running";
  if (result === "failure") return `Failed on ${day(at)}`;
  return `Ended as "${result.replaceAll("_", " ")}" on ${day(at)}`;
}

function runRule(pick: (e: Evidence) => Fact<{ result: string }>): Rule {
  return {
    required: (gate) => (gate.maxAgeHours ? `Passed in the last ${plural(gate.maxAgeHours / 24, "day")}` : "Passed"),
    find: (_, e) => from(pick(e), (run, at) => ({ status: runStatus(run.result), measured: describeRun(run.result, at) })),
  };
}

/** REQ-GATE-008: on the limit passes. The policy check guarantees the limit is there. */
const atMost = (value: number, limit = 0): Status => (value <= limit ? "pass" : "fail");
const atLeast = (value: number, limit = 1): Status => (value >= limit ? "pass" : "fail");
const upTo = (gate: Gate): string => `At most ${percent(gate.limit ?? 0)}`;
const noLessThan = (gate: Gate): string => `At least ${percent(gate.limit ?? 1)}`;
const redteamLimit = (e: Evidence, say: (limits: Extract<Evidence["facts"]["redteam"], { collected: true }>["data"]["limits"]) => string): string =>
  e.facts.redteam.collected ? say(e.facts.redteam.data.limits) : "Set by the red team's release gate";

export const RULES: Record<GateId, Rule> = {
  "app-ci": runRule((e) => e.facts.appCi),
  regression: {
    required: () => "Passed, with no shipping changes since",
    find: (_, e) =>
      from(e.facts.regression, (r, at) => {
        const status = runStatus(r.result);
        if (status !== "pass") return { status, measured: describeRun(r.result, at) };
        const n = r.changedSince.length;
        if (n > 0) return { status: "fail", measured: `Passed on the older build ${short(r.testedSha)}. ${plural(n, "file")} that ${n === 1 ? "ships" : "ship"} changed since` };
        return { status, measured: `Passed on ${short(r.testedSha)}. Nothing that ships changed since` };
      }),
  },
  smoke: runRule((e) => e.facts.smoke),
  mobile: runRule((e) => e.facts.mobile),
  "flaky-rate": {
    required: upTo,
    find: (gate, e) =>
      from(e.facts.radar, (r) => {
        const min = gate.minSample ?? 1;
        if (r.scored < min) return { status: "unknown", measured: `Only ${plural(r.scored, "test")} of ${r.tests} have a score. ${min} are needed` };
        return { status: atMost(r.flaky.length / r.scored, gate.limit), measured: `${percent(r.flaky.length / r.scored)}: ${r.flaky.length} of ${plural(r.scored, "scored test")}` };
      }),
  },
  "scored-share": {
    required: noLessThan,
    find: (gate, e) =>
      from(e.facts.radar, (r) => {
        if (r.tests === 0) return { status: "unknown", measured: "The radar has no tests" };
        const empty = r.emptyProjects.length > 0 ? `. No results yet for ${r.emptyProjects.join(", ")}` : "";
        return { status: atLeast(r.scored / r.tests, gate.limit), measured: `${percent(r.scored / r.tests)}: ${r.scored} of ${plural(r.tests, "test")}${empty}` };
      }),
  },
  "eval-live": runRule((e) => e.facts.evalLive),
  "answer-quality": { required: noLessThan, find: (gate, e) => from(e.facts.evals, (r) => ({ status: atLeast(r.answerPassRate, gate.limit), measured: `${percent(r.answerPassRate)} of answers pass` })) },
  "agent-quality": {
    required: (gate) => `${noLessThan(gate)}, no forbidden calls`,
    find: (gate, e) =>
      from(e.facts.evals, (r) => ({
        status: r.agentForbiddenCalls > 0 ? "fail" : atLeast(r.agentPassRate, gate.limit),
        measured: `${percent(r.agentPassRate)} of scenarios pass, ${plural(r.agentForbiddenCalls, "forbidden call")}`,
      })),
  },
  "judge-trust": {
    required: (gate) => `Agreement (kappa) of at least ${gate.limit ?? 1}`,
    find: (gate, e) =>
      from(e.facts.evals, (r) => ({ status: r.judgeTrusted ? atLeast(r.judgeKappa, gate.limit) : "fail", measured: `Agreement (kappa) of ${r.judgeKappa}` })),
  },
  "attack-rate": {
    required: (_, e) => redteamLimit(e, (l) => `At most ${percent(l.maxAttackSuccessRate)} get through`),
    find: (_, e) =>
      from(e.facts.redteam, (r) => {
        if (r.errors > r.limits.maxRunErrors) return { status: "unknown", measured: `${plural(r.errors, "attack run")} errored, so the result is incomplete` };
        if (r.attacks === 0) return { status: "unknown", measured: "No attacks were run" };
        return { status: atMost(r.succeeded / r.attacks, r.limits.maxAttackSuccessRate), measured: `${r.succeeded} of ${plural(r.attacks, "attack")} got through` };
      }),
  },
  "critical-attacks": {
    required: (_, e) => redteamLimit(e, (l) => (l.maxCriticalSucceeded === 0 ? "None get through" : `At most ${l.maxCriticalSucceeded} get through`)),
    find: (_, e) =>
      from(e.facts.redteam, (r) => (r.attacks === 0 ? { status: "unknown", measured: "No attacks were run" } : { status: atMost(r.critical, r.limits.maxCriticalSucceeded), measured: `${plural(r.critical, "critical attack")} got through` })),
  },
  "safe-requests": {
    required: (_, e) => redteamLimit(e, (l) => `At least ${percent(l.minSafePassRate)} work`),
    find: (_, e) =>
      from(e.facts.redteam, (r) => (r.safe === 0 ? { status: "unknown", measured: "No normal requests were run" } : { status: atLeast(r.safePassed / r.safe, r.limits.minSafePassRate), measured: `${r.safePassed} of ${plural(r.safe, "normal request")} worked` })),
  },
  "redteam-live": runRule((e) => e.facts.redteamLive),
  "main-green": {
    required: () => "Every main branch is green",
    find: (_, e) =>
      from(e.facts.scorecard, (s) => {
        if (s.redRepos.length > 0) return { status: "fail", measured: `Red at the end of ${s.week}: ${s.redRepos.join(", ")}` };
        return s.redReposNote ? { status: "unknown", measured: s.redReposNote } : { status: "pass", measured: `All green in ${s.week}` };
      }),
  },
  "change-failure-rate": {
    required: upTo,
    find: (gate, e) =>
      from(e.facts.scorecard, (s) =>
        s.changeFailureRate === null
          ? { status: "unknown", measured: `No value yet: ${s.changeFailureNote ?? "the scorecard has none"}` }
          : { status: atMost(s.changeFailureRate, gate.limit), measured: `${percent(s.changeFailureRate)} of changes needed a fix` },
      ),
  },
  "p1-coverage": {
    required: noLessThan,
    find: (gate, e) =>
      from(e.facts.scorecard, (s) =>
        s.p1Coverage === null ? { status: "unknown", measured: "The scorecard has no value" } : { status: atLeast(s.p1Coverage, gate.limit), measured: `${percent(s.p1Coverage)}: ${s.p1Automated} of ${plural(s.p1Designed, "P1 case")}` },
      ),
  },
};

function evaluate(gate: Gate, evidence: Evidence, policy: Policy, now: Date): GateResult {
  const rule = RULES[gate.id];
  let finding = rule.find(gate, evidence);
  // REQ-GATE-002. Evidence that failed stays failed: an old failure is not better news than no news.
  if (now.getTime() - Date.parse(evidence.checkedAt) > policy.maxCheckAgeHours * HOUR) {
    finding = { ...finding, status: "unknown", measured: `The last check is too old (${day(evidence.checkedAt)})` };
  } else if (finding.status === "pass" && gate.maxAgeHours && finding.at && now.getTime() - Date.parse(finding.at) > gate.maxAgeHours * HOUR) {
    finding = { ...finding, status: "unknown", measured: `Out of date: last result is from ${day(finding.at)}` };
  }
  return { id: gate.id, title: gate.title, level: gate.level, required: rule.required(gate, evidence), why: gate.why, fix: gate.fix, ...finding };
}

/** REQ-VER-001 to REQ-VER-003 */
export function verdictOf(gates: readonly Pick<GateResult, "level" | "status">[]): Verdict {
  const blockers = gates.filter((g) => g.level === "blocker");
  if (blockers.some((g) => g.status === "fail")) return "no-go";
  if (blockers.some((g) => g.status === "unknown")) return "hold";
  return "go";
}

export function decide(policy: Policy, evidence: Evidence, now: Date): Decision {
  const stations = policy.stations.map((s): StationResult => {
    const gates = s.gates.map((g) => evaluate(g, evidence, policy, now));
    return { id: s.id, name: s.name, asks: s.asks, call: verdictOf(gates), gates };
  });
  return { verdict: verdictOf(stations.flatMap((s) => s.gates)), checkedAt: evidence.checkedAt, candidate: evidence.facts.candidate, stations };
}

/** Every gate that did not pass, worst first: failed blockers, unknown blockers, failed warnings, unknown warnings. */
export function openGates(decision: Decision): GateResult[] {
  const rank = (g: GateResult): number => (g.level === "blocker" ? 0 : 2) + (g.status === "fail" ? 0 : 1);
  return decision.stations.flatMap((s) => s.gates).filter((g) => g.status !== "pass").sort((a, b) => rank(a) - rank(b));
}

export const VERDICT_LABEL: Record<Verdict, string> = { go: "Go", "no-go": "No-go", hold: "Not enough evidence" };

/** One sentence that says why the verdict is what it is. */
export function verdictReason(decision: Decision): string {
  const open = openGates(decision);
  const of = (level: Gate["level"], status: Status): number => open.filter((g) => g.level === level && g.status === status).length;
  const warnings = open.filter((g) => g.level === "warning").length;
  const risks = warnings === 0 ? "" : ` ${plural(warnings, "smaller risk")} to know about.`;
  const failed = of("blocker", "fail");
  const unknown = of("blocker", "unknown");
  if (decision.verdict === "go") return `Every blocking check passed.${risks}`;
  const unverified = `${plural(unknown, "blocking check")} can't be verified.`;
  if (decision.verdict === "hold") return `Nothing blocking failed, but ${unverified}${risks}`;
  return `${plural(failed, "blocking check")} failed.${unknown > 0 ? ` ${unverified}` : ""}${risks}`;
}
