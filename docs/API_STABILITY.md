# API stability and versioning

This policy applies to the **TypeScript/Node.js** package `cubrid-client`.
It is not a Python DB-API compatibility policy.

## Public contract

The public API consists of the package entry point defined by
`package.json` `exports`, exported JavaScript functions/classes/errors,
their documented runtime behavior, and the declarations distributed under
`dist/index.d.ts` / `dist/index.d.cts`. This includes:

- ESM `import` and CommonJS `require` behavior and the root package path.
- Public method names, arguments, return values, Promise rejection behavior,
  connection and transaction ownership, and observable error classes.
- The `name` values `UnsupportedValueError` and `MalformedReplyError` in the
  `cause` chain of a `QueryError`. Those classes are not exported, so their
  `name` is the contract for telling the two failures apart.
- Public TypeScript interfaces, generics and overloads used by consumers.
  `query<T>()` describes a result type at compile time; **it does not validate
  returned database values at runtime**.

The implementation's private class members, internal protocol types and
unexported helpers are not supported consumer entry points. A generated
declaration diff may include them; review compatibility based on the
consumer-visible change, not a textual diff alone.

## Semantic versioning for existing 1.x

The package follows SemVer with the following commitments.

| Change | Release level | Example |
| --- | --- | --- |
| Compatible behavior/correctness/security repair | PATCH | Throw a clear error when CAS FETCH fails rather than silently returning incomplete rows. |
| Backward-compatible public feature | MINOR | Add an optional `readTimeout` with an unchanged default behavior. |
| Incompatible public runtime or type contract | MAJOR | Remove/rename an exported function; narrow `query<T>()` parameters; change transaction behavior incompatibly. |
| Internal refactor without a public contract change | PATCH or no release | Replace an internal wire parser while preserving observable behavior. |

Do **not** introduce intentionally breaking project-specific extensions in a
1.x minor release. npm consumers can install 1.x minors with `^1.0.0`.
If a future MAJOR is needed, publish deprecation guidance, the replacement
API and a migration example in advance. There is no arbitrary 28-day
notice period; the notice/release plan is reviewed based on user impact.

Correcting behavior that previously produced invalid data can change the
observable outcome (for example, an error instead of a fabricated SQL
`null`). Document the bug, tests, and migration impact, and classify
the SemVer impact explicitly instead of assuming every fix is harmless.

### Transaction callback guards

