# Correcting historical cubrid-client GitHub Release descriptions

This is a **review-gated manual body-only procedure** for an already published
stable GitHub Release. It does not create a release or tag, and it does not
publish to npm. It is not the publish workflow and does not edit a tag, title,
publication date, draft/prerelease status, attached asset or the Latest
designation.

The canonical body of `vX.Y.Z` is the curated note `docs/releases/vX.Y.Z.md`,
the same file the publish workflow passes as `--notes-file`. The script refuses
a note that fails the repository's release-note gate
(`scripts/release-notes-format.mjs`).

## Read-only inspection

1. Verify the requested tag's **actual tagged code** and the merged pull
   requests or commits it contains. Validate every feature, upgrade,
   compatibility and attribution claim in the edited note; see the
   [release notes audit](RELEASE_NOTES_AUDIT.md).
2. Merge the version-specific `docs/releases/vX.Y.Z.md` change with green CI on
   its final head and record the merged `main` commit SHA.
3. Use a clean checkout at that exact `main` SHA, with the GitHub CLI
   authenticated to read the Release.
4. From the repository root, run:

   ```sh
   node scripts/reconcile-historical-release-bodies.mjs --tag v1.4.0
   ```

   This prints the release ID, the SHA-256 of the public body and of the
   canonical note, and a diff. It never writes. Review the Release identity,
   the original body, the assets and the hashes.

## Separately approved body-only write

An authorized maintainer must establish a **documented exclusive editing
window** (no other GitHub UI, API or Actions editor of that Release) and approve
the body-only publication before running the following. GitHub's Release
PATCH has no atomic compare-and-swap: `--exclusive-edit-window` is an
operational attestation, not a lock.

```sh
git fetch origin
node scripts/reconcile-historical-release-bodies.mjs \
  --tag v1.4.0 --apply --approved-body-only --exclusive-edit-window \
  --source-sha <approved-40-character-main-SHA> \
  --expected-release-id <confirmed-existing-release-id> \
  --expected-remote-sha256 <dry-run-public-body-sha256> \
  --expected-canonical-sha256 <reviewed-canonical-sha256> \
  --backup-dir <durable-backup-directory-outside-the-checkout>
```

The script refuses an unexpected source HEAD, a dirty checkout, a source SHA
that is not contained in the fetched `origin/main`, a missing Release, a wrong
tag, title or release ID, a draft or prerelease, missing approvals, digests or
backup directory, an unexpected canonical note, and a public body, metadata or
asset list that drifted after review.

Before any PATCH it writes and fsyncs the original Release JSON to the backup
directory (never overwriting an existing file) and checks that it round-trips,
then reads the Release again. The PATCH sends **only the body**. GitHub
documents `make_latest` as defaulting to true on update, so when the target is
not the current Latest release the PATCH also sends `make_latest: "false"`. The
PATCH response and a fresh read must show the new body with unchanged identity
and asset fields, and a separate read must show the same Latest release as
before.

Stop and investigate on any failure. Do not retry blindly after a partial write
or a failed post-write check. The script does not prove that the content is
true or that the credits are correct.

**Merging a note is not a public Release update.** Close version-specific
tracking only after the guarded write and its readback have been verified.
