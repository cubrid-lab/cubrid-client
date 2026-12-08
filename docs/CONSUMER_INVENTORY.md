# Downstream consumer inventory (1.x)

> **Snapshot:** 2026-11-23. cubrid-client `main` at `5376037`; npm `latest` is
> 1.6.0. Tracks [#300](https://github.com/cubrid-lab/cubrid-client/issues/300).
> This is evidence for the v2 review in [ADR 0011](adr/0011-v2-binding-option-and-driver-subpath.md)
> (on 2026-12-07, its `*Prepared` removal and `/driver` move were not adopted) and [V2_INTERFACE_REVIEW.md](V2_INTERFACE_REVIEW.md). It
> records what consumers use of **1.x**. It does not evaluate the v2 proposal, and
> a passing compile fixture does not show runtime compatibility.

Every link below points at a pinned commit, so the line numbers stay valid. Rerun
the searches before relying on this page after the snapshot date.

## How consumers were found

| Source | Query | Result on 2026-11-23 |
| --- | --- | --- |
| npm registry search | `/-/v1/search?text=cubrid-client`, `text=keywords:cubrid`, `text=cubrid` | 7 packages mention CUBRID. 2 depend on cubrid-client: `drizzle-cubrid` (peer) and `cubrid-mcp` (dependency). `node-cubrid`, `migrate-cubrid-to-mysql`, `pdo` and `@benny1hk/pdo` do not (checked with `npm view <name> dependencies peerDependencies`) |
| GitHub dependency graph | `github.com/cubrid-lab/cubrid-client/network/dependents` | 0 repositories, 2 packages: `cubrid-lab/drizzle-cubrid`, `xhdndi81/cubrid-mcp` |
| cubrid-lab organization | every `package.json` in all 19 repositories (`gh repo list cubrid-lab`, then each repository's git tree) | `drizzle-cubrid/package.json` and `cubrid-benchmark/typescript/package.json` depend on it. No other repository has a `package.json` naming it |
| GitHub code search | `cubrid-client org:cubrid-lab`; `cubrid-client language:TypeScript`; `cubrid-client language:JavaScript`; `"cubrid-client" filename:package.json` | Only `cubrid-rs` documents in the organization (a Rust crate of the same name, not an npm consumer). Outside it, 0 TypeScript hits and 2 unrelated JavaScript hits. The search missed `drizzle-cubrid` and `cubrid-benchmark`, so it is not a reliable negative |

### Limitations

- Private repositories, application code that never publishes a `package.json`
  to GitHub, and other registries or mirrors cannot be searched. A consumer that
  vendors or bundles the package is invisible to all four sources.
- GitHub code search covers only indexed default branches, and its index
  missed two known consumers. The dependency graph missed `cubrid-benchmark`
  (a nested `typescript/package.json`).
- npm has no public "dependents" endpoint; the registry search matches names,
  descriptions and keywords only.
- Mentions in documents (`showcase` press kits and event appendices,
  `cubrid-rs`, `sqlalchemy-cubrid`) are not consumers and are not listed.

### Refreshing this inventory

Repeat these steps to take a new snapshot. Change nothing else on the page
until every step is done:

1. Rerun each query in the table above and record the date and result counts.
   For each npm hit, `npm view <name> dependencies peerDependencies` shows
   whether it depends on cubrid-client.
2. Pin each consumer to an exact commit: the default branch head, or for an
   npm release the `gitHead` from `npm view <name>@<version> gitHead`. If it is
   empty (as for drizzle-cubrid 0.3.x), use the source commit in the release's
   npm provenance attestation (`npm view <name>@<version> dist.attestations.url`)
   or the commit of its release tag. Update
   the base URLs and every line link in its section to that commit, and recheck
   that each linked line still shows the use described.
3. Update the snapshot line at the top with the date, the cubrid-client `main`
   commit and the npm `latest` version.
4. If a consumer's 1.x usage changed, add, edit or remove the usage rows in its
   section, update its file in
   [`tests/consumer-fixtures/`](../tests/consumer-fixtures/), then run
   `npm run typecheck`, `npm run build` and `npm run types:packed`.
5. Give a newly found consumer that can be pinned its own section under
   [Consumers](#consumers) and its own file in `tests/consumer-fixtures/`, then
   run the commands in step 4.
6. Keep consumers that could not be found or pinned under
   [Limitations](#limitations). Do not drop them silently.

## Consumers

| Consumer | Kind | Pinned revision | Accepts | Installs | Types against | Fixture |
| --- | --- | --- | --- | --- | --- | --- |
| [cubrid-lab/drizzle-cubrid](https://github.com/cubrid-lab/drizzle-cubrid) | npm library (`drizzle-cubrid` 0.3.2), Drizzle ORM dialect | `main` at [`0035410`](https://github.com/cubrid-lab/drizzle-cubrid/tree/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0) (npm 0.3.2 is tag `v0.3.2`, `3af5258`) | peer `>=1.4.0 <2.0.0` ([package.json:128](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/package.json#L128)) | dev `^1.6.0`, lock 1.6.0 ([package.json:134](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/package.json#L134)) | `CubridClient`, `CubridPool` (types); error classes (values); its own structural interfaces | [`tests/consumer-fixtures/drizzle-cubrid.ts`](../tests/consumer-fixtures/drizzle-cubrid.ts) |
| [cubrid-lab/cubrid-benchmark](https://github.com/cubrid-lab/cubrid-benchmark) `typescript/` | private benchmark package | `main` at [`fcecf40`](https://github.com/cubrid-lab/cubrid-benchmark/tree/fcecf40566d52b1eed47af8101a543e7bf372112) | `^1.1.0` ([typescript/package.json:12](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/package.json#L12)) | lock 1.1.0 | `CubridClient` (type), `createClient` | [`tests/consumer-fixtures/cubrid-benchmark.ts`](../tests/consumer-fixtures/cubrid-benchmark.ts) |
| [xhdndi81/cubrid-mcp](https://github.com/xhdndi81/cubrid-mcp) | npm application (`cubrid-mcp` 1.0.3), MCP server; outside the organization | [`876117d`](https://github.com/xhdndi81/cubrid-mcp/tree/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77), the `gitHead` of npm 1.0.3 | `^1.1.0` ([package.json:42](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/package.json#L42)) | lock 1.1.0 | nothing (plain JavaScript) | [`tests/consumer-fixtures/cubrid-mcp.ts`](../tests/consumer-fixtures/cubrid-mcp.ts) |

### drizzle-cubrid

Two entry points reach cubrid-client: the default (`.` and `./native`, the
native session) and `./legacy` (the deprecated 0.x session over Drizzle's MySQL
classes). Neither imports an SPI type, `NativeCubridAdapter`, `CubridTransaction`,
`queryResult*`, `executeMany` or `beginTransactionScope`. Base URL:
`https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/`.

| 1.x API | How it is used | Where |
| --- | --- | --- |
| `import type { CubridClient }` | Default of `TClient extends CubridQueryable` in the legacy `drizzle()` | [src/driver.ts:12](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/driver.ts#L12), [:147-164](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/driver.ts#L147-L164) |
| `CubridClient`, `CubridPool` assignable to `CubridNativeClient` | Native `drizzle<TClient extends CubridNativeClient>(client)`, used with a client and a pool in its type tests | [src/native/db.ts:205-208](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/db.ts#L205-L208), [tests/native/dml.test-d.ts:36-37](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/tests/native/dml.test-d.ts#L36-L37), [tests/native/relational.test-d.ts:11](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/tests/native/relational.test-d.ts#L11) |
| Structural `CubridQueryable` (legacy): `query` with and without `{ rowMode: "array" }`, optional `queryPrepared` (same overloads), `executePrepared`, `execute`, `transaction(callback, options?)`, `beginTransaction`, `commit`, `rollback`; `params: readonly unknown[] \| undefined` | The only way the legacy session reaches the driver | [src/session.ts:88-128](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L88-L128) |
| Structural `CubridNativeClient`: `query`, `queryPrepared`, `execute`, `executePrepared` (options `{ generatedKeys: true }`), `stream(sql, params, { rowMode: "array", signal?, fetchSize?, consumerTimeout? })`, `transaction(callback, { isolationLevel? })` | The only way the native session reaches the driver | [src/native/session.ts:80-143](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L80-L143), [:211-264](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L211-L264) |
| `queryPrepared`, `executePrepared` (default binding) or `query`, `execute` (`binding: "literal"`) | Picks the method by presence; refuses rather than falling back | [src/session.ts:188-225](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L188-L225), [src/native/session.ts:456-458](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L456-L458), [:531-541](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L531-L541) |
| `query(sql, params)`, `query(sql, params, { rowMode: "array" })`, `execute(sql, params)` | Statements, positional rows, counts | [src/session.ts:359-370](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L359-L370), [:418](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L418), [:518](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L518), [:530](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L530) |
| `execute`/`executePrepared(..., { generatedKeys: true })`; `ExecuteResult.affectedRows`, `lastInsertId` | `$returningId()` with AUTO_INCREMENT | [src/native/dml.ts:294](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/dml.ts#L294), [src/native/session.ts:538-541](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L538-L541) |
| `stream()` with array rows | `iterator()`; refused under prepared binding unless `{ literal: true }` (#307) | [src/native/session.ts:498-521](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L498-L521) |
| `transaction(callback)`, `transaction(callback, { isolationLevel })`; the callback's `tx` used as the same structural interface | `db.transaction()`, relational reads in one snapshot (`repeatable read`) | [src/session.ts:540-570](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L540-L570), [src/native/session.ts:562-591](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L562-L591), [:619-636](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L619-L636) |
| Deprecated `beginTransaction()`, `commit()`, `rollback()` on the client | Legacy fallback when the value has no `transaction()` | [src/session.ts:601-632](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/session.ts#L601-L632) |
| `TransactionError` (`instanceof`), `new ConstraintError/SqlSyntaxError/DeadlockError/LockTimeoutError/QueryError(message, options)`; `kind`, `cause`, `rollbackError` | Gives a relational read's statement error the class it has outside a transaction | [src/native/session.ts:3-10](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L3-L10), [:52-77](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L52-L77), [:592-599](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/session.ts#L592-L599) |
| `timezone` (public, `TimezoneAware`); private `config.timezone`, `connection.utcDates` and `constructor.name` as fallbacks | Refuses temporal columns unless the client decodes in UTC | [src/timezone.ts:18-62](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/timezone.ts#L18-L62), [src/native/timezone.ts:21-60](https://github.com/cubrid-lab/drizzle-cubrid/blob/0035410ba87b5fbe0eb3d7f35df003fae1fd68d0/src/native/timezone.ts#L21-L60) |

### cubrid-benchmark (`typescript/`)

Base URL: `https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/`.

| 1.x API | Where |
| --- | --- |
| `createClient({ host, port, database, user, password })` returning `CubridClient` | [helpers.ts:4](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/helpers.ts#L4), [:10](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/helpers.ts#L10), [:21-29](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/helpers.ts#L21-L29), [benchflow_worker.ts:16](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/benchflow_worker.ts#L16), [:121-127](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/benchflow_worker.ts#L121-L127) |
| `query(sql, params)` with a mutable array of its own `QueryParam` (`string \| number \| boolean \| bigint \| Date \| Buffer \| null`); `query(sql)`; rows read by label | [helpers.ts:7](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/helpers.ts#L7), [:41-47](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/helpers.ts#L41-L47), [benchflow_worker.ts:129-141](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/benchflow_worker.ts#L129-L141) |
| `close()` | [helpers.ts:49-51](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/helpers.ts#L49-L51), [benchflow_worker.ts:135-137](https://github.com/cubrid-lab/cubrid-benchmark/blob/fcecf40566d52b1eed47af8101a543e7bf372112/typescript/benchflow_worker.ts#L135-L137) |

### cubrid-mcp

Base URL: `https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/`.

| 1.x API | Where |
| --- | --- |
| `createClient(config)` as an injectable factory, with `{ host, port, database, user, password, connectionTimeout }` | [src/database.js:1](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L1), [:31-42](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L31-L42), [src/config.js:58-70](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/config.js#L58-L70) |
| `query(sql, params)` with strings and numbers, raced against its own timer | [src/database.js:53-69](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L53-L69), [:72](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L72), [:82](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L82), [:175](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L175) |
| `close()`, also while a timed-out query is still pending | [src/database.js:44-50](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L44-L50), [:62-64](https://github.com/xhdndi81/cubrid-mcp/blob/876117d3ec9bb2edc3e581f9f1fd2aa9333e2e77/src/database.js#L62-L64) |

## Compile fixtures

[`tests/consumer-fixtures/`](../tests/consumer-fixtures/) has one file per
consumer. Each states the consumer's 1.x usage in TypeScript and is compiled
twice in CI (`ci.yml`):

- by `npm run typecheck` (also in `npm run check`), against the source types
  (`src/index.ts`);
- by `npm run types:packed`, against the **packed** package: the fixtures are
  copied into temporary consumers with `node_modules/cubrid-client` unpacked
  from `npm pack`, their import rewritten to `"cubrid-client"`, and compiled with
  `skipLibCheck: false` once through the package's `exports` (ESM,
  `dist/index.d.ts`) and once with `"cubrid-client"` mapped to
  `dist/index.d.cts` (CJS declarations). Network-free.

- drizzle-cubrid reaches the driver only through structural interfaces whose
  members are optional and detected at run time, so a client that lost a method
  would still be assignable. The fixture copies both interfaces and requires a
  client, a pool, a leased connection and both transaction clients to satisfy
  `Required<...>` of them (minus the members each surface does not have), then
  makes every call drizzle-cubrid makes directly on the 1.x types.
- cubrid-benchmark's helpers are reproduced with their own parameter type.
- cubrid-mcp is JavaScript; the fixture types its config object, its factory
  injection and its calls.

Checked on 2026-11-23 by breaking one consumer-used signature at a time in
`src/` (not committed); `npm run typecheck` failed in the fixtures each time:

| Temporary change | Fixture errors |
| --- | --- |
| `ExecuteOptions.generatedKeys` renamed | `drizzle-cubrid.ts`: 7 (surface checks and both `generatedKeys` calls) |
| `CubridClient.beginTransaction()` renamed | `drizzle-cubrid.ts`: legacy surface and the direct call |
| `ArrayRowOptions.rowMode` changed from `"array"` | `drizzle-cubrid.ts`: every surface check |
| `ClientOptions.port` typed `string` | `cubrid-benchmark.ts`: 2; `cubrid-mcp.ts`: 2 |

The packed check was proved the same way: with `generatedKeys` renamed only in
the built `dist/index.d.cts`, `types:packed` failed the `fixtures-cjs` consumer and
passed `fixtures-esm`; renamed only in `dist/index.d.ts`, it failed
`fixtures-esm` and passed `fixtures-cjs`.

## Runtime behavior the fixtures cannot check

Types show that the calls still compile. The table below lists what the
consumers rely on at run time, with the live test whose assertion checks it, or
marks the behavior unsupported or untested
([#300](https://github.com/cubrid-lab/cubrid-client/issues/300)). Checked on
2026-12-07 by reading each assertion, not only the test name.

Unless a row says otherwise, the test is in
[`tests/integration.test.ts`](../tests/integration.test.ts). The four "Live
CUBRID" jobs of the `main` push CI of `6c2fa9c`
([run 47808810916](https://github.com/cubrid-lab/cubrid-client/actions/runs/47808810916))
ran it on Node 22.23.5. Each job passed 328 of 328 tests, with 0 skipped:

| CUBRID `version()` | Image digest | Job |
| --- | --- | --- |
| 10.2.19.9052 | `sha256:850eaeb674f0e768791d7060ffe94607ee1e8217b0b09f01e5bed1a89c071692` | [10.2](https://github.com/cubrid-lab/cubrid-client/actions/runs/47808810916/job/146593673587) |
| 11.0.17.0452 | `sha256:e06817e14199e9f9f7dd014d5f2d88649a9d886910137dbcde13c18195e6a8e9` | [11.0](https://github.com/cubrid-lab/cubrid-client/actions/runs/47808810916/job/146593673663) |
| 11.2.9.0866 | `sha256:bbf8622a60496060cfb96095f01df27e9b2236de6d254998ecbcf05fdbe8345d` | [11.2](https://github.com/cubrid-lab/cubrid-client/actions/runs/47808810916/job/146593673585) |
| 11.4.7.1995 | `sha256:a8c8792f8092cb4ddf200cf0ab1bb6caac164194d9aec9d6ff2a828c3ec1b604` | [11.4](https://github.com/cubrid-lab/cubrid-client/actions/runs/47808810916/job/146593673813) |

Rows marked "JDBC parity" come from
[`tests/jdbc-parity/`](../tests/jdbc-parity/), which records the JavaScript type
of every value and fails on a type pair that `corpus.json` does not declare. It
last ran in the release validation of the 1.7.0 release PR at `9fa3a4b`, whose
`src/` is the same as `6c2fa9c`'s
([run 47799753959](https://github.com/cubrid-lab/cubrid-client/actions/runs/47799753959)),
on the same four versions and Node 22.23.5, with 0 defects in each job.

Two checks were added with this table: the prepared-path array test and one
assertion in the `Buffer` test. Both first ran in CI in a manual dispatch of the
"Live CUBRID integration" workflow on this change's commit `09c4a21`
([run 47819957836](https://github.com/cubrid-lab/cubrid-client/actions/runs/47819957836)): 329 of 329 tests passed, with 0 skipped, on each of
10.2.19.9052, 11.0.17.0452, 11.2.9.0866 and 11.4.7.1995, on Node 22.23.5.

| Consumer: behavior relied on | Status | Test | What the assertion checks |
| --- | --- | --- | --- |
| drizzle-cubrid: reads the private `config.timezone`, `connection.utcDates` and `constructor.name` when the public `timezone` is missing | **Unsupported** | none | Private fields and class names are not 1.x contract and can change in any release. The public `timezone` getter exists from 1.5.0; drizzle-cubrid reads the private fields only for 1.4.x. |
| drizzle-cubrid: `transaction.length >= 2` means `transaction()` takes options | **Unsupported** | none | Function arity is not contract (it is 2 on `CubridClient` and `CubridPool` in 1.7.0). From 1.7.0 the `supportsTransactionIsolation` getter declares the option; it is unit-tested in `tests/client.test.ts` and `tests/pool.test.ts`, not live. drizzle-cubrid `441e32b` reads the getter first and falls back to arity only for older clients. |
| drizzle-cubrid: `TransactionError` keeps a callback's error as `cause` | Live | "transaction callback with rollback on error" | The rejection's `cause` is an `Error` with the thrown message, and the row the callback inserted is gone |
| drizzle-cubrid: `TransactionError.rollbackError` | Live, rollback failure injected | "rollback and close failures keep the original error and discard the work" | `instanceof TransactionError`, `cause` is the callback's error, `rollbackError` and `closeError` hold the injected failures, and nothing was committed. The failure is injected by wrapping the adapter; the server is real |
| drizzle-cubrid: `TransactionError.kind` | Live | "a failure inside transaction() stays a TransactionError with the same details" | A duplicate key inside `transaction()` rejects with `instanceof TransactionError`, `kind` `"unique-violation"`, `code` -670 and `origin` `"server"` |
| drizzle-cubrid: `lastInsertId` is left out when there is none | Live | "an INSERT into a table without AUTO_INCREMENT reports no id, not an earlier one"; "tables A and B that both generate 1: generatedKeys reports both, the default only A" | `deepEqual` from `node:assert/strict` against `{ affectedRows }`, so the key is absent, not `undefined`: from `execute()` with and without `{ generatedKeys: true }`, and from `executePrepared()` with it |
| drizzle-cubrid: `stream()`'s `return()` closes the cursor on early exit | Live, through `break` | "a break releases the handle and the table lock of the autocommit transaction"; "a throw from the loop body releases the table lock too" | `break` and a throw call the iterator's `return()`; the table lock is released in both cases, and after `break` the next query on the client works. No test here calls `return()` directly; drizzle-cubrid's live "releases the pool connection when the loop breaks, throws or the iterator is returned" does, on 11.4 only at `441e32b` |
| drizzle-cubrid: `Buffer` binary parameters | Live; one assertion added for #300 | "a plain Uint8Array stores the same bits as an equal Buffer on both paths (#309)" | A `Buffer` written to BIT(16) and BIT VARYING(64) by `query()` reads back as an equal `Buffer` (the assertion added for #300, first run in [run 47819957836](https://github.com/cubrid-lab/cubrid-client/actions/runs/47819957836); before it, the test compared the paths with each other only), and a `Uint8Array` stores the same bits through `query()`, `queryPrepared()` and `executeMany()`. "Buffer only" is drizzle-cubrid's own rule: the client also accepts a plain `Uint8Array` since 1.6.0 (#309) |
| drizzle-cubrid: arrays are refused as parameters (literal path) | Live | "NaN, Infinity, an invalid Date, arrays and objects are refused and change nothing" | `[1, 2]` rejects with `QueryError` from `execute()` and `query()`, and the rows are unchanged |
| drizzle-cubrid: arrays are refused as parameters (prepared path) | Live, added for #300 | "an array parameter is refused by queryPrepared() and executePrepared() and changes nothing" | `[]`, `[2]` and `[1, 2]` reject with `QueryError` from `queryPrepared()` and `executePrepared()`, and the table is unchanged. Before this test, only `{ secret: 1 }` was checked, in `tests/protocol-oracles.test.ts` without a server. It fails when arrays are bound as NULL (checked locally). CI: [run 47819957836](https://github.com/cubrid-lab/cubrid-client/actions/runs/47819957836), all four versions |
| drizzle-cubrid: NUMERIC as a string | JDBC parity | cases `numeric-scale` and `stored-numeric-columns` | Each NUMERIC value is a JavaScript `string` (the declared `BigDecimal`/`string` pair) with the digits and scale JDBC reads. In `tests/integration.test.ts`, only a NUMERIC inside a collection is checked as a string ("each supported element type decodes like its scalar column") |
| drizzle-cubrid: BIGINT as a `bigint` | Live; JDBC parity | "data type round-trips"; case `bigint-ranges` | `typeof` is `"bigint"` and 2^63-1 is exact; the parity case checks the `Long`/`bigint` pair at both ends of the range and at 2^53+1 |
| drizzle-cubrid: collections as arrays | Live | "SET, MULTISET and SEQUENCE keep their documented semantics and the next column"; "each supported element type decodes like its scalar column" | Each collection column is an array with the documented order and duplicates, and each element type decodes like its scalar column |
| drizzle-cubrid: `Date` decoding | Live | "timezone utc: date and time values are the same instants under any process TZ"; "a Date written to DATE, TIME, TIMESTAMP and DATETIME reads back as the fixtures" (TZ=UTC, Asia/Seoul, America/Los_Angeles) | With `timezone: "utc"`, DATETIME, TIMESTAMP, DATE and TIME read as the same instants under three process zones, and a bound `Date` reads back with the same `getTime()` |
| cubrid-mcp: `close()` while a query it gave up on is still pending | Live | "close waits for a query that is still fetching" | `close()` called during a query that needs FETCH: the query still resolves with all its rows, and `close()` resolves. `close()` does not cancel the query, so cubrid-mcp's `close()` lasts until the query ends |
| cubrid-mcp: passes `connectionTimeout` | Partly tested | "connect fails with wrong port"; `tests/connection.test.ts` "CASConnection connect — connection timeout" | Live: every run connects with `connectionTimeout` set, and a refused port rejects with `ConnectionError` (a refusal, not a timeout). In `npm test`, a connect to a non-routable address with `connectionTimeout` set and no broker must end in a connect failure (timeout or unreachable), so it does not prove that the timeout fired. **Untested**: a broker that accepts the TCP connection and then stalls |
| cubrid-benchmark: one statement at a time per client | Live | "consecutive autocommit statements share one session and its state"; "data type round-trips" | Statements awaited one after another on one adapter share one session and its state; on one `createClient()` they write and read back in order |

## drizzle-cubrid scenarios mapped to live tests (1.x, for #305)

Snapshot of 2026-12-07. drizzle-cubrid `main` at
[`441e32b`](https://github.com/cubrid-lab/drizzle-cubrid/tree/441e32be05a107ea1d8bf6c769afb01bfe420989)
(package version 0.3.3). 0.3.3 is released and is npm `latest`: tag `v0.3.3` is
`1a965f6`, and `441e32b` differs from it only in `ROADMAP.md`,
`package-lock.json` and one `devDependencies` entry of `package.json`. The tag's
publish run
([run 47805289930](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47805289930))
ran the live suite on the published tarball on CUBRID 11.4.7.1995: 201 of 201
with the locked peers and 195 of 195 with the floor peers. The push CI of
`441e32b`
([run 47807861238](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47807861238))
ran these lanes, all on
`cubrid/cubrid:11.4@sha256:a8c8792f8092cb4ddf200cf0ab1bb6caac164194d9aec9d6ff2a828c3ec1b604`
with `TZ=Asia/Seoul`:

| Lane | CUBRID `version()` | Node | cubrid-client | drizzle-orm | Result |
| --- | --- | --- | --- | --- | --- |
| [Live CUBRID 11.4](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47807861238/job/146590436794) (source) | 11.4.7.1995 | 22.23.5 | 1.6.0 (lockfile) | 0.45.4 (lockfile) | pass: 201 of 201, 0 skipped |
| [Packed tarball, locked peers](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47807861238/job/146590615646) | 11.4.7.1995 | 22.23.5 | 1.6.0 | 0.45.4 | pass: 201 of 201, 0 skipped, plus the live CJS smoke |
| [Packed tarball, peer floors](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47807861238/job/146590615716) | 11.4.7.1995 | 22.23.5 | 1.4.0 | 0.44.1 | pass: 195 of 195, 0 skipped, plus the live CJS smoke |
| [Fault injection](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47807861238/job/146590436564) | 11.4.7.1995 | 22.23.5 | 1.6.0 (lockfile) | 0.45.4 (lockfile) | pass: 22 of 22 |
| [Node 18 packed consumer](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47807861238/job/146590615717) | none (no server) | 18.20.8 | 1.6.0 | 0.45.4 | pass: CJS and ESM import assertions |

The floor lane has 6 tests fewer because the suite defines different tests for
cubrid-client 1.4.0: there, each of the 3 transaction sources registers one "is
refused for lack of `stream()`" test instead of the three `iterator()` tests run
on 1.5.0 and later. The
packed lanes run the same `tests/integration.test.ts` with its `../src/legacy`
and `../src/native/index` imports pointed at the installed tarball's
`drizzle-cubrid/legacy` and `drizzle-cubrid`.

Each cell names tests in drizzle-cubrid's
[`tests/integration.test.ts`](https://github.com/cubrid-lab/drizzle-cubrid/blob/441e32be05a107ea1d8bf6c769afb01bfe420989/tests/integration.test.ts)
as "describe > test". "Native" is the default entry (`.` and `./native`);
"legacy" is `./legacy`, the deprecated 0.x API. "Pass" means passed in all three
live lanes above unless the cell says otherwise.

| Scenario | Entry | Live tests | Result |
| --- | --- | --- | --- |
| Basic CRUD | native | "drizzle-cubrid/native insert, update and delete (#159) > inserts one and several rows, with NULL and DEFAULT, and reads them back", "> updates with where, and with orderBy and limit", "> deletes with where and with limit" | pass |
| Basic CRUD | legacy | "typed binding and literal binding store the same values (#191) > keeps WHERE predicates and values intact with binding 'prepared'" and "'literal'" (insert, update, select); "writes report affected rows and generated keys (#182) > reports affectedRows for update and delete" | pass |
| Prepared and literal binds | native | "drizzle-cubrid/native select and session (#158, #160) > runs prepared queries with placeholders, and literal binding"; "drizzle-cubrid/native prepared queries and streaming (#165) > reuses a prepared select with different values under both bindings, refusing a missing one before sending"; "CHAR columns compared with several bound values (#237) > native: ... (literal)" and "(prepared)" | pass |
| Prepared and literal binds | legacy | "typed binding and literal binding store the same values (#191)", both bindings; "CHAR columns compared with several bound values (#237) > 0.x: ... (literal)" and "(prepared)"; "CHAR columns compared with sql.placeholder() values (#239) > 0.x: ..." | pass |
| Positional duplicate columns | native | "drizzle-cubrid/native select and session (#158, #160) > maps joins whose tables share column names by position, with NULLs for unmatched left joins"; "> selects from a subquery over a join whose tables share column names (review item 4)" | pass |
| Positional duplicate columns | legacy | "joined selects keep columns whose labels repeat (#183) > maps a left join field by field", "> maps a partial select of two same-named columns" | pass |
| Generated IDs under concurrent inserts (#297) | native | none. The generated-key tests insert one row at a time: "drizzle-cubrid/native insert, update and delete (#159) > reports a key equal to the last one the connection saw (two new tables)", "> reports AUTO_INCREMENT keys of one-row inserts, keeping a key above 2^53 exact" | **untested** |
| Generated IDs under concurrent inserts (#297) | legacy | none. "writes report affected rows and generated keys (#182) > returns the key of a one-row insert and the stored row has it" inserts one row at a time | **untested** |
| Temporal values | native | "drizzle-cubrid/native column types round-trip through their codecs (#157, #162) > writes and reads every builder exactly, including NULLs, in a non-UTC process", "> accepts the TIMESTAMP range limits the codec allows"; "drizzle-cubrid/native select and session (#158, #160) > reads date and time columns from a UTC client and refuses a local-zone one" | pass |
| Temporal values | legacy | "DATETIME, TIMESTAMP, DATE and TIME columns round-trip (#207) > writes, updates, filters and reads every mode exactly" (prepared and literal, client and pool transaction), "> refuses a local-zone client unless the process zone is UTC", "> compares a TIMESTAMP with a Date that has milliseconds; CUBRID stores whole seconds" | pass |
| Collection values | native | "drizzle-cubrid/native insert, update and delete (#159) > writes collections as typed literals, empty ones included, under both bindings" | pass |
| Collection values | legacy | "collection columns round-trip (#184) > writes, updates and reads SET, MULTISET and SEQUENCE values, empty and NULL included", "> filters on a collection value"; "collection element types round-trip under both bindings (#191, #184) > stores datetime, double, boolean, bigint and long string elements exactly" (prepared and literal) | pass |
| Binary values | native | "drizzle-cubrid/native binary() and varbinary() round-trip Buffer values (#216)", 8 tests under bindings 'prepared' and 'literal', plus "> streams binary values (literal SQL)" | pass |
| Binary values | legacy | none: the legacy `binary()` and `varbinary()` always throw (#216), which drizzle-cubrid checks only without a server (`tests/columns.test.ts`) | not supported by the entry |
| ESM | native and legacy | Every test above runs as ESM, on the source and on the installed tarball | pass |
| CJS | native | "drizzle-cubrid/native transactions (#161) > applies isolation with CommonJS driver clients and the ESM adapter"; `scripts/packed-live-cjs.cjs` in both packed lanes (`require()` of the root, `/native` and `/migrator`, then a live insert with `$returningId()`, a rollback and a collection read) | pass |
| CJS | legacy | `scripts/packed-live-cjs.cjs` in both packed lanes: `require('drizzle-cubrid/legacy')`, then a live `$returningId()`, a BIGINT beyond 2^53 and a rollback | pass |
| ESM and CJS on Node 18 | native and legacy | Node 18 packed consumer: `scripts/packed-exports-smoke.cjs`, imports only, no server | pass (imports only) |

### Gaps

Every cell below has no live test:

- Generated IDs under concurrent inserts, on both entries. cubrid-client's own
  live test of the #297 case ("generated insert ids > a pool reports every key
  of concurrent INSERTs into tables another session recreated (#297)", in
  `tests/integration.test.ts` here, on all four CUBRID versions) covers the
  driver, not drizzle-cubrid. A one-off probe on 2026-12-07 (not a test, not in
  CI) ran 200 concurrent one-row `$returningId()` inserts per entry through a
  pool of 4, into two tables recreated by another session in each of 5 rounds,
  on CUBRID 11.4.7.1995 with Node 24.14.0. It used drizzle-cubrid `441e32b` with
  drizzle-orm 0.45.4, once with cubrid-client 1.6.0 and once with 1.7.0. Every
  returned id matched its stored row.
- Binary values on the legacy entry, which refuses them by design.
- CUBRID 10.2 and 11.0: drizzle-cubrid runs no live lane on them. CUBRID 11.2:
  no lane at `441e32b`; since
  [drizzle-cubrid#311](https://github.com/cubrid-lab/drizzle-cubrid/pull/311)
  (later than this snapshot), the packed live suite (floor and locked peers) and
  fault injection run on 11.2.9.0866 (the digest above), and the source-tree
  live suite stays on 11.4.
- Node 18 and 20 against a live server. Node 18 is checked for imports only;
  the Node 20 lane runs unit tests only.
- cubrid-client versions other than 1.4.0 (floor) and 1.6.0 (locked), 1.7.0
  included; drizzle-orm versions other than 0.44.1 and 0.45.4 against a live
  server.
- npm releases before 0.3.3. The rows above are for `441e32b`.

No data-correctness defect was found while mapping these scenarios, so none was
filed.

## Not covered here

On 2026-12-07 the maintainer decided that the `*Prepared` methods stay, the driver
SPI does not move and no 2.0 is planned now
([ADR 0011](adr/0011-v2-binding-option-and-driver-subpath.md#maintainer-decision-2026-12-07)).
The v2 checks once listed here (compiling these fixtures against the 2.0 mock in
`tests/v2-api-mock/`, runtime verification of the proposed SPI, ESM/CJS smoke for
`cubrid-client/driver`, and a matrix of proposed behavior for #300 item 5) no
longer have a planned interface to test.
