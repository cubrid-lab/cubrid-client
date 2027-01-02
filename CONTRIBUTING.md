# Contributing to cubrid-client

## Pull request preparation and writing

- Before starting, verify the repository's current default branch (`main`), the owning issue/assignee, and existing open or recently merged PRs. Keep one coherent, independently reviewable change; coordinate overlap instead of duplicating work or rewriting a contributor's branch.
- Open ready PRs against the current default branch. A maintainer-approved release/backport or other integration branch is an explicit, documented exception. If work depends on an unmerged PR, keep it local or draft, name the prerequisite, and rebuild/rebase on the updated target after it merges (including squash merges); check the actual diff and rerun applicable final-head checks before requesting review.
- Follow this repository's existing PR title convention. Describe the concrete behavior or outcome in plain English, not a vague update, internal task ID, unexplained acronym, or agent narration.
- Write a concise, self-contained body: problem and before/after behavior, why the approach is needed, focused changes and non-goals, related issue/acceptance criteria and dependencies, and user-facing compatibility/risk when relevant. Use a closing keyword only when the change actually completes its linked issue.
- Report commands actually run, observed results (including failures/skips), applicable versions and final-head CI links; identify unrun checks and remaining limitations. Distinguish offline/mock checks from real system evidence. Never invent test, review, or approval results, or mark pending work complete. Disclose material agent involvement and actual human verification without generated boilerplate.
- For feature proposals, claimed gaps or significant design changes, separate observed behavior from inference. Test the strongest plausible existing alternative or counterexample, using the actual supported environment for environment-dependent claims where feasible. Prefer the least new contract; stop implementation and correct the issue if its premise is disproved.
- For maintainer-directed changes that add a stable public contract, runtime dependency, or material compatibility/support commitment, record the user need, alternatives, continuing maintenance cost and an explicit local product decision before implementation. Triage or green CI is not product approval; research is not implementation authorization. This does not restrict human-led outside contributors from proposing changes under local contribution rules or add a blanket approval gate for ordinary fixes.
- For a bug fix, include the minimal reproduction and a durable regression check when feasible, or explain why not. Report the environment and classify product, upstream/server or environment limitations; do not hide failures through broad skips or suppressions. For claims about another project, link its evidence as context; keep acceptance, validation and ownership local.
- If adding temporary tooling, identify its purpose, owner, local issue, evidence location and removal/review trigger. Prefer one-off manual execution over permanent CI for one-off work; justify new ongoing CI/test cost. Preserve stable supported tools and existing required checks.
- Before readiness and merge, recheck the base, head, focused diff, dependencies, actual CI/review results and unresolved findings. A skipped/stale/rate-limited bot review is not evidence of review. Preserve the repository's existing CI, security, contributor, independent review and release requirements; this guidance adds no new required check or merge authority.

**Issue titles:** use a type-only prefix such as `feat:` or `bug:`, without a module scope. **PR and commit titles:** continue to use the existing Conventional Commits format and local validators. See [AGENTS.md](AGENTS.md) for evidence, acceptance criteria and triage responsibilities.

Thank you for your interest in contributing! This document provides guidelines
and instructions for contributing to the project.


## Suggest improvements and credit problem discovery

