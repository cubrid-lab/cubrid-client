<!-- Lessons from prior development: for a claimed gap, state the existing alternative/counterexample tested; for a material public contract/dependency/support change, link the local product decision and justify user need. For fixes, give a reproduction/regression or explain why unavailable. For temporary tooling, state purpose, owner, and removal/review trigger. Include only applicable evidence; no new required CI check. -->

<!-- PR preparation: target the actual default branch (main) unless a maintainer-approved exception is documented. Keep dependent work draft until the prerequisite merges and the final diff/checks are verified. Follow the local title convention; explain the concrete before/after behavior, motivation, scope, issue/dependencies and actual test results (including skips/failures and limitations). Use closing keywords only for completed acceptance criteria. Do not claim unperformed checks or approvals. -->

## Summary

Explain the motivation, behavior affected and boundaries of this change.

## Related issues

Link specific issues or write N/A.

## Change type

- [ ] Bug fix or regression
- [ ] Feature / public API
- [ ] Documentation
- [ ] Refactor
- [ ] CI, tooling, dependencies or release infrastructure

## Implementation and test evidence

State **actual** commands and outcomes; if a check did not run or was skipped, say so. Do not mark a mock suite or a healthy container as real database verification.

- [ ] The owning layer, expected behavior and relevant ADR/design constraints were reviewed.
- [ ] For behavior changes: describe the observed failing RED case, minimum GREEN fix and REFACTOR checks (or explain why TDD is inapplicable).
- [ ] Run the applicable `npm run check` (typecheck + tests), `npm run build` and `npm run api:check`; link final-head CI evidence.
- [ ] For database behavior: include a real CUBRID version, executed SQL/results, transaction/failure tests and actual nonzero pass/fail/skip counts, or explicitly note missing evidence.
- [ ] For releases/API changes: verify the packed ESM/CJS consumer on **Node 18**. Node 18 and 20 remain supported throughout `cubrid-client@1.x`; Node 22 developer tooling is not a support-floor increase.
- [ ] Update docs, compatibility ranges, release notes and genuine contributor credit if applicable.
- [ ] No insecure automatic SQL replay, swallowed transaction failure, fabricated insert ID or silent type coercion is introduced.

## Compatibility and release impact

Describe potential breaking changes, affected CUBRID versions, and rollback/recovery, or write N/A. An approved PR does not imply npm publication.

## Reviewers

Mention relevant reviewers, or state that they are not assigned.

## Repository-owned change and reference review

- [ ] This PR stays within **cubrid-client** responsibilities (Node.js/TypeScript CAS driver and npm consumer contract), rather than copying another project's API or release process.
- [ ] Cross-repository references have a genuine driver/ORM dependency, independent JDBC comparison, or coordination purpose; they are not substitutes for this repository's test evidence.
- [ ] Issue/PR/ADR text does not contain copied tooling, version commitments or test claims from an unrelated language or repository.

## Agent involvement (if material)

- Agent role and scope of human verification:
- For an authorized autonomous task, local non-reserved issue and accountable operator:
