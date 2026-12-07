// Guards for historical Release body repair; every GitHub and git effect is stubbed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  canonicalBody,
  checkPublic,
  digest,
  identity,
  main,
  REPO,
  run,
  saveBackup,
} from "../scripts/reconcile-historical-release-bodies.mjs";

const ID = 296511491;
const OTHER_LATEST_ID = 999;
const LATEST = "repos/" + REPO + "/releases/latest";
const quiet = () => {};

function release(body = "old") {
  return {
    id: ID,
    tag_name: "v0.1.0",
    name: "cubrid-client v0.1.0",
    body,
    draft: false,
    prerelease: false,
    published_at: "2026-03-13T04:06:15Z",
    created_at: "2026-03-13T04:00:00Z",
    updated_at: "2026-11-18T00:00:00Z",
    target_commitish: "main",
    assets: [
      {
        id: 12,
        name: "original.zip",
        label: null,
        size: 55,
        state: "uploaded",
        content_type: "application/zip",
      },
    ],
  };
}

const tempDir = () => mkdtempSync(join(tmpdir(), "cubrid-client-release-body-"));

function args(backupDir, changes = {}) {
  return {
    tag: "v0.1.0",
    apply: true,
    approvedBodyOnly: true,
    exclusiveEditWindow: true,
    sourceSha: "a".repeat(40),
    expectedReleaseId: ID,
    expectedRemoteSha256: digest("old"),
    expectedCanonicalSha256: digest("new"),
    backupDir,
    ...changes,
  };
}

function deps(api, changes = {}) {
  return {
    api,
    canonicalBody: () => "new",
    sourceHead: () => "a".repeat(40),
    sourceIsClean: () => true,
    sourceIsMerged: () => true,
    ...changes,
  };
}

const noApi = () => assert.fail("No API access is allowed here");

// One successful apply; latestIds are returned by successive Latest reads.
function fakeGithub(latestIds) {
  const state = { body: "old" };
  const patches = [];
  const api = (path, body) => {
    if (path === LATEST) return { id: latestIds.shift() };
    if (body !== undefined) {
      patches.push(body);
      state.body = body.body;
    }
    return release(state.body);
  };
  return { api, patches };
}

test("rejects a non-stable tag before any source read or API call", () => {
  const stub = deps(noApi, { canonicalBody: () => assert.fail("no extraction") });
  assert.throws(
    () => run(args(tempDir(), { tag: "v1.7.0-rc.1", apply: false }), stub, quiet),
    /stable vX/,
  );
});

test("identity includes assets but excludes the body", () => {
  assert.equal(identity(release()), identity(release("new")));
  const changed = release();
  changed.assets[0].size = 56;
  assert.notEqual(identity(release()), identity(changed));
});

test("refuses a draft, a wrong tag or a wrong title", () => {
  checkPublic(release(), "v0.1.0");
  for (const change of [{ draft: true }, { tag_name: "v0.2.0" }, { name: "v0.1.0" }]) {
    assert.throws(
      () => checkPublic({ ...release(), ...change }, "v0.1.0"),
      /published stable Release/,
    );
  }
});

test("backup cannot overwrite and round-trips", () => {
  const dir = tempDir();
  const path = saveBackup(release(), "v0.1.0", dir);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), release());
  assert.throws(() => saveBackup(release(), "v0.1.0", dir), /EEXIST/);
});

test("apply without explicit approval or digests aborts before the network", () => {
  for (const change of [
    { approvedBodyOnly: false },
    { exclusiveEditWindow: false },
    { expectedCanonicalSha256: undefined },
    { expectedReleaseId: undefined },
    { backupDir: undefined },
  ]) {
    assert.throws(() => run(args(tempDir(), change), deps(noApi), quiet), /apply requires/);
  }
});

test("dirty, unexpected or unmerged source aborts before the network", () => {
  const dir = tempDir();
  assert.throws(
    () => run(args(dir), deps(noApi, { sourceIsClean: () => false }), quiet),
    /clean checkout/,
  );
  assert.throws(
    () => run(args(dir), deps(noApi, { sourceHead: () => "b".repeat(40) }), quiet),
    /clean checkout/,
  );
  assert.throws(
    () => run(args(dir), deps(noApi, { sourceIsMerged: () => false }), quiet),
    /not contained in origin\/main/,
  );
  assert.deepEqual(readdirSync(dir), []);
});

test("canonical digest mismatch aborts before the network", () => {
  const dir = tempDir();
  const stub = deps(noApi, { canonicalBody: () => "unreviewed" });
  assert.throws(() => run(args(dir), stub, quiet), /canonical body differs/);
  assert.deepEqual(readdirSync(dir), []);
});