The `tx` passed to a `transaction()` callback now allows exactly one terminal
outcome ([#109](https://github.com/cubrid-lab/cubrid-client/issues/109)). No API
was removed: `TransactionClient` is unchanged, `tx.commit()` and `tx.rollback()`
still work, and `CubridTransaction` keeps its constructor. `TransactionError`
gains the optional `rollbackError` and `closeError` properties. This is a
correctness repair, because the affected calls could silently break atomicity:

| Inside a callback | Before | Now | Migration |
| --- | --- | --- | --- |
| `tx.query()`, `tx.queryResult()` or `tx.execute()` after `tx.commit()` or `tx.rollback()` | Ran in **autocommit** and persisted on its own | Rejects with `TransactionError` | Run it before completing, or on `db.query()` |
| Second `tx.commit()` or `tx.rollback()` | Sent another END_TRAN to the server | Rejects with `TransactionError` | Complete once; remove the duplicate call |
| `tx.rollback()`, then resolve | Client sent a commit afterwards | No commit; resolves with the value | None |
| Swallowed `tx.commit()` failure, then resolve | Client committed again | Rolls back once and rejects | Handle the failure or let it propagate |
| Swallowed `tx.rollback()` failure, then resolve | Client **committed** | Rejects without a commit | Handle the failure or let it propagate |
| `tx` used after `transaction()` settled | The built-in adapter opened a new session and ran the statement in **autocommit** | Rejects with `TransactionError` | Await all work inside the callback |
| A query not awaited by the callback fails while the commit waits for it | Client committed the rest, with an unhandled rejection | Rolls back and rejects `transaction()` (since #244, when nothing observed the query, whenever it failed) | Await every statement; catch the error if the transaction may continue |
| Close fails after another failure | Close error replaced the original | `cause` is the original, `closeError` is set | Read `cause` |
| `beginTransaction()` fails | Rollback attempted anyway | No rollback is sent | None |
| `db.transaction()` after `db.close()` | Opened a new connection and ran the callback | Rejects with `TransactionError` and opens no connection | Start the transaction before closing, or create a new client |

Code that completes a transaction once and then returns or throws keeps working.
A failure the callback awaited and handled still commits. How a failure the
callback never observed is detected changed in #244; see
[unobserved statement failures](#unobserved-statement-failures).
A `CubridTransaction` you construct yourself keeps forwarding every call: only
the instance `transaction()` creates is guarded. Removing `commit()` and
`rollback()` from the callback's `tx`, if ever wanted, would be a MAJOR change
under the policy above.

### Unobserved statement failures

In 1.3.0 a failed statement the callback did not await stopped the commit only
if it failed within two microtask turns of the callback returning, an inference
from timing ([#244](https://github.com/cubrid-lab/cubrid-client/issues/244)).
The same code could commit or roll back depending on when the server replied.
Now the rule is whether code **observed** the statement's promise, by attaching
a rejection handler to it (`await`, `.catch()`, `Promise.allSettled()` and so
on), not when it failed
([ADR 0009](adr/0009-unobserved-statement-failures-roll-back.md)). No API was
added or removed and no type changed. Code that awaits its statements, caught
or not, behaves exactly as before. What changes is code that did not await a
statement, whose outcome used to depend on timing: it now has one outcome,
which is a **rollback** where nothing observed the failure and a **commit**
where a handler did, including handlers that do not really handle the error
(rows below). Proposed as a correctness repair in a MINOR, like #109; because
some of these cases move from rollback to commit, it needs explicit maintainer
acceptance.

| Inside `transaction()` | 1.3.0 | Now |
| --- | --- | --- |
| A failure awaited and caught (`try`/`catch`, `.catch()` awaited), then more work | Committed | Committed (unchanged) |
| `await Promise.allSettled([...])` or a caught `Promise.all([...])` with a failure | Committed | Committed (unchanged) |
| `void tx.query(sql)` that fails while the commit waits for it | Rolled back | Rolled back (unchanged) |
| `void tx.query(sql)` that fails before the callback's last step | Committed, with an unhandled rejection | **Rolled back**, no unhandled rejection |
| `tx.query(sql).catch(handler)`, not awaited, fails before the callback returns | Committed | Committed (unchanged) |
| The same, failing after the callback returned | Rolled back | **Committed**: the handler observed it |
| Not awaited and observed without being handled: `.finally()`, `void Promise.all([...])`, `void Promise.resolve(p)`, `.then(f, (e) => { throw e })`, or a fire-and-forget `(async () => { await tx.query(sql) })()`, failing after the callback returned | Rolled back | **Committed**, and Node.js reports the derived promise's rejection |
| The same, failing before the callback's last step | Committed, with an unhandled rejection | Committed, with an unhandled rejection (unchanged) |
| An unobserved failure, then the callback throws | Rolled back; an unhandled rejection unless it failed late | Rolled back, no unhandled rejection |
| A statement issued after an explicit `tx.commit()` | Refused; the commit stands | Refused; the commit stands (unchanged) |
| A statement issued after the callback returned, while the client commits for it | Refused; the rest committed without it | Refused. Best effort: when a handler of a statement the commit was waiting for issued it directly, the commit is refused too (rollback); deeper in a chain, the rest is committed without it, as before |

The migration is to await every statement or attach a handler where a failure
is acceptable. Code that awaited and caught its failures needs no change.
`beginTransactionScope()` follows the same rule; it is not in 1.3.0.

### Isolation level and lock timeout

`isolationLevel` and `lockTimeout` on `ClientOptions`, the optional second argument
of `transaction()`, and the optional `ConnectionLike.setTransactionOptions()` are
additive, so this is a MINOR change. Without the options nothing new is sent and the
server's defaults apply as before. `TransactionClient`, `ExecutableTransactionClient`
and `ResultTransactionClient` are unchanged, and a 1.x connection factory keeps
working as long as no setting is requested. Requesting one from a connection without
`setTransactionOptions()` fails rather than running without it. The accepted levels
and the meaning of `lockTimeout` are public behavior; see
[Isolation Level and Lock Timeout](CONNECTION.md#isolation-level-and-lock-timeout).

### Streaming additions

`stream()`, its `StreamOptions` and `Streamable` types, and the `fetchSize` client
option are a backward-compatible MINOR feature
([#87](https://github.com/cubrid-lab/cubrid-client/issues/87)). `query()` and
`queryResult()` keep their signatures, return arrays and send the same fetch size by
default. `ConnectionLike.stream` is optional, so existing connection factories still
compile, and `TransactionClient` is unchanged. `CubridErrorKind` gains
`"stream-busy"`, which only `stream()` can cause; a `switch` over that type that
checks for exhaustiveness at compile time needs a case for it.

The `stream-busy` limit is part of the contract. A statement waits as long as the
consumer keeps reading, and a consumer that stops cannot make a statement wait for
ever: `consumerTimeout` can be raised but not disabled.

### Streams in transactions and typed-bind streams

`stream()` on the `tx` of `transaction()`, on a `TransactionScope` and on
`CubridTransaction`, and `StreamOptions.binding`
([#307](https://github.com/cubrid-lab/cubrid-client/issues/307)), are a
backward-compatible MINOR feature. The new exported interface
`StreamTransactionClient` is added to the callback type of `transaction()` and to
`TransactionScope`; callbacks written against the older types are still accepted.
`binding` defaults to `"literal"`, so a stream without it sends the same requests
as before. It follows [ADR 0011](adr/0011-v2-binding-option-and-driver-subpath.md):
the option, not a `streamPrepared()` method, and `ConnectionLike` does not change.
The client removes `binding` before calling a connection, and a custom connection
cannot run a `"prepared"` stream: its first read fails rather than falling back to
literals.

The transaction rules are part of the contract: statements of the transaction wait
behind an open stream and are refused with `stream-busy` after `consumerTimeout`;
`commit()` while a stream is open is refused and the transaction rolled back, and a
`transaction()` callback that returns with a stream still open is that commit;
`rollback()` closes the stream first.

### Date and time zone default

`timezone` defaults to `"local"` for every 1.x release: DATE, TIME, TIMESTAMP and
DATETIME are read in the Node.js process zone, while `Date` parameters are written
as UTC fields. Changing the default to `"utc"` changes the instant every such value
decodes to on a host that is not on UTC, without a type change, so it is a MAJOR
change. It is proposed for 2.0 in
[ADR 0010](adr/0010-utc-temporal-default-in-2-0.md), with `"local"` kept as an
explicit setting; set `timezone` explicitly now to be unaffected.

### Zoned parameters

`zoned()` and its `ZonedParam` type are a backward-compatible MINOR feature
([#281](https://github.com/cubrid-lab/cubrid-client/issues/281)). A plain `Date`
parameter keeps its DATETIME encoding on every path. `QueryParam` gains
`ZonedParam`, so `PreparedQueryParam` does too; code that passes parameters
compiles as before, but a `switch` or type guard over `QueryParam` that checks for
exhaustiveness at compile time needs a case for it, and a custom `ConnectionLike`
may now receive one.

### Unknown outcomes

`outcomeUnknown` on `CubridErrorDetails`, and so on `ConnectionError`, `QueryError`,
`TransactionError` and their subclasses, is an additive MINOR change
([#254](https://github.com/cubrid-lab/cubrid-client/issues/254)). It is optional:
errors the driver raises carry `true` or `false`, and an error it did not classify,
such as one from a custom connection, has none. No class, `kind`, message or `cause`
changes, and an abort still rejects with the caller's `signal.reason` unchanged. A
required property, wrapped abort reasons or a richer outcome than a boolean are left
to a 2.0 decision. The mapping from each failure to its value is public behavior;
see [Unknown outcomes](API_REFERENCE.md#unknown-outcomes).

### Binding methods and the driver interface

The `*Prepared` methods, the capability interfaces such as `PreparedQueryable`,
and the driver interface (`ConnectionLike` and the types around it) exported from
the root are unchanged for every 1.x release. A plan to replace the method
variants with one `binding: "literal" | "prepared"` option in 2.0 and to move the
driver interface to a `cubrid-client/driver` entry point was not adopted: on
2026-12-07 the maintainer decided that the `*Prepared` methods are not removed,
the driver interface does not move, and no 2.0 is planned now. A future major is
limited to real default changes, each with its own ADR. See
[ADR 0011](adr/0011-v2-binding-option-and-driver-subpath.md#maintainer-decision-2026-12-07).

### Array rows

`rowMode: "array"` ([#255](https://github.com/cubrid-lab/cubrid-client/issues/255))
is a backward-compatible MINOR feature. It adds the exported types `ArrayRowOptions`,
`ArrayStreamOptions`, `ArrayQueryResult` and `ArrayRowQueryable`, and an overload
in front of the existing signature of `query`, `queryResult`, `queryPrepared` and
`queryResultPrepared` on `CubridClient`, `CubridPool`, `CubridTransaction`,
`NativeCubridAdapter`, `PoolConnection` and `TransactionScope`, and of `stream` on
`CubridClient`, `CubridPool`, `NativeCubridAdapter` and `PoolConnection`, where a
third `stream` overload repeats `Streamable.stream` so unions with it stay
callable. The `tx` of `transaction()` gains `ArrayRowQueryable`. The existing signatures are
unchanged, so calls resolve as before, including through a union with an interface
such as `CubridClient | TransactionClient`. `QueryOptions`, `StreamOptions`,
`Queryable`, `ResultQueryable`, `PreparedQueryable`, `Streamable`,
`TransactionClient` and `ConnectionLike` are unchanged, so classes and test doubles
implementing them keep compiling.

Object rows remain the default and are unchanged: for repeated names the last
column's value, at the first column's position. What changes at runtime:

| Case | Before | Now |
| --- | --- | --- |
| No `rowMode` | Object rows | Object rows (unchanged) |
| `rowMode: "array"` on a statement returning rows | Ignored: object rows | Array rows in select-list order |
| `rowMode: "object"` | Ignored | Object rows; accepted at runtime, not by the types |
| Any other `rowMode` value, on any statement method | Ignored | `TypeError` before anything is sent |
| `rowMode: "array"` with a custom `connectionFactory` connection that returns objects | Object rows | The statement rejects (`QueryError`, or `TransactionError` in a transaction) unless it returned no rows |

Migration: nothing to do for existing code. To keep every value of repeated column
names, alias them (every 1.x release) or pass `{ rowMode: "array" }` and read the
names from `queryResult().columns`. A custom connection supports array mode by
returning arrays when its options carry `rowMode: "array"`. In a 2.0 redesign
([#249](https://github.com/cubrid-lab/cubrid-client/issues/249)) the row shape
would stay an option of the statement next to the binding mode, rather than become
more method names; whether arrays become the default is not decided.

Type-level limits: a `{ rowMode: "array" }` value must be a literal, typed
`ArrayRowOptions` or written `as const`; in an untyped variable `rowMode` widens to
`string`, which alone does not compile but beside another option selects the object
signature, so the rows are typed as objects; `rowMode: "object"` written
out does not compile; a value typed `{ rowMode?: "object" | "array" }` selects the
object signature, so its rows are typed as objects; and through a union with a
user-implementable interface only object mode is offered.

### Timezone property (#292)

`readonly timezone: "local" | "utc"`
([#292](https://github.com/cubrid-lab/cubrid-client/issues/292)) is an additive
MINOR change. It reports the `timezone` option in effect, `"local"` when unset (for
a transaction, scope or pool connection, the zone its connection decodes in), so
code built on the client can interpret the `Date` values it returns. It adds the
exported interface `TimezoneAware` and the property on `CubridClient`,
`CubridPool`, `CubridTransaction` and `NativeCubridAdapter`. `CubridTransaction`
gains an optional second constructor argument, the zone reported when its
connection has none; the one-argument form is unchanged. Nothing about how dates
are decoded changes.

- `TransactionClient`, `ConnectionLike` and the other capability interfaces are
  unchanged, so classes and test doubles implementing them keep compiling,
  including a connection whose own `timezone` is a string such as `"Asia/Seoul"`
  or a private member. The zone of a connection is read duck-typed and only a
  value of `"local"` or `"utc"` counts; any other value is ignored.
- `PoolConnection` and `TransactionScope` extend `TimezoneAware`. They describe
  values the library provides, and their documentation reserves the right to add
  members in a minor release; a hand-written mock typed as one of them now needs a
  `timezone`.
- The `tx` type of `CubridClient.transaction()` and `CubridPool.transaction()`
  gains `& TimezoneAware`. That only widens what the callback receives, so a
  callback written against `TransactionClient` or the earlier intersection is
  still accepted.

### Declarations without Node types (#309)

The published `dist/index.d.ts` and `dist/index.d.cts` no longer name `Buffer`,
`AbortSignal` or `node:stream`
([#309](https://github.com/cubrid-lab/cubrid-client/issues/309)), so a TypeScript
consumer with `lib: ["es2022"]`, no DOM lib, no `@types/node` and
`skipLibCheck: false` compiles them. **Decision:** option 1 of #309, minimal
structural types, rather than documenting `@types/node` as a required peer.
`@types/node` stays optional. The runtime is unchanged. This is a compatible
MINOR change:

| Public type | Before | Now, with `@types/node` | Now, without `@types/node` |
| --- | --- | --- | --- |
| `CubridBytes` (new export) | — | `Buffer` | `Uint8Array` |
| `CubridAbortSignal` (new export) | — | the global `AbortSignal` | the DOM `AbortSignal` with the DOM lib; otherwise a structural type: `aborted`, `reason`, `throwIfAborted()`, `addEventListener("abort")`, `removeEventListener("abort")` |
| `QueryParam`, `CollectionElement`, `ClientSSLOptions.ca` | `Buffer` | `CubridBytes`, which is exactly `Buffer` | `Uint8Array` |
| `BlobSource`, `ClobSource` | `Buffer`, `AsyncIterable` of chunks, or `Readable` | `CubridBytes` (`Buffer`), `Uint8Array`, `AsyncIterable` of chunks | the same with `Uint8Array` |
| `signal` of `QueryOptions`, `StreamOptions`, `PoolConnectionOptions` | `AbortSignal` | `CubridAbortSignal`, which is exactly `AbortSignal` | the structural type |

- Both new types are conditional on `typeof globalThis`: they resolve to the
  real global type when the program has it (a global typed `any` counts as
  absent). With `@types/node` they are exactly `Buffer` and `AbortSignal`: a
  `Buffer` in a collection is typed `Buffer`, and the `signal` a custom
  `ConnectionLike` receives is a full `AbortSignal`. The one value whose type
  narrows is `LobParam.source`, below.
- A real `AbortSignal`, `Buffer` and `Readable` are accepted everywhere they were.
  `Readable` is no longer named in `BlobSource` and `ClobSource`: it is accepted as
  an `AsyncIterable`, which it implements with chunks typed `any`. The one
  difference is for code that reads `LobParam.source` and narrows it without
  `instanceof Readable`, for example with `"pipe" in source`; narrow with
  `instanceof Readable` instead, which still works.
- Without `@types/node`, a `signal` of the structural shape type-checks, but at
  run time a `signal` option must still be a real `AbortSignal`, as before; any
  other object is refused with a `TypeError`.
- **Runtime widening: a plain `Uint8Array` is bytes.** So that the types and the
  runtime agree, a `Uint8Array` that is not a `Buffer` is now accepted wherever a
  `Buffer` is: a parameter of `query()`, `execute()`, `stream()`, the
  `*Prepared` methods and `executeMany()`; a `clob()` source (`blob()` and stream
  chunks already took one); and `ssl.ca`. It is wrapped as a `Buffer` over the
  same memory, without copying, and sends exactly the bytes an equal `Buffer`
  sends: `X'...'` on the literal path, VARBIT on the prepared path, and an
  empty one is refused on the prepared path like an empty `Buffer`. Before, such
  a value was refused. `Buffer` handling is unchanged, and other typed arrays
  and `DataView` are still refused. This is a backward-compatible MINOR
  widening. With `@types/node` the types still say `Buffer`, as before. The
  client always returns BLOB, BIT and collection bytes as `Buffer`; without
  Node's types they are typed `Uint8Array`, which `Buffer` extends.
- **SemVer decision: new compile errors for projects without `@types/node` that
  set `skipLibCheck: true`.** In those projects the unresolved `Buffer` and
  `AbortSignal` in the old declarations resolved to `any`. So `QueryParam` and
  every `signal` option were effectively `any`. Now they are real types, and such
  code can get new compile errors. For example `db.query(sql, rows as unknown[])`
  no longer compiles, and neither does `const s: string = options.signal.reason`.
  The maintainer decided, on
  [#325](https://github.com/cubrid-lab/cubrid-client/pull/325), to class this as a
  **1.x MINOR declaration-bug correction**, not a MAJOR narrowing. The reasons:
  - That configuration never type-checked the declarations.
  - The runtime accepts what the new types describe, except that a `signal`
    must still be a real `AbortSignal`.
  - Projects with `@types/node`, or with `skipLibCheck: false`, are unaffected.

  The release notes of the release that ships it (planned: 1.6.0) must carry
  it as an upgrade note. To fix such code, type the
  values (for example `rows as QueryParam[]`) or add `@types/node`.
- The declarations need `lib` `es2022` or later (`ErrorOptions`, for example).
- `npm run types:packed` (CI, Node 22) packs the build and compiles three
  consumers with `skipLibCheck: false`: no Node or DOM types, the DOM lib only, and
  `@types/node`, where it also checks that `CubridBytes` and `CubridAbortSignal`
  are exactly `Buffer` and `AbortSignal`. A change that names a Node or DOM type in
  the public declarations again fails it.

For the complete 1.x line, Node.js 18 and 20 are retained even though they are upstream EOL. [ADR 0006](adr/0006-node-18-support-through-1x.md) records the explicit Node 18 release commitment and independent Node 18 **packed-package** test requirement. A higher Node minimum is reserved for a possible, separately reviewed 2.0 MAJOR, not a 1.x development-tooling update.

## Node.js, TypeScript and distribution

- **Current runtime declaration:** `engines.node >=18` in
  `package.json`, with Node 18/20/22/24/26 CI. A successful CI build is not a
  substitute for a packaged ESM/CJS consumer smoke test.
- **Changing the Node.js runtime floor:** raising it above 18 excludes
  previously supported installations and therefore requires a **major
  release** under this 1.x contract, with prior notice and migration steps.
  Node.js reaching end-of-life is a reason to plan a change, not permission
  to change the existing npm contract silently.
- <a id="nodejs-support-schedule"></a>**Node.js support schedule:** Node.js 18 (end-of-life April 2025) and 20
  (end-of-life April 2026) are deprecated but remain supported for all 1.x
  releases; no 1.x release raises `engines.node`. The next 1.x release
  notes announce this deprecation. The removal of Node 18 and 20 support is a
  candidate for a future 2.0 major release, with its own notice and migration steps; no 2.0 date is
  set and the maintainers have not yet decided it.
  [ADR 0012](adr/0012-node-24-minimum-and-release-order-of-2-0.md) proposes
  Node 24 as the 2.0 minimum. CI tests every currently
  supported Node.js line (22, 24 and 26 LTS) and the retained Node 18 and 20
  lines. `@types/node` stays at the lowest supported major (18) so type
  declarations do not use newer Node APIs; do not merge an `@types/node`
  major bump until the Node 18 floor is raised. See the
  [Node.js release schedule](https://nodejs.org/en/about/previous-releases).
- **Build tool vs consumer support:** tsup, TypeScript and other
  devDependencies may need a newer Node version to *build*; this does not
  automatically raise the minimum runtime for the published JavaScript.
  Verify emitted packages on every advertised runtime independently.
- **TypeScript compatibility:** `typescript` in `devDependencies`
  identifies a development tool, not a tested minimum for consumers. Do not
  advertise an explicit compiler minimum until a consumer declaration test
  demonstrates it. The declarations must compile without `@types/node` or the
  DOM lib; `npm run types:packed` checks it (see
  [Declarations without Node types](#declarations-without-node-types-309)). Review declaration syntax/type changes for compatibility;
  announce any intentionally raised tested compiler floor.

## Release review

1. Inspect PR changes and the exact emitted `exports`, `.d.ts` and
   `.d.cts`. Run `npm run build && npm run api:check`. For intended public
   changes, commit a reviewed `api/index.d.ts` baseline update.
2. Classify both runtime and type-level differences as PATCH, MINOR, or
   MAJOR. A passing textual API check cannot decide that classification.
3. Verify ESM/CJS imports and the real CUBRID version/type scenarios the
   release claims. Database-dependent tests that self-skip **do not count**
   as live validation.
4. Review the Release Please-generated changelog and curated, emoji-free
   `docs/releases/vX.Y.Z.md` note. Document known limitations and the
   migration path for any change that may affect callers.
5. Publish only after the separate release gate is satisfied. See
   [the release process](RELEASE_PROCESS.md) and [release validation issue](https://github.com/cubrid-lab/cubrid-client/issues/120).

The ABI or code shape of the historical `node-cubrid` driver is not a
promise of source-level API equivalence with this package. Protocol
behavior parity is validated separately.
