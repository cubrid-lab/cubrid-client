#!/usr/bin/env node
// Review-gated body-only repair of an existing published cubrid-client GitHub Release.
//
// The default is a read-only diff. This is deliberately not wired to a push or
// release workflow. An authorized maintainer approves a pinned canonical source
// and runs one tag at a time; see docs/HISTORICAL_RELEASE_BODY_REPAIRS.md.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  writeSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { validateCuratedNote } from "./release-notes-format.mjs";

export const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
export const REPO = "cubrid-lab/cubrid-client";
const TAG_RE = /^v\d+\.\d+\.\d+$/;
const IDENTITY_FIELDS = [
  "id",
  "tag_name",
  "name",
  "draft",
  "prerelease",
  "published_at",
  "created_at",
  "target_commitish",
];
const ASSET_FIELDS = ["id", "name", "label", "size", "state", "content_type", "digest"];

export function digest(body) {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

// Public identity and asset metadata, not the body or mutable update times.
export function identity(release) {
  const pick = (object, fields) => Object.fromEntries(fields.map((f) => [f, object[f] ?? null]));
  return JSON.stringify({
    ...pick(release, IDENTITY_FIELDS),
    assets: (release.assets ?? []).map((a) => pick(a, ASSET_FIELDS)).sort((a, b) => a.id - b.id),
  });
}

export function checkPublic(release, tag) {
  if (
    release === null ||
    typeof release !== "object" ||
    release.tag_name !== tag ||
    release.name !== "cubrid-client " + tag ||
    release.draft !== false ||
    release.prerelease !== false ||
    !release.published_at ||
    !Number.isInteger(release.id) ||
    typeof release.body !== "string" ||
    !Array.isArray(release.assets)
  ) {
    throw new Error(tag + ": expected a complete, published stable Release");
  }
}

function api(path, body) {
  const args = ["api"];
  if (body !== undefined) args.push("--method", "PATCH", "--input", "-");
  args.push(path);
  const result = spawnSync("gh", args, {
    encoding: "utf8",
    input: body === undefined ? undefined : JSON.stringify(body),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("gh api " + path + " failed: " + String(result.stderr).trim());
  }
  return JSON.parse(result.stdout);
}

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

// The curated note is the Release body the publish workflow uses
// (`--notes-file docs/releases/vX.Y.Z.md`), validated by the repository's
// existing release-note verifier rather than a second format checker.
export function canonicalBody(tag, root = ROOT) {
  const dir = join(root, "docs", "releases");
  const versions = readdirSync(dir)
    .filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name))
    .map((name) => name.slice(1, -3));
  const body = readFileSync(join(dir, tag + ".md"), "utf8");
  const problems = validateCuratedNote(tag.slice(1), body, versions);
  if (problems.length > 0) {
    throw new Error(tag + ": curated note fails the release-note gate: " + problems.join("; "));
  }
  return body;
}

export const defaultDeps = {
  api,
  canonicalBody,
  sourceHead: () => git("rev-parse", "HEAD"),
  sourceIsClean: () => git("status", "--porcelain") === "",
  // Whether the approved commit is contained in the fetched origin/main.
  sourceIsMerged: (sha) =>
    spawnSync("git", ["merge-base", "--is-ancestor", sha, "origin/main"], { cwd: ROOT }).status ===
    0,
};

// Fail rather than overwrite a prior backup, and verify its contents.
export function saveBackup(release, tag, directory) {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, tag + "-" + release.id + "-original.json");
  const text = JSON.stringify(release, null, 2) + "\n";
  // Write and read back through the same exclusively created descriptor, so the
  // check covers the file that was written rather than whatever is at the path.
  const fd = openSync(path, "wx+");
  let written;
  try {
    writeSync(fd, text);
    fsyncSync(fd);
    const buffer = Buffer.alloc(Buffer.byteLength(text) + 1);
    written = buffer.toString("utf8", 0, readSync(fd, buffer, 0, buffer.length, 0));
  } finally {
    closeSync(fd);
  }
  if (JSON.stringify(JSON.parse(written)) !== JSON.stringify(release)) {
    throw new Error(tag + ": written backup did not round-trip");
  }
  return path;
}

function unifiedDiff(before, after) {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  return [
    "--- published body",
    "+++ approved canonical body",
    ...a.slice(start, endA).map((line) => "-" + line),
    ...b.slice(start, endB).map((line) => "+" + line),
  ].join("\n");
}

