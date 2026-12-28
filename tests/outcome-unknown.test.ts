/**
 * `outcomeUnknown` on the errors of the driver (#254): whether a request of the
 * failed operation may have taken effect on the server without the driver
 * knowing. Each case injects a failure at one boundary, over TCP, into a fake
 * CAS: before anything is sent, with a request in flight, after a reply that
 * says what happened, and at the END_TRAN of a commit. Every case also checks
 * that no SQL reached the server twice.
 */

import assert from "node:assert/strict";
import { createServer, type Socket as NetSocket, type Server } from "node:net";
import test, { type TestContext } from "node:test";
import {
  blob,
  ConnectionError,
  type CubridErrorDetails,
  createClient,
  createPool,
  NativeCubridAdapter,
  QueryError,
  ReadTimeoutError,
  SqlSyntaxError,
  TransactionError,
} from "../src/index.js";
import { normalizeConfig } from "../src/internals/normalize-config.js";
import { SESSION_STATE, type SessionState } from "../src/internals/session-state.js";
import { CASConnection } from "../src/protocol/connection.js";
import { CASFunctionCode } from "../src/protocol/constants.js";
import {
  EXECUTE_ARRAY_FRAMES,
  LAST_INSERT_ID_FRAMES,
  PREPARED_GENERATED_KEYS_FRAMES,
} from "./fixtures/dml-frames.js";

// ---------------------------------------------------------------------------
// The public declaration
// ---------------------------------------------------------------------------

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const declared: [
  Equal<CubridErrorDetails["outcomeUnknown"], boolean | undefined>,
  Equal<QueryError["outcomeUnknown"], boolean | undefined>,
  Equal<SqlSyntaxError["outcomeUnknown"], boolean | undefined>,
  Equal<TransactionError["outcomeUnknown"], boolean | undefined>,
  Equal<ConnectionError["outcomeUnknown"], boolean | undefined>,
  Equal<ReadTimeoutError["outcomeUnknown"], boolean | undefined>,
] = [true, true, true, true, true, true];

test("outcomeUnknown is an optional, read-only boolean on every public error class", () => {
  assert.deepEqual(declared, [true, true, true, true, true, true]);

  const error = new QueryError("failed", { outcomeUnknown: true });
  assert.equal(error.outcomeUnknown, true);
  // @ts-expect-error the error details are read-only
  error.outcomeUnknown = false;

  // Constructed without it, an error gains no property: absent means "not determined".
  assert.equal("outcomeUnknown" in new TransactionError("failed"), false);
  assert.equal(new ConnectionError("x", { outcomeUnknown: false }).outcomeUnknown, false);
});

// ---------------------------------------------------------------------------
// A fake CAS that can fail at any request
// ---------------------------------------------------------------------------

const CAS_INFO = Buffer.from([0x01, 0x02, 0x03, 0x04]);
/** CAS_INFO[0] = 0: the server says no transaction is open. */
const CAS_INFO_OUT_TRAN = Buffer.from([0x00, 0x02, 0x03, 0x04]);

/** Leave the request unanswered. */
const STALL = Symbol("stall");
/** Close the socket once the request arrives, without a reply. */
const CLOSE = Symbol("close");
/** Send half of a reply, then close the socket. */
const PARTIAL = Symbol("partial");
/** Announce a reply far over any maxReplyBytes, then send nothing. */
const OVERSIZE = Symbol("oversize");

type Step =
  | Buffer
  | { casInfo: Buffer; reply: Buffer }
  | typeof STALL
  | typeof CLOSE
  | typeof PARTIAL
  | typeof OVERSIZE;

interface FakeCas {
  port: number;
  /** Function codes of the requests each connection received, in order. */
  requests: number[][];
  /** What each END_TRAN asked for, over every connection: 1 is COMMIT, 2 ROLLBACK. */
  endTypes: number[];
  /** How often `text` reached the server, over every connection. */
  sent: (text: string) => number;
  /** Resolves once `count` requests have arrived over every connection. */
  received: (count: number) => Promise<void>;
  close: () => Promise<void>;
}

function frame(payload: Buffer, casInfo: Buffer = CAS_INFO): Buffer {
  const header = Buffer.alloc(4);
  header.writeInt32BE(payload.length, 0);
  return Buffer.concat([header, casInfo, payload]);
}

function openDatabaseFrame(): Buffer {
  const brokerInfo = Buffer.alloc(8);
  brokerInfo[4] = 7; // protocol 7, as the captured frames
  const sessionId = Buffer.alloc(4);
  sessionId.writeInt32BE(1, 0);
  return frame(Buffer.concat([Buffer.alloc(4), brokerInfo, sessionId]));
}

/**
 * `scripts[n]` answers the requests of the nth connection in order; a missing
 * entry answers with result code 0, which a CLOSE_REQ_HANDLE or END_TRAN takes
 * as success.
 */
