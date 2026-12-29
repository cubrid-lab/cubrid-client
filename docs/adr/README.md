# Architecture Decision Records (ADRs)

ADRs preserve **why** a consequential technical or release decision was made, the realistic alternatives, the consequences, and the evidence required to confirm it. A design guide explains *how to implement* a choice; an ADR explains *why that choice was selected*. ADRs do not replace the implementation, tests, CI or the authoritative published package contract.

## Index

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-release-governance.md) | Release, SemVer and compatibility governance | Proposed (codifying the existing 1.x rules) |
| [0002](0002-database-correctness-evidence.md) | CUBRID correctness and failure-evidence requirements | Proposed |
| [0003](0003-native-node-driver-boundaries.md) | Native Node.js CAS driver and public API boundaries | Proposed (existing behavior recorded; not full support certification) |
| [0004](0004-test-first-development.md) | TDD: design contract, Red–Green–Refactor and live-CUBRID verification | Proposed |
| [0005](0005-development-setup.md) | Reproducible language-native developer setup and verification | Proposed |
| [0006](0006-node-18-support-through-1x.md) | Retain Node.js 18 consumer support throughout 1.x; consider removal no earlier than 2.0 | Proposed |
| [0007](0007-manual-transaction-ownership.md) | Manual transaction owner identity and safe concurrent Node clients | Accepted (2026-11-11, [#232](https://github.com/cubrid-lab/cubrid-client/pull/232)): implemented as `beginTransactionScope()`; the deprecated manual methods are still unsafe for shared concurrent calls |
| [0008](0008-pool-reuse-invariant.md) | A pooled connection is reused only when its session is clean | Proposed |
| [0009](0009-unobserved-statement-failures-roll-back.md) | A failed statement nothing observed rolls a transaction back, whenever it failed | Proposed |
| [0010](0010-utc-temporal-default-in-2-0.md) | Read plain date and time values as UTC by default in 2.0; keep `"local"` for all of 1.x | Accepted (2026-12-29, [#410](https://github.com/cubrid-lab/cubrid-client/pull/410)); no 1.x change |
| [0011](0011-v2-binding-option-and-driver-subpath.md) | Choose literal or prepared binding with one `binding` option instead of `*Prepared` methods, offer prepared streaming through it, and move the driver SPI to `cubrid-client/driver` in 2.0 | Rejected in part (2026-12-07): the `*Prepared` methods stay, the SPI does not move, no 2.0 now; prepared streaming shipped in 1.5.0 |
| [0012](0012-node-24-minimum-and-release-order-of-2-0.md) | Require Node.js 24 in 2.0, start when drizzle-orm 1.0 is stable, and release 2.0 before drizzle-cubrid 2.0 | Accepted (2026-12-29, [#410](https://github.com/cubrid-lab/cubrid-client/pull/410)); no 1.x change |

The Node.js driver already has an established release process; these proposals record the rules without changing it.

## ADR lifecycle

- **Proposed:** a design decision under review. No project-wide requirement is claimed accepted merely because this file was committed to a PR.
- **Accepted:** a maintainer explicitly approves the decision in a reviewed PR, with required final-head checks. Record the acceptance PR/date by editing status and the decision record, not by guessing the reviewer.
- **Superseded:** a new numbered ADR accepts a different decision and links back to this one. Keep historic records; do not silently rewrite the reasoning to match a later implementation.
- **Rejected:** retained for traceability when the chosen alternative is not adopted.
- **Rejected in part:** a maintainer does not adopt some of the record's decisions. The status line and the decision record name those parts; the status says nothing about accepting the rest.

Create a monotonically numbered `NNNN-plain-language-topic.md` file for a **material choice** (release contract, compatibility boundary, storage/transaction model, migration policy). Do not write one for every trivial code refactor or test case. Required headings: **Status, Context, Decision, Alternatives considered, Consequences and trade-offs, Verification / acceptance criteria, References**. Explain observable impact rather than using opaque tracking identifiers as the title. Link specific source code, tests, ADRs or issues.

Review the release policy **before** accepting the architecture ADR. ADRs 0001–0006 were proposed in [#218](https://github.com/cubrid-lab/cubrid-client/pull/218) (merged 2026-11-11); merging that PR did not accept them. Each ADR stays at the status in the table above until a maintainer approves it explicitly, as described in the lifecycle. Code-level regressions remain tracked in the existing issue backlog, and real CUBRID tests remain mandatory where the release makes database-behavior claims.

The table above is the current status of each ADR and must match the **Status** line of the record; update both in the same pull request.