export function run(args, deps = defaultDeps, log = console.log) {
  if (!TAG_RE.test(args.tag ?? "")) {
    throw new Error("tag must be an existing stable vX.Y.Z version");
  }
  if (args.apply) {
    if (
      !(
        args.approvedBodyOnly &&
        args.exclusiveEditWindow &&
        args.sourceSha &&
        args.expectedRemoteSha256 &&
        args.expectedCanonicalSha256 &&
        args.backupDir &&
        Number.isInteger(args.expectedReleaseId) &&
        args.expectedReleaseId > 0
      )
    ) {
      throw new Error(
        "apply requires an approved source SHA, expected release ID, expected remote and " +
          "canonical body SHA-256, backup directory, body-only approval and a " +
          "maintainer-confirmed exclusive editing window",
      );
    }
    if (deps.sourceHead() !== args.sourceSha || !deps.sourceIsClean()) {
      throw new Error("apply needs a clean checkout at the approved SHA");
    }
    if (!deps.sourceIsMerged(args.sourceSha)) {
      throw new Error("approved SHA is not contained in origin/main; fetch and check");
    }
  }

  const proposed = deps.canonicalBody(args.tag);
  if (args.apply && digest(proposed) !== args.expectedCanonicalSha256) {
    throw new Error("Curated canonical body differs from the reviewed digest");
  }
  const releasePath = "repos/" + REPO + "/releases";
  const original = deps.api(releasePath + "/tags/" + args.tag);
  checkPublic(original, args.tag);
  if (args.apply && original.id !== args.expectedReleaseId) {
    throw new Error("Release ID differs from approved target");
  }
  const oldBody = original.body;
  log(
    args.tag +
      ": release ID=" +
      original.id +
      ", current body SHA-256=" +
      digest(oldBody) +
      ", canonical SHA-256=" +
      digest(proposed),
  );
  if (args.apply && digest(oldBody) !== args.expectedRemoteSha256) {
    throw new Error("Published body differs from the reviewed digest");
  }
  if (oldBody === proposed) {
    log("Already equal; no write is needed.");
    return "unchanged";
  }
  log(unifiedDiff(oldBody, proposed));
  if (!args.apply) {
    log("Dry-run only. Public GitHub Release was not changed.");
    return "dry-run";
  }

  const backup = saveBackup(original, args.tag, args.backupDir);
  log("Original public Release JSON backed up to " + backup);

  // Re-read immediately before mutation; GitHub REST PATCH has no atomic
  // compare-and-swap for Release bodies, so the exclusive editing window must
  // be established by the maintainer externally.
  const latestBefore = deps.api(releasePath + "/latest").id;
  const current = deps.api(releasePath + "/" + original.id);
  checkPublic(current, args.tag);
  if (
    identity(current) !== identity(original) ||
    current.body !== oldBody ||
    current.updated_at !== original.updated_at
  ) {
    throw new Error("Remote Release drifted since review; no PATCH sent");
  }

  const payload = { body: proposed };
  // GitHub documents make_latest as defaulting to true on update.
  if (original.id !== latestBefore) payload.make_latest = "false";
  const updated = deps.api(releasePath + "/" + original.id, payload);
  const fetched = deps.api(releasePath + "/" + original.id);
  for (const result of [updated, fetched]) {
    if (result.body !== proposed || identity(result) !== identity(original)) {
      throw new Error(
        "Post-write verification failed; inspect the public Release and backup before any further edit",
      );
    }
    checkPublic(result, args.tag);
  }
  if (deps.api(releasePath + "/latest").id !== latestBefore) {
    throw new Error(
      "Latest release designation changed; inspect the public Releases and backup before any further edit",
    );
  }
  log(args.tag + ": verified body-only PATCH and fresh remote readback");
  return "updated";
}

export function main(argv = process.argv.slice(2)) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        tag: { type: "string" },
        apply: { type: "boolean", default: false },
        "approved-body-only": { type: "boolean", default: false },
        "exclusive-edit-window": { type: "boolean", default: false },
        "source-sha": { type: "string" },
        "expected-release-id": { type: "string" },
        "expected-remote-sha256": { type: "string" },
        "expected-canonical-sha256": { type: "string" },
        "backup-dir": { type: "string" },
      },
    });
    const id = values["expected-release-id"];
    run({
      tag: values.tag,
      apply: values.apply,
      approvedBodyOnly: values["approved-body-only"],
      exclusiveEditWindow: values["exclusive-edit-window"],
      sourceSha: values["source-sha"],
      expectedReleaseId: id !== undefined && /^\d+$/.test(id) ? Number(id) : undefined,
      expectedRemoteSha256: values["expected-remote-sha256"],
      expectedCanonicalSha256: values["expected-canonical-sha256"],
      backupDir: values["backup-dir"] && resolve(values["backup-dir"]),
    });
    return 0;
  } catch (error) {
    console.error("ERROR: " + (error instanceof Error ? error.message : String(error)));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
