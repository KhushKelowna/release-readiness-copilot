# Requirements

What this repo must do. Every requirement has an ID such as `REQ-VER-001`, and tests reference
these IDs in their names.

The systems this copilot reads keep their own rules, which are never re-defined here: the radar's
score and labels (`REQ-SCORE-…`), the AI evaluation metrics in qa-ai-evals, the red team's release
gate in qa-agent-redteam (`REQ-REL-…`) and the scorecard's metrics (`REQ-DORA-…`, `REQ-QM-…`).

Words used below:

- **Release candidate:** the newest commit on the app repo's default branch.
- **Gate:** one question with a pass, fail or unknown answer. A gate is a **blocker** or a **warning**.
- **Station:** a group of gates one person would answer for, such as "Red team".
- **Evidence:** the raw facts read from the other repos, before any rule is applied.

## Release policy (`REQ-POL`)

- **REQ-POL-001:** `release-policy.yaml` lists the repos to read, the stations and their gates. Each
  gate has an ID, a level, any limit or maximum evidence age it needs, why it matters and what to
  do when it does not pass. The file is checked against a schema, and each problem names its path.
- **REQ-POL-002:** Every gate in the policy has a rule in code and every rule in code is in the
  policy. A gate appears once.
- **REQ-POL-003:** Limits that another repo owns are read from that repo. The red team's limits come
  from its `data/release-gate.json` and are not repeated in the policy.

## Evidence (`REQ-EVI`)

- **REQ-EVI-001:** Evidence is raw facts with the time they were produced and a link to the source.
  It is checked against a schema when written and when read.
- **REQ-EVI-002:** A fact that cannot be read is stored as not collected, with the reason. One
  failed source never stops the others from being read.
- **REQ-EVI-003:** Collectors only read public data. Their `fetch` is injectable, and unit tests
  never touch the network. The same collectors run in GitHub Actions and in the browser.
- **REQ-EVI-004:** The regression evidence says which app commit the suite tested, and which files
  that ship have changed between that commit and the release candidate. Files matching the policy's
  `doesNotShip` list are left out. If GitHub's list of changed files is cut off, the evidence is
  not collected.
- **REQ-EVI-005:** Change failure rate, open red periods and P1 coverage are computed from the
  scorecard's committed snapshots with the scorecard's own code, pinned in
  `sources/quality-scorecard/`.
- **REQ-EVI-006:** `npm run check` repeats a request up to twice after a network error or a 5xx
  answer. A refused request is not repeated.

## Gates (`REQ-GATE`)

- **REQ-GATE-001:** A gate whose evidence was not collected is unknown, never a pass.
- **REQ-GATE-002:** A gate with a maximum age is unknown when its evidence is older than that. When
  the whole check is older than the policy's `maxCheckAgeHours`, every gate is unknown.
- **REQ-GATE-003:** A workflow run passes only when it succeeded. A run that is still going, was
  cancelled or was skipped is unknown. Any other result fails. For nightly and weekly workflows the
  newest finished run counts, so a run in progress does not hide the last result.
- **REQ-GATE-004:** The regression gate fails when files that ship changed after the tested commit,
  even if the suite passed on the older commit.
- **REQ-GATE-005:** The flaky rate is flaky tests over scored tests, using the radar's labels. It is
  unknown when fewer tests than the gate's `minSample` have a score. The share of tests with a
  score is its own gate.
- **REQ-GATE-006:** The live red-team gate uses the newest weekly run. Before the first weekly run
  it uses the date the committed results were recorded.
- **REQ-GATE-007:** Every gate result states what was measured and what was required, in words.
- **REQ-GATE-008:** A measured value exactly on its limit passes.

## Verdict (`REQ-VER`)

- **REQ-VER-001:** One failed blocker makes the verdict **no-go**.
- **REQ-VER-002:** With no failed blocker, one unknown blocker makes the verdict **not enough
  evidence**. Missing data is never read as a pass.
- **REQ-VER-003:** Otherwise the verdict is **go**. Warnings that did not pass are listed as risks
  and never change the verdict.
- **REQ-VER-004:** Rules decide the verdict. A language model never does.
- **REQ-VER-005:** A station's call follows the same three rules over its own gates.

## Command line (`REQ-CLI`)

- **REQ-CLI-001:** `npm run check` reads every source and prints the verdict, each gate with what
  was measured and required, and the next step for each gate that did not pass. With `--gate` it
  exits 0 on go, 1 on no-go and 2 on not enough evidence, so a pipeline can use it.

## Risk brief (`REQ-BRF`)

- **REQ-BRF-001:** Claude explains the open checks in plain language with one tool-less call to
  `claude -p`, on the owner's plan through `CLAUDE_CODE_OAUTH_TOKEN`. An API key is refused.
- **REQ-BRF-002:** Claude gets the decision, each open check and the names of the checks that
  passed. It gets no text that other people control, such as commit titles or test names. The
  facts only change when the open checks change.
- **REQ-BRF-003:** Claude's answer is published only if it covers exactly the open checks, uses only
  numbers and dates from the facts, is plain text, and never says it is fine to ship when the
  decision is not go. A rejected answer goes back with the reasons, at most twice.
- **REQ-BRF-004:** A brief is shown only with the facts it was written from. Otherwise the page
  shows the reasons and next steps from the policy, and says who wrote what is shown.
- **REQ-BRF-005:** A missing token, a usage limit or a rejected brief never stops the refresh.

## History (`REQ-HIS`)

- **REQ-HIS-001:** `npm run check -- --write` records one call per UTC day in `data/history.json`:
  the verdict, the open blockers and the release candidate. The last check of a day wins. The file
  keeps 180 days.
- **REQ-HIS-002:** The site lists the last 30 days, newest first. A day without a check is shown as
  a gap with no data.

## Site (`REQ-SITE`)

- **REQ-SITE-001:** `npm run build` writes a static page into `site/` with the verdict, each
  station's call, the brief, every gate with its evidence link, and the recent days. The answer is
  readable without JavaScript.
- **REQ-SITE-002:** The page never relies on colour alone, works with a keyboard and on a phone,
  has no automatically detectable WCAG 2.2 A or AA problems, and announces a changed answer to
  screen readers.
- **REQ-SITE-003:** When the page opens, the rules are applied again with the current time. If the
  refresh stops running, the page turns to "not enough evidence" by itself.
- **REQ-SITE-004:** "Check again now" reads every source from the visitor's browser. If that check
  loses a source the published one had, the published answer stays and the page says why.
- **REQ-SITE-005:** Every value is escaped before it reaches the page. The page's content security
  policy allows only its own files and the sources it reads.

## Rehearsals (`REQ-REH`)

- **REQ-REH-001:** A visitor can pick a situation, such as "a critical attack got through", and see
  what the rules answer. Each situation starts from example data where every gate passes.
- **REQ-REH-002:** A rehearsal is always labelled as example data, in the page and its title, never
  shows Claude's brief for the real evidence, and leaves with one click.