You do not need to author code to make a valuable contribution. Found
confusing documentation, a missing test, surprising behavior, an awkward
developer experience or a possible improvement? Choose **Improvement Idea**
from [New issue](https://github.com/cubrid-lab/cubrid-client/issues/new/choose).
Describe what you noticed; a solution, exact cause, reproducible test and
acceptance criteria are **not prerequisites for reporting**. Maintainers
triage duplicates, risk, priority, scope and checkable implementation criteria.

Use the owning repository and avoid sensitive data, private logs, and
unreported security vulnerabilities in public issues. A new suggestion
does not waive compatibility, security, CI or release constraints. Small
self-contained PRs need no *extra* issue solely for process when this
repository's existing implementation policy allows direct PRs; coordinate
with current owners and overlapping PRs.

When a community report leads to a PR, reviewers should link the source
issue and recognize a **verified reporter as the reporter**, not the code
author. Retain separately verified PR author/co-author credits according
to the project's curated release-note rules. If appropriate, name the
reporter separately (`reported by @handle`), without inventing authorship,
mistaking bots for people, or adding mandatory attribution boilerplate.

## Table of Contents

- [Development Setup](#development-setup)
- [Running Tests](#running-tests)
- [Provenance and third-party code](#provenance-and-third-party-code)
- [Public API compatibility](#public-api-compatibility)
- [Code Style](#code-style)
- [Pull Request Guidelines](#pull-request-guidelines)
- [Temporary code and tooling](#temporary-code-and-tooling)
- [Reporting Issues](#reporting-issues)

---

**Supported consumer runtime (1.x):** Node 18 and Node 20 remain supported for the entire `cubrid-client@1.x` line. Developers may use Node 22 (`.nvmrc`) for tools, but must not raise `engines.node` or ship Node >18-only output in a 1.x release. Confirm packed ESM/CJS under Node 18; future runtime-floor changes require a 2.0 MAJOR review. See [ADR 0006](docs/adr/0006-node-18-support-through-1x.md).

## Run CUBRID locally

You need Docker with Compose v2 and `make`.

```bash
make try                             # start CUBRID, wait for it and run a first query
make csql                            # open CUBRID's SQL shell; ;exit leaves it
make csql SQL="SELECT VERSION()"     # run one statement
make docker-down                     # stop it and keep the data
```

If port 33000 is taken, add `CUBRID_TEST_PORT=33522`, or any free port, to each command.
Tests and examples that connect to this server need the same port in their own setting.
The database is `testdb`, the user is `dba` and the password is empty.

## Development Setup

### Prerequisites

- Node.js 22 recommended for local development tooling; the published library continues to declare Node.js >=18 for **consumers**
- Git and npm
- A separately provisioned disposable CUBRID broker only for actual database integration tests (no root Docker Compose file is included)
- Setup and known limitations: [Development setup](docs/DEVELOPMENT_SETUP.md)

### Installation

```bash
# Clone the repository
git clone https://github.com/cubrid-lab/cubrid-client.git
cd cubrid-client

# Install locked dependencies reproducibly
npm ci

# Build
npm run build
```

---



## Test-driven implementation

For bug fixes or behavioral features, start from a reviewed interface/SQL/transaction design. Use the [TDD decision](docs/adr/0004-test-first-development.md): **Red** (run a new focused test and capture the genuine target failure), **Green** (smallest production change passing that test), **Refactor** (rerun related tests and final PR CI). In the PR description record the failing assertion/error **actually observed**, the passing assertion, which regressions ran, and whether real CUBRID validation ran or remains unverified. A mock-only pass cannot establish server compatibility; the exact release candidate still requires full live DB validation. No deliberate failing tests or skipped release checks may be left to satisfy the TDD process. For documentation and upstream feasibility work, describe the design/probe evidence rather than forcing an irrelevant Red test. The ADR and design contracts are proposals until reviewed and accepted.

## CUBRID correctness and regression evidence

For changes to CUBRID protocol, connection lifecycle, error handling, results, SQL execution, supported versions or releases, read [this repository's engineering invariants](docs/ENGINEERING_INVARIANTS.md) **before** implementation and review. The checks describe this Node.js driver's own protocol, API, and compatibility requirements. In the pull request, describe the behavioral invariant affected, the normal and failure cases tested, and which checks were offline, real CUBRID or independently compared with JDBC. State the exact CUBRID/runtime/driver versions and test outcomes when claiming database compatibility. **Do not mark tests as passed when they were skipped, missing or never executed.**

For documentation-only or nonbehavioral changes, explain why a database run is unnecessary rather than manufacturing an integration result. The final **release candidate** still follows the repository's full live-CUBRID release gate, separate from ordinary PR path optimization. These expectations supplement, and do not weaken, the established review/CI rules.

## Running Tests

### Unit Tests

```bash
# Run tests
npm test

# Run tests with coverage
npm run test:coverage
```

### Type Checking

```bash
npm run typecheck
```

### Offline check

```bash
npm run check
```

This executes type checking and offline unit tests with coverage.

### Pull request checks

The `CI` workflow ends in one aggregate job, **`CI gate`**. It is the check to
mark as required for `main` (there is no branch protection or ruleset yet, so
a maintainer has to set it). For any change that is not documentation only,
the gate requires both:

- the offline `ci` matrix on Node 18, 20, 22, 24 and 26 (typecheck, lint,
  coverage, build, API check). Its "Integration file, offline cases only"
  step has no CUBRID server, so its live suites skip; it is **not** live
  evidence;
- the **`Live CUBRID`** job: the full `tests/integration.test.ts` against a
  disposable `cubrid/cubrid:11.4`, once, on Node 22. It fails on an
  unreachable broker, any skipped test or suite, too few cases or a timeout,
  and its job summary records the server and broker version, the image digest
  and the number of executed tests.

A documentation-only pull request skips both and passes on the docs check.
An 11.4 pass does not cover 10.2, 11.0 or 11.2; pushes to `main` and the
release gate run all four. Details and the full list of fail-closed checks are
in [the test case map](docs/TESTING_MAP.md#required-live-cubrid-114-lane-264).

To reproduce the live lane before pushing, start `cubrid/cubrid:11.4`, create
`testu8`, run `CUBRID_LIVE_REQUIRED=1 CUBRID_TEST_UTF8_DATABASE=testu8 npm run
test:integration` and remove the container afterwards; the exact commands are
in [Reproduce the live lane locally](docs/TESTING_MAP.md#reproduce-the-live-lane-locally).
Report the image digest, server version and executed test count; state
clearly when that check was not run.

The [test case map](docs/TESTING_MAP.md) lists which file and block covers each
contract, which layer each file tests, and the command for a focused run.

---

## Protocol correctness review

For a change to the native CAS decoder, frame parser or wire constants,
reviewers must require independent protocol evidence rather than tests that
build expectations from the same enum or parser being changed:

1. Cite a versioned official CCI/CAS source or a separately captured broker
   fixture, and assert **literal wire IDs** and boundary values.
2. Assert actual returned and sent values for each affected type. Row counts,
   high statement coverage and a self-skipped integration suite are not
   evidence of protocol correctness.
3. Record live-broker versions, executed cases and failures. If no CUBRID
   server ran, mark the result **offline-only** and do not claim broad support.
4. Confirm that error/NULL handling fails closed, that query handles are
   cleaned on the correct session, and that transaction failures do not
   silently commit on another connection.
5. Review the exact npm package and public ESM/CJS/types contract before
   a production-ready release decision.

See the [v1.0.0 release regression review](docs/RELEASE_REGRESSION_REVIEW.md)
for the historical evidence and [#120](https://github.com/cubrid-lab/cubrid-client/issues/120)
for the separate required production-ready release gate.

---

## Provenance and third-party code

The native CAS driver is original code written for this repository; protocol
facts (function codes, type codes, field order) come from the CUBRID sources and
captured broker replies, not from another driver's code. Do not copy or adapt
code from node-cubrid, CCI, JDBC or the CUBRID server: implement from the
protocol and cite the source of the facts, as above. If third-party code must be
included, keep its license and copyright notice, add it to a
`THIRD_PARTY_NOTICES.md` shipped in the package and record it in
[docs/PROVENANCE.md](docs/PROVENANCE.md). CI runs `npm run provenance:check`
on the packed tarball; the upstream similarity scan and the release-time steps
are in [PROVENANCE.md](docs/PROVENANCE.md#rerun-before-a-release).

---

## Public API compatibility

Read [the public API stability policy](docs/API_STABILITY.md) before changing
an exported TypeScript type, Promise contract, Node.js runtime requirement, or
package entrypoint. The baseline diff is a reviewer aid, not SemVer approval.


The package exports `dist/index.d.cts` for CommonJS consumers and
`dist/index.d.ts` for ESM consumers. The CommonJS file holds the declarations
generated from `src/index.ts`; `npm run build` reduces `dist/index.d.ts` to
`export * from "./index.cjs"`, so both formats share one declaration of each
class and a client created in a `.cts` file is assignable where a `.mts` file
names `CubridClient`, and the reverse. The reviewed copy is committed as
`api/index.d.ts`. CI (the Node 22 lane) checks the generated declarations
against that file and compiles standalone `.mts`, `.cts` and mixed-format
consumers against the packed npm artifact using TypeScript's NodeNext
resolution. Private class members are not public API.

```bash
npm run build
npm run api:check    # compare declarations with api/index.d.ts
npm run types:packed # compile consumers against the package exports
npm run api:update   # build, then rewrite api/index.d.ts
```

### Approving an intentional change

1. Make the change, run `npm run api:update`, and commit `api/index.d.ts` in
   the same PR. The diff of that file is what reviewers read.
2. In the PR description, say whether the change is additive or breaking.
3. Reviewers approve by merging the PR with the updated baseline. Do not update
   the baseline to silence a failure you cannot explain.

### What the 1.x contract allows

The package follows semantic versioning. Within 1.x:

- **Additive changes are allowed**: new exports, new optional options (for
  example `readTimeout`), new optional properties, new overloads that keep the
  old ones. They change the baseline, so they need the baseline update above.
- **Breaking changes are not allowed**: removing or renaming an export,
  removing a property or overload, making an optional property required,
  narrowing a parameter type, changing a return type incompatibly, or changing
  the `query<T>()` generics or transaction signatures. These need a major
  version and explicit maintainer approval.

The check parses TypeScript declarations to compare their normalized
consumer-visible shapes, excluding private class members and JSDoc comments.
It still does **not** decide whether a public diff is additive or breaking;
the reviewer does. Whitespace-only and private implementation changes are
not public contract changes.
It does not check runtime behavior or ESM/CJS import behavior, and
`query<T>()` types are compile-time only and do not validate result rows.
The declarations come from the pinned `tsup` and `typescript` versions, so an
upgrade of either can change the output; regenerate the baseline in that PR and
check that the diff is cosmetic.

---

## Code Style

[Biome](https://biomejs.dev), pinned as an exact dev dependency, formats and lints
`src`, `tests`, `scripts` and `examples` (`biome.json`). It follows `.editorconfig`:
2-space indentation, double quotes, semicolons, lines up to 100 columns, sorted
imports.

| Command | What it does |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | Lint only, no changes |
| `npm run format:check` | Formatting only, no changes |
| `npm run lint:ci` | Formatting, lint and import order together, no changes; what CI runs |
| `npm run format` | Rewrite formatting |
| `npm run lint:fix` | Rewrite formatting, import order and safe lint fixes |

Lint **errors** and any formatting or import-order difference fail CI; lint
warnings are reported but do not. `tests/lint-policy.test.mjs` proves the policy
rejects violations. Silence a rule only on the line that needs it, with
`// biome-ignore <rule>: <reason>`.

```bash
npm run typecheck
npm run lint:ci
npm test
npm run build
npm run api:check
```

See [Development setup](docs/DEVELOPMENT_SETUP.md) for the reproducible baseline and separate live CUBRID tests.

---

## PR review outcomes

Use the same decision labels for every PR, whether human-authored or AI-assisted:

- **`APPROVE`** a reviewed, non-blocking change; optional suggestions can accompany approval instead of delaying it.
- **`REQUEST_CHANGES`** for an actionable must-fix defect, with the affected code and required correction clearly identified.
- **`COMMENT`** when asking a question or when a review is not yet decisive. The author cannot approve their own PR; never imply an AI review is an independent human approval.
- Code approval and GitHub Actions **run approval** are separate. `action_required`, pending, failed or stale required CI checks do not permit merge, even if a code review is approved. Confirm final-head CI, resolved blocking findings, applicable independent/security/integration requirements and the maintainer's merge decision before merging.

See [Pull request guide — PR review outcomes](docs/agents/pull-requests.md#pr-review-outcomes-common-decision-rules). Existing repository-specific branch, release, security and required-review safeguards continue to apply.

This repository also follows the CUBRID Lab [PR review standard](https://github.com/cubrid-lab/.github/blob/main/docs/PR_REVIEW_STANDARD.md): check automated review results and reply to every review comment before merging, get an independent review for library code, public API, CI/publish workflows and release notes, and never approve your own PR. Where another rule in this guide asks for less, the standard applies.

## Pull Request Review and Merge Policy

The same contributor process applies to human-written and AI-assisted
changes (OpenCode, Codex, Claude Code, ChatGPT, Copilot, etc.).
Use the repository's GitHub Actions CI checks for authoritative final
validation, with local checks encouraged but not separately required.
Review the implementation, tests, security, compatibility and documentation.
Oracle, Copilot and `agent-review` output is optional advisory context.
The responsible maintainer makes the final merge decision after required
checks and actionable findings are resolved or documented. Security,
CI permissions and release/publishing changes get independent maintainer
scrutiny. No existing repository CI or release safeguards are waived.

## Pull Request Guidelines

### Before Submitting

1. **Create a feature branch** from `main`:
   ```bash
   git checkout -b feature/my-feature main
   ```

2. **Write tests** for any new functionality.

3. **Run the full check suite** and ensure all tests pass:
   ```bash
   npm run check
   ```

   If you touched `src/index.ts` or an exported type, also run
   `npm run build && npm run api:check` (see
   [Public API compatibility](#public-api-compatibility)).

4. **Run `npm run lint:ci`** (or `npm run lint:fix` to apply fixes), and report the real validation commands from `package.json` you ran.

### PR Content

- Keep PRs focused — one feature or fix per PR.
- Write a clear title and description explaining _what_ and _why_.
- Reference any related issues (e.g., `Fixes #42`).
- Update documentation if your change affects the public API.
- Title the PR `type: description` without a scope. PRs are squash-merged, so this becomes the commit subject on `main`, and CI checks it. Only the generated `chore(deps)` and `chore(main)` scopes are allowed.
- Summarize user-facing changes in the PR. Release Please owns generated version/changelog entries; review the Release PR for accuracy.

### Review Process

- All PRs require at least one review before merge.
- CI must pass (lint, type check, tests).
- Maintain backward compatibility unless explicitly approved.

---

## Local issue and agent handoff

Before editing protocol, session or public API behavior, compare the latest
`main`, local open issues and overlapping PRs. New issues begin with
`status: needs triage`; maintainers verify validity, duplicates, type, scope
and urgency against all open issues in this repository. Use exactly one
`priority: critical/high/medium/low` and one `size: XS/S/M/L/XL`, then read
back the actual GitHub labels before clearing triage. A priority estimate is
not approval to merge.

Human contributors may work on unclaimed issues without required AI tools or
preapproval. Maintainer-operated autonomous agents must have authorization
and a verified GitHub assignee before taking authorized non-newcomer work; coordinate with
existing PR owners. Keep `database/sql`-equivalent transaction intent,
parameter binding and wire parsing safe, use focused regression tests, and
report offline versus real-database evidence separately.

## Temporary code and tooling

Some additions are meant to be short-lived: a diagnostic workflow for a release
failure, a one-time migration or synchronization job, a debug helper, a
workaround waiting on an upstream fix. They are fine when they solve a real
problem, but they must not quietly become permanent.

**Prefer not to commit them.** Run a one-off operation by hand, or as a
`workflow_dispatch` run from a branch, and record the command and its result in
the issue. Commit temporary tooling only when it must run from `main` or by
someone else, and do not add tests or required CI checks only for it.

**When you do commit one, the PR description states:**

- **Purpose:** the problem it solves, and the local issue that tracks it.
- **Owner:** who decides whether it stays.
- **Removal condition:** the event that ends its use, such as "npm shows
  1.2.0 published by OIDC" or "historical Release pages synced", or a review
  date if there is no such event.
- **What stays:** the evidence or test that must outlive it, for example a run
  link in the issue or a regression test.

Mark the file itself with a first-line comment naming the issue, for example
`# Temporary: remove when #166 is resolved.`

**When the condition is met**, the owner removes it, or records why it stays, in
the tracking issue. Before removing it, check callers, CI, release workflows,
docs, published artifacts and the compatibility contract. Keep the evidence and
tests listed above. Stable release tooling, compatibility paths, reproducible
benchmarks such as `scripts/bench-prepared.ts`, and regression tests are not
temporary and stay.

Example ([#226](https://github.com/cubrid-lab/cubrid-client/issues/226)):
`verify-npm-publisher.yml` diagnosed the rejected `NPM_TOKEN` behind the
failed v1.2.0 publication (#166). Its removal condition, publication through
Trusted Publishing, was met when 1.2.0 and 1.3.0 were published by OIDC with
provenance. It was removed, and the run links stay in #166 and
`docs/RELEASE_PROCESS.md`.

## Release management

This is a Node.js/TypeScript npm package. Release Please proposes version and changelog changes in a reviewed PR; it does not automatically publish. See [the release process](docs/RELEASE_PROCESS.md) for the v1.1.0 bootstrap, manual release approval, npm publication/recovery, live CUBRID evidence and token-related CI caveat.

## Reporting Issues

When reporting a bug, please include:

- Node.js version (`node --version`)
- CUBRID server version
- cubrid-client version
- Minimal reproduction code
- Full error output

For feature requests, describe the use case and expected behavior.

---

## Questions?

Open a [GitHub Discussion](https://github.com/cubrid-lab/cubrid-client/discussions)
or file an [issue](https://github.com/cubrid-lab/cubrid-client/issues).


## Issue difficulty (separate from size)

Alongside the existing priority and size review, maintainers and authorized
triagers apply **one difficulty label only when the evidence supports it**:

- `difficulty: beginner`: basic repository skills and clear, bounded checks.
- `difficulty: intermediate`: project-specific implementation or focused
  integration and failure-case validation.
- `difficulty: advanced`: specialist protocol, concurrency, data integrity,
  security, compatibility or architecture knowledge and correctness risk.

Consult the affected current default-branch source, issue evidence, acceptance
criteria, dependencies and overlapping PRs; do not infer difficulty from size,
priority, the title or keywords. If evidence is insufficient, leave difficulty
unset and record why. Re-fetch the saved labels and verify the difficulty or
the recorded reason it remains unset; remove the intake label only after
overall triage is complete. Do not change unrelated labels, priority, size,
ownership or triage status solely to classify difficulty.

Autonomous agents must never relabel existing newcomer-reserved issues; only
human maintainers may classify them without changing the reservation. Difficulty
does not authorize implementation, workflow execution, merging or release.
See the [shared difficulty rubric](https://github.com/cubrid-lab/.github/blob/main/docs/ISSUE_DIFFICULTY.md)
for examples. Existing repository-specific review and validation rules remain
unchanged.

## Issue handoff and development progress

Use the issue and PR's actual state as evidence. Classification, authorization,
implementation, review and completion are **different decisions**:

1. **Intake / triage:** A newly filed issue starts with `status: needs triage`.
   Check evidence or reproduction, duplicate open/closed issues and overlapping
   PRs, repository scope, type, priority, size, dependencies, and verifiable
   acceptance criteria. A maintainer removes the intake label only after
   confirming the saved GitHub metadata. Do not infer priority, size, difficulty, or triage
   completion automatically from the title or an AI suggestion.
2. **Ready:** Triage completion alone does not authorize development. Record
   the Ready decision in the issue only when the intended outcome and non-goals are bounded, blockers
   have been resolved, and any repository-specific product, architecture,
   safety or compatibility decisions have been accepted. Unresolved research
   remains investigation; blocked work records its dependency and next action.
3. **In Progress:** Before maintainer-directed or autonomous implementation,
   identify the actual implementer in the GitHub Assignee field, check whether
   another open PR already owns the change, and link the implementation PR to
   its issue. Human-led outside contributors may propose a change on an
   unclaimed issue without prior assignment or an AI-tool-specific approval;
   coordinate with existing assignees and follow the local contribution rules.
4. **In Review:** A PR is in review only when its scoped change and verification
   evidence are available. Check the required CI on the final PR head, test
   coverage appropriate to the risk, unresolved review findings and any
   repository-specific independent review or live-system validation. A bot
   review or passing CI cannot replace an outstanding product/safety decision.
5. **Done:** Record the actual disposition: a merged and validated change,
   a completed investigation with evidence, or an explained duplicate/not-
   planned closure. Use an issue-closing PR keyword only if merging actually
   satisfies its acceptance criteria. A merged PR is not proof that any
   deferred integration, fault, security or release verification has passed.

**Tracking without boards:** GitHub Issues and pull requests are the only
workflow tracker. The sole lifecycle label is `status: needs triage` for
unreviewed intake. Once triage is completed, remove that label after checking
the actual saved issue metadata; do not create `status: ready`, `status: in
progress`, or other duplicate workflow labels. Record the **Ready** decision,
remaining dependencies, and next action in the issue. For **In Progress**,
identify the actual implementer using Assignees and add a concise start/handoff
comment; link the working PR when it exists. **In Review** is visible from the
linked open, non-draft PR and its actual review/check status. A **Blocked**
issue records the blocker, responsible party, and unblock condition in a
comment. **Done** is the issue's Closed state with the recorded validated
outcome or explained disposition, not merely the existence of a merged PR.
Do not configure or depend on GitHub Projects/boards. Priority measures impact,
size estimates effort, and difficulty describes required expertise and correctness risk; none represents work-in-progress.
This guidance introduces no new automated merge gate and does not supersede
this repository's design, testing, security, or release requirements.

## Human-led and bounded autonomous contributions

Human-only and human-directed AI-assisted contributions are equally welcome under the existing unclaimed-work path; no agent tool or tool-specific reviewer is required.

`good first issue` and any newcomer-reserved task are exclusively for human-led contributors, including people who direct AI assistance. Autonomous agents (external or maintainer-operated) must never claim, comment on, edit, assign, relabel, close, implement, submit PRs for, or otherwise take over or bypass existing newcomer-reserved issues. There are no exceptions, even with specific maintainer authorization. Human maintainers manage any newcomer issue lifecycle; agents may discover and report new opportunities without taking ownership or touching existing newcomer-reserved issues.

External or maintainer-operated autonomous agents may participate only on explicitly authorized, narrowly scoped, non-reserved local issues with an accountable human operator and a verified GitHub assignee. Check ownership and overlapping PRs, record acceptance criteria, affected files, non-goals and stop conditions before work, and stop when scope, permission, safety or evidence is uncertain. This is not authorization for other work, workflow privileges, merge or release. Report material agent involvement, actual checks and results, omitted checks, residual risks and the extent of human verification truthfully. No evaluation score or author/self-review replaces applicable CI, independent review or required human approval; a separate agent review may satisfy an existing independent-review requirement only where local policy permits, never a required human approval.

Preserve the Node.js/TypeScript public API, CAS framing, parameter binding, transaction/reconnect safety and tested package support. Existing local engineering, testing, security, review and release requirements remain unchanged. Record and review actual evidence from a bounded pilot before expanding autonomous participation.