async function fakeCas(scripts: Step[][]): Promise<FakeCas> {
  const requests: number[][] = [];
  const endTypes: number[] = [];
  const bytes: Buffer[] = [];
  const sockets: NetSocket[] = [];
  const waiters: Array<{ count: number; resolve: () => void }> = [];
  const total = (): number => requests.reduce((sum, each) => sum + each.length, 0);

  const server: Server = createServer((socket) => {
    sockets.push(socket);
    const received: number[] = [];
    requests.push(received);
    const script = scripts[requests.length - 1] ?? [];
    let pending = Buffer.alloc(0);
    socket.on("error", () => {});

    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(openDatabaseFrame());
        socket.on("data", (chunk: Buffer) => {
          bytes.push(chunk);
          pending = Buffer.concat([pending, chunk]);
          // A request is DATA_LENGTH, CAS_INFO and DATA_LENGTH bytes of payload.
          while (pending.length >= 8 && pending.length >= 8 + pending.readInt32BE(0)) {
            const size = 8 + pending.readInt32BE(0);
            const functionCode = pending[8] ?? -1;
            if (functionCode === END_TRAN) {
              endTypes.push(pending[13] ?? -1); // after the size of the argument
            }
            pending = pending.subarray(size);
            const index = received.push(functionCode) - 1;
            for (const waiter of [...waiters]) {
              if (total() >= waiter.count) {
                waiters.splice(waiters.indexOf(waiter), 1);
                waiter.resolve();
              }
            }
            answer(socket, script[index] ?? Buffer.alloc(4));
          }
        });
      });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();

  return {
    port: typeof address === "object" && address ? address.port : 0,
    requests,
    endTypes,
    sent: (text) => {
      const all = Buffer.concat(bytes);
      const needle = Buffer.from(text);
      let count = 0;
      for (let at = all.indexOf(needle); at !== -1; at = all.indexOf(needle, at + 1)) {
        count += 1;
      }
      return count;
    },
    received: (count) =>
      total() >= count
        ? Promise.resolve()
        : new Promise<void>((resolve) => waiters.push({ count, resolve })),
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function answer(socket: NetSocket, step: Step): void {
  if (step === STALL) {
    return;
  }
  if (step === CLOSE) {
    socket.destroy();
    return;
  }
  if (step === PARTIAL) {
    const whole = frame(INSERT_OK);
    socket.write(whole.subarray(0, whole.length >> 1), () => socket.destroy());
    return;
  }
  if (step === OVERSIZE) {
    const header = Buffer.alloc(4);
    header.writeInt32BE(1 << 30, 0);
    socket.write(header);
    return;
  }
  socket.write(Buffer.isBuffer(step) ? frame(step) : frame(step.reply, step.casInfo));
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

/** A PREPARE_AND_EXECUTE reply for an INSERT of one row, handle 1, protocol 7. */
function insertReply(): Buffer {
  const handle = Buffer.alloc(4);
  handle.writeInt32BE(1, 0);
  const counts = Buffer.alloc(4);
  counts.writeInt32BE(1, 0);
  const resultCount = Buffer.alloc(4);
  resultCount.writeInt32BE(1, 0);
  const resultInfo = Buffer.alloc(21);
  resultInfo.writeInt8(20, 0);
  resultInfo.writeInt32BE(1, 1);
  return Buffer.concat([
    handle,
    Buffer.alloc(4), // result cache lifetime
    Buffer.from([20]), // INSERT
    Buffer.alloc(4), // bind count
    Buffer.from([0]), // not updatable
    Buffer.alloc(4), // no columns
    counts, // total tuple count
    Buffer.from([0]), // cache reusable
    resultCount,
    resultInfo,
    Buffer.alloc(5), // includes_column_info and shard_id
  ]);
}

const INSERT_OK = insertReply();
const OK = Buffer.alloc(4);

/** An error reply: the DBMS indicator -2, the server's code and its message. */
function serverError(code: number, message: string): Buffer {
  const text = Buffer.from(`${message}\0`);
  const head = Buffer.alloc(8);
  head.writeInt32BE(-2, 0);
  head.writeInt32BE(code, 4);
  return Buffer.concat([head, text]);
}

const hex = (value: string): Buffer => Buffer.from(value, "hex");

/** `INSERT INTO c_em (id, v) VALUES (?, ?)`: handle 3, two markers. */
const PREPARE_TWO_MARKERS = hex(EXECUTE_ARRAY_FRAMES.prepareInsert);

const STATEMENT = (marker: string): string => `INSERT INTO t (v) VALUES ('${marker}')`;

function clientFor(
  port: number,
  options: { readTimeout?: number; maxReplyBytes?: number; maxLobBytes?: number } = {},
) {
  return createClient({
    host: "127.0.0.1",
    port,
    database: "testdb",
    user: "dba",
    ...options,
  });
}

/** The rejection of `promise`, which must reject. */
async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected a rejection");
}

function assertOutcome(error: unknown, outcomeUnknown: boolean): asserts error is Error {
  assert.ok(error instanceof Error, `not an Error: ${String(error)}`);
  assert.equal((error as CubridErrorDetails).outcomeUnknown, outcomeUnknown, error.message);
}

async function withCas(scripts: Step[][], run: (cas: FakeCas) => Promise<void>): Promise<void> {
  const cas = await fakeCas(scripts);
  try {
    await run(cas);
  } finally {
    await cas.close();
  }
}

// ---------------------------------------------------------------------------
// Before anything is sent: false
// ---------------------------------------------------------------------------

test("before send: a statement queued behind destroy() is false, the one in flight true", async () => {
  await withCas([[STALL]], async (cas) => {
    const client = clientFor(cas.port);
    const running = failure(client.query(STATEMENT("in-flight")));
    const queued = failure(client.query(STATEMENT("queued")));
    await cas.received(1);
    client.destroy();

    const inFlight = await running;
    assert.ok(inFlight instanceof QueryError);
    assert.equal(inFlight.kind, "connection-lost");
    assertOutcome(inFlight, true);
    assertOutcome(await queued, false);
    assertOutcome(await failure(client.query(STATEMENT("later"))), false);

    assert.equal(cas.sent("in-flight"), 1);
    assert.equal(cas.sent("queued"), 0);
    assert.equal(cas.sent("later"), 0);
  });
});

test("before send: no connection, a closed client and a statement after an unknown one are false", async () => {
  await withCas([[STALL]], async (cas) => {
    // Nothing listens on this port once the server is gone.
    const refusedPort = await fakeCas([]).then(async (other) => {
      await other.close();
      return other.port;
    });
    const unreachable = clientFor(refusedPort);
    assertOutcome(await failure(unreachable.query("SELECT 1")), false);
    await unreachable.close();

    const client = clientFor(cas.port, { readTimeout: 200 });
    const timedOut = failure(client.query(STATEMENT("first")));
    const waiting = failure(client.query(STATEMENT("waiting")));
    const first = await timedOut;
    assert.ok(first instanceof ReadTimeoutError);
    assertOutcome(first, true);
    // It waited behind a request with an unknown outcome, so it was refused unsent.
    assertOutcome(await waiting, false);
    assert.equal(cas.sent("waiting"), 0);

    await client.close();
    assertOutcome(await failure(client.query("SELECT 1")), false);
    assertOutcome(await failure(client.transaction(async () => undefined)), false);
  });
});

// ---------------------------------------------------------------------------
// In flight: true
// ---------------------------------------------------------------------------

for (const [name, step, options] of [
  ["no reply before readTimeout", STALL, { readTimeout: 200 }],
  ["the socket closed without a reply", CLOSE, {}],
  ["half a reply, then the socket closed", PARTIAL, {}],
  ["a reply over maxReplyBytes", OVERSIZE, { maxReplyBytes: 1 << 20 }],
] as const) {
  test(`in flight: ${name} is true, and the statement is not sent again`, async () => {
    await withCas([[step], [INSERT_OK, OK]], async (cas) => {
      const client = clientFor(cas.port, options);
      try {
        const error = await failure(client.query(STATEMENT("lost")));
        if (step === STALL) {
          assert.ok(error instanceof ReadTimeoutError);
        } else {
          assert.ok(error instanceof QueryError);
        }
        assertOutcome(error, true);

        // The session was retired: the next statement opens a new one and runs once.
        await client.query(STATEMENT("next"));
        assert.deepEqual(cas.requests, [
          [CASFunctionCode.PREPARE_AND_EXECUTE],
          [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
        ]);
        assert.equal(cas.sent("lost"), 1);
      } finally {
        await client.close();
      }
    });
  });
}

test("in flight: an abort rejects with the caller's reason unchanged; transaction() reports true", async () => {
  await withCas([[STALL], [STALL]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      const controller = new AbortController();
      const reason = new Error("caller gave up");
      const aborted = failure(client.query(STATEMENT("plain"), [], { signal: controller.signal }));
      await cas.received(1);
      controller.abort(reason);
      const error = await aborted;
      assert.equal(error, reason);
      // The caller's object is never marked.
      assert.equal("outcomeUnknown" in reason, false);

      const inTransaction = new AbortController();
      const transaction = failure(
        client.transaction(async (tx) => {
          await tx.query(STATEMENT("aborted-in-tx"), [], { signal: inTransaction.signal });
        }),
      );
      await cas.received(2);
      inTransaction.abort();
      const failed = await transaction;
      assert.ok(failed instanceof TransactionError);
      assert.equal((failed.cause as Error).name, "AbortError");
      assertOutcome(failed, true);

      assert.equal(cas.sent("plain"), 1);
      assert.equal(cas.sent("aborted-in-tx"), 1);
      // No ROLLBACK reached the retired session, and nothing was replayed elsewhere.
      assert.deepEqual(cas.requests, [
        [CASFunctionCode.PREPARE_AND_EXECUTE],
        [CASFunctionCode.PREPARE_AND_EXECUTE],
      ]);
    } finally {
      await client.close();
    }
  });
});

test("in flight: prepared EXECUTE, executeMany and a LOB upload are true", async () => {
  await withCas(
    [
      [PREPARE_TWO_MARKERS, STALL],
      [PREPARE_TWO_MARKERS, STALL],
      [PREPARE_TWO_MARKERS, STALL],
    ],
    async (cas) => {
      const client = clientFor(cas.port, { readTimeout: 200 });
      const sql = "INSERT INTO c_em (id, v) VALUES (?, ?)";
      try {
        assertOutcome(await failure(client.executePrepared(sql, [1, "a"])), true);
        assertOutcome(await failure(client.executeMany(sql, [[2, "b"]])), true);
        assertOutcome(
          await failure(client.executePrepared(sql, [3, blob(Buffer.from("x"))])),
          true,
        );

        assert.deepEqual(cas.requests, [
          [CASFunctionCode.PREPARE, CASFunctionCode.EXECUTE],
          [CASFunctionCode.PREPARE, CASFunctionCode.EXECUTE_ARRAY],
          // The LOB_NEW reply was lost, so EXECUTE was never sent.
          [CASFunctionCode.PREPARE, CASFunctionCode.LOB_NEW],
        ]);
      } finally {
        await client.close();
      }
    },
  );
});

test("in flight: a stream read and a stream cut by destroy() are true", async () => {
  await withCas([[STALL], [STALL]], async (cas) => {
    const timed = clientFor(cas.port, { readTimeout: 200 });
    try {
      const error = await failure(
        (async () => {
          for await (const _row of timed.stream("SELECT v FROM t")) {
            // never reached
          }
        })(),
      );
      assert.ok(error instanceof ReadTimeoutError);
      assertOutcome(error, true);
    } finally {
      await timed.close();
    }

    const destroyed = clientFor(cas.port);
    const reading = failure(
      (async () => {
        for await (const _row of destroyed.stream("SELECT v FROM t")) {
          // never reached
        }
      })(),
    );
    await cas.received(2);
    destroyed.destroy();
    assertOutcome(await reading, true);
  });
});

test("in flight: a pool statement is true; a refused lease is false", async () => {
  await withCas([[STALL]], async (cas) => {
    const pool = createPool({
      host: "127.0.0.1",
      port: cas.port,
      database: "testdb",
      user: "dba",
      readTimeout: 200,
    });
    assertOutcome(await failure(pool.query(STATEMENT("pooled"))), true);
    await pool.close();
    const closed = await failure(pool.query(STATEMENT("after close")));
    assert.ok(closed instanceof ConnectionError);
    assertOutcome(closed, false);
    assert.equal(cas.sent("pooled"), 1);
    assert.equal(cas.sent("after close"), 0);
  });
});

// ---------------------------------------------------------------------------
// After a reply that says what happened: false
// ---------------------------------------------------------------------------

test("after reply: a server error is false and keeps its code and kind", async () => {
  await withCas([[serverError(-493, "Syntax error")]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      const error = await failure(client.query("SELEC 1"));
      assert.ok(error instanceof SqlSyntaxError);
      assert.equal(error.code, -493);
      assert.equal(error.kind, "syntax");
      assertOutcome(error, false);
    } finally {
      await client.close();
    }
  });
});

test("after reply: a failure after the PREPARE reply is false, even when the handle release is lost", async () => {
  await withCas([[PREPARE_TWO_MARKERS, STALL]], async (cas) => {
    const client = clientFor(cas.port, { readTimeout: 200 });
    try {
      // One marker in the SQL, two in the server's reply: refused before EXECUTE.
      const error = await failure(client.executePrepared("INSERT INTO c_em (id) VALUES (?)", [1]));
      assert.ok(error instanceof QueryError);
      assert.match(((error.cause as Error).cause as Error).message, /Parameter count mismatch/);
      assertOutcome(error, false);
      // The CLOSE_REQ_HANDLE went unanswered; it is cleanup, not part of the outcome.
      assert.deepEqual(cas.requests, [[CASFunctionCode.PREPARE, CASFunctionCode.CLOSE_REQ_HANDLE]]);
    } finally {
      await client.close();
    }
  });
});

test("after reply: an executeMany set the server rejected is false, with every set's outcome", async () => {
  await withCas(
    [[PREPARE_TWO_MARKERS, hex(EXECUTE_ARRAY_FRAMES.insertMiddleDuplicate), OK, OK]],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        const error = await failure(
          client.executeMany("INSERT INTO c_em (id, v) VALUES (?, ?)", [
            [6, "f"],
            [1, "dup"],
            [7, "g"],
          ]),
        );
        assert.ok(error instanceof QueryError);
        assert.equal(error.kind, "unique-violation");
        assert.equal(error.batch?.rolledBack, true);
        assertOutcome(error, false);
      } finally {
        await client.close();
      }
    },
  );
});

test("after reply: transaction() rolled back after a syntax error is false with the cause's code", async () => {
  await withCas([[serverError(-493, "Syntax error"), OK]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      const error = await failure(client.transaction((tx) => tx.query("SELEC 1")));
      assert.ok(error instanceof TransactionError);
      assert.equal(error.code, -493);
      assert.equal(error.kind, "syntax");
      assertOutcome(error, false);
      assert.deepEqual(cas.requests, [
        [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.END_TRAN],
      ]);
    } finally {
      await client.close();
    }
  });
});

// ---------------------------------------------------------------------------
// The commit boundary
// ---------------------------------------------------------------------------

