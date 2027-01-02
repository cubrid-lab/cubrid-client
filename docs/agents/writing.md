# Writing guide

> Moved from the root [AGENTS.md](../../AGENTS.md), kept here to keep that file short. Scope: issues, pull requests, reviews, documentation and code comments.
> The root file still applies. Where a rule below says "this file", it means AGENTS.md and its guides.

## Human-readable communication (all agents)

Use this rule for text authored or edited by Codex, Claude Code, OpenCode,
ChatGPT, Copilot, or any other agent. It applies to issues, PRs, reviews,
comments, checklists, status updates, commit summaries, release notes,
documentation, presentations, and other maintainer-facing writing.

- Write for a reader unfamiliar with the underlying script, storyboard,
  automation run, or agent plan. Name the actual project, component,
  action, evidence, and location in ordinary, clear language.
- Never use unexplained internal identifiers as reader-facing labels or
  checklist instructions (for example, `H1, P1, C1, K1, F2` or `A1/B1/R1/R2`).
  Do not substitute `P1`/`P2` for repository priority labels.
- When an internal identifier is necessary for accurate cross-reference,
  **describe the subject first**, then add the identifier in context:
  `driver introduction (0:20; storyboard shot 1)`. Use descriptive
  names and timestamps, section titles, or paths wherever practical.
- Use natural, actionable wording. Prefer `Listen to the full narration and
  verify the pronunciation of each project name` to `Maintainer full listen`.
  Avoid compressed task fragments, unexplained acronyms, and generated
  process/status jargon.
- Keep legitimate technical identifiers unchanged in code, tests, structured
  data, logs, specifications, and exact evidence references. Issue numbers,
  filenames, command names, APIs, error codes, and hashes are not prohibited.
  Do not break machine-readable references to improve prose.
- Before publishing, reread the text as a first-time maintainer. It should
  state what happened or needs to happen, why, and where without requiring a
  separate lookup table. Edit an existing editable comment to correct unclear
  wording rather than adding redundant follow-up comments.

These are local writing expectations, not a new CI check, reviewer approval,
or merge gate. This repository's TypeScript API, CAS protocol, test and release requirements remain authoritative.

### Self-explanatory code comments, tests and review text

Source comments, test names and test comments, examples, PR descriptions
and review replies follow the local explanation rule below:
say what happens, why it matters and which constraint applies, then add an
issue number or scenario code only for traceability. The TLS upgrade comment
on `upgradeToTls` in `src/protocol/connection.ts` is a good local model: it
states the broker's exact byte ordering, why a second int must not be read,
and how that was verified.

Repository-specific rules in this file (CUBRID wire compatibility, public
TypeScript API, tests and CI) keep precedence. The rule is a writing
convention checked during normal review, not a CI gate or required reviewer.
Do not rename test names, fixtures or other machine-readable identifiers
only to improve prose.

## Repository ownership for issues and pull requests

This repository owns the Node.js/TypeScript CAS driver and its npm-published API, transaction/error and compatibility contracts. Issue and PR titles, descriptions, ADR rationale and release claims must describe this package's own observable behavior and tests; do not present another project's design, incident history, roadmap or language-specific policy as governing authority. A linked external implementation can provide independent comparison evidence only. An actual npm consumer/adapter dependency may be cited by its tested public contract, not as an implementation or release prerequisite. Review issue/PR body, ADR, contributor guides, and release notes for misplaced project names before merge; do not block legitimate verified JDBC comparisons.
