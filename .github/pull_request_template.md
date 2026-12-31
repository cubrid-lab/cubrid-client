<!--
Check the actual default branch and assignee. Document approved target exceptions.
Keep dependent work in draft until the prerequisite merges. Recheck the diff,
commit, CI and review after updating the base.
Follow the local title convention. Explain the problem, before/after behavior,
scope, risks, dependencies and actual verification, including failures and skips.
Use closing keywords only for completed work. For a reported gap, show which
existing alternative you tested. For a fix, give a reproduction and regression
test or explain the limitation. For temporary tools, give an owner and exit plan.
For maintainer-directed API, dependency or support changes, link the product
decision. Human-led proposals may describe a pending decision under local rules.
-->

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
