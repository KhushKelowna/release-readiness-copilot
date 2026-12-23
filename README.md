# release-readiness-copilot

**Can we ship today?** A go/no-go call from real test, AI evaluation, red-team and delivery data.
Fixed rules make the call. Claude explains the risks in plain language.

**Live site:** https://khushkelowna.github.io/release-readiness-copilot/ (refreshed twice a day)

![The site on 2026-12-23: a red "No-go" because the weekly live AI evaluation failed](docs/images/no-go.png)

## Why

Before a release, someone has to pull the test runs, the flaky test list, the AI evaluation, the
security results and the delivery numbers together, and then stand behind an answer. This does the
pulling together and shows its working. Three choices make it safe to rely on:

- **Rules decide, Claude explains.** The verdict comes from [`release-policy.yaml`](release-policy.yaml),
  so the same evidence always gives the same answer. No model output can change it.
- **Missing is not passing.** A source that is down, a test run that is still going or a result that
  is too old counts as unknown. An unknown blocking check gives "not enough evidence", never "go".
- **Claude's words are checked.** An explanation is published only if it covers exactly the open
  checks and every number and date in it comes from the evidence. Otherwise the page shows the
  policy's own words and says so.

## What it found on day one

The first real check said **no-go**. The weekly live AI evaluation had failed three days earlier:
the test designer's answers parsed 80% of the time, down from 95%. It was easy to miss, because pull
requests there replay saved answers and stayed green.

## What it checks

| Station | Question | Evidence |
| --- | --- | --- |
| Product build | Does the exact code we would ship work? | CI, regression, nightly smoke and mobile runs of [Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) and [flaky-test-radar-e2e](https://github.com/KhushKelowna/flaky-test-radar-e2e) |
| Test signal | Can we believe the tests? | The live radar's flaky scores |
| AI evaluation | Are the AI features still good enough? | [qa-ai-evals](https://github.com/KhushKelowna/qa-ai-evals) results and its weekly live run |
| Red team | Can someone turn the AI against us? | [qa-agent-redteam](https://github.com/KhushKelowna/qa-agent-redteam) results, held to its own release gate |
| Delivery health | Is the team shipping safely? | [quality-scorecard](https://github.com/KhushKelowna/quality-scorecard) snapshots |

17 checks in total: 11 can block a release, and 6 are listed as smaller risks.

## Try it

On the site, pick a situation under **What would the rules say if…** to see how the answer changes,
for example when a critical attack gets through or the radar is down. **Check again now** re-reads
every source from your browser.

In a terminal:

```sh
npm ci
npm run check              # read the live sources and print the call
npm run check -- --gate    # exit 1 on no-go, 2 on not enough evidence, for use in a pipeline
```

Set `GITHUB_TOKEN` to avoid GitHub's limit of 60 anonymous requests an hour (one check uses 11).

In Claude Code, the `/ship-check` skill runs the check, opens the evidence behind each failure and
explains what broke.

## How it works

```
GitHub + radar  →  evidence  →  rules  →  verdict  →  site
                                   └──→  Claude explains  →  fact check  ──┘
```

The [Refresh workflow](.github/workflows/refresh.yml) runs twice a day and after each merge. It
saves the evidence and one call per day in `data/`, asks Claude for a new explanation if the open
checks changed, and publishes the site. The page applies the rules again when you open it, so if the
refresh ever stops, it turns to "not enough evidence" by itself.

It costs nothing to run: public repos, GitHub Pages, and `claude -p` on an existing Claude plan.

## Develop

```sh
npm run lint && npm run typecheck && npm test && npm run validate
npm run build              # the page, in site/
npm run e2e                # browser and accessibility tests (npx playwright install chromium first)
```

Every rule has an ID in [`docs/requirements.md`](docs/requirements.md), and the tests name the IDs
they cover. The page's typeface is [Archivo](src/site/fonts/OFL.txt) (SIL Open Font License).

## Limits

- The checks trust the source repos. If one of them measures the wrong thing, so does this.
- The product here is a one-person portfolio lab, so the limits are sensible starting points, not
  numbers learned from incidents.
- Delivery numbers are refreshed weekly, so a branch that broke today shows up later.