test("commit: a lost END_TRAN reply is true, and COMMIT is sent once", async () => {
  await withCas(
    [
      [INSERT_OK, OK, STALL],
      [INSERT_OK, OK, CLOSE],
    ],
    async (cas) => {
      const timed = clientFor(cas.port, { readTimeout: 200 });
      try {
        await timed.beginTransaction();
        await timed.query(STATEMENT("manual"));
        const error = await failure(timed.commit());
        assert.ok(error instanceof ReadTimeoutError);
        assertOutcome(error, true);
      } finally {
        await timed.close();
      }

      const client = clientFor(cas.port);
      try {
        const error = await failure(
          client.transaction(async (tx) => {
            await tx.query(STATEMENT("callback"));
          }),
        );
        assert.ok(error instanceof TransactionError);
        assertOutcome(error, true);
      } finally {
        await client.close();
      }

      const commit = [
        CASFunctionCode.PREPARE_AND_EXECUTE,
        CASFunctionCode.CLOSE_REQ_HANDLE,
        CASFunctionCode.END_TRAN,
      ];
      assert.deepEqual(cas.requests, [commit, commit]);
      assert.equal(cas.sent("manual"), 1);
      assert.equal(cas.sent("callback"), 1);
    },
  );
});

test("commit: an END_TRAN error reply is false", async () => {
  await withCas([[INSERT_OK, OK, serverError(-1, "commit refused"), OK]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      await client.beginTransaction();
      await client.query(STATEMENT("refused"));
      const error = await failure(client.commit());
      assert.ok(error instanceof TransactionError);
      assert.equal(error.code, -1);
      assertOutcome(error, false);
    } finally {
      await client.rollback().catch(() => undefined);
      await client.close();
    }
  });
});

test("commit: a reply too short to hold a response code is true and drops the session", async () => {
  // The frame arrived but its body cannot say whether the server committed, so
  // the END_TRAN outcome is unknown. The session must not carry later work.
  await withCas(
    [
      [INSERT_OK, OK, Buffer.alloc(0)],
      [INSERT_OK, OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        await client.beginTransaction();
        await client.query(STATEMENT("short-commit"));
        const error = await failure(client.commit());
        assert.ok(error instanceof TransactionError);
        assertOutcome(error, true);

        assert.deepEqual(await client.query(STATEMENT("after")), []);
        assert.equal(cas.requests.length, 2);
        assert.equal(cas.sent("short-commit"), 1);
      } finally {
        await client.rollback().catch(() => undefined);
        await client.close();
      }
    },
  );
});

test("rollback: a reply too short to hold a response code is true and drops the session", async () => {
  // A ROLLBACK may have run before its damaged reply arrived, so its outcome is
  // unknown too; the drop makes sure the transaction cannot be committed later.
  await withCas(
    [
      [INSERT_OK, OK, Buffer.alloc(0)],
      [INSERT_OK, OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        await client.beginTransaction();
        await client.query(STATEMENT("short-rollback"));
        const error = await failure(client.rollback());
        assert.ok(error instanceof TransactionError);
        assertOutcome(error, true);

        assert.deepEqual(await client.query(STATEMENT("after")), []);
        assert.equal(cas.requests.length, 2);
        assert.equal(cas.sent("short-rollback"), 1);
      } finally {
        await client.close();
      }
    },
  );
});

test("commit: refused unsent after a statement was lost, the transaction is still true", async () => {
  await withCas([[CLOSE], [CLOSE]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      await client.beginTransaction();
      assertOutcome(await failure(client.query(STATEMENT("lost-manual"))), true);
      // COMMIT is never sent, but the server may have kept the statement's work.
      assertOutcome(await failure(client.commit()), true);

      const error = await failure(
        client.transaction(async (tx) => {
          await tx.query(STATEMENT("lost-callback"));
        }),
      );
      assert.ok(error instanceof TransactionError);
      assertOutcome(error, true);

      assert.deepEqual(cas.requests, [
        [CASFunctionCode.PREPARE_AND_EXECUTE],
        [CASFunctionCode.PREPARE_AND_EXECUTE],
      ]);
    } finally {
      await client.close();
    }
  });
});

test("commit: refused unsent when the server ended the transaction, with every reply in hand, is false", async () => {
  await withCas([[{ casInfo: CAS_INFO_OUT_TRAN, reply: INSERT_OK }, OK]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      await client.beginTransaction();
      const statement = await failure(client.query(STATEMENT("ended")));
      assertOutcome(statement, false);
      const commit = await failure(client.commit());
      assert.ok(commit instanceof TransactionError);
      assertOutcome(commit, false);
      // The session was dropped on that reply, before its handle release, and
      // COMMIT never reached it.
      assert.deepEqual(cas.requests, [[CASFunctionCode.PREPARE_AND_EXECUTE]]);
    } finally {
      await client.close();
    }
  });
});

test("scope: a lost COMMIT reply is true, a refused one after a server error false", async () => {
  await withCas(
    [
      [INSERT_OK, OK, CLOSE],
      [serverError(-493, "Syntax error"), OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        const lost = await client.beginTransactionScope();
        await lost.query(STATEMENT("scoped"));
        const error = await failure(lost.commit());
        assert.ok(error instanceof TransactionError);
        assertOutcome(error, true);

        const refused = await client.beginTransactionScope();
        // Nothing observed this failure, so commit() rolls back instead.
        void refused.query("SELEC 1");
        const rolledBack = await failure(refused.commit());
        assert.ok(rolledBack instanceof TransactionError);
        assert.equal(rolledBack.kind, "syntax");
        assertOutcome(rolledBack, false);
        assert.equal(cas.sent("scoped"), 1);
      } finally {
        await client.close();
      }
    },
  );
});

test("before send: a value or marker count refused when called is false", async () => {
  await withCas([], async (cas) => {
    const client = clientFor(cas.port);
    try {
      assertOutcome(await failure(client.query("SELECT ?", [1, 2])), false);
      assertOutcome(
        await failure(client.executePrepared("SELECT ?", [Symbol("refused") as never])),
        false,
      );
      assertOutcome(
        await failure(client.executeMany("INSERT INTO t VALUES (?)", [[1], [1, 2]])),
        false,
      );
      assert.deepEqual(cas.requests, []);
    } finally {
      await client.close();
    }
  });
});

test("commit: a rollback() after a commit() with an unknown outcome is still true", async () => {
  await withCas(
    [
      [INSERT_OK, OK, CLOSE],
      [INSERT_OK, OK, CLOSE],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        await client.beginTransaction();
        await client.query(STATEMENT("manual"));
        assertOutcome(await failure(client.commit()), true);
        assertOutcome(await failure(client.rollback()), true);

        const scope = await client.beginTransactionScope();
        await scope.query(STATEMENT("scoped"));
        assertOutcome(await failure(scope.commit()), true);
        // The usual catch block: the refusal repeats what the transaction's outcome is.
        assertOutcome(await failure(scope.rollback()), true);

        assert.equal(cas.sent("manual"), 1);
        assert.equal(cas.sent("scoped"), 1);
      } finally {
        await client.close();
      }
    },
  );
});

test("commit: a damaged GET_LAST_INSERT_ID reply inside a transaction makes it true", async () => {
  await withCas([[serverError(-493, "Syntax error"), Buffer.from([0])]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      await client.beginTransaction();
      // A failed statement leaves the session's insert id unknown, so the next INSERT reads it first.
      assertOutcome(await failure(client.query("SELEC 1")), false);
      assertOutcome(await failure(client.execute(STATEMENT("never"))), true);
      assertOutcome(await failure(client.commit()), true);
      assert.deepEqual(cas.requests, [
        [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.GET_LAST_INSERT_ID],
      ]);
      assert.equal(cas.sent("never"), 0);
    } finally {
      await client.close();
    }
  });
});

// ---------------------------------------------------------------------------
// -199: the CAS lost cub_server during the request (#362)
// ---------------------------------------------------------------------------

/** ER_NET_SERVER_CRASHED, which the CAS's own client library raises. */
const LOST_SERVER = serverError(-199, "Server no longer responding");

/** An EXECUTE_ARRAY reply for two sets: the first ran, the second got -199. */
const SECOND_SET_LOST = hex(
  "0000000000000002000000010000000000000000fffffffeffffff39000000056c6f737400fffffffe",
);

/** `INSERT INTO t (v) VALUES (?)` prepared, then executed for one row. */
const PREPARE_ONE_MARKER = hex(PREPARED_GENERATED_KEYS_FRAMES.prepare);
const EXECUTE_ONE_ROW = hex(PREPARED_GENERATED_KEYS_FRAMES.execute);
const NO_INSERT_ID = hex(LAST_INSERT_ID_FRAMES.none);
const ONE_MARKER = "INSERT INTO t (v) VALUES (?)";

function assertLostServer(error: unknown, outcomeUnknown: boolean): void {
  assertOutcome(error, outcomeUnknown);
  const details = error as CubridErrorDetails;
  assert.equal(details.code, -199, error.message);
  assert.equal(details.kind, "connection-lost", error.message);
}

const COMMIT_LOST: Step[] = [INSERT_OK, OK, LOST_SERVER];
const SENT_UP_TO_COMMIT = [
  CASFunctionCode.PREPARE_AND_EXECUTE,
  CASFunctionCode.CLOSE_REQ_HANDLE,
  CASFunctionCode.END_TRAN,
];

test("-199: a COMMIT answered with it is true, and so is a rollback() after it", async () => {
  await withCas([COMMIT_LOST, [INSERT_OK, OK]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      await client.beginTransaction();
      await client.query(STATEMENT("manual"));
      const commit = await failure(client.commit());
      assert.ok(commit instanceof TransactionError);
      assertLostServer(commit, true);
      // Ended like a lost COMMIT reply: the session is dropped and the outcome stays unknown.
      assertOutcome(await failure(client.rollback()), true);

      await client.query(STATEMENT("next"));
      assert.deepEqual(cas.requests, [
        SENT_UP_TO_COMMIT,
        [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
      ]);
      assert.equal(cas.sent("manual"), 1);
    } finally {
      await client.close();
    }
  });
});

