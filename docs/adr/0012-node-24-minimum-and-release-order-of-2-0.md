# ADR 0012: Require Node.js 24 in 2.0 and release it before drizzle-cubrid 2.0

- **Status:** Accepted
- **Date:** 2026-12-28 (proposed)
- **Accepted:** 2026-12-29 by maintainer yeongseon, recorded in PR #410
- **Decision scope:** the `engines.node` minimum of `cubrid-client` 2.x, when the work on 2.0 starts, and its release order with drizzle-cubrid 2.0
- **Issue:** [#390](https://github.com/cubrid-lab/cubrid-client/issues/390)
- **Prerequisites:** [ADR 0001](0001-release-governance.md) (SemVer), [ADR 0006](0006-node-18-support-through-1x.md) (Node 18 stays through 1.x), [ADR 0010](0010-utc-temporal-default-in-2-0.md) (the other 2.0 change)

## Context

[ADR 0006](0006-node-18-support-through-1x.md) keeps `engines.node >=18` for
every 1.x release and leaves a higher minimum to a reviewed 2.0 decision.
[ADR 0011](0011-v2-binding-option-and-driver-subpath.md#maintainer-decision-2026-12-07)
recorded on 2026-12-07 that no 2.0 was planned, that a future major is limited
to real default changes, and that the Node.js minimum stays open. On 2026-12-18
the maintainer asked to plan a 2.0 together with drizzle-cubrid 2.0.

Node.js lines, from the
[release schedule](https://github.com/nodejs/Release/blob/main/schedule.json)
read on 2026-12-28:

| Line | State on 2026-12-28 | End of life |
| --- | --- | --- |
| 18 | end of life | 2025-04-30 |
| 20 | end of life | 2026-04-30 |
| 22 | maintenance LTS | 2027-04-30 |
| 24 | maintenance LTS since 2026-10-20 | 2028-04-30 |
| 26 | active LTS since 2026-10-28 | 2029-04-30 |

CI already runs the unit tests of 1.x on Node 18, 20, 22, 24 and 26.

drizzle-cubrid 2.0 exists mainly to support drizzle-orm 1.x
([drizzle-cubrid#342](https://github.com/cubrid-lab/drizzle-cubrid/issues/342)).
On 2026-12-28 drizzle-orm 1.0 is not stable: npm `latest` is 0.45.4 and the
newest 1.0 version is the candidate `1.0.0-rc.6` of 2026-11-20.

`AGENTS.md` says that a consumer may not be a release prerequisite of this
package. Points 3 and 4 of the decision below are an exception to that rule for
2.0, so accepting this record accepts the exception.

Nothing in `cubrid-client` needs drizzle-orm. The two majors are tied only
because drizzle-cubrid declares `cubrid-client <2.0.0` today and its 2.0 should
declare `cubrid-client ^2`.

## Decision

1. **`cubrid-client` 2.x requires Node.js 24 or later** (`engines.node >=24`).
   Every 1.x release keeps `>=18`; this record does not change ADR 0006.
2. **2.0 has two breaking changes:** the Node.js minimum of this record and the
   UTC default for DATE, TIME, TIMESTAMP and DATETIME of
   [ADR 0010](0010-utc-temporal-default-in-2-0.md), with `timezone: "local"` as
   the setting that keeps the 1.x reading. Any other breaking change needs its
   own accepted ADR before it joins 2.0.
3. **Work on 2.0 starts when drizzle-orm 1.0 is stable**, that is, when npm
   `latest` of `drizzle-orm` is a 1.x version. Until then `main` stays on 1.x.
4. **Release order:** `cubrid-client` 2.0.0 is published first. drizzle-cubrid
   2.0 follows, declares `cubrid-client ^2`, and is tested against the published
   version. One migration guide covers both.
5. **Notice in 1.x comes first.** The notes of a 1.x release announce the
   Node.js minimum and the UTC default before 2.0.0 is published. The
   [support schedule](../API_STABILITY.md#nodejs-support-schedule) and ADR 0010
   already ask for this, and no release note up to 1.7.3 has it.
6. **The minimum is checked again when the work starts.** If the start slips so
   far that Node 24 is close to its end of life (2028-04-30), a new ADR decides
   the minimum again.

Not decided here: how long 1.x gets fixes after 2.0.0.

## Alternatives considered

- **Minimum Node 22.** Node 22 reaches its end of life on 2027-04-30. A 2.0
  published in 2027 could carry it for a few months only, and dropping it later
  needs another major. It would spare users who are still on Node 22 when 2.0
  ships; they can stay on 1.x instead.
- **Minimum Node 26.** Rejected: Node 24 has upstream support for another 16
  months from the date of this record.
- **Keep Node 18 in 2.x.** Rejected: both 18 and 20 are past their end of life,
  and 2.0 is the only release that may drop them before a 3.0.
- **Release 2.0 now, without waiting for drizzle-orm.** Possible, because
  nothing in the client depends on it. Not chosen: drizzle-cubrid could not use
  the new major until its own 2.0, so both 1.x and 2.x of the client would need
  maintenance for an unknown time, with little gain for users who can already
  set `timezone: "utc"`.
- **Release drizzle-cubrid 2.0 first.** Rejected: it would have to support
  `cubrid-client` 1.x and add 2.x later, with both temporal defaults and two
  Node.js minimums to test.

## Consequences and trade-offs

- An application on Node 18, 20 or 22 stays on 1.x. `npm` only warns about
  `engines` unless `engine-strict` is set, so the release notes and the
  migration guide have to say it clearly.
- If 2.0 is published before 2027-04-30, it drops Node 22 while upstream still
  supports it.
- The date of 2.0 depends on another project. If drizzle-orm 1.0 is late, the
  UTC default is late too. 1.x users can set `timezone: "utc"` today.
- In 2.x the CI lanes for Node 18, 20 and 22 and the rule that keeps
  `@types/node` at 18 can go. The 1.x line keeps them as long as it is released.

## Verification / acceptance criteria

- [x] A maintainer accepts this ADR explicitly, recorded in this file. (2026-12-29, PR #410.)
- [x] ADR 0010 is accepted, or 2.0 is planned without its change. (Accepted 2026-12-29, PR #410.)
- [ ] A 1.x release note announces both changes, with the setting that keeps the
  1.x reading of date and time values.
- [ ] npm `latest` of `drizzle-orm` is a 1.x version when the work starts.
- [ ] The 2.0 candidate declares `engines.node >=24`, and its packed ESM and
  CommonJS files pass the consumer tests on Node 24 and on every newer LTS line.
- [ ] drizzle-cubrid 2.0 is tested against the published `cubrid-client` 2.0.0
  before its own release.

## References

- [Roadmap: 2.0 plan](../../ROADMAP.md#20-plan), [API stability](../API_STABILITY.md#nodejs-support-schedule)
- [drizzle-cubrid#342](https://github.com/cubrid-lab/drizzle-cubrid/issues/342) (scope and timing of drizzle-cubrid 2.0) and [drizzle-cubrid#341](https://github.com/cubrid-lab/drizzle-cubrid/issues/341) (what breaks on `1.0.0-rc.6`)
- npm registry entry of [`drizzle-orm`](https://www.npmjs.com/package/drizzle-orm?activeTab=versions)
