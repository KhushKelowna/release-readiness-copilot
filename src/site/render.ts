/** The page as HTML strings. The build and the browser both use it, so they can't disagree (REQ-SITE-001). */
import type { briefFor } from "../lib/brief/brief.ts";
import { openGates, VERDICT_LABEL, verdictReason, type Decision, type GateResult, type Status, type Verdict } from "../lib/decide.ts";
import type { Day } from "../lib/history.ts";
import type { Policy } from "../lib/policy.ts";
import { SCENARIOS } from "../lib/scenarios.ts";

export const REPO_URL = "https://github.com/KhushKelowna/release-readiness-copilot";

/** REQ-SITE-005: every value from outside goes through here. */
export function esc(value: string | number): string {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/** Only https links are written. Anything else becomes plain text. */
export function link(url: string, label: string, hidden = ""): string {
  const text = `${esc(label)}${hidden ? `<span class="sr"> ${esc(hidden)}</span>` : ""}`;
  return /^https:\/\//.test(url) ? `<a href="${esc(url)}">${text}</a>` : text;
}

/** The build writes UTC. The browser passes no zone and gets the visitor's own. */
export function when(iso: string, timeZone?: string): string {
  const text = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short", ...(timeZone ? { timeZone } : {}) }).format(new Date(iso));
  return `<time datetime="${esc(iso)}">${esc(text)}</time>`;
}

const STATUS_LABEL: Record<Status, string> = { pass: "Pass", fail: "Fail", unknown: "Unknown" };
/** Shape as well as colour, so the state never depends on seeing colour. */
const STATUS_ICON: Record<Status, string> = {
  pass: '<circle cx="10" cy="10" r="9"/><path d="M5.8 10.4l2.8 2.8 5.6-6"/>',
  fail: '<rect x="1.5" y="1.5" width="17" height="17"/><path d="M6.3 6.3l7.4 7.4M13.7 6.3l-7.4 7.4"/>',
  unknown: '<path class="shape" d="M10 .8L19.2 10 10 19.2.8 10z"/><path d="M7.8 8.2a2.2 2.2 0 1 1 3 2.1c-.6.3-.8.7-.8 1.4M10 14v.2"/>',
};
const icon = (status: Status): string => `<svg class="mark ${status}" viewBox="0 0 20 20" aria-hidden="true">${STATUS_ICON[status]}</svg>`;

export interface CallOptions {
  timeZone?: string;
  /** Set for a rehearsal: the page must never pass off an example as the real answer. */
  rehearsal?: string;
}

export function renderCall(decision: Decision, options: CallOptions = {}): string {
  const c = decision.candidate;
  const candidate = c.collected ? `Release candidate ${link(c.url, c.data.sha.slice(0, 7), "on GitHub")}` : `Release candidate unknown: ${esc(c.reason)}`;
  const source = options.rehearsal ? `<strong>Rehearsal with example data:</strong> what if ${esc(options.rehearsal)}?` : `${candidate}. Checked ${when(decision.checkedAt, options.timeZone)}`;
  return `<p class="answer" data-testid="verdict">${VERDICT_LABEL[decision.verdict]}.</p>
<p class="reason" data-testid="reason">${esc(verdictReason(decision))}</p>
<p class="source" data-testid="source">${source}</p>`;
}

export function renderCalls(decision: Decision): string {
  return decision.stations
    .map((s) => {
      const open = s.gates.filter((g) => g.status !== "pass").length;
      return `<li><a href="#station-${esc(s.id)}" data-testid="call-${esc(s.id)}"><span class="who">${esc(s.name)}</span><span class="says ${s.call}">${s.call === "hold" ? "Can't say" : VERDICT_LABEL[s.call]}</span><span class="open">${open === 0 ? "All clear" : `${open} open`}</span></a></li>`;
    })
    .join("");
}

export function renderBrief(decision: Decision, written: ReturnType<typeof briefFor>, options: CallOptions = {}): string {
  const gates = new Map(openGates(decision).map((g) => [g.id as string, g]));
  const risks = written.brief.risks.flatMap((r) => {
    const gate = gates.get(r.gate);
    if (!gate) return [];
    return `<li class="risk ${gate.level}" data-testid="risk-${esc(gate.id)}">
<h3>${icon(gate.status)}<span>${esc(gate.title)}<span class="sr">: ${STATUS_LABEL[gate.status]}</span></span></h3>
<p class="weight">${gate.level === "blocker" ? "Blocks the release" : "Smaller risk"}</p>
<p class="found">${esc(gate.measured)}. <span>Needs: ${esc(gate.required.charAt(0).toLowerCase() + gate.required.slice(1))}.</span></p>
<p>${esc(r.risk)}</p>
<p class="next"><strong>Next step</strong> ${esc(r.next)}</p>
</li>`;
  });
  const by =
    written.by === "claude" && written.stored
      ? `Written by Claude ${when(written.stored.createdAt, options.timeZone)}. Checked: every number comes from the evidence.`
      : "Written from the release policy. Claude has not explained this exact result.";
  // The rules' summary is the sentence already in the header, so it is not repeated.
  const summary = written.by === "claude" ? `<p class="lead" data-testid="brief-summary">${esc(written.brief.summary)}</p>` : "";
  return `${summary}${risks.length === 0 ? `<p class="lead">Nothing is open. Ship it and watch the smoke tests.</p>` : `<ol class="risks">${risks.join("")}</ol>`}<p class="byline" data-testid="brief-by">${by}</p>`;
}

function renderGate(g: GateResult, timeZone?: string): string {
  const seen = g.at && g.url ? `${link(g.url, "Evidence", `for ${g.title}`)} from ${when(g.at, timeZone)}` : "No evidence";
  return `<li class="gate" data-testid="gate-${esc(g.id)}">${icon(g.status)}<div><h4>${esc(g.title)}</h4><p class="measured"><strong class="${g.status}">${STATUS_LABEL[g.status]}.</strong> ${esc(g.measured)}</p></div>
<dl><div><dt>Needs</dt><dd>${esc(g.required)}</dd></div><div><dt>If not</dt><dd>${g.level === "blocker" ? "No release" : "Listed as a risk"}</dd></div></dl><p class="seen">${seen}</p></li>`;
}

export function renderStations(decision: Decision, options: CallOptions = {}): string {
  return decision.stations
    .map(
      (s) => `<section class="station" id="station-${esc(s.id)}" aria-labelledby="name-${esc(s.id)}"><header><h3 id="name-${esc(s.id)}">${esc(s.name)}</h3><p>${esc(s.asks)}</p></header>
<ul>${s.gates.map((g) => renderGate(g, options.timeZone)).join("")}</ul></section>`,
    )
    .join("");
}

/** REQ-HIS-002: days without a check are shown as gaps, not skipped. */
export function historyDays(history: readonly Day[], today: string, count = 30): { date: string; day?: Day }[] {
  const byDate = new Map(history.map((d) => [d.date, d]));
  const end = Date.parse(`${today}T00:00:00Z`);
  const days = Array.from({ length: count }, (_, i) => new Date(end - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10));
  const first = history[0]?.date ?? today;
  return days.filter((d) => d >= first).map((date) => ({ date, ...(byDate.has(date) ? { day: byDate.get(date) as Day } : {}) }));
}

export function renderHistory(history: readonly Day[], today: string, policy: Policy): string {
  const titles = new Map(policy.stations.flatMap((s) => s.gates).map((g) => [g.id as string, g.title]));
  const rows = historyDays(history, today)
    .reverse()
    .map(({ date, day }) => {
      const label = new Intl.DateTimeFormat("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
      const why = !day ? "No check ran" : day.blockers.length === 0 ? "Nothing blocking" : day.blockers.map((b) => titles.get(b) ?? b).join(", ");
      return `<tr><th scope="row">${esc(label)}</th><td><span class="says ${day?.verdict ?? "none"}">${day ? VERDICT_LABEL[day.verdict] : "No data"}</span></td><td>${esc(why)}</td></tr>`;
    });
  return `<table><caption class="sr">The call for each day, newest first</caption><thead><tr><th scope="col">Day</th><th scope="col">Call</th><th scope="col">What was open</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

export interface PageInput {
  policy: Policy;
  decision: Decision;
  written: ReturnType<typeof briefFor>;
  history: readonly Day[];
  today: string;
  /** Read by the browser script. */
  data: unknown;
  /** Changes with the content, so browsers never mix old and new files. */
  version: string;
}

/** `<` is escaped so no value can close the script element (REQ-SITE-005). */
export function embed(data: unknown): string {
  return JSON.stringify(data).replaceAll("<", "\\u003c");
}

export function renderPage(input: PageInput): string {
  const utc = { timeZone: "UTC" };
  const { decision, policy } = input;
  const title = "Can we ship today?";
  const hosts = `https://api.github.com https://raw.githubusercontent.com ${new URL(policy.radar.baseUrl).origin}`;
  const about: Record<Verdict, string> = {
    "no-go": "A blocking check failed.",
    hold: "Nothing blocking failed, but a blocking check is missing, unfinished or out of date.",
    go: "Every blocking check passed. Smaller risks are listed and don't change the call.",
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src data:; connect-src ${esc(hosts)}; base-uri 'none'; form-action 'none'">
<title>${title} ${VERDICT_LABEL[decision.verdict]}.</title>
<meta name="description" content="A go/no-go call from real test, AI evaluation, red-team and delivery data. Rules decide. Claude explains the risks.">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Crect width='20' height='20' fill='%2313231d'/%3E%3Cpath d='M5 10.5l3.5 3.5L15 6.5' fill='none' stroke='white' stroke-width='2.4'/%3E%3C/svg%3E">
<link rel="preload" href="archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css?v=${esc(input.version)}">
</head>
<body>
<a class="skip" href="#risks">Skip to the risks</a>
<header id="call" class="call ${decision.verdict}">
<div class="wrap">
<h1>${title}</h1>
<div id="answer" aria-live="polite">${renderCall(decision, utc)}</div>
<div class="actions"><button type="button" id="recheck" data-testid="recheck" hidden>Check again now</button><button type="button" id="leave" data-testid="leave-rehearsal" hidden>Back to the real answer</button><p id="note" role="status" data-testid="note"></p></div>
<ul id="calls" class="calls" aria-label="Call from each station">${renderCalls(decision)}</ul>
</div>
</header>
<section id="rehearsals" class="rehearsals" aria-labelledby="rehearsals-title" hidden><div class="wrap"><h2 id="rehearsals-title">What would the rules say if…</h2>
<div class="chips" role="group" aria-labelledby="rehearsals-title">${SCENARIOS.map((s) => `<button type="button" aria-pressed="false" data-scenario="${esc(s.id)}" data-testid="scenario-${esc(s.id)}">${esc(s.label)}</button>`).join("")}</div></div></section>
<main class="wrap">
<section id="risks" aria-labelledby="risks-title"><h2 id="risks-title">What stands in the way</h2><div id="brief">${renderBrief(decision, input.written, utc)}</div></section>
<section aria-labelledby="checks-title"><h2 id="checks-title">Every check</h2><div id="stations">${renderStations(decision, utc)}</div></section>
<section aria-labelledby="history-title"><h2 id="history-title">Recent days</h2>${renderHistory(input.history, input.today, policy)}</section>
<section class="how" aria-labelledby="how-title"><h2 id="how-title">How the call is made</h2>
<dl>${(["no-go", "hold", "go"] as const).map((v) => `<div><dt><span class="says ${v}">${VERDICT_LABEL[v]}</span></dt><dd>${about[v]}</dd></div>`).join("")}</dl>
<p>Fixed rules in the ${link(`${REPO_URL}/blob/main/release-policy.yaml`, "release policy")} make the call. Claude only explains it. The product is ${link("https://flaky-test-radar.vercel.app", "Flaky Test Radar")} with its AI features, and the evidence comes from public test, evaluation, red-team and delivery results.</p></section>
</main>
<footer class="wrap"><p>${link(REPO_URL, "Source code")} · ${link(`${REPO_URL}/blob/main/docs/requirements.md`, "Requirements")} · Built by ${link("https://github.com/KhushKelowna", "KhushKelowna")} with Claude Code</p></footer>
<script type="application/json" id="data">${embed(input.data)}</script>
<script src="app.js?v=${esc(input.version)}" defer></script>
</body>
</html>
`;
}