test("-199: transaction() whose callback catches the COMMIT error is true, on a client and a pool", async () => {
  await withCas([COMMIT_LOST, COMMIT_LOST], async (cas) => {
    const client = clientFor(cas.port);
    const pool = createPool({ host: "127.0.0.1", port: cas.port, database: "testdb", user: "dba" });
    const callback =
      (marker: string) =>
      async (tx: { query(sql: string): Promise<unknown>; commit(): Promise<void> }) => {
        await tx.query(STATEMENT(marker));
        await tx.commit().catch(() => undefined);
        throw new Error("something else failed");
      };
    try {
      const caught = await failure(client.transaction(callback("client")));
      assert.ok(caught instanceof TransactionError);
      assert.equal((caught.cause as Error).message, "something else failed");
      assertOutcome(caught, true);

      const pooled = await failure(pool.transaction(callback("pool")));
      assert.ok(pooled instanceof TransactionError);
      assertOutcome(pooled, true);

      assert.deepEqual(cas.requests, [SENT_UP_TO_COMMIT, SENT_UP_TO_COMMIT]);
      assert.equal(cas.sent("client"), 1);
      assert.equal(cas.sent("pool"), 1);
    } finally {
      await client.close();
      await pool.close();
    }
  });
});

test("-199: a scope's COMMIT answered with it is true, and so is its rollback()", async () => {
  await withCas([COMMIT_LOST], async (cas) => {
    const client = clientFor(cas.port);
    try {
      const scope = await client.beginTransactionScope();
      await scope.query(STATEMENT("scoped"));
      assertLostServer(await failure(scope.commit()), true);
      assertOutcome(await failure(scope.rollback()), true);
      assert.deepEqual(cas.requests, [SENT_UP_TO_COMMIT]);
    } finally {
      await client.close();
    }
  });
});

test("-199: inside a transaction it ends the transaction like -72, and is false", async () => {
  await withCas(
    [
      [INSERT_OK, OK, LOST_SERVER],
      [INSERT_OK, OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        await client.beginTransaction();
        await client.query(STATEMENT("kept"));
        assertLostServer(await failure(client.query(STATEMENT("lost"))), false);

        // Refused unsent, with the -199 as the cause.
        assertLostServer(await failure(client.query(STATEMENT("later"))), false);
        const commit = await failure(client.commit());
        assert.ok(commit instanceof TransactionError);
        assertLostServer(commit, false);
        assert.equal(cas.sent("later"), 0);

        // The refused commit() acknowledged the loss. Unlike after -72, the CAS session
        // itself is broken (a live 11.2 CAS answered its next statement with -224), so
        // it is dropped and the next statement runs in autocommit on a new one.
        await client.query(STATEMENT("after"));
        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE_AND_EXECUTE,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.PREPARE_AND_EXECUTE,
          ],
          [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
        ]);
      } finally {
        await client.close();
      }
    },
  );
});

test("-199: a ROLLBACK refused after it drops the session too, and is false", async () => {
  await withCas(
    [
      [INSERT_OK, OK, LOST_SERVER, serverError(-224, "No connection")],
      [INSERT_OK, OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        await client.beginTransaction();
        await client.query(STATEMENT("kept"));
        assertLostServer(await failure(client.query(STATEMENT("lost"))), false);
        assertOutcome(await failure(client.rollback()), false);

        await client.query(STATEMENT("after"));
        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE_AND_EXECUTE,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.PREPARE_AND_EXECUTE,
            CASFunctionCode.END_TRAN,
          ],
          [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
        ]);
      } finally {
        await client.close();
      }
    },
  );
});

test("-199: an autocommit statement or stream is true when it answered the statement itself", async () => {
  await withCas([[LOST_SERVER], [LOST_SERVER], [INSERT_OK, OK]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      assertLostServer(await failure(client.query(STATEMENT("plain"))), true);
      assertLostServer(
        await failure(
          (async () => {
            for await (const _row of client.stream(STATEMENT("streamed"))) {
              // never reached
            }
          })(),
        ),
        true,
      );
      // Each dropped its session as a lost reply does, so the next statement opens a new one.
      await client.query(STATEMENT("next"));
      assert.deepEqual(cas.requests, [
        [CASFunctionCode.PREPARE_AND_EXECUTE],
        [CASFunctionCode.PREPARE_AND_EXECUTE],
        [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
      ]);
    } finally {
      await client.close();
    }
  });
});

test("-199: a request sent before the statement could run is false", async () => {
  await withCas([[LOST_SERVER, OK, LOST_SERVER, OK, LOST_SERVER]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      // The PREPARE of executePrepared() and of a prepared stream().
      assertLostServer(await failure(client.executePrepared(ONE_MARKER, [1])), false);
      assertLostServer(
        await failure(
          (async () => {
            for await (const _row of client.stream("SELECT ? AS v", [1], { binding: "prepared" })) {
              // never reached
            }
          })(),
        ),
        false,
      );
      // The backslash probe sent before a literal statement with a backslash in a value.
      assertLostServer(await failure(client.query(ONE_MARKER, ["a\\b"])), false);
      assert.deepEqual(cas.requests, [
        [
          CASFunctionCode.PREPARE,
          CASFunctionCode.END_TRAN,
          CASFunctionCode.PREPARE,
          CASFunctionCode.END_TRAN,
          CASFunctionCode.PREPARE_AND_EXECUTE,
        ],
      ]);
      assert.equal(cas.sent("INSERT INTO t (v) VALUES ('a"), 0);
    } finally {
      await client.close();
    }
  });
});

test("-199: executePrepared() is false when it answered EXECUTE, true when it answered the deferred COMMIT", async () => {
  await withCas(
    [
      [PREPARE_ONE_MARKER, LOST_SERVER],
      [PREPARE_ONE_MARKER, EXECUTE_ONE_ROW, NO_INSERT_ID, LOST_SERVER],
    ],
    async (cas) => {
      const rolledBack = clientFor(cas.port);
      const committing = clientFor(cas.port);
      try {
        // Run without the autocommit flag, then rolled back: nothing can have been committed.
        assertLostServer(await failure(rolledBack.executePrepared(ONE_MARKER, [1])), false);
        assertLostServer(await failure(committing.executePrepared(ONE_MARKER, [2])), true);
        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.END_TRAN,
          ],
          // The session was dropped after the COMMIT, so nothing followed it.
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE,
            CASFunctionCode.GET_LAST_INSERT_ID,
            CASFunctionCode.END_TRAN,
          ],
        ]);
      } finally {
        await rolledBack.close();
        await committing.close();
      }
    },
  );
});

test("executePrepared: a deferred COMMIT reply too short to hold a response code is true", async () => {
  // The statement ran and the driver sent COMMIT itself, so a reply that cannot
  // say whether it applied leaves the statement's outcome unknown.
  await withCas(
    [
      [PREPARE_ONE_MARKER, EXECUTE_ONE_ROW, NO_INSERT_ID, Buffer.alloc(0)],
      [INSERT_OK, OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        assertOutcome(await failure(client.executePrepared(ONE_MARKER, [2])), true);

        assert.deepEqual(await client.query(STATEMENT("after")), []);
        assert.equal(cas.requests.length, 2);
      } finally {
        await client.close();
      }
    },
  );
});

test("executePrepared: one damaged deferred COMMIT reply counts as one failed exchange and one unknown outcome (#389)", async () => {
  // The damaged reply is detected in the COMMIT step, which drops the session and
  // counts it. The same error then reaches the statement's cleanup, which must not
  // count the session a second time.
  await withCas(
    [[PREPARE_ONE_MARKER, EXECUTE_ONE_ROW, NO_INSERT_ID, Buffer.alloc(0)]],
    async (cas) => {
      // createClient() normalizes the options (autocommit on, defaults filled in);
      // the adapter is built from the same normalized options to read its counters.
      const adapter = new NativeCubridAdapter(
        normalizeConfig({ host: "127.0.0.1", port: cas.port, database: "testdb", user: "dba" }),
      );
      try {
        assertOutcome(await failure(adapter.executePrepared(ONE_MARKER, [2])), true);

        const state = (adapter as unknown as { [SESSION_STATE](): SessionState })[SESSION_STATE]();
        assert.equal(state.failedExchanges, 1);
        assert.equal(state.unknownOutcomes, 1);
      } finally {
        await adapter.close();
      }
    },
  );
});

test("-199: executeMany() is false when rolled back, never also true, and true when the COMMIT got it", async () => {
  await withCas(
    [
      [PREPARE_TWO_MARKERS, LOST_SERVER],
      // The ROLLBACK after the failed set is refused too, so the session is dropped.
      [PREPARE_TWO_MARKERS, SECOND_SET_LOST, OK, serverError(-224, "No connection")],
      [PREPARE_TWO_MARKERS, hex(EXECUTE_ARRAY_FRAMES.insertTwo), LOST_SERVER],
    ],
    async (cas) => {
      const clients = [clientFor(cas.port), clientFor(cas.port), clientFor(cas.port)] as const;
      const sql = "INSERT INTO c_em (id, v) VALUES (?, ?)";
      const sets = [
        [4, "d"],
        [5, "e"],
      ];
      try {
        const whole = await failure(clients[0].executeMany(sql, sets));
        assertLostServer(whole, false);
        assert.equal((whole as QueryError).batch, undefined);

        const set = await failure(clients[1].executeMany(sql, sets));
        assertLostServer(set, false);
        assert.equal((set as QueryError).batch?.rolledBack, true);

        const commit = await failure(clients[2].executeMany(sql, sets));
        assertLostServer(commit, true);
        assert.equal((commit as QueryError).batch, undefined);

        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE_ARRAY,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.END_TRAN,
          ],
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE_ARRAY,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.END_TRAN,
          ],
          [CASFunctionCode.PREPARE, CASFunctionCode.EXECUTE_ARRAY, CASFunctionCode.END_TRAN],
        ]);
      } finally {
        for (const client of clients) {
          await client.close();
        }
      }
    },
  );
});

