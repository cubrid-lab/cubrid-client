import assert from "node:assert/strict";
import test from "node:test";

import { parseConnectionString } from "../src/utils/connection-string.js";

test("parseConnectionString parses full URL", () => {
  const config = parseConnectionString("cubrid://dba:secret@localhost:33000/demodb");

  assert.deepEqual(config, {
    host: "localhost",
    port: 33000,
    database: "demodb",
    user: "dba",
    password: "secret",
  });
});

test("parseConnectionString applies default port when omitted", () => {
  const config = parseConnectionString("cubrid://dba:secret@localhost/demodb");

  assert.equal(config.port, 33000);
});

test("parseConnectionString strips IPv6 brackets and uses the explicit or default port", () => {
  assert.deepEqual(parseConnectionString("cubrid://dba:secret@[::1]:33001/demodb"), {
    host: "::1",
    port: 33001,
    database: "demodb",
    user: "dba",
    password: "secret",
  });
  assert.deepEqual(parseConnectionString("cubrid://[2001:db8::1]/demodb"), {
    host: "2001:db8::1",
    port: 33000,
    database: "demodb",
    user: "",
    password: "",
  });
});

test("parseConnectionString supports missing password", () => {
  const config = parseConnectionString("cubrid://dba@localhost/demodb");

  assert.equal(config.user, "dba");
  assert.equal(config.password, "");
});

test("parseConnectionString supports missing auth", () => {
  const config = parseConnectionString("cubrid://localhost/demodb");

  assert.equal(config.user, "");
  assert.equal(config.password, "");
});

test("parseConnectionString decodes encoded credentials", () => {
  const config = parseConnectionString("cubrid://dba:p%40ss%3Aword%2Fok@localhost/demodb");

  assert.equal(config.password, "p@ss:word/ok");
});

test("parseConnectionString rejects invalid protocol", () => {
  assert.throws(() => parseConnectionString("mysql://dba:secret@localhost/demodb"), /cubrid:\/\//);
});

test("parseConnectionString rejects URL without database", () => {
  assert.throws(() => parseConnectionString("cubrid://dba:secret@localhost"), /database name/);
});

test("parseConnectionString rejects invalid URL text", () => {
  assert.throws(() => parseConnectionString("not-a-url"), /Invalid CUBRID connection URL/);
});

for (const [what, url] of [
  ["user", "cubrid://a%zz:secret@localhost/demodb"],
  ["password", "cubrid://dba:%E0%A4%A@localhost/demodb"],
  ["database name", "cubrid://dba:secret@localhost/%E0%A4%A"],
] as const) {
  test(`parseConnectionString reports malformed percent-encoding in the ${what} as an Error (#396)`, () => {
    assert.throws(
      () => parseConnectionString(url),
      (err: unknown) =>
        err instanceof Error &&
        !(err instanceof URIError) &&
        err.message === `Connection URL contains invalid percent-encoding in the ${what}.`,
    );
  });
}

test("parseConnectionString does not put the malformed credential into the error (#396)", () => {
  assert.throws(
    () => parseConnectionString("cubrid://dba:hunter2%zz@localhost/demodb"),
    (err: unknown) => err instanceof Error && !err.message.includes("hunter2"),
  );
});

for (const url of [
  "cubrid://dba:secret@localhost/demodb/extra/segment",
  "cubrid://dba:secret@localhost/demodb/extra",
  "cubrid://dba:secret@localhost/demodb/",
  "cubrid://dba:secret@localhost/demodb/../other",
  "cubrid://dba:secret@localhost/demodb/%2e%2E/other",
  "cubrid://dba:secret@localhost/demodb/.",
]) {
  test(`parseConnectionString rejects extra path segments in ${url} (#396)`, () => {
    assert.throws(
      () => parseConnectionString(url),
      /Connection URL must contain only the database name in its path\./,
    );
  });
}

test("parseConnectionString still decodes valid percent-encoding, including an encoded slash (#396)", () => {
  const config = parseConnectionString("cubrid://d%40ba:p%3Aw%2Fd@localhost/my%2Fdb");

  assert.equal(config.user, "d@ba");
  assert.equal(config.password, "p:w/d");
  assert.equal(config.database, "my/db");
});

test("parseConnectionString ignores a slash in the query or fragment when it checks the path (#396)", () => {
  for (const suffix of ["?note=a/b", "#a/b"]) {
    assert.equal(
      parseConnectionString(`cubrid://dba@localhost/demodb${suffix}`).database,
      "demodb",
    );
  }
});

test("parseConnectionString accepts valid broker port boundaries 1 and 65535 (#418)", () => {
  assert.equal(parseConnectionString("cubrid://dba:secret@localhost:1/demodb").port, 1);
  assert.equal(parseConnectionString("cubrid://dba:secret@localhost:65535/demodb").port, 65535);
});

for (const badPort of ["0", "65536", "abc"]) {
  test(`parseConnectionString rejects invalid broker port '${badPort}' without leaking credentials or URL (#418)`, () => {
    const syntheticPassword = "s3cretPortPass!";
    const url = `cubrid://dba:${syntheticPassword}@localhost:${badPort}/demodb`;
    assert.throws(
      () => parseConnectionString(url),
      (err: unknown) =>
        err instanceof Error &&
        !err.message.includes(syntheticPassword) &&
        !err.message.includes(url),
    );
  });
}
