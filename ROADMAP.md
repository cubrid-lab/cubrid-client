# Roadmap

Updated 2026-12-28 (2.0 plan); the other sections are from 2026-12-18. This
roadmap covers the TypeScript/Node.js `cubrid-client` package.

## Current release

The [npm package page](https://www.npmjs.com/package/cubrid-client) is the
source of truth for the published version: its `latest` tag is the current
release (`npm view cubrid-client version`). On 2026-12-18 `latest` was 1.7.2;
this dated snapshot is not updated with each release. The [GitHub releases](https://github.com/cubrid-lab/cubrid-client/releases)
and the [release notes](docs/releases/README.md) describe each version. See the
[changelog](CHANGELOG.md) for shipped changes and the
[support matrix](docs/SUPPORT_MATRIX.md) for live CUBRID evidence and its scope.

### Release history

GitHub published [v1.2.0](https://github.com/cubrid-lab/cubrid-client/releases/tag/v1.2.0)
on 2026-11-07, but the
[initial npm publish attempt](https://github.com/cubrid-lab/cubrid-client/actions/runs/42315470123)
that day (2026-11-07, 00:02 UTC) failed at its `Publish to npm` step, so npm
still served 1.1.0. Trusted Publishing later published 1.2.0 and 1.3.0 to npm.
The [release decision](docs/RELEASE_DECISION.md) preserves the original sign-off
record and the scope of the live evidence available at the time.

## Release plan

The [milestones](https://github.com/cubrid-lab/cubrid-client/milestones) group
the open issues by release. This plan was set on 2026-12-18; each issue keeps
its own acceptance criteria.

1. **1.7.3** ([milestone](https://github.com/cubrid-lab/cubrid-client/milestone/2)):
   a damaged END_TRAN reply is reported as an unknown outcome and discards its
   session ([#386](https://github.com/cubrid-lab/cubrid-client/issues/386),
   fixed by [#387](https://github.com/cubrid-lab/cubrid-client/pull/387)),
   and the CAS reply boundary tests
   ([#382](https://github.com/cubrid-lab/cubrid-client/issues/382), added by
   [#383](https://github.com/cubrid-lab/cubrid-client/pull/383)) are on `main`.
   Still open for 1.7.3: the batch evidence for CUBRID 11.0 and 11.2
   ([#384](https://github.com/cubrid-lab/cubrid-client/issues/384)), and
   counting a damaged deferred COMMIT reply once, not twice, in the connection
   failure counters
   ([#389](https://github.com/cubrid-lab/cubrid-client/issues/389)); #387 added
   the second count, and no caller reads the counts by value today.
2. **1.x maintenance** ([milestone](https://github.com/cubrid-lab/cubrid-client/milestone/3)):
   the open 1.x work below. 1.x takes fixes, verification and documentation
   only; `engines.node` stays `>=18`.
3. **2.0.0** ([milestone](https://github.com/cubrid-lab/cubrid-client/milestone/4)):
   planned together with drizzle-cubrid 2.0, see [2.0 plan](#20-plan).

## Current open 1.x work

Each open item has an owning issue. This roadmap records its remaining scope
on 2026-12-18; the issue is authoritative.

| Remaining scope | Owner |
| --- | --- |
| Maintainer decision on the proposed `npm deprecate` warnings for affected older releases and, if approved, verification of that metadata. The version audit and the [advisory](docs/advisories/literal-parameters-1.4.0.md) are complete; nothing has been deprecated. | [#290](https://github.com/cubrid-lab/cubrid-client/issues/290) |
| Verify timezone-aware prepared values on CUBRID 11.0 and 11.2 with a recorded live run. | [#385](https://github.com/cubrid-lab/cubrid-client/issues/385) |

Recently completed: error `-199` is classified as a lost connection
([#362](https://github.com/cubrid-lab/cubrid-client/issues/362)); the
drizzle-cubrid integration scenarios are mapped to live tests
([#305](https://github.com/cubrid-lab/cubrid-client/issues/305), with the
TypeScript Cookbook baseline tracked in
[Cookbook #1](https://github.com/cubrid-lab/cubrid-cookbook-typescript/issues/1));
the runtime behavior downstream consumers rely on is mapped to live tests in
[docs/CONSUMER_INVENTORY.md](docs/CONSUMER_INVENTORY.md#runtime-behavior-the-fixtures-cannot-check)
([#300](https://github.com/cubrid-lab/cubrid-client/issues/300)); and migration
from drizzle-cubrid's legacy manual transaction fallback is verified in the
[interface review](docs/V2_INTERFACE_REVIEW.md#drizzle-transaction-migration-baseline-304)
([#304](https://github.com/cubrid-lab/cubrid-client/issues/304)).

## 2.0 plan

On 2026-12-07 no 2.0 was planned
([ADR 0011](docs/adr/0011-v2-binding-option-and-driver-subpath.md#maintainer-decision-2026-12-07)):
the `*Prepared` methods stay and the driver interface does not move to a
`cubrid-client/driver` subpath. On 2026-12-18 the maintainer asked to plan a
2.0 together with drizzle-cubrid 2.0. The scope is open in
[#390](https://github.com/cubrid-lab/cubrid-client/issues/390). The proposed
scope is below; each part is decided only when its ADR is **Accepted**:

| Breaking change in 2.0 | Record | Status |
| --- | --- | --- |
| Node.js minimum 24 (`engines.node >=24`). Node 18 reached end of life on 2025-04-30 and Node 20 on 2026-04-30; Node 22 reaches it on 2027-04-30. Every 1.x release keeps `>=18` ([ADR 0006](docs/adr/0006-node-18-support-through-1x.md)). | [ADR 0012](docs/adr/0012-node-24-minimum-and-release-order-of-2-0.md) | Proposed |
| DATE, TIME, TIMESTAMP and DATETIME are read as UTC by default; `timezone: "local"` keeps the 1.x reading ([#250](https://github.com/cubrid-lab/cubrid-client/issues/250)). | [ADR 0010](docs/adr/0010-utc-temporal-default-in-2-0.md) | Proposed |

Any other breaking change needs its own ADR first.

**Timing and order** (proposed in [ADR 0012](docs/adr/0012-node-24-minimum-and-release-order-of-2-0.md)):

1. A 1.x release note announces both changes before 2.0.0 is published. No
   release note up to 1.7.3 does.
2. The work starts when drizzle-orm 1.0 is stable. On 2026-12-28 npm `latest`
   was 0.45.4 and the newest candidate `1.0.0-rc.6`.
3. cubrid-client 2.0 is released first.
4. drizzle-cubrid 2.0 follows and declares `cubrid-client ^2`
   ([drizzle-cubrid#342](https://github.com/cubrid-lab/drizzle-cubrid/issues/342)).
   One migration guide covers both.

The [2.0 API design](docs/design/v2-api.md) and the
[interface review](docs/V2_INTERFACE_REVIEW.md) are kept as records.

## Requirements for every release

These are not open work items. Each 1.x release must pass them again, through
the automated gate described in the [release criteria](docs/RELEASE_CRITERIA.md):
the live CUBRID 10.2, 11.0, 11.2 and 11.4 matrix, the SSL=ON broker checks, the
independent wire oracles, the official CUBRID JDBC comparison, the public API
check, the packed CJS/ESM consumer on every supported Node line, the dependency
audit and the TypeScript Cookbook consumer run. A release that does not pass
them is not published.

The npm artifact check (release criterion 10) is post-publication verification:
after `npm publish`, `publish.yml` compares the version, integrity and `gitHead`
on npm with the tested package. A failure there does not block or undo that
publication.

Safety fixes can be merged after review and CI even when wider live coverage is
missing; merging is **not release approval**. Record which acceptance criteria
were verified and which remain untested.

## Completed correctness and evidence work

These issues are closed. Their results are now release requirements (above) or
documented behavior, not tasks to repeat. A closed issue is not a broad
production-readiness claim; the [support matrix](docs/SUPPORT_MATRIX.md)
states what each result covers.

| Work | Result |
| --- | --- |
| Live CUBRID version matrix and SSL=ON broker lanes that fail instead of skipping | [#95](https://github.com/cubrid-lab/cubrid-client/issues/95): release criteria 1 and 7 |
| Independent CAS wire fixtures, literal type IDs and malformed frames | [#117](https://github.com/cubrid-lab/cubrid-client/issues/117) ([#147](https://github.com/cubrid-lab/cubrid-client/pull/147)): release criterion 2, [protocol oracles](docs/PROTOCOL_ORACLES.md) |
| Value, row count, error and transaction comparison with the official CUBRID JDBC driver on the same server | [#118](https://github.com/cubrid-lab/cubrid-client/issues/118) ([#239](https://github.com/cubrid-lab/cubrid-client/pull/239)): release criterion 4, [JDBC comparison](docs/LEGACY_PARITY.md#official-jdbc-comparison) |
| Release gate and production-readiness criteria; v1.0.0 regression postmortem | [#120](https://github.com/cubrid-lab/cubrid-client/issues/120) ([#240](https://github.com/cubrid-lab/cubrid-client/pull/240)), [#119](https://github.com/cubrid-lab/cubrid-client/issues/119): [release criteria](docs/RELEASE_CRITERIA.md), [regression review](docs/RELEASE_REGRESSION_REVIEW.md) |
| Collection and JSON values, date/timezone stability | [#82](https://github.com/cubrid-lab/cubrid-client/issues/82), [#111](https://github.com/cubrid-lab/cubrid-client/issues/111), [#113](https://github.com/cubrid-lab/cubrid-client/issues/113) |
| Shared connection / FETCH ordering, manual transaction ownership | [#114](https://github.com/cubrid-lab/cubrid-client/issues/114), [#112](https://github.com/cubrid-lab/cubrid-client/issues/112), [#109](https://github.com/cubrid-lab/cubrid-client/issues/109) |
| Actual retry/logger behavior and errors | [#83](https://github.com/cubrid-lab/cubrid-client/issues/83), [#100](https://github.com/cubrid-lab/cubrid-client/issues/100), [#89](https://github.com/cubrid-lab/cubrid-client/issues/89) |

## Untested behavior

Behavior without a live test is listed where the claim is made, not here: the
[support matrix](docs/SUPPORT_MATRIX.md) for CUBRID versions and features
measured on only some servers, and the
[consumer inventory gaps](docs/CONSUMER_INVENTORY.md#gaps) for drizzle-cubrid
(CUBRID 10.2, 11.0 and 11.2, Node 18 and 20 against a live server, other peer
versions).

## Compatibility and release policy

The current npm runtime contract is `node >=18` (CI tests Node 18, 20, 22, 24
and 26; Node 18 and 20 are deprecated and a removal candidate for 2.0, see
[Node.js support schedule](docs/API_STABILITY.md#nodejs-support-schedule)) and the public API is already
1.x. [API stability](docs/API_STABILITY.md) requires a MAJOR for incompatible
changes, including increasing the Node.js minimum. A build-tool upgrade
(e.g. `tsup`) does not by itself justify changing the consumer Node.js floor.
Reading DATE, TIME, TIMESTAMP and DATETIME as UTC by default (`timezone: "utc"`)
is a 2.0 candidate ([ADR 0010](docs/adr/0010-utc-temporal-default-in-2-0.md),
[#250](https://github.com/cubrid-lab/cubrid-client/issues/250)); every 1.x release
keeps the `"local"` default. Replacing the `*Prepared` method variants with one
`binding` option and moving the driver interface to `cubrid-client/driver` was
proposed for 2.0 and not adopted on 2026-12-07
([ADR 0011](docs/adr/0011-v2-binding-option-and-driver-subpath.md),
[#249](https://github.com/cubrid-lab/cubrid-client/issues/249)); both stay.

See the [TypeScript type mapping](docs/TYPES.md) and
[release process](docs/RELEASE_PROCESS.md).
