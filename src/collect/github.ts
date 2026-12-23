/** Read-only GitHub access: the REST API for runs and commits, raw files for committed results (REQ-EVI-003). */
import { z } from "zod";
import type { Fact, Run } from "../lib/evidence.ts";
import { ships, type Repo } from "../lib/policy.ts";
import { getJson, type Fetch } from "./http.ts";

const commitSchema = z.object({ sha: z.string(), html_url: z.string(), commit: z.object({ message: z.string(), committer: z.object({ date: z.string() }) }) });
const runSchema = z.object({ head_sha: z.string(), status: z.string(), conclusion: z.string().nullable(), updated_at: z.string(), html_url: z.string() });
const runsSchema = z.object({ workflow_runs: z.array(runSchema) });
const compareSchema = z.object({ files: z.array(z.object({ filename: z.string(), previous_filename: z.string().optional() })).optional() });
/** GitHub lists at most this many files in a comparison. */
const COMPARE_LIMIT = 300;

export class GitHub {
  constructor(
    private readonly fetch: Fetch,
    private readonly token?: string,
  ) {}

  private api<T>(repo: Repo, path: string, schema: z.ZodType<T>): Promise<T> {
    const headers: Record<string, string> = { accept: "application/vnd.github+json" };
    if (this.token) headers["authorization"] = `Bearer ${this.token}`;
    return getJson(this.fetch, `https://api.github.com/repos/${repo.owner}/${repo.name}${path}`, schema, headers);
  }

  /** A JSON file on the default branch. Raw files don't count towards the API's hourly limit. */
  file<T>(repo: Repo, path: string, schema: z.ZodType<T>): Promise<T> {
    return getJson(this.fetch, `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/main/${path}`, schema);
  }

  async files(repo: Repo, folder: string): Promise<string[]> {
    const items = await this.api(repo, `/contents/${folder}?ref=main`, z.array(z.object({ name: z.string() })));
    return items.map((i) => i.name);
  }

  /** The newest commit on main, or the newest one that touched `path`. */
  async lastCommit(repo: Repo, path?: string): Promise<{ sha: string; title: string; at: string; url: string }> {
    const [commit] = await this.api(repo, `/commits?sha=main&per_page=1${path ? `&path=${encodeURIComponent(path)}` : ""}`, z.array(commitSchema));
    if (!commit) throw new Error(`no commits found in ${repo.name}`);
    return { sha: commit.sha, title: commit.commit.message.split("\n")[0] ?? "", at: iso(commit.commit.committer.date), url: commit.html_url };
  }

  /** The newest run of a workflow on main, or null when there is none. `query` narrows it, such as to one commit. */
  async lastRun(repo: Repo, workflow: string, query = ""): Promise<(Extract<Fact<Run>, { collected: true }> & { sha: string }) | null> {
    const { workflow_runs } = await this.api(repo, `/actions/workflows/${workflow}/runs?branch=main&per_page=1${query}`, runsSchema);
    const run = workflow_runs[0];
    if (!run) return null;
    const result = run.status === "completed" ? (run.conclusion ?? "unknown") : "running";
    return { collected: true, at: iso(run.updated_at), url: run.html_url, data: { result }, sha: run.head_sha };
  }

  /** REQ-EVI-004: files that ship and differ between two commits. */
  async shippingChanges(repo: Repo, from: string, to: string, doesNotShip: readonly string[]): Promise<string[]> {
    if (from === to) return [];
    const { files } = await this.api(repo, `/compare/${from}...${to}`, compareSchema);
    if (!files) throw new Error("GitHub did not list the changed files");
    if (files.length >= COMPARE_LIMIT) throw new Error("too many files changed for GitHub to list them all");
    // A file moved out of a shipping folder is a shipping change too.
    return files.filter((f) => [f.filename, f.previous_filename].some((name) => name !== undefined && ships(name, doesNotShip))).map((f) => f.filename);
  }
}

/** GitHub's times are ISO already; this keeps one format in the evidence. */
export function iso(time: string): string {
  return new Date(time).toISOString();
}