test("executeMany: a short cleanup ROLLBACK reply is true", async () => {
  // A failed set ends the autocommit batch with a ROLLBACK; a reply too short to
  // read cannot prove that it ran, so the batch outcome stays unknown.
  await withCas(
    [
      [PREPARE_TWO_MARKERS, hex(EXECUTE_ARRAY_FRAMES.insertMiddleDuplicate), OK, Buffer.alloc(0)],
      [INSERT_OK, OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        const error = await failure(
          client.executeMany("INSERT INTO c_em (id, v) VALUES (?, ?)", [
            [6, "f"],
            [1, "dup"],
            [7, "g"],
          ]),
        );
        assertOutcome(error, true);
        assert.equal((error as CubridErrorDetails).code, -670);
        assert.equal((error as QueryError).batch?.rolledBack, true);

        await client.query(STATEMENT("next"));
        assert.equal(cas.requests.length, 2);
      } finally {
        await client.close();
      }
    },
  );
});

test("executeMany() whose COMMIT was answered with another error is true when its ROLLBACK is refused too", async () => {
  await withCas(
    [
      [
        PREPARE_TWO_MARKERS,
        hex(EXECUTE_ARRAY_FRAMES.insertTwo),
        serverError(-1, "commit refused"),
        OK,
        serverError(-224, "No connection"),
      ],
      [INSERT_OK, OK],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        const error = await failure(
          client.executeMany("INSERT INTO c_em (id, v) VALUES (?, ?)", [
            [4, "d"],
            [5, "e"],
          ]),
        );
        // COMMIT was sent, so the batch may be committed whatever ROLLBACK says.
        assertOutcome(error, true);
        assert.equal((error as CubridErrorDetails).code, -1);

        await client.query(STATEMENT("next"));
        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE_ARRAY,
            CASFunctionCode.END_TRAN,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.END_TRAN,
          ],
          [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
        ]);
      } finally {
        await client.close();
      }
    },
  );
});

// ---------------------------------------------------------------------------
// -111: the CAS lost cub_server during the request, reported once its client
// library aborted its side of the transaction (#365)
// ---------------------------------------------------------------------------

/**
 * ER_TM_SERVER_DOWN_UNILATERALLY_ABORTED. A live 11.2 and 11.4 CAS answered an
 * autocommit INSERT with it during `cubrid server restart`, and the row was committed.
 */
const SERVER_DOWN = serverError(-111, "Server down, transaction aborted");

function assertServerDown(error: unknown, outcomeUnknown: boolean): void {
  assertOutcome(error, outcomeUnknown);
  const details = error as CubridErrorDetails;
  assert.equal(details.code, -111, error.message);
  assert.equal(details.kind, "connection-lost", error.message);
}

/** SECOND_SET_LOST with -111 in place of -199. */
const SECOND_SET_DOWN = hex(
  "0000000000000002000000010000000000000000fffffffeffffff91000000056c6f737400fffffffe",
);

const COMMIT_DOWN: Step[] = [INSERT_OK, OK, SERVER_DOWN];

test("-111: a COMMIT answered with it is true, and so are rollback(), transaction() and a scope", async () => {
  await withCas([COMMIT_DOWN, COMMIT_DOWN, COMMIT_DOWN, [INSERT_OK, OK]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      await client.beginTransaction();
      await client.query(STATEMENT("manual"));
      const commit = await failure(client.commit());
      assert.ok(commit instanceof TransactionError);
      assertServerDown(commit, true);
      // Ended like a lost COMMIT reply: the session is dropped and the outcome stays unknown.
      assertOutcome(await failure(client.rollback()), true);

      const caught = await failure(
        client.transaction(async (tx) => {
          await tx.query(STATEMENT("callback"));
        }),
      );
      assert.ok(caught instanceof TransactionError);
      assertServerDown(caught, true);

      const scope = await client.beginTransactionScope();
      await scope.query(STATEMENT("scoped"));
      assertServerDown(await failure(scope.commit()), true);
      assertOutcome(await failure(scope.rollback()), true);

      await client.query(STATEMENT("next"));
      assert.deepEqual(cas.requests, [
        SENT_UP_TO_COMMIT,
        SENT_UP_TO_COMMIT,
        SENT_UP_TO_COMMIT,
        [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
      ]);
      assert.equal(cas.sent("manual"), 1);
      assert.equal(cas.sent("callback"), 1);
      assert.equal(cas.sent("scoped"), 1);
    } finally {
      await client.close();
    }
  });
});

test("-111: an autocommit statement or stream is true when it answered the statement itself", async () => {
  await withCas([[SERVER_DOWN], [SERVER_DOWN], [INSERT_OK, OK]], async (cas) => {
    const client = clientFor(cas.port);
    try {
      assertServerDown(await failure(client.query(STATEMENT("plain"))), true);
      assertServerDown(
        await failure(
          (async () => {
            for await (const _row of client.stream(STATEMENT("streamed"))) {
              // never reached
            }
          })(),
        ),
        true,
      );
      // Each dropped its session as a lost reply does, so the next statement opens a new one.
      await client.query(STATEMENT("next"));
      assert.deepEqual(cas.requests, [
        [CASFunctionCode.PREPARE_AND_EXECUTE],
        [CASFunctionCode.PREPARE_AND_EXECUTE],
        [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.CLOSE_REQ_HANDLE],
      ]);
      assert.equal(cas.sent("plain"), 1);
      assert.equal(cas.sent("streamed"), 1);
    } finally {
      await client.close();
    }
  });
});

test("-111: executePrepared() is false when it answered EXECUTE, true when it answered the deferred COMMIT", async () => {
  await withCas(
    [
      [PREPARE_ONE_MARKER, SERVER_DOWN],
      [PREPARE_ONE_MARKER, EXECUTE_ONE_ROW, NO_INSERT_ID, SERVER_DOWN],
    ],
    async (cas) => {
      const rolledBack = clientFor(cas.port);
      const committing = clientFor(cas.port);
      try {
        // Run without the autocommit flag, then rolled back: nothing can have been committed.
        assertServerDown(await failure(rolledBack.executePrepared(ONE_MARKER, [1])), false);
        assertServerDown(await failure(committing.executePrepared(ONE_MARKER, [2])), true);
        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.END_TRAN,
          ],
          // The session was dropped after the COMMIT, so nothing followed it.
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE,
            CASFunctionCode.GET_LAST_INSERT_ID,
            CASFunctionCode.END_TRAN,
          ],
        ]);
      } finally {
        await rolledBack.close();
        await committing.close();
      }
    },
  );
});

test("-111: executeMany() is false when it answered EXECUTE_ARRAY, true when the COMMIT got it", async () => {
  await withCas(
    [
      [PREPARE_TWO_MARKERS, SERVER_DOWN],
      [PREPARE_TWO_MARKERS, SECOND_SET_DOWN, OK, OK],
      [PREPARE_TWO_MARKERS, hex(EXECUTE_ARRAY_FRAMES.insertTwo), SERVER_DOWN],
    ],
    async (cas) => {
      const clients = [clientFor(cas.port), clientFor(cas.port), clientFor(cas.port)] as const;
      const sql = "INSERT INTO c_em (id, v) VALUES (?, ?)";
      const sets = [
        [4, "d"],
        [5, "e"],
      ];
      try {
        assertServerDown(await failure(clients[0].executeMany(sql, sets)), false);

        const set = await failure(clients[1].executeMany(sql, sets));
        assertServerDown(set, false);
        assert.equal((set as QueryError).batch?.rolledBack, true);

        const commit = await failure(clients[2].executeMany(sql, sets));
        assertServerDown(commit, true);
        assert.equal((commit as QueryError).batch, undefined);

        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE_ARRAY,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.END_TRAN,
          ],
          [
            CASFunctionCode.PREPARE,
            CASFunctionCode.EXECUTE_ARRAY,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.END_TRAN,
          ],
          [CASFunctionCode.PREPARE, CASFunctionCode.EXECUTE_ARRAY, CASFunctionCode.END_TRAN],
        ]);
      } finally {
        for (const client of clients) {
          await client.close();
        }
      }
    },
  );
});

test("-111: a statement inside a transaction, or a request before the statement ran, is false", async () => {
  await withCas(
    [
      [INSERT_OK, OK, SERVER_DOWN],
      [SERVER_DOWN, OK],
    ],
    async (cas) => {
      const inTransaction = clientFor(cas.port);
      const prepared = clientFor(cas.port);
      try {
        await inTransaction.beginTransaction();
        await inTransaction.query(STATEMENT("kept"));
        // Sent without the autocommit flag: it cannot have committed anything.
        assertServerDown(await failure(inTransaction.query(STATEMENT("lost"))), false);
        // The PREPARE of executePrepared(): the statement never ran.
        assertServerDown(await failure(prepared.executePrepared(ONE_MARKER, [1])), false);
        assert.deepEqual(cas.requests, [
          [
            CASFunctionCode.PREPARE_AND_EXECUTE,
            CASFunctionCode.CLOSE_REQ_HANDLE,
            CASFunctionCode.PREPARE_AND_EXECUTE,
          ],
          [CASFunctionCode.PREPARE, CASFunctionCode.END_TRAN],
        ]);
      } finally {
        await inTransaction.rollback().catch(() => undefined);
        await inTransaction.close();
        await prepared.close();
      }
    },
  );
});

// ---------------------------------------------------------------------------
// destroy() between a reply that leaves a commit in doubt and the code that reads it
// ---------------------------------------------------------------------------

/**
 * Runs `run` with destroy(): called by `destroyAfter` once a reply has arrived
 * and before the code that sent the request resumes: the window in which the
 * connection is torn down while its reply is still being read.
 */
async function withDestroyAfterReply(
  destroyAfter: (request: Buffer, reply: Buffer) => boolean,
  run: (arm: (client: { destroy(): void }) => void) => Promise<void>,
): Promise<void> {
  const proto = CASConnection.prototype;
  const sendAndRecv = proto.sendAndRecv;
  const sendAndRecvOnSession = proto.sendAndRecvOnSession;
  let armed: { destroy(): void } | null = null;
  const fire = (request: Buffer, reply: Buffer | null): void => {
    if (armed && reply && destroyAfter(request, reply)) {
      const client = armed;
      armed = null;
      client.destroy();
    }
  };
  proto.sendAndRecv = async function (this: CASConnection, header, payload) {
    const reply = await sendAndRecv.call(this, header, payload);
    fire(payload, reply);
    return reply;
  };
  proto.sendAndRecvOnSession = async function (this: CASConnection, generation, header, payload) {
    const reply = await sendAndRecvOnSession.call(this, generation, header, payload);
    fire(payload, reply);
    return reply;
  };
  try {
    await run((client) => {
      armed = client;
    });
  } finally {
    proto.sendAndRecv = sendAndRecv;
    proto.sendAndRecvOnSession = sendAndRecvOnSession;
  }
}

