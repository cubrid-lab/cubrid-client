<!-- Title: `type: description` without a scope, for example
`fix: refuse an empty host before opening a socket`. The "PR title" check enforces this, and Release
Please builds the version and changelog from it. See CONTRIBUTING.md#pr-content. -->

## Summary

<!-- The problem and why it matters, in plain words. For a behavior change, fill in both lines;
otherwise delete them. -->

Before:

After:

## Changes

<!-- What changed, and what you left out on purpose. For a public API, dependency or breaking
change, link the maintainer's decision, or say that it is pending. For a public API change, also say
whether it is additive or breaking for existing code. Every 1.x release keeps Node 18 support. -->

-

## Validation

<!-- Results of `npm run check` and `npm run lint:ci`, and the checks you did not run and why. If an
exported type changed, add `npm run build && npm run api:check`. For a fix, name the test that
failed before the change, or say why there is none. For database behavior, add the live result with
the CUBRID version and the number of tests that ran; a mock does not show it. See
docs/ENGINEERING_INVARIANTS.md. -->

-

## Related issues

<!-- "Closes #N" only for an issue in this repository that this PR completes; otherwise "Refs #N".
If an open PR overlaps, add "Supersedes #N", "Depends on #N" or "Parallel to #N" and the reason. -->

<!-- If an AI agent did material work, say what it did, what a person checked,
and who is accountable. Autonomous agents never take `good first issue` work. -->
AI agent involvement (write "none" if there was none):
