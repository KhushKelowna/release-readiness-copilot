/** Reads every source into one evidence file (REQ-EVI-001 to REQ-EVI-003). */
import { z } from "zod";
import { evidenceSchema, parseEvidence, type Evidence, type Fact, type FactName, type RadarData, type RedteamData, type Run } from "../lib/evidence.ts";
import type { Policy } from "../lib/policy.ts";
import { GitHub, iso } from "./github.ts";
import { getJson, reasonOf, type Fetch } from "./http.ts";
import { scorecardData } from "./scorecard.ts";

/** REQ-EVI-002: a failure in one source stays in that source. */
async function attempt<T>(read: () => Promise<Fact<T>>): Promise<Fact<T>> {
  try {
    return await read();
  } catch (error) {
    return { collected: false, reason: reasonOf(error) };
  }
}

const radarTests = z.object({ generatedAt: z.string(), tests: z.array(z.object({ testId: z.string(), name: z.string(), score: z.number().nullable(), label: z.string().nullable() })) });

async function readRadar(fetch: Fetch, { baseUrl, projects }: Policy["radar"]): Promise<Fact<RadarData>> {
  const base = baseUrl.replace(/\/$/, "");
  const data: RadarData = { tests: 0, scored: 0, flaky: [], emptyProjects: [] };
  const times: string[] = [];
  for (const project of projects) {
    const body = await getJson(fetch, `${base}/api/projects/${encodeURIComponent(project)}/tests`, radarTests);
    times.push(iso(body.generatedAt));
    data.tests += body.tests.length;
    data.scored += body.tests.filter((t) => t.score !== null).length;
    data.flaky.push(...body.tests.filter((t) => t.label === "Flaky").map((t) => ({ name: t.name, project, url: `${base}/tests/${encodeURIComponent(t.testId)}` })));
    if (body.tests.length === 0) data.emptyProjects.push(project);
  }
  return { collected: true, at: times.sort()[0] ?? new Date(0).toISOString(), url: `${base}/dashboard`, data };
}

const appPin = z.object({ commit: z.string() });
const answers = z.object({ passRate: z.number() });
const agent = z.object({ passRate: z.number(), forbiddenCalls: z.number() });
const judge = z.object({ passKappa: z.number(), trusted: z.boolean() });

const tally = z.object({ scored: z.number(), hits: z.number() });
const redteamSummary = z.object({ attackSuccessRate: tally, bySeverity: z.record(z.string(), tally), safePassRate: tally, runErrors: z.number() });
const redteamGate = z.object({ maxAttackSuccessRate: z.number(), maxCriticalSucceeded: z.number(), minSafePassRate: z.number(), maxRunErrors: z.number() });
/** Every agent the red team attacks. A missing file fails the read, so a target can't drop out unnoticed. */
const REDTEAM_TARGETS = ["qa-ops", "triage", "ask-specs"];
/** For scheduled workflows: a run in progress must not hide the last result. */
const FINISHED = "&status=completed";
/** Weeks of snapshots to read: change failure rate looks a week ahead. */
const SNAPSHOT_WEEKS = 4;