/** An error reply with `code`, to a request of function `functionCode`. */
const errorReplyTo =
  (functionCode: number, ...codes: number[]) =>
  (request: Buffer, reply: Buffer): boolean =>
    request[0] === functionCode &&
    reply.length >= 8 &&
    reply.readInt32BE(0) === -2 &&
    codes.includes(reply.readInt32BE(4));

for (const [label, lost, assertLost] of [
  ["-199", LOST_SERVER, assertLostServer],
  ["-111", SERVER_DOWN, assertServerDown],
] as const) {
  const code = label === "-199" ? -199 : -111;

  test(`${label}: a COMMIT answered with it is true when destroy() runs before commit() resumes`, async () => {
    await withCas([[INSERT_OK, OK, lost]], async (cas) => {
      await withDestroyAfterReply(errorReplyTo(CASFunctionCode.END_TRAN, code), async (arm) => {
        const client = clientFor(cas.port);
        try {
          await client.beginTransaction();
          await client.query(STATEMENT("manual"));
          arm(client);
          const commit = await failure(client.commit());
          assert.ok(commit instanceof TransactionError);
          assertLost(commit, true);
          assert.deepEqual(cas.requests, [SENT_UP_TO_COMMIT]);
        } finally {
          await client.close();
        }
      });
    });
  });

  test(`${label}: an autocommit statement answered with it is true when destroy() runs before it resumes`, async () => {
    await withCas([[lost]], async (cas) => {
      await withDestroyAfterReply(
        errorReplyTo(CASFunctionCode.PREPARE_AND_EXECUTE, code),
        async (arm) => {
          const client = clientFor(cas.port);
          try {
            arm(client);
            assertLost(await failure(client.query(STATEMENT("plain"))), true);
            assert.deepEqual(cas.requests, [[CASFunctionCode.PREPARE_AND_EXECUTE]]);
          } finally {
            await client.close();
          }
        },
      );
    });
  });

  test(`${label}: a deferred COMMIT answered with it is true when destroy() runs before it resumes`, async () => {
    await withCas(
      [
        [PREPARE_ONE_MARKER, EXECUTE_ONE_ROW, NO_INSERT_ID, lost],
        [PREPARE_TWO_MARKERS, hex(EXECUTE_ARRAY_FRAMES.insertTwo), lost],
      ],
      async (cas) => {
        await withDestroyAfterReply(errorReplyTo(CASFunctionCode.END_TRAN, code), async (arm) => {
          const prepared = clientFor(cas.port);
          const many = clientFor(cas.port);
          try {
            arm(prepared);
            assertLost(await failure(prepared.executePrepared(ONE_MARKER, [2])), true);
            arm(many);
            assertLost(
              await failure(
                many.executeMany("INSERT INTO c_em (id, v) VALUES (?, ?)", [
                  [4, "d"],
                  [5, "e"],
                ]),
              ),
              true,
            );
          } finally {
            await prepared.close();
            await many.close();
          }
        });
      },
    );
  });
}

for (const [when, script, destroyAfter] of [
  [
    "before its ROLLBACK is sent",
    [PREPARE_TWO_MARKERS, hex(EXECUTE_ARRAY_FRAMES.insertTwo), serverError(-1, "commit refused")],
    errorReplyTo(CASFunctionCode.END_TRAN, -1),
  ],
  [
    "after its ROLLBACK is refused",
    [
      PREPARE_TWO_MARKERS,
      hex(EXECUTE_ARRAY_FRAMES.insertTwo),
      serverError(-1, "commit refused"),
      OK,
      serverError(-224, "No connection"),
    ],
    errorReplyTo(CASFunctionCode.END_TRAN, -224),
  ],
] as const) {
  test(`executeMany() whose COMMIT was answered with another error is true when destroy() runs ${when}`, async () => {
    await withCas([[...script]], async (cas) => {
      await withDestroyAfterReply(destroyAfter, async (arm) => {
        const client = clientFor(cas.port);
        try {
          arm(client);
          const error = await failure(
            client.executeMany("INSERT INTO c_em (id, v) VALUES (?, ?)", [
              [4, "d"],
              [5, "e"],
            ]),
          );
          // COMMIT was sent, and no ROLLBACK the server answered confirms it did nothing.
          assertOutcome(error, true);
          assert.equal((error as CubridErrorDetails).code, -1);
        } finally {
          await client.close();
        }
      });
    });
  });
}

test("executePrepared() whose COMMIT and then ROLLBACK were refused stays false and keeps its session", async () => {
  await withCas(
    [
      [
        PREPARE_ONE_MARKER,
        EXECUTE_ONE_ROW,
        NO_INSERT_ID,
        serverError(-1, "commit refused"),
        OK,
        serverError(-224, "No connection"),
        INSERT_OK,
      ],
    ],
    async (cas) => {
      const client = clientFor(cas.port);
      try {
        const error = await failure(client.executePrepared(ONE_MARKER, [2]));
        // Unlike executeMany(), it never discards on a refused ROLLBACK, so the
        // destroy() fallback must not count an outcome here either.
        assertOutcome(error, false);
        assert.equal((error as CubridErrorDetails).code, -1);
        await client.query(STATEMENT("next"));
        assert.equal(cas.requests.length, 1);
      } finally {
        await client.close();
      }
    },
  );
});

// ---------------------------------------------------------------------------
// destroy() between a reply too damaged to read and the discard of its session (#377)
// ---------------------------------------------------------------------------

/** A reply to `functionCode`, whatever it holds. */
const replyTo =
  (functionCode: number) =>
  (request: Buffer): boolean =>
    request[0] === functionCode;

/** The handle and the start of an INSERT's PREPARE_AND_EXECUTE reply, cut short. */
const DAMAGED_INSERT = INSERT_OK.subarray(0, 12);

test("a damaged statement reply is true when destroy() runs before it is read", async () => {
  await withCas([[DAMAGED_INSERT]], async (cas) => {
    await withDestroyAfterReply(replyTo(CASFunctionCode.PREPARE_AND_EXECUTE), async (arm) => {
      const client = clientFor(cas.port);
      try {
        arm(client);
        assertOutcome(await failure(client.execute(STATEMENT("damaged"))), true);
        assert.deepEqual(cas.requests, [[CASFunctionCode.PREPARE_AND_EXECUTE]]);
        assert.equal(cas.sent("damaged"), 1);
      } finally {
        await client.close();
      }
    });
  });
});

test("a damaged statement reply is true when destroy() runs before its exchange resumes", async () => {
  await withCas([[DAMAGED_INSERT]], async (cas) => {
    const proto = CASConnection.prototype;
    const recv = proto.recv;
    let armed: { destroy(): void } | null = null;
    // The whole reply has been read, so destroy() cut off nothing: only the
    // code that reads the reply has yet to run.
    proto.recv = async function (this: CASConnection) {
      const reply = await recv.call(this);
      const client = armed;
      armed = null;
      client?.destroy();
      return reply;
    };
    const client = clientFor(cas.port);
    try {
      armed = client;
      assertOutcome(await failure(client.execute(STATEMENT("damaged"))), true);
      assert.deepEqual(cas.requests, [[CASFunctionCode.PREPARE_AND_EXECUTE]]);
    } finally {
      proto.recv = recv;
      await client.close();
    }
  });
});

test("a damaged GET_LAST_INSERT_ID reply is true when destroy() runs before it is read", async () => {
  await withCas([[serverError(-493, "Syntax error"), Buffer.from([0])]], async (cas) => {
    await withDestroyAfterReply(replyTo(CASFunctionCode.GET_LAST_INSERT_ID), async (arm) => {
      const client = clientFor(cas.port);
      try {
        await client.beginTransaction();
        // A failed statement leaves the session's insert id unknown, so the next INSERT reads it first.
        assertOutcome(await failure(client.query("SELEC 1")), false);
        arm(client);
        assertOutcome(await failure(client.execute(STATEMENT("never"))), true);
        assert.deepEqual(cas.requests, [
          [CASFunctionCode.PREPARE_AND_EXECUTE, CASFunctionCode.GET_LAST_INSERT_ID],
        ]);
        assert.equal(cas.sent("never"), 0);
      } finally {
        await client.close();
      }
    });
  });
});

// ---------------------------------------------------------------------------
// CALL and EVALUATE: the CAS sends the value, and commits, only on a FETCH
// ---------------------------------------------------------------------------

const PREPARE = 2;
const EXECUTE = 3;
const PREPARE_AND_EXECUTE = 41;
const FETCH = 8;
const LOB_READ = 37;
const CLOSE_REQ_HANDLE = 6;
const END_TRAN = 1;
const CALL = "CALL add_row(7)";

/**
 * The replies to a CALL: handle 1, one column without a type, one tuple, no rows.
 * `later` holds the types of the statements after it in the same text.
 */
function callReply(statementType: number, columnType = 0, later: number[] = []) {
  const int = (value: number): Buffer => {
    const out = Buffer.alloc(4);
    out.writeInt32BE(value, 0);
    return out;
  };
  const text = (value: string): Buffer =>
    Buffer.concat([int(value.length + 1), Buffer.from(`${value}\0`)]);
  const prepared = Buffer.concat([
    int(1), // query handle
    int(0), // result cache lifetime
    Buffer.from([statementType]),
    int(0), // bind count
    Buffer.from([0]), // not updatable
    int(1), // one column
    Buffer.from([columnType]), // NULL by default; the value states its own either way
    Buffer.alloc(6), // scale and precision
    text("v"),
    text("v"),
    text(""),
    Buffer.from([0]), // nullable
    text(""),
    Buffer.alloc(7),
  ]);
  const executed = Buffer.concat([
    int(1), // total tuple count
    Buffer.from([0]), // cache reusable
    int(1 + later.length), // result count
    ...[statementType, ...later].map((type) =>
      Buffer.concat([Buffer.from([type]), int(1), Buffer.alloc(16)]),
    ),
    Buffer.alloc(5), // includes_column_info and shard_id
  ]);
  return { prepared, executed, both: Buffer.concat([prepared, executed]) };
}

