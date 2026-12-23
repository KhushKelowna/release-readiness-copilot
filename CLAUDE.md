# release-readiness-copilot

Answers "can we ship today?" for the AI-first QA lab, written with Claude Code. It reads the
results of [Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar),
[qa-ai-evals](https://github.com/KhushKelowna/qa-ai-evals),
[qa-agent-redteam](https://github.com/KhushKelowna/qa-agent-redteam) and
[quality-scorecard](https://github.com/KhushKelowna/quality-scorecard), applies a written release
policy, and has Claude explain the risks.

## Source of truth

- `docs/requirements.md` holds this repo's requirements (`REQ-POL`, `REQ-EVI`, `REQ-GATE`,
  `REQ-VER`, `REQ-CLI`, `REQ-BRF`, `REQ-HIS`,
  `REQ-SITE`, `REQ-REH`). Update it first when behaviour changes, and reference the IDs in test names, e.g.
  `it("REQ-VER-002: one unknown blocker means not enough evidence, never go")`.
- `release-policy.yaml` holds the gates, limits and the words shown for each gate.
- The other repos' rules live in those repos. Never re-define them here. The red team's limits are
  read from its own gate file (REQ-POL-003).
- `sources/quality-scorecard/` is a copy of that repo's metric code at the commit in `SOURCE.json`.
  Never edit it by hand.

## Rules that matter most

- Rules decide, Claude explains. No model output may change a verdict (REQ-VER-004).
- Missing, old or unfinished evidence is unknown, never a pass (REQ-GATE-001 to 003).
- Never loosen a gate, or turn a blocker into a warning, to get a "go".
- Collectors only read public data. Never commit real company data.

## Stack

- TypeScript (strict, ES modules, run with `tsx`), Vitest, ESLint, `yaml`, `zod`, `esbuild`
  (bundles the page), Playwright and `@axe-core/playwright` (browser tests). Node 22+.
- Pure logic goes in `src/lib/` with no file, network, clock or model access, and every exported
  function there gets unit tests, written first. Scripts in `scripts/` do the I/O and stay thin.
- `src/collect/` is the only code that uses the network. Its `fetch` is injectable, it runs in the
  browser too, and a check must stay at 12 GitHub API requests or fewer.
- `src/site/render.ts` makes the HTML for both the build and the browser. Every outside value goes
  through `esc()` or `link()`. Interactive elements get a stable kebab-case `data-testid`.
- No `any`. Validate all external input (YAML, API responses, model output) with zod at the boundary.

## Models and cost

- The brief calls the Claude Code CLI (`claude -p`) with `CLAUDE_CODE_OAUTH_TOKEN`. Never use
  `ANTHROPIC_API_KEY` or any paid per-use API, and never pass `--bare`.
- Never edit `data/brief.json` by hand. It says Claude wrote it, so only Claude's checked answer
  goes in it.

## Commands

- `npm run lint` / `npm run typecheck` / `npm test` / `npm run validate`
- `npm run check` reads the live sources and prints the call (`--saved` uses `data/evidence.json`,
  `--gate` sets the exit code, `--write` saves the evidence).
- `npm run brief` has Claude explain the saved evidence. Cloud sessions can't run `claude -p`
  themselves: label the PR `refresh-live` and the Refresh workflow commits the result to its branch.
- `npm run build` writes the page to `site/`. `npm run e2e` builds one from synthetic evidence and
  tests it in Chromium, with every source faked.
- `npm run sources:sync -- <full-sha>` moves the pinned scorecard code.
- Run lint, typecheck, test, validate, build and e2e before every commit. CI runs them. Never merge with CI red or running.

## Git workflow

- One milestone per branch (`milestone-N/<topic>`) and PR. Small Conventional Commits
  (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:`). Keep the `Co-Authored-By: Claude` trailer.
- PR descriptions list the requirement IDs covered and how the change was verified.

## Where Claude should ask instead of guessing

- Changing a gate's level or limit, or removing a gate.
- New dependencies beyond the stack above.
- Anything that writes to another repo or the radar, or needs a paid API.