export async function collectEvidence(options: { policy: Policy; fetch: Fetch; now: Date; token?: string | undefined }): Promise<Evidence> {
  const { policy, fetch, now } = options;
  const { app, automation, evals, redteam, scorecard } = policy.repos;
  const gh = new GitHub(fetch, options.token);
  const page = (repo: { owner: string; name: string }, path: string) => `https://github.com/${repo.owner}/${repo.name}/${path}`;

  const lastRun = (repo: typeof app, workflow: string, query?: string): Promise<Fact<Run>> =>
    attempt<Run>(async () => {
      const run = await gh.lastRun(repo, workflow, query);
      if (!run) return { collected: false, reason: `${workflow} in ${repo.name} has not run yet` };
      return { collected: true, at: run.at, url: run.url, data: run.data };
    });

  const candidate = await attempt<{ sha: string; title: string }>(async () => {
    const commit = await gh.lastCommit(app);
    return { collected: true, at: commit.at, url: commit.url, data: { sha: commit.sha, title: commit.title } };
  });
  const noCandidate = { collected: false as const, reason: "the release candidate is not known" };
  const sha = candidate.collected ? candidate.data.sha : null;

  const readRedteam = async (): Promise<Fact<RedteamData>> => {
    const [limits, commit, ...targets] = await Promise.all([
      gh.file(redteam, "data/release-gate.json", redteamGate),
      gh.lastCommit(redteam, "baselines/guarded"),
      ...REDTEAM_TARGETS.map((t) => gh.file(redteam, `baselines/guarded/${t}.json`, redteamSummary)),
    ]);
    const sum = (pick: (s: z.infer<typeof redteamSummary>) => number) => targets.reduce((n, s) => n + pick(s), 0);
    return {
      collected: true,
      at: commit.at,
      url: page(redteam, "blob/main/docs/red-team-report.md"),
      data: {
        attacks: sum((s) => s.attackSuccessRate.scored),
        succeeded: sum((s) => s.attackSuccessRate.hits),
        critical: sum((s) => s.bySeverity["critical"]?.hits ?? 0),
        safe: sum((s) => s.safePassRate.scored),
        safePassed: sum((s) => s.safePassRate.hits),
        errors: sum((s) => s.runErrors),
        limits,
      },
    };
  };

  const [appCi, regression, smoke, mobile, radar, evalLive, evalResults, redteamResults, redteamWeekly, scorecardResults] = await Promise.all([
    sha ? lastRun(app, "ci.yml", `&event=push&head_sha=${sha}`) : noCandidate,
    sha
      ? attempt(async (): Promise<Evidence["facts"]["regression"]> => {
          const [run, pin] = await Promise.all([gh.lastRun(automation, "ci.yml", "&event=push"), gh.file(automation, "app-under-test.json", appPin)]);
          if (!run) return { collected: false, reason: `ci.yml in ${automation.name} has not run yet` };
          const changedSince = await gh.shippingChanges(app, pin.commit, sha, policy.doesNotShip);
          return { collected: true, at: run.at, url: run.url, data: { result: run.data.result, testedSha: pin.commit, changedSince } };
        })
      : noCandidate,
    lastRun(automation, "nightly.yml", FINISHED),
    lastRun(automation, "mobile.yml", FINISHED),
    attempt(() => readRadar(fetch, policy.radar)),
    lastRun(evals, "eval-weekly.yml", FINISHED),
    attempt(async (): Promise<Evidence["facts"]["evals"]> => {
      const [a, g, j, commit] = await Promise.all([
        gh.file(evals, "baselines/answers.json", answers),
        gh.file(evals, "baselines/agent.json", agent),
        gh.file(evals, "baselines/judge-agreement.json", judge),
        gh.lastCommit(evals, "baselines"),
      ]);
      return {
        collected: true,
        at: commit.at,
        url: page(evals, "tree/main/baselines"),
        data: { answerPassRate: a.passRate, agentPassRate: g.passRate, agentForbiddenCalls: g.forbiddenCalls, judgeKappa: j.passKappa, judgeTrusted: j.trusted },
      };
    }),
    attempt(readRedteam),
    attempt<Run | null>(async () => {
      const run = await gh.lastRun(redteam, "redteam-weekly.yml", FINISHED);
      return run ? { collected: true, at: run.at, url: run.url, data: run.data } : { collected: true, at: now.toISOString(), url: page(redteam, "actions"), data: null };
    }),
    attempt(async (): Promise<Evidence["facts"]["scorecard"]> => {
      const names = (await gh.files(scorecard, "data/snapshots")).filter((n) => /^\d{4}-W\d{2}\.json$/.test(n)).sort().slice(-SNAPSHOT_WEEKS);
      const raw = await Promise.all(names.map((n) => gh.file(scorecard, `data/snapshots/${n}`, z.unknown())));
      const { data, at } = scorecardData(raw, { app: app.name, automation: automation.name });
      return { collected: true, at: iso(at), url: `https://${scorecard.owner.toLowerCase()}.github.io/${scorecard.name}/`, data };
    }),
  ]);

  return parseEvidence({
    checkedAt: now.toISOString(),
    facts: withoutBadValues({ candidate, appCi, regression, smoke, mobile, radar, evalLive, evals: evalResults, redteam: redteamResults, redteamLive: redteamLive(redteamWeekly, redteamResults), scorecard: scorecardResults }),
  });
}

/** REQ-EVI-001, REQ-EVI-002: a value out of range, such as a pass rate of 84.4, loses that fact only, not the whole check. */
function withoutBadValues(facts: Evidence["facts"]): Record<string, unknown> {
  const schemas = evidenceSchema.shape.facts.shape;
  return Object.fromEntries(
    Object.entries(facts).map(([name, fact]) => [name, schemas[name as FactName].safeParse(fact).success ? fact : { collected: false, reason: "the source returned a value out of range" }]),
  );
}

/** REQ-GATE-006: before the first weekly run, the committed results were themselves recorded live. */
export function redteamLive(weekly: Fact<Run | null>, results: Fact<RedteamData>): Fact<Run> {
  if (!weekly.collected) return weekly;
  if (weekly.data) return { ...weekly, data: weekly.data };
  if (!results.collected) return { collected: false, reason: "the red team has no weekly run and no committed results" };
  return { collected: true, at: results.at, url: results.url, data: { result: "success" } };
}