/** A FETCH reply with one cell that states its own type. */
function valueReply(type: number, value: Buffer): Buffer {
  const head = Buffer.alloc(8 + 12 + 4);
  head.writeInt32BE(1, 4); // tuple count, after the response code
  head.writeInt32BE(1, 8); // row index, then an OID of eight bytes
  head.writeInt32BE(value.length + 2, 20);
  return Buffer.concat([head, Buffer.from([0x80, type]), value]);
}

const SEVEN = valueReply(8, Buffer.from([0, 0, 0, 7]));
const inTran = (reply: Buffer) => ({ casInfo: CAS_INFO, reply });
const outTran = (reply: Buffer) => ({ casInfo: CAS_INFO_OUT_TRAN, reply });

for (const [name, statementType] of [
  ["CALL", 24],
  ["CALL_SP", 0x7e],
  ["EVALUATE", 14],
] as const) {
  test(`call: query() and stream() of ${name} return the value the server commits with`, async () => {
    const script = [inTran(callReply(statementType).both), outTran(SEVEN)];
    await withCas([[...script, OK, ...script]], async (cas) => {
      const db = clientFor(cas.port);
      assert.deepEqual(await db.query(CALL), [{ v: 7 }]);
      const streamed: unknown[] = [];
      for await (const row of db.stream(CALL)) {
        streamed.push(row);
      }
      assert.deepEqual(streamed, [{ v: 7 }]);
      const once = [PREPARE_AND_EXECUTE, FETCH, CLOSE_REQ_HANDLE];
      assert.deepEqual(
        cas.requests[0]?.filter((code) => code !== 32),
        [...once, ...once],
      );
      await db.close();
    });
  });
}

test("call: a value states its own type when its column has one too", async () => {
  const script = [inTran(callReply(24, 8).both), outTran(SEVEN)];
  await withCas([[...script, OK, ...script]], async (cas) => {
    const db = clientFor(cas.port);
    assert.deepEqual(await db.query(CALL), [{ v: 7 }]);
    for await (const row of db.stream(CALL)) {
      assert.deepEqual(row, { v: 7 });
    }
    await db.close();
  });
});

test("call: a refused COMMIT is rolled back, or its session is dropped", async () => {
  const before = [inTran(callReply(24).both), inTran(SEVEN), inTran(serverError(-10, "refused"))];
  const next = [inTran(callReply(24).both), outTran(SEVEN)];
  const ends = (requests: number[] | undefined) =>
    requests?.filter((code) => code === END_TRAN).length;

  await withCas([[...before, outTran(OK), OK, ...next]], async (cas) => {
    const db = clientFor(cas.port);
    assertOutcome(await failure(db.query(CALL)), false);
    assert.equal(ends(cas.requests[0]), 2);
    await db.close();
  });
  await withCas([[...before, inTran(serverError(-10, "refused"))], next], async (cas) => {
    const db = clientFor(cas.port);
    assertOutcome(await failure(db.query(CALL)), true);
    assert.deepEqual(await db.query(CALL), [{ v: 7 }]);
    assert.equal(cas.requests.length, 2, "the next statement ran on the open transaction");
    await db.close();
  });
});

for (const [name, statementType] of [
  ["CALL", 24],
  ["EVALUATE", 14],
] as const) {
  test(`call: ${name} that the server has already committed is not fetched`, async () => {
    // CUBRID answers `CALL ...; INSERT ...` like this, and refuses a FETCH after it.
    const committed = outTran(callReply(statementType).both);
    const refused = outTran(serverError(-1012, "closed"));
    const run = {
      query: (db: ReturnType<typeof clientFor>) => db.query(CALL),
      stream: async (db: ReturnType<typeof clientFor>) => {
        const rows: unknown[] = [];
        for await (const row of db.stream(CALL)) {
          rows.push(row);
        }
        return rows;
      },
    };
    for (const call of Object.values(run)) {
      await withCas([[committed, refused]], async (cas) => {
        const db = clientFor(cas.port);
        assert.deepEqual(await call(db), []);
        assert.ok(!cas.requests[0]?.includes(FETCH));
        await db.close();
      });
    }
  });
}

test("call: a CALL that the same text rolled back is not fetched", async () => {
  // CUBRID answers `CALL ...; ROLLBACK` like this. A FETCH after it can read the
  // result of a later statement, as SEVEN stands for here.
  const reply = inTran(callReply(24, 0, [16]).both);
  await withCas([[reply, outTran(OK), OK, reply, outTran(OK)]], async (cas) => {
    const db = clientFor(cas.port);
    assert.deepEqual(await db.query(CALL), []);
    for await (const row of db.stream(CALL)) {
      assert.fail(`unexpected row ${JSON.stringify(row)}`);
    }
    const sent = cas.requests[0]?.filter((code) => code !== 32 && code !== CLOSE_REQ_HANDLE);
    assert.deepEqual(sent, [PREPARE_AND_EXECUTE, END_TRAN, PREPARE_AND_EXECUTE, END_TRAN]);
    await db.close();
  });
  await withCas([[reply, inTran(SEVEN)]], async (cas) => {
    const db = clientFor(cas.port);
    await db.beginTransaction();
    assert.deepEqual(await db.query(CALL), []);
    assert.ok(!cas.requests[0]?.includes(FETCH));
    db.destroy();
  });
});

test("call: LOB content that is refused after the commit does not undo the CALL", async () => {
  const locator = Buffer.from("file:x\0");
  const handle = Buffer.alloc(16);
  handle.writeInt32BE(33, 0); // BLOB
  handle.writeBigInt64BE(200n, 4);
  handle.writeInt32BE(locator.length, 12);
  const value = outTran(valueReply(23, Buffer.concat([handle, locator])));
  await withCas([[inTran(callReply(24).both), value]], async (cas) => {
    const db = clientFor(cas.port, { maxLobBytes: 100 });
    assertOutcome(await failure(db.query(CALL)), false);
    assert.ok(!cas.requests[0]?.includes(END_TRAN), "the server had committed the CALL");
    await db.close();
  });

  // A prepared method reads the content first, so it can still roll the CALL back.
  const { prepared, executed } = callReply(24);
  const open = inTran(value.reply);
  await withCas([[inTran(prepared), inTran(executed), open, OK, outTran(OK)]], async (cas) => {
    const db = clientFor(cas.port, { maxLobBytes: 100 });
    assertOutcome(await failure(db.queryPrepared(CALL, [])), false);
    const sent = [PREPARE, EXECUTE, FETCH, CLOSE_REQ_HANDLE, END_TRAN];
    assert.deepEqual(cas.requests[0], sent);
    await db.close();
  });
});

test("call: execute() of a CALL that cannot be ended does not keep its session", async () => {
  const refused = inTran(serverError(-10, "refused"));
  const first = [inTran(callReply(24).both), refused, inTran(OK), refused]; // COMMIT, CLOSE_REQ, ROLLBACK
  await withCas([first, [inTran(callReply(24).both), outTran(SEVEN)]], async (cas) => {
    const db = clientFor(cas.port);
    assertOutcome(await failure(db.execute(CALL)), true);
    assert.deepEqual(await db.query(CALL), [{ v: 7 }]);
    assert.equal(cas.requests.length, 2, "the next statement ran on the open transaction");
    await db.close();
  });
});

test("call: destroy() between the value and its COMMIT is an error", async (t) => {
  await withCas([[inTran(callReply(24).both), inTran(SEVEN)]], async (cas) => {
    const db = clientFor(cas.port);
    afterReply(t, FETCH, () => db.destroy());
    assertOutcome(await failure(db.query(CALL)), false);
    assert.deepEqual(cas.requests[0], [PREPARE_AND_EXECUTE, FETCH]);
  });
});

test("call: a transaction still open after the value is committed", async () => {
  await withCas([[inTran(callReply(24).both), inTran(SEVEN), outTran(OK)]], async (cas) => {
    const db = clientFor(cas.port);
    assert.deepEqual(await db.query(CALL), [{ v: 7 }]);
    assert.deepEqual(cas.requests[0]?.slice(0, 3), [PREPARE_AND_EXECUTE, FETCH, END_TRAN]);
    await db.close();
  });
});

test("call: a prepared stream yields the value only after its COMMIT", async () => {
  const { prepared, executed } = callReply(24);
  const before = [inTran(prepared), inTran(executed), inTran(SEVEN)];
  const refused = inTran(serverError(-10, "refused"));
  await withCas(
    [
      [...before, outTran(OK)],
      [...before, refused],
    ],
    async (cas) => {
      const first = async () => {
        const db = clientFor(cas.port);
        const stream = db.stream(CALL, [], { binding: "prepared" });
        try {
          return await stream[Symbol.asyncIterator]().next();
        } finally {
          await db.close();
        }
      };
      assert.deepEqual(await first(), { done: false, value: { v: 7 } });
      assertOutcome(await failure(first()), false);
      for (const requests of cas.requests) {
        assert.deepEqual(requests.slice(0, 4), [PREPARE, EXECUTE, FETCH, END_TRAN]);
      }
    },
  );
});

test("call: a prepared CALL that cannot be rolled back does not keep its session", async () => {
  const { prepared, executed } = callReply(24);
  const refused = inTran(serverError(-10, "refused"));
  const next = [inTran(callReply(24).both), outTran(SEVEN)];
  const run = {
    queryPrepared: (db: ReturnType<typeof clientFor>) => db.queryPrepared(CALL, []),
    "prepared stream": async (db: ReturnType<typeof clientFor>) => {
      for await (const _row of db.stream(CALL, [], { binding: "prepared" })) {
        // The value is never handed over.
      }
    },
  };
  for (const [name, call] of Object.entries(run)) {
    for (const [replies, unknown] of [
      [[refused, inTran(OK), refused], false], // FETCH, CLOSE_REQ, ROLLBACK
      [[inTran(SEVEN), refused, inTran(OK), refused], true], // the same with a COMMIT
    ] as const) {
      const first = [inTran(prepared), inTran(executed), ...replies];
      await withCas([first, next], async (cas) => {
        const db = clientFor(cas.port);
        assertOutcome(await failure(call(db)), unknown);
        assert.deepEqual(await db.query(CALL), [{ v: 7 }]);
        assert.equal(cas.requests.length, 2, `${name}: the open transaction was reused`);
        await db.close();
      });
    }
  }
});

