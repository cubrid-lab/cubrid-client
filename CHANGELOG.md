# Changelog

Release Please generates the change history from merged Conventional Commit PR titles.
This file is the **commit-level history**; the curated GitHub Release text for each
version lives in `docs/releases/vX.Y.Z.md`. Release notes must describe verified
user-visible behavior and known limitations, not just completed implementation.

## [1.7.4](https://github.com/cubrid-lab/cubrid-client/compare/v1.7.3...v1.7.4) (2027-01-02)


### Bug Fixes

* bug: Handle a zero-capacity packet writer without a ([#415](https://github.com/cubrid-lab/cubrid-client/issues/415)) ([a0b2af2](https://github.com/cubrid-lab/cubrid-client/commit/a0b2af2e4fa556471b1756e43142b257168bbd69))
* commit a string of several statements that the server left open ([#411](https://github.com/cubrid-lab/cubrid-client/issues/411)) ([01cb786](https://github.com/cubrid-lab/cubrid-client/commit/01cb7862d2a3b432edc37b0117330703ec113cb5))
* count a damaged deferred COMMIT reply once in failedExchanges and unknownOutcomes ([#404](https://github.com/cubrid-lab/cubrid-client/issues/404)) ([d079ec3](https://github.com/cubrid-lab/cubrid-client/commit/d079ec37fc016ea48145f2ed239308d4ef07ed46))
* handle zero-capacity PacketWriter growth without infinite loop ([#420](https://github.com/cubrid-lab/cubrid-client/issues/420)) ([a0b2af2](https://github.com/cubrid-lab/cubrid-client/commit/a0b2af2e4fa556471b1756e43142b257168bbd69))
* pad Date years to four digits and refuse years outside 0001 to 9999 ([#457](https://github.com/cubrid-lab/cubrid-client/issues/457)) ([9683a09](https://github.com/cubrid-lab/cubrid-client/commit/9683a090d8052b19ce212766502f8fe6a0c53227))
* refuse an empty or missing host before opening a socket ([#458](https://github.com/cubrid-lab/cubrid-client/issues/458)) ([6731e97](https://github.com/cubrid-lab/cubrid-client/commit/6731e972374db483e7034e33f3f89d80cfa3e17a))
* reject an empty or NUL-containing name in escapeIdentifier() ([#405](https://github.com/cubrid-lab/cubrid-client/issues/405)) ([f47a7b5](https://github.com/cubrid-lab/cubrid-client/commit/f47a7b5d2f62a7d42cc34c613e70d12182bea3c5)), refs [#397](https://github.com/cubrid-lab/cubrid-client/issues/397)
* reject an invalid port or connectionTimeout in normalizeConfig() ([#402](https://github.com/cubrid-lab/cubrid-client/issues/402)) ([2db60de](https://github.com/cubrid-lab/cubrid-client/commit/2db60de549ce02a27c009c23ee0065da6ad71c19))
* report malformed percent-encoding and extra path segments in parseConnectionString() ([#403](https://github.com/cubrid-lab/cubrid-client/issues/403)) ([0e79e34](https://github.com/cubrid-lab/cubrid-client/commit/0e79e34fb96f8637feed3118e9e09bacc27667ab))
* return the value of CALL and EVALUATE and commit the call ([#409](https://github.com/cubrid-lab/cubrid-client/issues/409)) ([62c374f](https://github.com/cubrid-lab/cubrid-client/commit/62c374feaab8fbe3c8580feebadaf6b91587178d))
* validate readTimeout in NativeCubridAdapter constructor ([#425](https://github.com/cubrid-lab/cubrid-client/issues/425)) ([e50554c](https://github.com/cubrid-lab/cubrid-client/commit/e50554cb342f0b18c4df6dfa2078f653286d57d6))

## [1.7.3](https://github.com/cubrid-lab/cubrid-client/compare/v1.7.2...v1.7.3) (2026-12-23)


### Bug Fixes

* treat a damaged END_TRAN reply as an unknown outcome ([#387](https://github.com/cubrid-lab/cubrid-client/issues/387)) ([4674440](https://github.com/cubrid-lab/cubrid-client/commit/4674440c9f392d67d4c514d88fea517cc42350e7))

## [1.7.2](https://github.com/cubrid-lab/cubrid-client/compare/v1.7.1...v1.7.2) (2026-12-09)


### Bug Fixes

* keep outcomeUnknown when destroy() overtakes a damaged reply's discard ([#380](https://github.com/cubrid-lab/cubrid-client/issues/380)) ([bfb3e14](https://github.com/cubrid-lab/cubrid-client/commit/bfb3e1451b26024637a96787ccbffa6c9a7cc5c0)), closes [#377](https://github.com/cubrid-lab/cubrid-client/issues/377)
* keep outcomeUnknown when destroy() overtakes a lost COMMIT reply ([#373](https://github.com/cubrid-lab/cubrid-client/issues/373)) ([62aa309](https://github.com/cubrid-lab/cubrid-client/commit/62aa3090ff998c878598c7f52baa9edb5c188c4f))

## [1.7.1](https://github.com/cubrid-lab/cubrid-client/compare/v1.7.0...v1.7.1) (2026-12-08)


### Bug Fixes

* classify -199 as connection-lost and report its commit outcome ([#364](https://github.com/cubrid-lab/cubrid-client/issues/364)) ([aa6ff73](https://github.com/cubrid-lab/cubrid-client/commit/aa6ff73297706ca1398b5ef4e133f1ed99851443)), closes [#362](https://github.com/cubrid-lab/cubrid-client/issues/362)
* report an unknown outcome when -111 answers a request that can commit ([#367](https://github.com/cubrid-lab/cubrid-client/issues/367)) ([11e7cde](https://github.com/cubrid-lab/cubrid-client/commit/11e7cdeb2b497728f3590003d2e8eaec3819546c)), closes [#365](https://github.com/cubrid-lab/cubrid-client/issues/365)

## [1.7.0](https://github.com/cubrid-lab/cubrid-client/compare/v1.6.0...v1.7.0) (2026-12-07)


### Features

* preserve consumer date and module compatibility ([#338](https://github.com/cubrid-lab/cubrid-client/issues/338)) ([1476670](https://github.com/cubrid-lab/cubrid-client/commit/14766707ced57606d5bf2a3c0af86588b79c36f3)), closes [#339](https://github.com/cubrid-lab/cubrid-client/issues/339) [#340](https://github.com/cubrid-lab/cubrid-client/issues/340) [#341](https://github.com/cubrid-lab/cubrid-client/issues/341) [#342](https://github.com/cubrid-lab/cubrid-client/issues/342) [#343](https://github.com/cubrid-lab/cubrid-client/issues/343)


### Bug Fixes

* normalize and bracket IPv6 hosts ([1476670](https://github.com/cubrid-lab/cubrid-client/commit/14766707ced57606d5bf2a3c0af86588b79c36f3))
* preserve local DATETIME fields across daylight-saving rule changes ([1476670](https://github.com/cubrid-lab/cubrid-client/commit/14766707ced57606d5bf2a3c0af86588b79c36f3))
* resolve CommonJS and ESM declarations through package exports ([1476670](https://github.com/cubrid-lab/cubrid-client/commit/14766707ced57606d5bf2a3c0af86588b79c36f3))

## [1.6.0](https://github.com/cubrid-lab/cubrid-client/compare/v1.5.0...v1.6.0) (2026-11-22)


### Bug Fixes

* compile published declarations without @types/node ([#325](https://github.com/cubrid-lab/cubrid-client/issues/325)) ([b808400](https://github.com/cubrid-lab/cubrid-client/commit/b808400cad856bb438f06220d1596a72764ab64b))


### Documentation

* add curated v1.6.0 release notes ([#327](https://github.com/cubrid-lab/cubrid-client/issues/327)) ([51163f2](https://github.com/cubrid-lab/cubrid-client/commit/51163f2bfac4c1e7c2fa7dcda5c8e98cb19fc86b))

## [1.5.0](https://github.com/cubrid-lab/cubrid-client/compare/v1.4.0...v1.5.0) (2026-11-22)


### Features

* expose the effective timezone as a read-only property ([#314](https://github.com/cubrid-lab/cubrid-client/issues/314)) ([5564bf2](https://github.com/cubrid-lab/cubrid-client/commit/5564bf27dd51f83f87c2e3586e130d4e81fa6ae7))
* stream() on transaction clients and typed binds for stream() ([#315](https://github.com/cubrid-lab/cubrid-client/issues/315)) ([e779e5d](https://github.com/cubrid-lab/cubrid-client/commit/e779e5df6c94a221220f8fc5dc0ec380756c280b))


### Bug Fixes

* classify -224 after a server restart as connection-lost ([#311](https://github.com/cubrid-lab/cubrid-client/issues/311)) ([4472667](https://github.com/cubrid-lab/cubrid-client/commit/447266770e20a2562226402421bd1a2e86e6e432))
* recover generatedKeys when the server lists the row without its key column ([#313](https://github.com/cubrid-lab/cubrid-client/issues/313)) ([316e84c](https://github.com/cubrid-lab/cubrid-client/commit/316e84cdfdbab1cf5f0291d96407e27acdb5ae09))

## [1.4.0](https://github.com/cubrid-lab/cubrid-client/compare/v1.3.0...v1.4.0) (2026-11-12)


### Features

* add a connection pool with createPool() ([#92](https://github.com/cubrid-lab/cubrid-client/issues/92)) ([#260](https://github.com/cubrid-lab/cubrid-client/issues/260)) ([bb1f935](https://github.com/cubrid-lab/cubrid-client/commit/bb1f93598dc5c3722a1c5fa0601fe871a113fbd3))
* add beginTransactionScope() so unrelated queries cannot join manual transactions ([#232](https://github.com/cubrid-lab/cubrid-client/issues/232)) ([a9992a2](https://github.com/cubrid-lab/cubrid-client/commit/a9992a24434c64c7a2faf95c4542ece82c256595)), closes [#112](https://github.com/cubrid-lab/cubrid-client/issues/112)
* add timezone option to decode date and time values as UTC ([#233](https://github.com/cubrid-lab/cubrid-client/issues/233)) ([6a4708a](https://github.com/cubrid-lab/cubrid-client/commit/6a4708a5d780dbd5efa823d41a478d22913c564f))
* add zoned(date) so a Date keeps its instant in zone-aware columns ([#281](https://github.com/cubrid-lab/cubrid-client/issues/281)) ([#284](https://github.com/cubrid-lab/cubrid-client/issues/284)) ([5c202e8](https://github.com/cubrid-lab/cubrid-client/commit/5c202e864f559791650bf63da6e594acc5d0fbe7))
* cancel one query with an AbortSignal or a per-query readTimeout ([#241](https://github.com/cubrid-lab/cubrid-client/issues/241)) ([c9a532e](https://github.com/cubrid-lab/cubrid-client/commit/c9a532e948e9ffe31429f295cead0f0dd09cfd7e))
* execute one statement for many parameter sets with executeMany ([#86](https://github.com/cubrid-lab/cubrid-client/issues/86)) ([#256](https://github.com/cubrid-lab/cubrid-client/issues/256)) ([bd9be9a](https://github.com/cubrid-lab/cubrid-client/commit/bd9be9a33df4d53cc982ac31b8acbdcba0207de5))
* expose outcomeUnknown on errors whose on-wire outcome is uncertain ([#254](https://github.com/cubrid-lab/cubrid-client/issues/254)) ([#274](https://github.com/cubrid-lab/cubrid-client/issues/274)) ([92ea3d4](https://github.com/cubrid-lab/cubrid-client/commit/92ea3d4319e26ff42661f4dc048daa26314eecdb))
* preserve duplicate result column names with opt-in array row mode ([#255](https://github.com/cubrid-lab/cubrid-client/issues/255)) ([#276](https://github.com/cubrid-lab/cubrid-client/issues/276)) ([85980bd](https://github.com/cubrid-lab/cubrid-client/commit/85980bd0616a2a23424f4026ebfa25566268c081))
* write BLOB and CLOB values through LOB_NEW and LOB_WRITE ([#103](https://github.com/cubrid-lab/cubrid-client/issues/103)) ([#257](https://github.com/cubrid-lab/cubrid-client/issues/257)) ([4642bf1](https://github.com/cubrid-lab/cubrid-client/commit/4642bf1875c05e4404c4c1a045d6aa6e23dbedbb))


### Bug Fixes

* add an opt-in charset option to read text in the column charset ([#238](https://github.com/cubrid-lab/cubrid-client/issues/238)) ([#266](https://github.com/cubrid-lab/cubrid-client/issues/266)) ([133e6ff](https://github.com/cubrid-lab/cubrid-client/commit/133e6ff9dc43f9f90da85d84e3485787baa52746))
* add maxReplyBytes and retire the session on an over-limit reply ([#251](https://github.com/cubrid-lab/cubrid-client/issues/251)) ([#263](https://github.com/cubrid-lab/cubrid-client/issues/263)) ([ad524d9](https://github.com/cubrid-lab/cubrid-client/commit/ad524d990187666a89f0a1f6449c7f7fa7234757))
* add out-of-band destroy() and bound connection stalls ([#245](https://github.com/cubrid-lab/cubrid-client/issues/245)) ([#262](https://github.com/cubrid-lab/cubrid-client/issues/262)) ([6fc417a](https://github.com/cubrid-lab/cubrid-client/commit/6fc417a184056d2bd7182b0ceabfb7dfb502ac5f))
* consolidate case-colliding pull request templates ([8a7004c](https://github.com/cubrid-lab/cubrid-client/commit/8a7004c43ba4edc6f2508fc5dad0c9433400b87c))
* decide callback transaction failures by observation, not microtask timing ([#244](https://github.com/cubrid-lab/cubrid-client/issues/244)) ([#265](https://github.com/cubrid-lab/cubrid-client/issues/265)) ([2454283](https://github.com/cubrid-lab/cubrid-client/commit/24542830357209b8a4d7663cd701ede2b6eaf237))
* drain callback transactions in CubridClient.close() ([#246](https://github.com/cubrid-lab/cubrid-client/issues/246)) ([#267](https://github.com/cubrid-lab/cubrid-client/issues/267)) ([ef75bc0](https://github.com/cubrid-lab/cubrid-client/commit/ef75bc07a69591fb74dc3743563f4c70f397f36a))
* end the autocommit read transaction when a query FETCH fails partway ([#231](https://github.com/cubrid-lab/cubrid-client/issues/231)) ([9686583](https://github.com/cubrid-lab/cubrid-client/commit/9686583c707aa57313fc274a12c0264a3145ebdd)), closes [#214](https://github.com/cubrid-lab/cubrid-client/issues/214)
* let pool.close() inside callbacks resolve without waiting for each other ([#268](https://github.com/cubrid-lab/cubrid-client/issues/268)) ([#269](https://github.com/cubrid-lab/cubrid-client/issues/269)) ([53a9f6d](https://github.com/cubrid-lab/cubrid-client/commit/53a9f6d21b117b306b2b98a85e3cadd1fb7bec2b))
* never read a replaced socket's buffered bytes on the CAS socket ([#280](https://github.com/cubrid-lab/cubrid-client/issues/280)) ([#283](https://github.com/cubrid-lab/cubrid-client/issues/283)) ([25c770d](https://github.com/cubrid-lab/cubrid-client/commit/25c770dd465846bd8cf258204597bdaf69549599))
* never report a stale or guessed lastInsertId, and add generatedKeys ([#247](https://github.com/cubrid-lab/cubrid-client/issues/247)) ([#271](https://github.com/cubrid-lab/cubrid-client/issues/271)) ([ee58d6b](https://github.com/cubrid-lab/cubrid-client/commit/ee58d6bf5cb1fabc2957bc1ff82b820ba1a2c259))
* parenthesize negative literals and lex literal SQL as CUBRID does ([#242](https://github.com/cubrid-lab/cubrid-client/issues/242), [#243](https://github.com/cubrid-lab/cubrid-client/issues/243)) ([#258](https://github.com/cubrid-lab/cubrid-client/issues/258)) ([2168586](https://github.com/cubrid-lab/cubrid-client/commit/216858692d6bec6100f2f9d5c34ef966b171553c))
* quote identifiers containing ] with backticks in escapeIdentifier ([#259](https://github.com/cubrid-lab/cubrid-client/issues/259)) ([#270](https://github.com/cubrid-lab/cubrid-client/issues/270)) ([7757f72](https://github.com/cubrid-lab/cubrid-client/commit/7757f72cf6dab075a3d7fe2d36f8918a29835084))
* reject OpenDatabase credentials over 31 bytes instead of truncating ([#252](https://github.com/cubrid-lab/cubrid-client/issues/252)) ([#261](https://github.com/cubrid-lab/cubrid-client/issues/261)) ([176585e](https://github.com/cubrid-lab/cubrid-client/commit/176585e78db2f8a6f3cd2b626e93391e69d9187a))


### Performance Improvements

* count CAS exchanges per call and keep eager handle release ([#248](https://github.com/cubrid-lab/cubrid-client/issues/248)) ([#277](https://github.com/cubrid-lab/cubrid-client/issues/277)) ([2d26d80](https://github.com/cubrid-lab/cubrid-client/commit/2d26d808066aca44c5b689dec36b423720e33438))

## [1.3.0](https://github.com/cubrid-lab/cubrid-client/compare/v1.2.0...v1.3.0) (2026-11-07)


### Features

* add configurable transaction isolation and lock timeout ([#209](https://github.com/cubrid-lab/cubrid-client/issues/209)) ([312f9ea](https://github.com/cubrid-lab/cubrid-client/commit/312f9eaf92c9fbe596e4c28ef4fed63cd587a35d))
* add opt-in server-side prepared parameter binding ([#207](https://github.com/cubrid-lab/cubrid-client/issues/207)) ([9258f6f](https://github.com/cubrid-lab/cubrid-client/commit/9258f6f53a64f58273262427af00b6341cab44ac))
* add schema introspection APIs with safe close lifecycle ([#206](https://github.com/cubrid-lab/cubrid-client/issues/206)) ([0d437b9](https://github.com/cubrid-lab/cubrid-client/commit/0d437b94ab1abdd9db6da0a743934d3266745d27))
* decode timezone-aware values as ZonedDateTime and document JSON as text ([#204](https://github.com/cubrid-lab/cubrid-client/issues/204)) ([da1ac1d](https://github.com/cubrid-lab/cubrid-client/commit/da1ac1d41f2782aae022909b4624734b5c77c9b9))
* emit redacted diagnostics to the logger option ([#182](https://github.com/cubrid-lab/cubrid-client/issues/182)) ([7251a78](https://github.com/cubrid-lab/cubrid-client/commit/7251a78097dfaea547792732415a01688a4e877b))
* expose result column metadata through queryResult() ([#198](https://github.com/cubrid-lab/cubrid-client/issues/198)) ([adf0353](https://github.com/cubrid-lab/cubrid-client/commit/adf0353d0a17696811fdf1829654b83103476f5a))
* expose the CUBRID server version through the public client API ([#193](https://github.com/cubrid-lab/cubrid-client/issues/193)) ([ae25eda](https://github.com/cubrid-lab/cubrid-client/commit/ae25eda8f38f50180781c86d2143d614305eb9cf))
* preserve CUBRID error codes and add specific error classes ([#183](https://github.com/cubrid-lab/cubrid-client/issues/183)) ([0f4e180](https://github.com/cubrid-lab/cubrid-client/commit/0f4e180361778620f26d1c808aca75eb481fe626))
* read BLOB and CLOB contents instead of server file locators ([#194](https://github.com/cubrid-lab/cubrid-client/issues/194)) ([e938bba](https://github.com/cubrid-lab/cubrid-client/commit/e938bba3d008b04dd6b48a6b6db247c463e8d87e)), closes [#93](https://github.com/cubrid-lab/cubrid-client/issues/93)
* retry a failed TCP connect with maxConnectionRetryCount ([#191](https://github.com/cubrid-lab/cubrid-client/issues/191)) ([4be8ae0](https://github.com/cubrid-lab/cubrid-client/commit/4be8ae023d931e9f629a6c0871280e9f58b1cd69))
* return affected row count and last insert ID from execute() ([#192](https://github.com/cubrid-lab/cubrid-client/issues/192)) ([c97661e](https://github.com/cubrid-lab/cubrid-client/commit/c97661edfed7c092c824dbfaac9782e9c49773a4))
* stream CUBRID result sets with bounded memory ([#212](https://github.com/cubrid-lab/cubrid-client/issues/212)) ([849bed8](https://github.com/cubrid-lab/cubrid-client/commit/849bed82358047fb02edfad544c4c586a6863f85))


### Bug Fixes

* block later statements after the server aborts a transaction ([#195](https://github.com/cubrid-lab/cubrid-client/issues/195)) ([ed75262](https://github.com/cubrid-lab/cubrid-client/commit/ed75262355fa455edc7f418373207dbb4d33ac74))
* decode an empty top-level BIT value as an empty Buffer ([#197](https://github.com/cubrid-lab/cubrid-client/issues/197)) ([c2735ca](https://github.com/cubrid-lab/cubrid-client/commit/c2735caeb340c1f47c40809e60a3fc2bc3f16b24))
* decode collection columns without corrupting adjacent values ([#167](https://github.com/cubrid-lab/cubrid-client/issues/167)) ([bba0622](https://github.com/cubrid-lab/cubrid-client/commit/bba0622b5c39ba5ff79d15bb06d8d0146e6bfd98))
* decode years 1 to 99 without shifting them into the 1900s ([#211](https://github.com/cubrid-lab/cubrid-client/issues/211)) ([7e30dee](https://github.com/cubrid-lab/cubrid-client/commit/7e30deee3deee410338178ac88a36093fecfe639))
* keep a manual transaction open across ping ([#181](https://github.com/cubrid-lab/cubrid-client/issues/181)) ([a4a84bd](https://github.com/cubrid-lab/cubrid-client/commit/a4a84bd2368e1db6882f4d30ef5721fb64a26a8f)), closes [#170](https://github.com/cubrid-lab/cubrid-client/issues/170)
* keep the CAS session across autocommit statements ([#205](https://github.com/cubrid-lab/cubrid-client/issues/205)) ([310465b](https://github.com/cubrid-lab/cubrid-client/commit/310465bacf1da3aad6dba2a8df62029cada6009f)), closes [#171](https://github.com/cubrid-lab/cubrid-client/issues/171) [#185](https://github.com/cubrid-lab/cubrid-client/issues/185)
* limit the connection handshake when readTimeout is unset ([#199](https://github.com/cubrid-lab/cubrid-client/issues/199)) ([c60ebce](https://github.com/cubrid-lab/cubrid-client/commit/c60ebce7fc6e80044c7267730fa13bb64f37da72))
* make transaction callbacks single-owner and single-completion ([#164](https://github.com/cubrid-lab/cubrid-client/issues/164)) ([f6a1fb8](https://github.com/cubrid-lab/cubrid-client/commit/f6a1fb809d2e49c0e1017828020c31167b9694c5)), closes [#109](https://github.com/cubrid-lab/cubrid-client/issues/109)
* read the backslash escape mode again on each new session ([#188](https://github.com/cubrid-lab/cubrid-client/issues/188)) ([59d6f3e](https://github.com/cubrid-lab/cubrid-client/commit/59d6f3e8fe7e5f44445f271927bb6973ee4eeb83))
* reject a FETCH reply that ends before its declared rows ([#187](https://github.com/cubrid-lab/cubrid-client/issues/187)) ([8b48e9d](https://github.com/cubrid-lab/cubrid-client/commit/8b48e9d333abd2bfce0fdb8d31d3de5d1f18803d))
* reject queries after close instead of reopening the connection ([#200](https://github.com/cubrid-lab/cubrid-client/issues/200)) ([2daa03c](https://github.com/cubrid-lab/cubrid-client/commit/2daa03c617f94b38ce72c0649cae8e10dc59fd20))
* reject truncated EXECUTE replies on the literal path ([#213](https://github.com/cubrid-lab/cubrid-client/issues/213)) ([b3cbfe8](https://github.com/cubrid-lab/cubrid-client/commit/b3cbfe8efa272ddc31897edcf47576a741397b90))
* reject zero dates instead of decoding them as 1899 values ([#186](https://github.com/cubrid-lab/cubrid-client/issues/186)) ([d860171](https://github.com/cubrid-lab/cubrid-client/commit/d8601717ae9c80bc34df7c99e2d56647274ebee8))
* run statements on one connection one at a time ([#169](https://github.com/cubrid-lab/cubrid-client/issues/169)) ([f3f5ae1](https://github.com/cubrid-lab/cubrid-client/commit/f3f5ae14c2a4793caa378afa04050ae2bc5ab65b))
* stop returning SQL NULL for unsupported values and drop damaged sessions ([#177](https://github.com/cubrid-lab/cubrid-client/issues/177)) ([e06a871](https://github.com/cubrid-lab/cubrid-client/commit/e06a8712c8b14df7afc6df6e69538d52bf20c7eb))

## [1.2.0](https://github.com/cubrid-lab/cubrid-client/compare/v1.1.0...v1.2.0)


### Features

* add a read timeout for queries ([#128](https://github.com/cubrid-lab/cubrid-client/issues/128)) ([5fe9563](https://github.com/cubrid-lab/cubrid-client/commit/5fe95631eeb4b0cecff6a1c0b24e4e93e7f7b18c))
* add connection string URL parser and query helpers ([df67d44](https://github.com/cubrid-lab/cubrid-client/commit/df67d448283a8ecdbe32f57f0f0f66673ef90843))
* improve EPIPE recovery and health checks (configurable connection retry count remains unsupported) ([#21](https://github.com/cubrid-lab/cubrid-client/issues/21)) ([65d06ad](https://github.com/cubrid-lab/cubrid-client/commit/65d06ad0f9a7e0eaecb06561d5a34fbf8bf26a24))
* add opt-in TLS/SSL support ([#55](https://github.com/cubrid-lab/cubrid-client/issues/55)) ([f8082b1](https://github.com/cubrid-lab/cubrid-client/commit/f8082b1829609d7bd897b28c745a8bfa86850646))


### Bug Fixes

* clear cached connection promise on factory failure (closes [#13](https://github.com/cubrid-lab/cubrid-client/issues/13)) ([6f009cc](https://github.com/cubrid-lab/cubrid-client/commit/6f009ccc6ba22bf5656ae0ed282772a27a0b01e0))
* correct BIGINT and collection CAS type codes ([#126](https://github.com/cubrid-lab/cubrid-client/issues/126)) ([1974cab](https://github.com/cubrid-lab/cubrid-client/commit/1974cabf0700c9375b629f5001288dab7fb6258c))
* correct CUBRID statement type codes ([#130](https://github.com/cubrid-lab/cubrid-client/issues/130)) ([3d60d60](https://github.com/cubrid-lab/cubrid-client/commit/3d60d60110f59952cef9f81e8d943d98e08f4864))
* escape parameters based on server no_backslash_escapes mode ([#52](https://github.com/cubrid-lab/cubrid-client/issues/52)) ([4b7c27b](https://github.com/cubrid-lab/cubrid-client/commit/4b7c27b2b04e20302009dd9f9b4c45ade0d5773c))
* pin typescript to 5.9.x to unblock typecheck ([#51](https://github.com/cubrid-lab/cubrid-client/issues/51)) ([5d6adc6](https://github.com/cubrid-lab/cubrid-client/commit/5d6adc6ffdcf4ae3fd884dfb70560e470025d57d))
* reconnect when CAS is released under KEEP_CONNECTION=AUTO (closes [#15](https://github.com/cubrid-lab/cubrid-client/issues/15)) ([#16](https://github.com/cubrid-lab/cubrid-client/issues/16)) ([9fb440a](https://github.com/cubrid-lab/cubrid-client/commit/9fb440a1f67300e16ccb2f05909f5d52468f45b8))
* reject failed FETCH responses and incomplete results ([#137](https://github.com/cubrid-lab/cubrid-client/issues/137)) ([a157ba4](https://github.com/cubrid-lab/cubrid-client/commit/a157ba452daec95b5f9f4f138be41220ac34958f))
* reject unsupported non-null CUBRID values ([#140](https://github.com/cubrid-lab/cubrid-client/issues/140)) ([fdc4df5](https://github.com/cubrid-lab/cubrid-client/commit/fdc4df59efacdc3c454d90451d6b8c76055c99fd))
* release CAS query handles on fetch and decoding failures ([#127](https://github.com/cubrid-lab/cubrid-client/issues/127)) ([1cda9b6](https://github.com/cubrid-lab/cubrid-client/commit/1cda9b6ab7e0356370fd321e666f8bdddc6233f3))
* remove spurious second plaintext read that deadlocks TLS connect ([#57](https://github.com/cubrid-lab/cubrid-client/issues/57)) ([#58](https://github.com/cubrid-lab/cubrid-client/issues/58)) ([aa14d87](https://github.com/cubrid-lab/cubrid-client/commit/aa14d87941ef42c26b3beef2d614dfa42d97e16c))
* serialize shared connection operations to fix concurrent-query race ([#39](https://github.com/cubrid-lab/cubrid-client/issues/39)) ([#56](https://github.com/cubrid-lab/cubrid-client/issues/56)) ([8888cd3](https://github.com/cubrid-lab/cubrid-client/commit/8888cd3f3d694b83b10d2d0cefae86c2f4fcaf51))
* validate CAS frame lengths and retire sockets after bad frames ([#122](https://github.com/cubrid-lab/cubrid-client/issues/122)) ([e09ccff](https://github.com/cubrid-lab/cubrid-client/commit/e09ccffba0d3742fe1e28b9e46863989295ccf6e))

## [1.1.0](https://github.com/cubrid-lab/cubrid-client/releases/tag/v1.1.0) (2026-03-17)

### Fixes

- Improve SQL parameter interpolation and UTC date handling.
- Correct strict TypeScript test compilation issues.

### Historical clarification

- The published v1.1.0 GitHub Release description mentioned URL connection parsing
  and query helpers, but their implementation commit was after the v1.1.0 tag.
  Those changes belong to a subsequent release, not the v1.1.0 tagged package.

## [1.0.0](https://github.com/cubrid-lab/cubrid-client/releases/tag/v1.0.0) (2026-03-14)

### Changes

- Replace the default `node-cubrid` adapter with a native TypeScript CAS implementation.

### Historical clarification

- The original announcement listed offline test coverage and an integration test
  count. These figures did **not** establish that live CUBRID integration tests
  were required or passed in release CI. See [#119](https://github.com/cubrid-lab/cubrid-client/issues/119)
  and the [release validation gate](https://github.com/cubrid-lab/cubrid-client/issues/120).
- Documented protocol correctness limitations were discovered later; consult current
  release notes and the issue tracker rather than treating v1.0.0 as production-certified.

## [0.2.0](https://github.com/cubrid-lab/cubrid-client/tree/v0.2.0) (2026-03-12)

### Added

- Initial TypeScript-first API for CUBRID queries and connection management.
- ESM and CommonJS package entry points.
