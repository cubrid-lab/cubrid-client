# Tested and declared compatibility

This matrix separates **declared support**, **automated offline tests**, and
**manually reported live checks**. Only results backed by a CI job with a real
broker qualify as live CI coverage.

## Node.js

| Node version | Package declaration | PR CI typecheck / unit / build | Published-package consumer smoke |
| --- | --- | --- | --- |
| 18 | `engines.node >=18` | Included | Not established |
| 20 | Included by >=18 | Included | Not established |
| 22 | Included by >=18 | Included, plus declaration API check and packed declaration check | Not established |
| 24 | Included by >=18 | Included | Not established |
| 26 | Included by >=18 | Included | Not established |
| Other newer versions | Included by >=18 | Not claimed as matrix coverage | Not established |

Node.js 18 and 20 have reached end-of-life upstream but remain in the
declared 1.x contract; see the
[Node.js support schedule](API_STABILITY.md#nodejs-support-schedule). The
`@types/node` development dependency stays on `^18.19.0` to match the lowest
declared version. CI, the release preflight (`publish.yml`) and the
packed-package CJS/ESM consumer smoke (`release-validation.yml`) all run on
Node 18, 20, 22, 24 and 26 ([#96](https://github.com/cubrid-lab/cubrid-client/issues/96)).

The `tsup` build-tool Node.js requirement is **not** the runtime floor for
users importing the emitted npm package. A change to `engines` in 1.x is
governed by [API_STABILITY.md](API_STABILITY.md).

## CUBRID server / broker

The dedicated [Live CUBRID integration workflow](../.github/workflows/live-cubrid.yml)
now provisions disposable databases. On **2026-11-06**, the
[main branch full-matrix run](https://github.com/cubrid-lab/cubrid-client/actions/runs/42216017228)
used Node.js 22 and finished **23 passed, 0 failed, 0 skipped** on each
of the four image tags. It exercises the integration suite's actual assertions,
not all possible SQL types, broker options or fault-injection scenarios.

| CUBRID image tag | Actual live CI | Scope of evidence |
| --- | --- | --- |
| 10.2 | 23/23 passed, 0 skipped | Integration suite as of 2026-11-06, with a real broker |
| 11.0 | 23/23 passed, 0 skipped | Integration suite as of 2026-11-06, with a real broker |
| 11.2 | 23/23 passed, 0 skipped | Integration suite as of 2026-11-06, with a real broker |
| 11.4 | 23/23 passed, 0 skipped | Integration suite as of 2026-11-06, with a real broker |
| Other versions | Not tested in this workflow | No coverage claim |

Every pull request that is not documentation only runs the 11.4 integration
suite once, on Node 22, in the `Live CUBRID` job of the `CI` workflow, and
the `CI gate` check fails unless it passed
([#264](https://github.com/cubrid-lab/cubrid-client/issues/264)). A push to
main runs the four-version matrix, and so does the release gate
(`release-validation.yml`), which must pass before every release. A manual
dispatch of the live workflow can run all four versions at any time. The live
job uses `CUBRID_LIVE_REQUIRED=1` so an unreachable server fails rather than
quietly self-skipping, rejects any skipped test, and records the server
version, image digest and executed test count in its job summary. The
offline Node.js matrix still loads the integration file without a server and
is **not** evidence of live CUBRID coverage.

**Scope of the 10.2–11.4 claim.** The README and this page claim 10.2, 11.0,
11.2 and 11.4. An 11.4 pass on a pull request says nothing about the older
three. They are verified on every push to `main` and, before each release, by
the full matrix in the release gate ([release criteria](RELEASE_CRITERIA.md),
criterion 1). A release whose gate did not pass on all four is not published,
so the published claim stays backed by a full-matrix run on the released
commit.

These results are a substantial improvement over the earlier targeted manual
checks, but the suite is not an exhaustive type round-trip or
fault-injection test. A separately required
real SSL=ON CUBRID 11.4 workflow
([run of 2026-11-06](https://github.com/cubrid-lab/cubrid-client/actions/runs/42217503095))
verified **3/3 tests with 0 skips** on that date: a trusted CA/hostname-verified SQL
query, rejection of the untrusted self-signed certificate, and rejection
of a wrong hostname even with the correct CA. It does **not** establish TLS
compatibility on every database version, or independent JSON
coverage. Do not equate these 23 tests
with production-ready certification. See [#95](https://github.com/cubrid-lab/cubrid-client/issues/95)
and the [release gate](https://github.com/cubrid-lab/cubrid-client/issues/120).

The integration suite now also asserts decoded SET, MULTISET and SEQUENCE values:
29/29 passed with 0 skipped against local `cubrid/cubrid` 10.2, 11.0, 11.2 and
11.4 containers when that decoder was added
([#82](https://github.com/cubrid-lab/cubrid-client/issues/82)). The table above
is a **historical record of the 2026-11-06 run** (23 tests per version), not the
current case count: integration cases were added afterwards.

On **2026-12-07**, the `main` push CI of `6c2fa9c`
([run 47808810916](https://github.com/cubrid-lab/cubrid-client/actions/runs/47808810916))
passed **328/328 tests of `tests/integration.test.ts`, with 0 skipped**, on each of
CUBRID 10.2, 11.0, 11.2 and 11.4, on Node 22. The exact server versions, image
digests and jobs are in the
[consumer inventory](CONSUMER_INVENTORY.md#runtime-behavior-the-fixtures-cannot-check).
The count covers that file at that commit only, not TLS or the JDBC comparison.
A later manual dispatch on the branch commit `09c4a21`
([run 47819957836](https://github.com/cubrid-lab/cubrid-client/actions/runs/47819957836),
2026-12-07) is recorded there with 329/329 on the same four versions.

BLOB and CLOB reads are asserted the same way, against local `cubrid/cubrid` 10.2,
11.0, 11.2 and 11.4 containers: content, empty and NULL values, content spanning
several LOB_READ replies, a multibyte CLOB, the size limit and transaction
behavior ([#93](https://github.com/cubrid-lab/cubrid-client/issues/93)).

Prepared binding is asserted against local `cubrid/cubrid` 10.2, 11.0, 11.2 and
11.4 containers with statement pooling on, and on 11.4 again with
`STATEMENT_POOLING=OFF`: every supported column type against the literal path,
SQL NULL, text, number and bigint limits, multi-statement strings, FETCH,
autocommit and transactions, and the release of each handle on every way a
statement ends, together with a lost socket, a malformed reply, a deadlock and a
read timeout ([#85](https://github.com/cubrid-lab/cubrid-client/issues/85)).

Batch execution (`executeMany()`, EXECUTE_ARRAY) is asserted against local
`cubrid/cubrid` 10.2 and 11.4 containers: 1000 inserted rows, a unique violation
that rolls back the whole autocommit batch, a failure inside a transaction scope
that leaves the transaction open, mixed types and NULL, a batch split into several
requests, per-set update counts, the refused statements, `lastInsertId` after a
batch and an abort during a lock wait
([#86](https://github.com/cubrid-lab/cubrid-client/issues/86)). Both servers sent
the same EXECUTE_ARRAY frames apart from error message text.

The same ten scenarios ran on CUBRID 11.0 and 11.2 in the
[full-matrix run of 2026-12-11](https://github.com/cubrid-lab/cubrid-client/actions/runs/48695322190)
at `0dec06f` (1.7.2), with
`node --import tsx --test tests/integration.test.ts`: 329/329 tests passed with
0 skipped on CUBRID 11.0.17.0452
(`cubrid/cubrid@sha256:e06817e14199e9f9f7dd014d5f2d88649a9d886910137dbcde13c18195e6a8e9`)
and on CUBRID 11.2.9.0866
(`cubrid/cubrid@sha256:bbf8622a60496060cfb96095f01df27e9b2236de6d254998ecbcf05fdbe8345d`).
All ten `Integration: executeMany (#86)` cases passed on both: the 1000 rows were
visible from a second connection; the failed autocommit batch left only the row
that existed before it and the same session then inserted again; and after the
abort during a lock wait, nothing from the batch was committed and a follow-up
`executeMany()` inserted the next row. The test does not check whether that
follow-up ran on the same session or on a new one.

Generated insert ids (`lastInsertId`, GET_LAST_INSERT_ID and, with
`{ generatedKeys: true }`, GET_GENERATED_KEYS) are asserted against local
`cubrid/cubrid` 10.2, 11.0, 11.2 and 11.4 containers: tables that both generate
1, a table without AUTO_INCREMENT, a supplied key, multi-row INSERT,
INSERT ... SELECT, a failed INSERT, ROLLBACK, a new session, CREATE TABLE ... AS
SELECT, the number/bigint boundary, an INSERT trigger and, on 11.4 only (PL/CSQL),
a stored function and a trigger that calls a procedure
([#247](https://github.com/cubrid-lab/cubrid-client/issues/247)). The four servers
sent the same GET_GENERATED_KEYS frames apart from the row OIDs, which only 10.2
fills in. From 11.0 the server refuses `generatedKeys` for an INSERT into a table
with an INSERT trigger; 10.2 runs it. From 11.0 the GET_GENERATED_KEYS reply can list the inserted
row without its key, seen mostly for the first INSERTs into a table created after another session
dropped one, and more often through a pool (the cause, a CAS holding a dropped table's class for a
reused OID, was observed on 11.4.7, not confirmed); for a plain INSERT into a table (not a view)
with one AUTO_INCREMENT column the client then reports the session's value for the statement, and
the key is otherwise absent, never wrong ([#297](https://github.com/cubrid-lab/cubrid-client/issues/297);
asserted on 11.4.7 by 300 concurrent INSERTs through a pool of 4 into recreated tables, a run that
reports itself inconclusive when the server sends no such reply).

BLOB and CLOB writes (`blob()` and `clob()` on the prepared methods, LOB_NEW and
LOB_WRITE) are asserted against local `cubrid/cubrid` 10.2, 11.0, 11.2 and 11.4
containers, 9/9 cases on each: an 8 MiB BLOB from a `Buffer` and from a `Readable`
read back byte for byte, a CLOB with 3- and 4-byte characters across the 128 KiB
boundary, an empty BLOB against NULL, an autocommit failure after a LOB_WRITE with
the session reused, `scope.rollback()`, an abort while waiting on the source and
one with a LOB_WRITE in flight, a commit after a failed upload in a transaction,
and the refusal on the literal path
([#103](https://github.com/cubrid-lab/cubrid-client/issues/103)). The LOB_NEW and
LOB_WRITE frames were captured from 10.2 and 11.4 and differ only in the locator
text.

`zoned()` parameters ([#281](https://github.com/cubrid-lab/cubrid-client/issues/281))
are asserted against local `cubrid/cubrid` 10.2 and 11.4 containers, on the
literal path, the prepared path and `executeMany()`, in `Asia/Seoul` and
`America/Los_Angeles` sessions: the instant is kept in TIMESTAMPTZ, TIMESTAMPLTZ,
DATETIMETZ and DATETIMELTZ, DATE, TIME and DATETIME get the UTC fields, TIMESTAMP
gets the instant in the session zone, and a TIMESTAMPTZ past 2038 is refused. Both
versions answered the same. On 2026-12-11 the same six tests passed unchanged on
CUBRID 11.0.17.0452 and 11.2.9.0866, with Node 22 and the driver at `main` `0dec06f`
([run 48695322190](https://github.com/cubrid-lab/cubrid-client/actions/runs/48695322190),
`workflow_dispatch`, 329/329 integration tests with 0 skipped on each). In the same
run two more groups of tests passed on both versions. The tests of a plain `Date`
written to zone-aware columns
([#273](https://github.com/cubrid-lab/cubrid-client/issues/273)) write in
`Asia/Seoul` and `America/Los_Angeles` sessions, and also write a control row in a
`+00:00` session. The DATE, TIME, TIMESTAMP and DATETIME tests
([#250](https://github.com/cubrid-lab/cubrid-client/issues/250)) write their rows once,
under the process time zone of the test run, and read them back with the process
`TZ` set to `UTC`, `Asia/Seoul` and `America/Los_Angeles` in turn. Their DST-overlap
check casts two TIMESTAMPTZ literals to TIMESTAMP in an `America/Los_Angeles`
session; it stores no value. These tests compare with values computed from their
fixtures.

The expectations of one more group of tests come from CUBRID itself
([#385](https://github.com/cubrid-lab/cubrid-client/issues/385)). `zoned()` values are
written on the literal path, the prepared path and `executeMany()` in `UTC` and
`America/Los_Angeles` sessions, for a summer instant and for the two instants that
are both 01:30 when daylight saving time ends in Los Angeles. The server compares
each stored column with a literal of the same instant, and splits the zone-aware
columns into fields that must match what the driver read. On 2026-12-28 both tests
passed on CUBRID 10.2.19.9052, 11.0.17.0452, 11.2.9.0866 and 11.4.7.1995, with Node
22.24.0.

Identifier quoting by `escapeIdentifier()` and `buildWhere()` is asserted against
local `cubrid/cubrid` 10.2 and 11.4 containers in both `no_backslash_escapes`
modes ([#259](https://github.com/cubrid-lab/cubrid-client/issues/259)). Names with a
backtick, a double quote, a space or a backslash stay in brackets on both.
Names with `]` are backtick-quoted. 10.2 and 11.0 resolve them, and 11.2 and
11.4 refuse any identifier with `[` or `]` (code `-493`), as measured by the live
matrix.

The connection pool (`createPool()`) is asserted against local `cubrid/cubrid`
10.2 and 11.4 containers: concurrency bounded by `max`, a clean session reused, a
session lost inside a transaction never reused (its session variable undefined and
its uncommitted row gone on the next lease), a scope discarded by `close()`, a
stream holding its session while a query in the loop uses another, and `close()`
waiting for a running statement, and a `blob()` written through the pool's
`executePrepared()` (11.4)
([#92](https://github.com/cubrid-lab/cubrid-client/issues/92)). 11.0 and 11.2 were
not run.

The `isolationLevel` and `lockTimeout` options are asserted the same way against
local `cubrid/cubrid` 10.2, 11.0, 11.2 and 11.4 containers: the level read back from
the server, what each level shows of a concurrent commit, the `-1158` conflict, write
skew under `serializable`, lock waits in milliseconds, and the settings on a session
that replaced a cut one ([#91](https://github.com/cubrid-lab/cubrid-client/issues/91)).
Restoring after a broker restart, a killed CAS, a database server restart and a CAS
taken by another client was measured by hand on the same versions; those events
cannot be caused from the shared CI broker.

## Status of the evidence work

Status on 2026-12-07. Open work is tracked in the [roadmap](../ROADMAP.md#current-open-1x-work);
this page records only what is verified and what is not.

**Completed, and now required again for every release.** These issues are
closed. Each release must pass the matching [release criterion](RELEASE_CRITERIA.md)
on the released commit; none of them is an outstanding release blocker.

- [#95](https://github.com/cubrid-lab/cubrid-client/issues/95): the fail-closed
  live CUBRID 10.2, 11.0, 11.2 and 11.4 lanes and the SSL=ON broker lane
  (criteria 1 and 7). The 23 integration tests per server and 3 TLS tests above
  are the 2026-11-06 counts, not the current suite.
- [#117](https://github.com/cubrid-lab/cubrid-client/issues/117): independent
  CAS byte, type ID and statement fixtures and malformed packet cases
  ([PROTOCOL_ORACLES.md](PROTOCOL_ORACLES.md), criterion 2).
- [#118](https://github.com/cubrid-lab/cubrid-client/issues/118): comparison of
  values, row counts, error codes and transaction side effects with the
  official CUBRID JDBC driver on the same server
  ([JDBC comparison](LEGACY_PARITY.md#official-jdbc-comparison), criterion 4).
  Its recorded run (2026-11-12, cubrid-client 1.3.0, JDBC 11.3.2.0053) had 34
  cases, 32 executed and 2 unverified, on 10.2, 11.0, 11.2 and 11.4. The 35-case
  re-run for [#238](https://github.com/cubrid-lab/cubrid-client/issues/238)
  (33 executed, no unexpected difference) was a manual run, recorded on
  2026-11-12 in [#266](https://github.com/cubrid-lab/cubrid-client/pull/266):
  the #266 source (package version 1.3.0, released in 1.4.0), the same JDBC
  11.3.2.0053 driver and JDK, on 10.2.18.9024 and 11.4.6.1963 only. No CI run
  is linked for either recorded run. The JDBC parity job on the #266 head ran
  the same 35 cases on 11.4.7.1994 only, 33 executed and none unexpected
  ([CI run](https://github.com/cubrid-lab/cubrid-client/actions/runs/43147067123/job/130947247878)).
  The corpus is bounded, not full parity. The earlier comparison with the original
  `node-cubrid` adapter ([#151](https://github.com/cubrid-lab/cubrid-client/pull/151))
  is kept in [LEGACY_PARITY.md](LEGACY_PARITY.md) as historical evidence.
- [#120](https://github.com/cubrid-lab/cubrid-client/issues/120): the release
  gate that requires the package, API, type and live database checks, not just
  a green offline job ([RELEASE_CRITERIA.md](RELEASE_CRITERIA.md)).

**Not verified.** Behavior the sections above name as run on only some
servers, measured by hand, or not run is untested on the others. drizzle-cubrid
scenarios without a live test are listed in the
[consumer inventory gaps](CONSUMER_INVENTORY.md#gaps).

**Recorded counts.** On 2026-12-07 the `main` push CI of `6c2fa9c`, on Node 22,
passed 328/328 integration tests with 0 skipped on each of CUBRID 10.2, 11.0,
11.2 and 11.4
([run 47808810916](https://github.com/cubrid-lab/cubrid-client/actions/runs/47808810916)).
The 23 tests per server of 2026-11-06 are historical. The 3 TLS tests are also a
2026-11-06 result; this run does not update them. Describe the live matrix as **verified for the named
integration tests of the linked runs only**, not broadly production-ready.