/** Runs `then` after every reply to a request with this function code. */
function afterReply(t: TestContext, code: number, then: (count: number) => void): void {
  const proto = CASConnection.prototype;
  const send = proto.sendAndRecvOnSession;
  let count = 0;
  t.after(() => {
    proto.sendAndRecvOnSession = send;
  });
  proto.sendAndRecvOnSession = async function (this: CASConnection, ...args) {
    const reply = await send.apply(this, args);
    if (args[2][0] === code) {
      count += 1;
      then(count);
    }
    return reply;
  };
}

test("call: destroy() after a refused COMMIT and ROLLBACK leaves the outcome unknown", async (t) => {
  const refused = inTran(serverError(-10, "refused"));
  const script = [inTran(callReply(24).both), inTran(SEVEN), refused, refused];
  await withCas([script], async (cas) => {
    const db = clientFor(cas.port);
    afterReply(t, END_TRAN, (count) => {
      if (count === 2) {
        db.destroy();
      }
    });
    assertOutcome(await failure(db.query(CALL)), true);
  });
});

test("call: an aborted stream stops after the LOB reply in flight", async (t) => {
  const locator = Buffer.from("file:x\0");
  const handle = Buffer.alloc(16);
  handle.writeInt32BE(33, 0); // BLOB
  handle.writeBigInt64BE(200_000n, 4);
  handle.writeInt32BE(locator.length, 12);
  const count = Buffer.alloc(4);
  count.writeInt32BE(80_000, 0);
  const chunk = Buffer.concat([count, Buffer.alloc(80_000)]);
  const script: Step[] = [
    inTran(callReply(24).both),
    outTran(valueReply(23, Buffer.concat([handle, locator]))),
    outTran(chunk),
    STALL,
  ];
  await withCas([script], async (cas) => {
    const db = clientFor(cas.port, { readTimeout: 2_000 });
    const controller = new AbortController();
    const reason = new Error("enough");
    afterReply(t, LOB_READ, () => controller.abort(reason));
    const read = async () => {
      for await (const _row of db.stream(CALL, [], { signal: controller.signal })) {
        // The value is never complete.
      }
    };
    assert.equal(await failure(read()), reason);
    assert.equal(cas.requests[0]?.filter((code) => code === LOB_READ).length, 1);
    await db.close();
  });
});

test("call: a value without a decoder leaves no row, and the work is committed", async () => {
  const object = valueReply(19, Buffer.alloc(8));
  await withCas([[inTran(callReply(24).both), inTran(object), outTran(OK)]], async (cas) => {
    const db = clientFor(cas.port);
    assert.deepEqual(await db.query(CALL), []);
    assert.deepEqual(cas.requests[0]?.slice(0, 3), [PREPARE_AND_EXECUTE, FETCH, END_TRAN]);
    await db.close();
  });
});

test("call: a refused FETCH rolls back, and the outcome is known", async () => {
  await withCas(
    [[inTran(callReply(24).both), inTran(serverError(-10, "refused")), outTran(OK)]],
    async (cas) => {
      const db = clientFor(cas.port);
      assertOutcome(await failure(db.query(CALL)), false);
      assert.deepEqual(cas.requests[0]?.slice(0, 3), [PREPARE_AND_EXECUTE, FETCH, END_TRAN]);
      assert.equal(cas.sent(CALL), 1);
      await db.close();
    },
  );
});

for (const [name, script] of [
  ["a lost FETCH reply", [CLOSE]],
  ["a FETCH answered with -199", [inTran(serverError(-199, "server lost"))]],
  ["a lost COMMIT reply", [inTran(SEVEN), CLOSE]],
] as const) {
  test(`call: ${name} is true, and the CALL is not sent again`, async () => {
    await withCas([[inTran(callReply(24).both), ...script]], async (cas) => {
      const db = clientFor(cas.port);
      assertOutcome(await failure(db.query(CALL)), true);
      assert.equal(cas.sent(CALL), 1);
      await db.close();
    });
  });
}

// ---------------------------------------------------------------------------
// Several statements in one string: the CAS can leave their transaction open
// ---------------------------------------------------------------------------

const SELECT_TYPE = 21;
const INSERT_TYPE = 20;
const TEXT = "SELECT v FROM t; INSERT INTO t VALUES (1)";
/** `SELECT ...; INSERT ...`: one row to fetch. */
const selectFirst = inTran(callReply(SELECT_TYPE, 0, [INSERT_TYPE]).both);
/** `INSERT ...; SELECT ...`: only the first result is read, and it has no rows. */
const insertFirst = inTran(callReply(INSERT_TYPE, 0, [SELECT_TYPE]).both);

const textRuns = {
  query: (db: ReturnType<typeof clientFor>) => db.query(TEXT),
  stream: async (db: ReturnType<typeof clientFor>) => {
    const rows: unknown[] = [];
    for await (const row of db.stream(TEXT)) {
      rows.push(row);
    }
    return rows;
  },
  "stream left at its last row": async (db: ReturnType<typeof clientFor>) => {
    for await (const row of db.stream(TEXT)) {
      return [row];
    }
    return [];
  },
};
const withoutReleases = (requests: number[] | undefined) =>
  requests?.filter((code) => code !== 32 && code !== CLOSE_REQ_HANDLE);

for (const [name, run] of Object.entries(textRuns)) {
  test(`text: ${name} commits what the server left open, once the rows are read`, async () => {
    await withCas([[selectFirst, inTran(SEVEN), outTran(OK)]], async (cas) => {
      const db = clientFor(cas.port);
      assert.deepEqual(await run(db), [{ v: 7 }]);
      assert.deepEqual(withoutReleases(cas.requests[0]), [PREPARE_AND_EXECUTE, FETCH, END_TRAN]);
      assert.deepEqual(cas.endTypes, [1]);
      await db.close();
    });
    await withCas([[insertFirst, outTran(OK)]], async (cas) => {
      const db = clientFor(cas.port);
      assert.deepEqual(await run(db), []);
      assert.deepEqual(withoutReleases(cas.requests[0]), [PREPARE_AND_EXECUTE, END_TRAN]);
      await db.close();
    });
  });

  test(`text: ${name} rejects when the COMMIT fails, and never sends the text again`, async () => {
    const refused = inTran(serverError(-10, "refused"));
    const before = [selectFirst, inTran(SEVEN)];
    const single = [inTran(callReply(SELECT_TYPE).both), outTran(SEVEN)];
    for (const [replies, unknown] of [
      [[refused, outTran(OK)], false], // the ROLLBACK is answered
      [[refused, refused], true],
      [[CLOSE], true],
      [[inTran(serverError(-199, "server lost"))], true],
    ] as const) {
      await withCas([[...before, ...replies], single], async (cas) => {
        const db = clientFor(cas.port);
        assertOutcome(await failure(run(db)), unknown);
        assert.equal(cas.sent(TEXT), 1);
        assert.equal(withoutReleases(cas.requests[0])?.[2], END_TRAN);
        if (unknown) {
          assert.deepEqual(await db.query("SELECT v FROM t"), [{ v: 7 }]);
          assert.equal(cas.requests.length, 2, "the next statement ran on the open transaction");
        }
        await db.close();
      });
    }
  });

  test(`text: ${name} leaves a transaction of the caller alone`, async () => {
    await withCas([[selectFirst, inTran(SEVEN)]], async (cas) => {
      const db = clientFor(cas.port);
      await db.beginTransaction();
      assert.deepEqual(await run(db), [{ v: 7 }]);
      assert.deepEqual(withoutReleases(cas.requests[0]), [PREPARE_AND_EXECUTE, FETCH]);
      db.destroy();
    });
  });

  test(`text: ${name} of one SELECT sends no COMMIT`, async () => {
    const script = [inTran(callReply(SELECT_TYPE).both), outTran(SEVEN)];
    await withCas([script], async (cas) => {
      const db = clientFor(cas.port);
      assert.deepEqual(await run(db), [{ v: 7 }]);
      assert.deepEqual(withoutReleases(cas.requests[0]), [PREPARE_AND_EXECUTE, FETCH]);
      await db.close();
    });
  });
}

for (const name of ["query", "stream"] as const) {
  test(`text: ${name}() rolls back when the rows cannot be read`, async () => {
    const refused = inTran(serverError(-1012, "closed"));
    await withCas([[selectFirst, refused, outTran(OK)]], async (cas) => {
      const db = clientFor(cas.port);
      assertOutcome(await failure(textRuns[name](db)), false);
      assert.deepEqual(withoutReleases(cas.requests[0]), [PREPARE_AND_EXECUTE, FETCH, END_TRAN]);
      assert.deepEqual(cas.endTypes, [2]);
      await db.close();
    });
  });

  test(`text: ${name}() reports a refused COMMIT after it read LOB content`, async () => {
    const locator = Buffer.from("file:x\0");
    const handle = Buffer.alloc(16);
    handle.writeInt32BE(33, 0); // BLOB
    handle.writeBigInt64BE(1n, 4);
    handle.writeInt32BE(locator.length, 12);
    const lob = inTran(valueReply(23, Buffer.concat([handle, locator])));
    const chunk = inTran(Buffer.from([0, 0, 0, 1, 0x61]));
    const refused = inTran(serverError(-10, "refused"));
    await withCas([[selectFirst, lob, chunk, refused, outTran(OK)]], async (cas) => {
      const db = clientFor(cas.port);
      assertOutcome(await failure(textRuns[name](db)), false);
      const sent = [PREPARE_AND_EXECUTE, FETCH, LOB_READ, END_TRAN, END_TRAN];
      assert.deepEqual(withoutReleases(cas.requests[0]), sent);
      await db.close();
    });
  });
}