test("unexpected release ID or public body aborts before a backup", () => {
  const dir = tempDir();
  const read = () => release();
  assert.throws(
    () => run(args(dir, { expectedReleaseId: 1 }), deps(read), quiet),
    /Release ID differs/,
  );
  assert.throws(
    () =>
      run(
        args(dir),
        deps(() => release("new")),
        quiet,
      ),
    /Published body differs/,
  );
  assert.deepEqual(readdirSync(dir), []);
});

test("dry-run never writes and equal bodies are left unchanged", () => {
  const reads = [];
  const api = (path, body) => {
    assert.equal(body, undefined);
    reads.push(path);
    return release("old");
  };
  assert.equal(run({ tag: "v0.1.0" }, deps(api), quiet), "dry-run");
  assert.equal(
    run({ tag: "v0.1.0" }, deps(api, { canonicalBody: () => "old" }), quiet),
    "unchanged",
  );
  assert.deepEqual(reads, [
    "repos/" + REPO + "/releases/tags/v0.1.0",
    "repos/" + REPO + "/releases/tags/v0.1.0",
  ]);
});

test("remote drift aborts before PATCH after a backup", () => {
  const dir = tempDir();
  const requests = [];
  const api = (path, body) => {
    if (path === LATEST) return { id: OTHER_LATEST_ID };
    requests.push(body);
    return requests.length === 1 ? release("old") : release("other");
  };
  assert.throws(() => run(args(dir), deps(api), quiet), /drifted/);
  assert.deepEqual(requests, [undefined, undefined]);
  assert.equal(readdirSync(dir).length, 1);
});

test("PATCH changes only the body, keeps Latest elsewhere and reads back", () => {
  const dir = tempDir();
  const { api, patches } = fakeGithub([OTHER_LATEST_ID, OTHER_LATEST_ID]);
  assert.equal(run(args(dir), deps(api), quiet), "updated");
  assert.deepEqual(patches, [{ body: "new", make_latest: "false" }]);
  const [backup] = readdirSync(dir);
  assert.equal(backup, "v0.1.0-" + ID + "-original.json");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, backup), "utf8")), release("old"));
});

test("patching the Latest release does not demote it", () => {
  const { api, patches } = fakeGithub([ID, ID]);
  run(args(tempDir()), deps(api), quiet);
  assert.deepEqual(patches, [{ body: "new" }]);
});

test("a changed Latest designation is reported", () => {
  const { api } = fakeGithub([OTHER_LATEST_ID, ID]);
  assert.throws(() => run(args(tempDir()), deps(api), quiet), /Latest release designation/);
});

test("a metadata change after PATCH is reported", () => {
  let count = 0;
  const api = (path) => {
    if (path === LATEST) return { id: OTHER_LATEST_ID };
    count++;
    const response = release(count >= 3 ? "new" : "old");
    if (count === 4) response.name = "unexpectedly changed";
    return response;
  };
  assert.throws(() => run(args(tempDir()), deps(api), quiet), /Post-write verification/);
});

test("canonical body is the curated note and must pass the release-note gate", () => {
  const root = tempDir();
  const dir = join(root, "docs", "releases");
  mkdirSync(dir, { recursive: true });
  const note = [
    "## v0.1.0 (2026-03-13)",
    "",
    "First TypeScript client for CUBRID.",
    "",
    "### Features",
    "",
    "- Introduce `createClient()` by @yeongseon",
    "",
    "**Full Changelog:** [v0.1.0 commits](https://github.com/cubrid-lab/cubrid-client/commits/v0.1.0)",
    "",
  ].join("\n");
  writeFileSync(join(dir, "v0.1.0.md"), note);
  assert.equal(canonicalBody("v0.1.0", root), note);
  writeFileSync(join(dir, "v0.1.0.md"), note.replace(" by @yeongseon", ""));
  assert.throws(() => canonicalBody("v0.1.0", root), /release-note gate/);
});

test("every committed curated note passes as a canonical body", () => {
  for (const name of readdirSync("docs/releases").filter((n) => /^v\d.*\.md$/.test(n))) {
    assert.ok(canonicalBody(name.slice(0, -3)).length > 0);
  }
});

test("main reports errors and returns a failure status", (t) => {
  const errors = [];
  t.mock.method(console, "error", (message) => errors.push(message));
  assert.equal(main(["--tag", "v1.7.0-rc.1"]), 1);
  assert.match(errors.join("\n"), /stable vX/);
});
