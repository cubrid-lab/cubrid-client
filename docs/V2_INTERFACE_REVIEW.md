# v2 interface review and verification gates

Status: review checklist, **not** an accepted API change. On 2026-12-07 the maintainer decided that there is no 2.0 now, that the `*Prepared` methods are not removed, and that the driver SPI does not move to a `cubrid-client/driver` subpath; a future major is limited to real default changes, each with its own ADR ([ADR 0011](adr/0011-v2-binding-option-and-driver-subpath.md#maintainer-decision-2026-12-07)). Gates and rows below about the subpath, the `*Prepared` removal or a v2 driver no longer apply. This document complements [ADR 0011](adr/0011-v2-binding-option-and-driver-subpath.md), the [v2 design](design/v2-api.md), and [issue #300](https://github.com/cubrid-lab/cubrid-client/issues/300).

## What is already established

- The published 1.x package exposes a Promise-based query, execute, transaction, pool and streaming API. It is **not** an implementation of Python DB-API or a universal Node.js database-driver standard.
- The 2.0 design proposed one `binding` option and a `cubrid-client/driver` subpath; removing the `*Prepared` methods and moving the SPI were not adopted (2026-12-07). Its compile-checked v2 API mock is **design evidence only**, not a shipped runtime implementation.
- Existing 1.x `query()` and `execute()` render literal SQL parameters; `*Prepared()` methods use typed server-side binds. Their type conversions, request counts and error behavior are not interchangeable.
- The design's downstream inventory was scoped to the organization as of 2026-11-12; it did not establish compatibility for every npm consumer.

## Before changing the 1.x API

| Gate | Required evidence | Not sufficient |
| --- | --- | --- |
| Public compatibility | Compare built ESM/CJS exports and declarations against the published API baseline | Source-level typecheck alone |
| Consumer compatibility | Pin and compile known downstream versions; record external consumer discovery limits | Only a hand-written mock |
| Binding semantics | Real-broker literal/prepared value and error matrix across supported CUBRID versions | Unit fixtures sharing implementation assumptions |
| Streaming | Live prepared stream: early break, throw, cancellation, partial FETCH, transaction ownership, LOB cleanup | A successful `SELECT 1` |
| SPI packaging | Test packed npm artifact's root and `/driver` ESM/CJS entry points, shared runtime identity and type resolution | Importing source files directly |
| Release policy | Explicit migration notes and SemVer classification; 1.x compatibility retained | Treating a proposed ADR as implementation approval |

## Implementation sequencing

1. **Keep the existing 1.x API unchanged** while collecting consumer and broker evidence. Resolve correctness bugs independently of the v2 redesign.
2. Review `ConnectionLike` capability boundaries and design the smallest SPI that preserves explicit unsupported-operation errors. Avoid an additional generic abstraction layer unless a real consumer requires it.
3. Implement any additive binding option on a focused branch **only after** its runtime contract and compatibility checks are agreed. A driver subpath is not added (2026-12-07). Do not silently fall back from prepared to literal binding.
4. The 2.0 plan's deprecation and removal steps are not adopted (2026-12-07).
5. Changing the binding default would be a default change in a future major and needs its own ADR (2026-12-07).

## Known review risks

- `drizzle-cubrid/legacy` falls back to deprecated methods or manual transaction SQL for clients that lack `transaction()`. Both adapters use the driver's transaction callback when available. Review the legacy transition separately from statement method signatures.
- Prepared streaming requires proof that an early exit does not double-commit or release a cursor before its final read.
- The v2 design document records a 2026-11-12 baseline and describes some features as in progress. Treat those as historical baseline statements, not the current release status; check the current source, release notes and issues before implementation.
- A successful offline CI run does not establish CAS protocol behavior. The live suite must fail rather than skip when a broker is required.

## Decision record

Mark each gate **passed**, **failed**, or **not tested**, with a commit SHA and CI/run link. Do not claim that this checklist or the v2 mock establishes production readiness. Issue #300 tracks the independent consumer and runtime evidence.

- **Consumer compatibility, 1.x half (2026-11-23):** the known consumers (drizzle-cubrid, cubrid-benchmark, cubrid-mcp) and the search limits are recorded at pinned revisions in [CONSUMER_INVENTORY.md](CONSUMER_INVENTORY.md), and `tests/consumer-fixtures/` compiles their 1.x usage in `npm run typecheck`. The v2 half (the same fixtures against the proposal) is **not tested** and no longer planned: ADR 0011's `*Prepared` removal and `/driver` move were not adopted on 2026-12-07.

## Drizzle integration: defer breaking interface changes to 2.0

Review snapshot: 2026-11-23, `cubrid-lab/drizzle-cubrid` `main` at [`be8481f`](https://github.com/cubrid-lab/drizzle-cubrid/tree/be8481f0a9d95b29e5a4e56652beacf9702f6b36), the revision of the live evidence below. It is one commit after the [consumer inventory](CONSUMER_INVENTORY.md#drizzle-cubrid)'s pinned `0035410`, and that commit ([#278](https://github.com/cubrid-lab/drizzle-cubrid/commit/be8481f0a9d95b29e5a4e56652beacf9702f6b36)) changes only `tests/`. npm 0.3.2 is tag `v0.3.2` (`3af5258`). This is **not** a claim of full compatibility across every ORM feature or CUBRID version.

`drizzle-cubrid` 0.3.2 exposes its native adapter at the root and at `/native`. The MySQL-derived adapter is available at `/legacy`. The declared driver peer range is `cubrid-client >=1.4.0 <2.0.0`. The evidence below covers the minimum and locked peer combinations. [Release notes](https://github.com/cubrid-lab/drizzle-cubrid/releases/tag/v0.3.2) · [Consumer inventory](CONSUMER_INVENTORY.md#drizzle-cubrid)

| Proposed interface change | 1.x disposition | 2.0 design requirement |
| --- | --- | --- |
| Replace `queryPrepared()` / `executePrepared()` with `binding` options: **not adopted** (2026-12-07); the methods stay | Preserve published methods | None: the methods are not removed |
| Remove client-level `beginTransaction()`, `commit()`, `rollback()`: **not** proposed by ADR 0011 or the v2 design, which keep them ([v2 design](design/v2-api.md#statement-methods-by-surface)); removal would be a separate decision | Keep compatibility and documented deprecations | Only if a separate decision removes them: migrate any remaining Drizzle fallback to scoped `transaction(callback)` or explicit transaction scope; never silently use a shared connection |
| Reshape `ConnectionLike` and move SPI exports to `/driver`: **not adopted** (2026-12-07); no subpath is added | Preserve root exports | None: the SPI does not move |
| Change binding or timezone defaults | Keep 1.x defaults | Require live type, date/time, charset and query behavior evidence plus migration guidance |
| Replace MySQL-derived Drizzle dialect classes | No change to `cubrid-client` API required | Track in `drizzle-cubrid` native-dialect work; avoid coupling it to the driver 2.0 release without a proven dependency |

**Separate correctness fixes from API migration.** Do **not** postpone data-integrity or security defects merely because 2.0 will change the interface. Existing [cubrid-client #297](https://github.com/cubrid-lab/cubrid-client/issues/297) (concurrent generated keys), [drizzle-cubrid #216](https://github.com/cubrid-lab/drizzle-cubrid/issues/216) (BIT bytes) and [drizzle-cubrid #237](https://github.com/cubrid-lab/drizzle-cubrid/issues/237) (CHAR IN comparisons) require independent triage and compatible fixes where possible.

The following gate belonged to the proposed v2 driver and no longer applies (2026-12-07). Before declaring 2.0 integration ready, test both Drizzle entry points against the proposed driver with pinned dependency versions: ordinary and prepared SELECT/DML, positional rows with repeated labels, `$returningId()` under concurrent pool inserts, transaction rollback and savepoints, UTC temporal round trips, collections and binary values, and ESM/CJS consumer imports. Record the test environment and explicitly mark unsupported features rather than inferring parity from compilation.

### Drizzle transaction migration baseline (#304)

The 2026-11-23 live job ran Drizzle source at `be8481f0a9d95b29e5a4e56652beacf9702f6b36` with the npm packages `cubrid-client@1.6.0` and `drizzle-orm@0.45.4` against CUBRID `11.4.7.1995`. All 193 integration tests passed with zero skips. The [1.x compile fixture](../tests/consumer-fixtures/drizzle-cubrid.ts) covers the transaction callback and both adapter interfaces in `npm run typecheck` and `npm run types:packed`. [Source live CI log](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/45123549863/job/137522634592)

An ESM consumer of the Drizzle tarball built from the same revision passed all 193 live tests with both the minimum peers (`cubrid-client@1.4.0`, `drizzle-orm@0.44.1`) and the locked peers (`1.6.0`, `0.45.4`). Both jobs also passed a separate CJS import smoke test. [Minimum peers](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/45123549863/job/137522746921) · [Locked peers](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/45123549863/job/137522746952)

| 1.x scenario | Live evidence |
| --- | --- |
| Commit on callback success and roll back on rejection with a client or pool. Preserve the driver's error for a failed statement. | [Native commit, rollback and error assertions](https://github.com/cubrid-lab/drizzle-cubrid/blob/be8481f0a9d95b29e5a4e56652beacf9702f6b36/tests/integration.test.ts#L2139) |
| A nested failure rolls back to its savepoint and preserves the enclosing transaction's work. | [Native savepoint assertions](https://github.com/cubrid-lab/drizzle-cubrid/blob/be8481f0a9d95b29e5a4e56652beacf9702f6b36/tests/integration.test.ts#L2192) |
| Transaction isolation controls visibility. Concurrent pool transactions and unrelated client or pool statements retain separate ownership. | [Native isolation and ownership assertions](https://github.com/cubrid-lab/drizzle-cubrid/blob/be8481f0a9d95b29e5a4e56652beacf9702f6b36/tests/integration.test.ts#L2272) · [Legacy ownership assertions](https://github.com/cubrid-lab/drizzle-cubrid/blob/be8481f0a9d95b29e5a4e56652beacf9702f6b36/tests/integration.test.ts#L150) |

To reproduce, run `npm ci` in the pinned Drizzle checkout, start a disposable CUBRID broker with `testdb`, and run the existing integration suite. The CI image is `cubrid/cubrid:11.4@sha256:a8c8792f8092cb4ddf200cf0ab1bb6caac164194d9aec9d6ff2a828c3ec1b604`. The suite requires a reachable broker.

```sh
CUBRID_TEST_HOST=127.0.0.1 CUBRID_TEST_PORT=33000 CUBRID_TEST_DATABASE=testdb \
  CUBRID_TEST_EXPECT_VERSION=11.4.7.1995 TZ=Asia/Seoul \
  npm run integration -- --reporter=json --outputFile=live-results.json &&
  node scripts/check-live-results.mjs live-results.json
```

The packed ESM, CJS and minimum-peer results come from the `packed-live-cubrid` job of the pinned CI, which installs the packed tarball into a new consumer project outside the checkout and runs the same suite with `scripts/packed-live.mjs`, followed by its CommonJS smoke test. `locked` installs the `package-lock.json` versions of `drizzle-orm` and `cubrid-client`; `floor` installs the lowest versions the peer ranges admit. To reproduce both, from the same pinned checkout and broker:

```sh
# A subshell with set -e: any failed step stops it with a non-zero status.
(
  set -eu
  packed="$(mktemp -d)"
  npm ci
  npm run build
  npm pack --ignore-scripts --pack-destination "$packed"
  for peers in locked floor; do
    # The physical path: packed-live.mjs compares it with the resolved one.
    consumer="$(cd "$(mktemp -d)" && pwd -P)/consumer"
    CUBRID_TEST_HOST=127.0.0.1 CUBRID_TEST_PORT=33000 CUBRID_TEST_DATABASE=testdb \
      CUBRID_TEST_EXPECT_VERSION=11.4 TZ=Asia/Seoul \
      node scripts/packed-live.mjs "$packed"/*.tgz "$consumer" "$peers" "$consumer-report"
    node scripts/check-live-results.mjs "$consumer-report/live-results.json"
  done
)
```

For a Drizzle transaction that fits one callback, follow drizzle-cubrid's [native transaction contract](https://github.com/cubrid-lab/drizzle-cubrid/blob/be8481f0a9d95b29e5a4e56652beacf9702f6b36/docs/NATIVE_API.md#transactions) (`db.transaction()`, nested `tx.transaction()` savepoints, isolation levels). When the caller must decide commit or rollback outside a callback, use `client.beginTransactionScope()` and end the returned handle explicitly; `drizzle(scope)` can send statements through that handle, but the scope has no callback `transaction()`, so that adapter cannot open a transaction callback on it. [Driver scope example](API_REFERENCE.md#begintransactionscopeoptions)

**Verified (2026-12-07):** the migration for legacy consumers that rely on the manual `BEGIN`/`COMMIT` fallback was checked on CUBRID 11.4 and documented in drizzle-cubrid's [migration guide](https://github.com/cubrid-lab/drizzle-cubrid/blob/b1e8974/docs/MIGRATING_FROM_0X.md#transactions-on-a-client-without-transaction), with live tests added by [drizzle-cubrid#303](https://github.com/cubrid-lab/drizzle-cubrid/pull/303). Compiling the fixture against a v2 interface and running the live scenarios with a v2 driver are not planned, because no 2.0 is planned now (2026-12-07). ADR 0011 and the v2 design do not remove the deprecated client-level `beginTransaction()`, `commit()` and `rollback()`, and the v2 mock keeps them; removing them is not on this checklist. [Issue #304](https://github.com/cubrid-lab/cubrid-client/issues/304) · [Current v2 mock](../tests/v2-api-mock/index.d.ts)

Related design: [ADR 0011](adr/0011-v2-binding-option-and-driver-subpath.md), [v2 API design](design/v2-api.md), [compatibility evidence issue #300](https://github.com/cubrid-lab/cubrid-client/issues/300).
