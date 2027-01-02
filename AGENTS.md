# AGENTS.md

## Rules that always apply

This is the short form. The guides in the next section have the full rules, and they win if the two differ.

- Make one focused change. Before you start, check current `main`, the issue, its assignee and open pull requests. Do not take over claimed work.
- An existing `good first issue` is for people, including people who direct an AI agent. An agent that works on its own must not claim, comment on, label, implement or close one.
- An agent that works on its own starts only on an issue that a maintainer explicitly authorized for it.
- In work that a maintainer directs, a new public interface, runtime dependency or supported version needs a recorded maintainer decision before you implement it. People outside the project may propose one in a pull request without asking first.
- Merge only when a maintainer tells you to. Never merge a release pull request, push a tag, publish, or change a version by hand.
- Library code, public APIs, CI and publish workflows, and release notes need an independent review before a merge.
- Do not weaken CI, security checks or branch protection, and do not skip a test to hide a failure.
- Never report a test, review or approval that did not happen. Say what you did not run, and what an AI agent did.
- Answer every review comment before a merge, including comments from bots.
- Pull request titles are `type: description` or `type(scope): description`, without an issue number or a final period.
- Write issues, pull requests and comments in plain English for a reader who does not know the work. Explain internal names and numbers.
- Report a vulnerability privately, as [SECURITY.md](SECURITY.md) says, never in a public issue or pull request.

## Guides to open for your task

Your tool loads this file but not the guides. Open the guide before you do that kind of work; its rules are as binding as the ones here.

| When you | Read first |
|---|---|
| Open, change, review or merge a pull request | [Pull request guide](docs/agents/pull-requests.md) |
| File, check, triage or label an issue | [Issue guide](docs/agents/issues.md) |
| Need another CUBRID version or a clean database | [Verification guide](docs/agents/verification.md) |
| Write issue, pull request, review or documentation text, or code comments | [Writing guide](docs/agents/writing.md) |
| Work without a person directing each step | [Autonomous work guide](docs/agents/autonomous-work.md) |

## Purpose
`cubrid-client` is a TypeScript-first client library for CUBRID.

## Read First
- `README.md`
- `PRD.md`
- `CONTRIBUTING.md`
- `docs/agent-playbook.md`

## Working Rules
- Keep public TypeScript API, examples, and docs aligned.
- Preserve typed query ergonomics and transaction behavior unless intentionally redesigning the contract.
- Prefer compatibility-safe changes because this repo is library code.
- Add or update tests for any protocol or public client behavior change.




## Node.js 18 compatibility through 1.x

