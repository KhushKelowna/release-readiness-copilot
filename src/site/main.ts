/** The page in the browser: re-applies the rules now, re-reads the sources on request, and runs rehearsals. */
import { z } from "zod";
import { collectEvidence } from "../collect/collect.ts";
import { briefFor, type StoredBrief } from "../lib/brief/brief.ts";
import { decide, VERDICT_LABEL, type Decision } from "../lib/decide.ts";
import type { Evidence } from "../lib/evidence.ts";
import type { Policy } from "../lib/policy.ts";
import { pickEvidence } from "../lib/recheck.ts";
import { rehearse, SCENARIOS, type Scenario } from "../lib/scenarios.ts";
import { renderBrief, renderCall, renderCalls, renderStations } from "./render.ts";

// The page's security policy forbids building code from text, which zod would otherwise try.
z.config({ jitless: true });

/** Written by our own build into this page, so it is not checked again here. */
export interface PageData {
  policy: Policy;
  evidence: Evidence;
  brief: StoredBrief | null;
}

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} is missing from the page`);
  return element as T;
}

const { policy, evidence: published, brief } = JSON.parse(byId("data").textContent ?? "") as PageData;
const recheck = byId<HTMLButtonElement>("recheck");
const leave = byId<HTMLButtonElement>("leave");
const note = byId("note");
const chips = [...document.querySelectorAll<HTMLButtonElement>("[data-scenario]")];
let current = published;
let rehearsal: Scenario | null = null;

function show(): Decision {
  // The clock moves on after the build: evidence that was fresh then may be out of date now (REQ-SITE-003).
  const now = new Date();
  const decision = decide(policy, rehearsal ? rehearse(rehearsal, now) : current, now);
  const options = rehearsal ? { rehearsal: rehearsal.label } : {};
  byId("call").className = `call ${decision.verdict}${rehearsal ? " rehearsing" : ""}`;
  byId("answer").innerHTML = renderCall(decision, options);
  byId("calls").innerHTML = renderCalls(decision);
  byId("brief").innerHTML = renderBrief(decision, briefFor(decision, rehearsal ? null : brief), options);
  byId("stations").innerHTML = renderStations(decision, options);
  document.title = `${rehearsal ? "Rehearsal: " : ""}Can we ship today? ${VERDICT_LABEL[decision.verdict]}.`;
  leave.hidden = !rehearsal;
  recheck.hidden = rehearsal !== null;
  for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset["scenario"] === rehearsal?.id));
  return decision;
}

recheck.addEventListener("click", () => {
  void (async () => {
    if (recheck.dataset["busy"]) return;
    recheck.setAttribute("aria-disabled", "true");
    recheck.dataset["busy"] = "1";
    note.textContent = "Reading every source again.";
    const before = decide(policy, current, new Date()).verdict;
    try {
      const live = await collectEvidence({ policy, fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }), now: new Date() });
      const picked = pickEvidence(published, live);
      const first = picked.lost[0];
      if (first) {
        note.textContent = `Could not read every source (${first.reason}). The last full check is still shown.`;
      } else {
        current = picked.evidence;
        // A rehearsal may have started while the sources were loading. It stays on screen.
        const after = decide(policy, current, new Date()).verdict;
        note.textContent = after === before ? "Checked just now. The answer is the same." : `Checked just now. The answer changed to ${VERDICT_LABEL[after].toLowerCase()}.`;
        show();
      }
    } catch {
      note.textContent = "The check did not finish. The last full check is still shown.";
    } finally {
      recheck.removeAttribute("aria-disabled");
      delete recheck.dataset["busy"];
    }
  })();
});

for (const chip of chips) {
  chip.addEventListener("click", () => {
    const picked = SCENARIOS.find((s) => s.id === chip.dataset["scenario"]) ?? null;
    rehearsal = picked === rehearsal ? null : picked;
    note.textContent = "";
    show();
    // On a phone the answer can be off screen above the situations.
    if (byId("answer").getBoundingClientRect().bottom < 0) byId("call").scrollIntoView();
  });
}

leave.addEventListener("click", () => {
  rehearsal = null;
  note.textContent = "";
  show();
  recheck.focus();
});

byId("rehearsals").hidden = false;
show();
