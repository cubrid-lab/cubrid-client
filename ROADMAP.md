# Roadmap

Updated 2026-11-29. This roadmap covers the TypeScript/Node.js
`cubrid-client` package.

## Current release

The [npm package page](https://www.npmjs.com/package/cubrid-client) is the
source of truth for the published version: its `latest` tag is the current
release (`npm view cubrid-client version`). When this roadmap was updated on
2026-11-29, `latest` was 1.6.0. The [GitHub releases](https://github.com/cubrid-lab/cubrid-client/releases)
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

## 2.0 design

No 2.0 is planned now (maintainer decision, 2026-12-07, recorded in
[ADR 0011](docs/adr/0011-v2-binding-option-and-driver-subpath.md#maintainer-decision-2026-12-07)).
The `*Prepared` methods are not removed and the driver interface does not move to
a `cubrid-client/driver` subpath. A future major is limited to real default
changes, such as the UTC temporal default
([ADR 0010](docs/adr/0010-utc-temporal-default-in-2-0.md)), each with its own
ADR. A possible Node.js minimum increase is not decided. The
[2.0 API design](docs/design/v2-api.md) and the
[interface review](docs/V2_INTERFACE_REVIEW.md) are kept as records. Review the
[1.x compatibility policy](#compatibility-and-release-policy) for the current
contract.

## Correctness and evidence before broad feature expansion

| Work | Tracking |
| --- | --- |
| Required live CUBRID version matrix and accurate support claims | [#95](https://github.com/cubrid-lab/cubrid-client/issues/95), [support matrix](docs/SUPPORT_MATRIX.md) |
| Independently reviewed protocol bytes, literal type IDs, malformed frame cases | [#117](https://github.com/cubrid-lab/cubrid-client/issues/117) |
| Native-versus-legacy result behavior parity | [#118](https://github.com/cubrid-lab/cubrid-client/issues/118) |
| Production-readiness gate and postmortem controls | [#120](https://github.com/cubrid-lab/cubrid-client/issues/120), [#119](https://github.com/cubrid-lab/cubrid-client/issues/119) |
| Collection and JSON values, date/timezone stability | [#82](https://github.com/cubrid-lab/cubrid-client/issues/82), [#111](https://github.com/cubrid-lab/cubrid-client/issues/111), [#113](https://github.com/cubrid-lab/cubrid-client/issues/113) |
| Shared connection / FETCH ordering, manual transaction ownership | [#114](https://github.com/cubrid-lab/cubrid-client/issues/114), [#112](https://github.com/cubrid-lab/cubrid-client/issues/112), [#109](https://github.com/cubrid-lab/cubrid-client/issues/109) |
| Actual retry/logger behavior and errors | [#83](https://github.com/cubrid-lab/cubrid-client/issues/83), [#100](https://github.com/cubrid-lab/cubrid-client/issues/100), [#89](https://github.com/cubrid-lab/cubrid-client/issues/89) |

Safety fixes can be merged after reviews and CI even when broader live matrix
work remains open; they are **not release approval**. Record which acceptance
criteria are verified and which are still pending real broker tests.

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