For **every `cubrid-client@1.x` release**, preserve `engines.node >=18` and the existing Node 20 support commitment; see [ADR 0006](docs/adr/0006-node-18-support-through-1x.md) and [API stability](docs/API_STABILITY.md#nodejs-support-schedule). Node 22 is the contributor/toolchain baseline **only**. Validate the actual packed ESM/CJS consumer under Node 18 before a 1.x release. Raising the runtime floor is a separately approved **2.0 MAJOR** consideration, never a 1.x patch/minor workaround.

## Development setup before design and TDD implementation

Use the repository-specific [development setup guide](docs/DEVELOPMENT_SETUP.md) and [setup ADR 0005](docs/adr/0005-development-setup.md) (status in the [ADR index](docs/adr/README.md)) before changing driver behavior or development tooling. Verify the **actual** manifest, supported developer toolchain, dependency resolution, read-only offline checks, and availability/absence of real CUBRID integration separately. Do not invent an unavailable Docker Compose file, integration test, lint command, or npm package artifact. A successful unit build is not a successful real-database test or a published package. Record observed setup blockers as issues; do not silently change the published Node.js engine minimum, package exports, or dependency compatibility, weaken CI, or modify release credentials to make onboarding appear green.

## Test-first implementation after architecture review

Before implementing a CUBRID behavior change, check the approved API/SQL/protocol contract and [TDD ADR 0004](docs/adr/0004-test-first-development.md) (status in the [ADR index](docs/adr/README.md)). Follow **Red → Green → Refactor** in focused slices: execute a deterministic failure for the intended reason first, implement the smallest fix, rerun the case and relevant regressions, then refactor. Explain the initial failure and actual checks in the PR without inventing command output. A final PR must pass its required CI; never keep a deliberately failing regression as proof of Red. Confirm database-dependent behavior through real CUBRID tests and the release candidate matrix; mocks alone cannot certify it. Upstream feasibility prototypes and docs-only changes are exempt from ritual Red steps but must show their own accurate evidence. Release policy and architecture decisions must be approved before classifying design as completed.

## Architecture decisions and release order

Read the [repository ADR index](docs/adr/README.md) before proposing changes to public behavior, release contracts, Node.js driver design, transaction ownership or package compatibility. ADR 0001 (release governance), ADR 0002 (this driver's correctness and evidence requirements) and ADR 0003 (native Node.js architecture) were proposed in [#218](https://github.com/cubrid-lab/cubrid-client/pull/218); see the index for their current status. Do not treat a Proposed ADR as approved. Adopt the release policy before accepting the architecture ADR; require actual tested evidence before claiming implementation or release readiness. Use the [ADR template](docs/adr/TEMPLATE.md) for material new decisions, not for every trivial change.

## Where each fact lives

Keep each kind of fact in one place and link to it from elsewhere instead of copying it:

- **Decision status:** the [ADR index](docs/adr/README.md) and the ADR record itself. Change both together.
- **Compatibility and test evidence:** [docs/SUPPORT_MATRIX.md](docs/SUPPORT_MATRIX.md), with the date and versions of each result. Link the CI run where one exists; otherwise label the result local or manual.
- **Current version:** `package.json` and the npm registry (`npm view cubrid-client version`). Other documents give only a dated snapshot.
- **Remaining work:** [ROADMAP.md](ROADMAP.md), pointing to the owning issue.

A pull request that changes one of these facts updates the matching document in the same pull request. Write references that stay true after merge (an issue, pull request, ADR or date), not phrases such as "this PR". This is a review convention, not a CI gate.

## CUBRID correctness lessons and native regression review

Before changing protocol, SQL generation, transaction handling, result handling, type codecs, connection recovery or release claims, review [the repository-specific engineering invariants](docs/ENGINEERING_INVARIANTS.md). These requirements address this driver's own CAS protocol and public Node.js/TypeScript contracts. Verify them with repository-specific tests and observed CUBRID behavior. Distinguish mock tests, live CUBRID execution and independent differential evidence; never claim a check ran without its actual CI result. For an unrelated docs-only change, the checklist is advisory and does not mandate unnecessary database jobs. Existing repository review and merge requirements remain authoritative.

## Validation
- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run api:check` (after build; if the public API change is intentional run `npm run api:update` and commit `api/index.d.ts`)
- `npm run check`

## Try it on a real CUBRID

Before you change SQL, connections, types or transactions, reproduce the current behavior on a real server. Run the same thing again after the change.

```bash
make try                             # start CUBRID in Docker and wait for it
make csql SQL="SELECT VERSION()"     # run one statement; without SQL it opens the shell
```

Reproduce with a short script that imports the client, and use `make csql` to look at the data. [docs/TESTING_MAP.md](docs/TESTING_MAP.md) shows how to run the live suite, which starts its own container: run `make docker-down` first.

- If a command fails, for example because port 33000 is taken, stop and report it. Do not test another server instead.
- Start both runs from the same data: use tables of your own, and recreate them in between. Check first which tables your run drops or rewrites, because the database may already hold the person's tables.
- Show the person you work with the command, the CUBRID version and both results, and suggest that they run it themselves.
- While the server is running, also try the cases next to your change: NULL, empty and Korean values, the smallest and largest values, and a second run on the same connection. For a problem outside your task, follow "Report problems you find along the way" below.
- If Docker is not available, say that this was not run. Offline tests do not replace it.
- Changes to documentation only do not need it.
- When both runs are done, `make docker-down` stops CUBRID and keeps the data. If CUBRID was already running before you started, leave it running. Do not delete the Docker volumes unless the person asks: the data may be theirs.

## Report problems you find along the way

When you find a problem outside your current task, do not fix it in the same pull request, and do not leave it only in the chat. Reproduce it on a real CUBRID, then file an issue in the repository whose code or documentation must change.

1. **Ask once, before the first issue.** Ask the person you work with whether you may file the problems you find in this task as issues from their account. A yes covers the whole task. If they already asked you to file issues, do not ask again.
2. **Reproduce it on a real server.** Use the commands in "Try it on a real CUBRID", and run the reproduction twice, each time from fresh tables of your own.
3. **Search for duplicates.** Look at open and closed issues and pull requests, including merged ones. If it is already open, show the person that link instead. If a fixed problem is back, file a new issue that links the old one.
4. **File it and show the link.** Use the fields of the bug report form: a minimal reproduction, the expected and actual results, and the CUBRID, Node.js and cubrid-client versions you used. Say that an AI agent found it and that it was reproduced on a real server.

Show a draft instead of filing when the person has not said yes, when you could not run CUBRID, or when the two runs differ. Mark what you did not run as "not verified". If nobody can answer, put the draft in your final report.

- Worth an issue: a bug, documentation that does not match the real behavior, or something that works differently on a supported CUBRID version. Style preferences, guesses and general refactoring ideas are not.
- When the cause is in CUBRID itself or in another project outside cubrid-lab, show the person a draft instead of filing it. Those projects have their own process.
- File at most three issues per task, the ones that affect users most. List the others in your final report.
- Never put a vulnerability in a public issue, including a server crash or a way around a safety check; follow [SECURITY.md](SECURITY.md).
- Leave out passwords, connection details, and private code or data.

## Verify before you claim

"Reproduced", "fixed" and "works" need output from a real CUBRID in the current task. Reading the code or passing offline tests is not enough for a claim about database behavior.

### Check an issue

Someone other than the finder should do this: another person, or an agent in a new session.

1. **Use only what the issue says.** Run its reproduction on fresh tables. If you need a step that is not written there, note it.
2. **Find where it goes wrong.** Run the same SQL with `make csql`. If the result is wrong there too, look at the server or the SQL itself. If it is right, look at how the client sends the values or reads the reply. First check that the test and `make csql` use the same server and database: `make csql` ignores the host and port in your script.
3. **Check what is expected.** Compare with this repository's documentation and with a supported CUBRID version. A documented limit is not a bug.
4. **Give one result:** reproduced, not reproduced, or not enough information, with the evidence below. Comment on the issue only if the person agreed. For an existing `good first issue`, give the result to the person instead.

A maintainer decides what happens next. Do not close, relabel or prioritize the issue because of your result.

### Check a fix

- Show that the new test fails without the fix and passes with it. Run both.
- Write the value, commit, and read it back on a new connection.
- Cause the error once, then show that the same connection still works after a rollback.
- Run the cases next to the change again, not only the one from the issue.

### Evidence

Give the commit, the exact commands, the output of `SELECT VERSION()`, the package versions, and the output of both runs. Copy the output as it is. You may cut it with `...`, and you must remove passwords and private data. For anything that you did not run, write "not verified" and why.

### A separate server for checking

For another CUBRID version or a clean database, follow the [verification guide](docs/agents/verification.md). Never open existing data with another CUBRID version, and delete only a server that you started for the check.

## Project Context — Performance Loop System

> This repo is a **supporting track** (nice-to-have) for the Performance Loop.

### Role

Do not claim that cubrid-client is faster than another database's driver: the
only comparison is the external-harness result in `docs/PERFORMANCE.md`, which
compares different database engines and is not a goal. Release scope is deliberately limited
(see `docs/API_STABILITY.md`, `docs/RELEASE_DECISION.md` and
`docs/SUPPORT_MATRIX.md`); do not describe the client as production-ready
without a recorded verification decision. The focus is resilience and
verified correctness, not speed.

### Related Issues

| Issue | Phase | Priority |
|-------|-------|----------|
| #14 Implement reconnect, retry, and health check | R4 | Nice-to-Have |
