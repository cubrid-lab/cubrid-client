# Issue guide

> Moved from the root [AGENTS.md](../../AGENTS.md), kept here to keep that file short. Scope: writing, filing, triaging and labeling an issue.
> The root file still applies. Where a rule below says "this file", it means AGENTS.md and its guides.

## Issue and pull request guidance (cubrid-client)

Follow [CONTRIBUTING.md](../../CONTRIBUTING.md) and the local issue forms. Issues use a simple type-only title (`feat: ...`, `bug: ...`, `docs: ...`) without required module names. Describe the problem or goal, relevant evidence, and a verifiable outcome; keep implementation details provisional. Triage owns validity, duplicates, scope, priority and size. Pull requests and commits use the existing Conventional Commits/CI requirements and document actual changes and checks. Do not include internal agent instructions or personal comments in public issue prose.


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

## Issue triage lifecycle

New issues in this repository begin with `status: needs triage`. Any issue
forms include the label; the `issues: opened` workflow covers external
submissions. GitHub Actions using `GITHUB_TOKEN` must attach it when creating
issues because their own events may not trigger this workflow.

1. Confirm the problem and evidence, investigate unknowns, detect duplicate
   issues and overlapping open PRs, and check local ownership, issue type,
   scope/non-goals, dependencies and testable acceptance.
2. Compare **all currently open issues in this repository** (including API
   pagination) before deciding relative priority, considering user impact,
   existing work and blockers rather than issue age.
3. Assign one `priority: critical/high/medium/low` and one of the original
   `size: XS/S/M/L/XL`; split oversized implementation work where useful,
   retaining ownership and any parent completion contract.
4. Re-fetch the saved GitHub labels and validate issue type, priority, size,
   scope and duplicate disposition. Remove `status: needs triage` only when
   the maintainer has completed that check. Otherwise retain it.

This process never guesses issue urgency or creates another PR gate. Existing
quality, security and release expectations still apply.
