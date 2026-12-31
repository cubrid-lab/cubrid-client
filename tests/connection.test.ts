import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, type Socket as NetSocket, type Server } from "node:net";
import test from "node:test";

import { NativeCubridAdapter } from "../src/adapters/native.js";
import { ConnectionError } from "../src/errors/connection-error.js";
import { ConnectionLostError } from "../src/errors/internal-errors.js";
import { ReadTimeoutError } from "../src/errors/read-timeout-error.js";
import { CASConnection, type CASConnectionConfig } from "../src/protocol/connection.js";
import {
  CAS_MAGIC,
  CAS_PROTOCOL_VERSION,
  CAS_VERSION,
  CASFunctionCode,
  CLIENT_JDBC,
  SIZE_BROKER_INFO,
  SIZE_CAS_INFO,
  SIZE_DATA_LENGTH,
} from "../src/protocol/constants.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: CASConnectionConfig = {
  host: "127.0.0.1",
  port: 0, // overridden per test
  database: "testdb",
  user: "dba",
  password: "",
};

/**
 * Build a valid OpenDatabase response payload.
 * Format: [CAS_INFO:4][responseCode:int32][brokerInfo:8][sessionId:int32]
 */
function buildOpenDbResponse(sessionId: number, serverProtoVersion = 7): Buffer {
  const casInfo = Buffer.from([0x01, 0x02, 0x03, 0x04]);
  const responseCode = Buffer.alloc(4);
  responseCode.writeInt32BE(0, 0); // success

  const brokerInfo = Buffer.alloc(SIZE_BROKER_INFO);
  // byte[4] contains the server version (low 6 bits)
  brokerInfo[4] = serverProtoVersion & 0x3f;

  const sessId = Buffer.alloc(4);
  sessId.writeInt32BE(sessionId, 0);

  return Buffer.concat([casInfo, responseCode, brokerInfo, sessId]);
}

/**
 * Frame a response with DATA_LENGTH prefix.
 * The body is [CAS_INFO:4][payload].
 * DATA_LENGTH = body.length - CAS_INFO
 */
function frameResponse(body: Buffer): Buffer {
  const dataLength = body.length - SIZE_CAS_INFO;
  const header = Buffer.alloc(SIZE_DATA_LENGTH);
  header.writeInt32BE(dataLength, 0);
  return Buffer.concat([header, body]);
}

/**
 * Creates a local TCP server that mimics the CUBRID broker.
 * Returns the server and its assigned port.
 */
function createMockBroker(
  handler: (socket: NetSocket) => void,
): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr !== null ? addr.port : 0;
      resolve({ server, port });
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

// ---------------------------------------------------------------------------
// connect() — full handshake
// ---------------------------------------------------------------------------

test("CASConnection connect opens no socket for credentials the broker would cut (#252)", async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    connections += 1;
    socket.destroy();
  });

  try {
    for (const credentials of [
      { password: "p".repeat(32) },
      { user: "u".repeat(33) },
      { database: "testdb\0other" },
    ]) {
      const conn = new CASConnection({ ...DEFAULT_CONFIG, port, ...credentials });
      await assert.rejects(() => conn.connect(), RangeError);
      assert.equal(conn.isConnected, false);
    }
    assert.equal(connections, 0);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect refuses an empty or missing host before opening a socket (#432)", async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    connections += 1;
    socket.destroy();
  });

  try {
    for (const host of ["", undefined]) {
      const conn = new CASConnection({ ...DEFAULT_CONFIG, port, host: host as string });
      await assert.rejects(() => conn.connect(), {
        name: "TypeError",
        message: "host must be a non-empty string.",
      });
      assert.equal(conn.isConnected, false);
    }
    assert.equal(connections, 0);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect — reuse broker socket (newPort=0)", async () => {
  const { server, port } = await createMockBroker((socket) => {
    // Step 1: Read 10-byte ClientInfoExchange
    socket.once("data", (data) => {
      assert.equal(data.length, 10);
      assert.equal((data as Buffer).subarray(0, 5).toString("ascii"), CAS_MAGIC);
      assert.equal(data[5], CLIENT_JDBC);
      assert.equal(data[6], CAS_VERSION);

      // Step 2: Send redirect port = 0 (reuse this socket)
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      // Step 3: Read 628-byte OpenDatabase request
      socket.once("data", (_openDbData) => {
        // Step 4: Send framed OpenDatabase response
        const body = buildOpenDbResponse(99);
        const framed = frameResponse(body);
        socket.write(framed);
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    assert.equal(cas.isConnected, true);
    assert.equal(cas.sessionId, 99);
    assert.ok(cas.protoVersion <= CAS_PROTOCOL_VERSION);
    assert.equal(cas.casInfo.length, SIZE_CAS_INFO);

    await cas.close();
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection accepts connection URL string", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(77)));
      });
    });
  });

  try {
    const cas = new CASConnection(`cubrid://dba:%40pw@127.0.0.1:${port}/testdb`);
    await cas.connect();

    assert.equal(cas.isConnected, true);
    assert.equal(cas.sessionId, 77);

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect — redirect to new port (newPort > 0)", async () => {
  // Create the CAS server that will receive the redirected connection
  const { server: casServer, port: casPort } = await createMockBroker((socket) => {
    // CAS receives the OpenDatabase request directly
    socket.once("data", (_openDbData) => {
      const body = buildOpenDbResponse(42);
      const framed = frameResponse(body);
      socket.write(framed);
    });
  });

  // Create the broker that redirects to casPort
  const { server: broker, port: brokerPort } = await createMockBroker((socket) => {
    socket.once("data", (_data) => {
      // Send redirect port = casPort
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(casPort, 0);
      socket.write(portBuf);
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port: brokerPort });
    await cas.connect();

    assert.equal(cas.isConnected, true);
    assert.equal(cas.sessionId, 42);

    await cas.close();
  } finally {
    await closeServer(broker);
    await closeServer(casServer);
  }
});

test("CASConnection connect — negative redirect port rejects", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(-1, 0); // rejection
      socket.write(portBuf);
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await assert.rejects(
      () => cas.connect(),
      (err: Error) => {
        assert.match(err.message, /broker rejected/);
        return true;
      },
    );
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect — already connected is a no-op", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();
    // Second connect should be a no-op
    await cas.connect();
    assert.equal(cas.isConnected, true);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect — connection timeout", { timeout: 5000 }, async () => {
  // Use a non-routable IP (TEST-NET-1, RFC 5737) that will silently drop packets,
  // causing a real TCP-level timeout.
  const cas = new CASConnection({
    ...DEFAULT_CONFIG,
    host: "192.0.2.1",
    port: 33000,
    connectionTimeout: 200,
  });
  await assert.rejects(
    () => cas.connect(),
    (err: Error) => {
      assert.match(err.message, /timed out|ETIMEDOUT|Failed to connect/i);
      return true;
    },
  );
});

test("CASConnection connect — socket error (ECONNREFUSED)", async () => {
  // Port 19999 — nothing listening
  const cas = new CASConnection({ ...DEFAULT_CONFIG, port: 19999 });
  await assert.rejects(
    () => cas.connect(),
    (err: Error) => {
      assert.match(err.message, /Failed to connect/);
      return true;
    },
  );
});

test("CASConnection connect — error message brackets an IPv6 host", async () => {
  const ipv6 = new CASConnection({ ...DEFAULT_CONFIG, host: "::1", port: 19999 });
  await assert.rejects(
    () => ipv6.connect(),
    (err: Error) => {
      assert.match(err.message, /^Failed to connect to \[::1\]:19999: /);
      return true;
    },
  );
  const ipv4 = new CASConnection({ ...DEFAULT_CONFIG, host: "127.0.0.1", port: 19999 });
  await assert.rejects(
    () => ipv4.connect(),
    (err: Error) => {
      assert.match(err.message, /^Failed to connect to 127\.0\.0\.1:19999: /);
      return true;
    },
  );
});

// ---------------------------------------------------------------------------
// send() / recv() / sendAndRecv()
// ---------------------------------------------------------------------------

test("CASConnection send throws when not connected", async () => {
  const cas = new CASConnection(DEFAULT_CONFIG);
  await assert.rejects(
    () => cas.send(Buffer.alloc(8), Buffer.alloc(4)),
    (err: Error) => {
      assert.match(err.message, /not connected/);
      return true;
    },
  );
});

test("CASConnection recv throws when not connected", async () => {
  const cas = new CASConnection(DEFAULT_CONFIG);
  await assert.rejects(
    () => cas.recv(),
    (err: Error) => {
      assert.match(err.message, /not connected/);
      return true;
    },
  );
});

test("CASConnection sendAndRecv round-trip", async () => {
  const { server, port } = await createMockBroker((socket) => {
    // Handshake
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));

        // Now handle the actual sendAndRecv request
        socket.once("data", (_reqData) => {
          // Build a response: CAS_INFO(4) + payload("OK\0")
          const casInfo = Buffer.from([0x10, 0x20, 0x30, 0x40]);
          const payload = Buffer.from("OK\0", "utf-8");
          const responseBody = Buffer.concat([casInfo, payload]);
          const framed = frameResponse(responseBody);
          socket.write(framed);
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    const result = await cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x01]));
    // sendAndRecv strips CAS_INFO, returns payload only
    assert.equal(result.toString("utf-8"), "OK\0");
    // CAS_INFO should be updated
    assert.deepEqual([...cas.casInfo], [0x10, 0x20, 0x30, 0x40]);

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection recv handles chunked data", async () => {
  const { server, port } = await createMockBroker((socket) => {
    // Handshake
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));

        // Handle sendAndRecv — send response in chunks
        socket.once("data", () => {
          const casInfo = Buffer.from([0x01, 0x02, 0x03, 0x04]);
          const payload = Buffer.from("CHUNKED\0", "utf-8");
          const responseBody = Buffer.concat([casInfo, payload]);
          const dataLen = responseBody.length - SIZE_CAS_INFO;

          const header = Buffer.alloc(4);
          header.writeInt32BE(dataLen, 0);

          // Send header first
          socket.write(header);
          // Send body in 2 chunks with delay
          setTimeout(() => {
            socket.write(responseBody.subarray(0, 4));
            setTimeout(() => {
              socket.write(responseBody.subarray(4));
            }, 10);
          }, 10);
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    const result = await cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x01]));
    assert.equal(result.toString("utf-8"), "CHUNKED\0");

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection recv rejects on socket close", async () => {
  const { server, port } = await createMockBroker((socket) => {
    // Handshake
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));

        // When next request arrives, close the socket
        socket.once("data", () => {
          socket.destroy();
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    await assert.rejects(
      () => cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x01])),
      (err: Error) => {
        assert.match(err.message, /closed|ended/i);
        return true;
      },
    );

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

// ---------------------------------------------------------------------------
// close()
// ---------------------------------------------------------------------------

test("CASConnection close is a no-op when no socket", async () => {
  const cas = new CASConnection(DEFAULT_CONFIG);
  // Should not throw
  await cas.close();
  assert.equal(cas.isConnected, false);
});

test("CASConnection close destroys socket and resets state", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();
    assert.equal(cas.isConnected, true);

    await cas.close();
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection send rejects when remote side closed socket", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));

        // Simulate broker closing socket after handshake (KEEP_CONNECTION=AUTO)
        setTimeout(() => socket.destroy(), 20);
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();
    assert.equal(cas.isConnected, true);

    // Wait for server to close the socket
    await new Promise((r) => setTimeout(r, 100));

    // send() should reject because socket is dead
    await assert.rejects(
      () => cas.send(Buffer.alloc(8), Buffer.from([0x01])),
      (err: Error) => {
        assert.match(err.message, /closed by the remote side/);
        assert.ok(err instanceof ConnectionLostError);
        return true;
      },
    );

    // close() should not throw
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection close does not crash when socket already dead", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));

        // Broker closes socket immediately
        setTimeout(() => socket.destroy(), 10);
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    // Wait for broker to kill socket
    await new Promise((r) => setTimeout(r, 80));

    // close() must not throw even though socket is dead
    await cas.close();
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

// ---------------------------------------------------------------------------
// recvExact — buffered data path
// ---------------------------------------------------------------------------

test("CASConnection recvExact resolves from buffered data", async () => {
  const { server, port } = await createMockBroker((socket) => {
    // Handshake
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        const body = buildOpenDbResponse(1);
        socket.write(frameResponse(body));

        // Send two responses concatenated (simulates buffered data)
        socket.once("data", () => {
          // Response 1
          const casInfo1 = Buffer.from([0x01, 0x02, 0x03, 0x04]);
          const payload1 = Buffer.from("FIRST\0", "utf-8");
          const body1 = Buffer.concat([casInfo1, payload1]);

          // Response 2
          const casInfo2 = Buffer.from([0x05, 0x06, 0x07, 0x08]);
          const payload2 = Buffer.from("SECOND\0", "utf-8");
          const body2 = Buffer.concat([casInfo2, payload2]);

          const framed1 = frameResponse(body1);
          const framed2 = frameResponse(body2);

          // Send both concatenated — tests the buffered data path
          socket.write(Buffer.concat([framed1, framed2]));
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    // First send+recv
    await cas.send(Buffer.alloc(8), Buffer.from([0x01]));
    const result1 = await cas.recv();
    // result1 = CAS_INFO + payload
    const payload1 = result1.subarray(SIZE_CAS_INFO).toString("utf-8");
    assert.equal(payload1, "FIRST\0");

    // Second recv (from buffered data)
    const result2 = await cas.recv();
    const payload2 = result2.subarray(SIZE_CAS_INFO).toString("utf-8");
    assert.equal(payload2, "SECOND\0");

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

// ---------------------------------------------------------------------------
// Getters
// ---------------------------------------------------------------------------

test("CASConnection default getter values before connect", () => {
  const cas = new CASConnection(DEFAULT_CONFIG);
  assert.equal(cas.isConnected, false);
  assert.equal(cas.sessionId, 0);
  assert.equal(cas.protoVersion, 1);
  assert.equal(cas.casInfo.length, SIZE_CAS_INFO);
});

// ---------------------------------------------------------------------------
// Concurrency serialization (issue #39)
//
// A single CASConnection is shared across concurrent queries. Without a
// per-instance FIFO queue, overlapping sendAndRecv/connect/close calls race
// on the shared socket / receiveBuffer / CAS_INFO state, corrupting the wire
// protocol. These tests pin the serialization guarantees.
// ---------------------------------------------------------------------------

/** Frame a response whose payload is `text` and whose CAS_INFO stays ACTIVE. */
function frameTextResponse(text: string): Buffer {
  const casInfo = Buffer.from([0x01, 0x02, 0x03, 0x04]); // [0]!=0 => not INACTIVE
  const payload = Buffer.from(`${text}\0`, "utf-8");
  return frameResponse(Buffer.concat([casInfo, payload]));
}

test("CASConnection serializes concurrent sendAndRecv in FIFO order", async () => {
  let arrival = 0;
  const { server, port } = await createMockBroker((socket) => {
    // Handshake
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(1)));

        // Respond to each request with its server-side arrival index. The
        // first response is delayed the most: if the client failed to
        // serialize, requests 2 and 3 would be written before response 1
        // was read and the responses would be consumed out of order.
        socket.on("data", () => {
          const n = ++arrival;
          const delay = Math.max(0, 60 - n * 25);
          setTimeout(() => socket.write(frameTextResponse(String(n))), delay);
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    const results = await Promise.all([
      cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x01])),
      cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x02])),
      cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x03])),
    ]);

    // Each launched op must receive the response for its own turn: op #i
    // is the i-th request the server sees, and gets payload "i".
    assert.deepEqual(
      results.map((r) => r.toString("utf-8").replace(/\0$/, "")),
      ["1", "2", "3"],
    );

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection concurrent first-use connect() opens exactly one socket", async () => {
  let connectionCount = 0;
  const { server, port } = await createMockBroker((socket) => {
    connectionCount += 1;
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(1)));
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });

    // Fire concurrent first-use connects (the native adapter's first-query
    // race). The FIFO queue plus idempotent connectUnlocked() must collapse
    // these into a single physical broker connection.
    await Promise.all([cas.connect(), cas.connect(), cas.connect()]);

    assert.equal(cas.isConnected, true);
    assert.equal(connectionCount, 1);

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection close() waits for an in-flight sendAndRecv", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(1)));

        // Delay the request response so close() is enqueued while the
        // sendAndRecv is still in flight.
        socket.once("data", () => {
          setTimeout(() => socket.write(frameTextResponse("INFLIGHT")), 60);
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    // Launch the query, then request close() without awaiting the query.
    const queryPromise = cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x01]));
    const closePromise = cas.close();

    // The in-flight query must complete cleanly (close did NOT tear down the
    // socket mid-response); only afterwards does close take effect.
    const result = await queryPromise;
    assert.equal(result.toString("utf-8").replace(/\0$/, ""), "INFLIGHT");

    await closePromise;
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection close() runs its beforeClose hook after an in-flight request", async () => {
  // The query response carries a distinctive CAS_INFO so we can prove, from the
  // connection's own state, that the in-flight sendAndRecv fully applied its
  // response (its final step copies the response CAS_INFO into _casInfo) BEFORE
  // the beforeClose hook ran — i.e. the close frame can never be interleaved
  // into the middle of the in-flight framed request.
  const QUERY_CAS_INFO = [0x11, 0x22, 0x33, 0x44];
  const queryResponse = frameResponse(
    Buffer.concat([Buffer.from(QUERY_CAS_INFO), Buffer.from("DONE\0", "utf-8")]),
  );
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(1)));

        // Respond to the query, delayed, so close() is enqueued while the
        // query is still in flight.
        socket.once("data", () => {
          setTimeout(() => socket.write(queryResponse), 60);
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    // The hook snapshots CAS_INFO at the moment it runs. (Assertions inside the
    // hook are swallowed by close()'s best-effort catch, so we capture here and
    // assert outside.)
    let casInfoAtHook: number[] = [];
    const queryPromise = cas.sendAndRecv(Buffer.alloc(8), Buffer.from([0x01]));
    const closePromise = cas.close(async () => {
      casInfoAtHook = [...cas.casInfo];
    });

    const result = await queryPromise;
    assert.equal(result.toString("utf-8").replace(/\0$/, ""), "DONE");

    await closePromise;
    assert.equal(cas.isConnected, false);

    // If the hook had run before the query completed, CAS_INFO would still hold
    // the OpenDatabase value. Matching the query response proves ordering.
    assert.deepEqual(casInfoAtHook, QUERY_CAS_INFO);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection concurrent close() invokes the hook at most once", async () => {
  let hookCalls = 0;
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(0, 0);
      socket.write(portBuf);

      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(1)));
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    const hook = async (): Promise<void> => {
      hookCalls += 1;
    };
    // The first queued close tears down the socket; the second sees no socket
    // and returns before invoking the hook, so at most one close frame is sent.
    await Promise.all([cas.close(hook), cas.close(hook)]);

    assert.equal(cas.isConnected, false);
    assert.equal(hookCalls, 1);
  } finally {
    await closeServer(server);
  }
});

// ---------------------------------------------------------------------------
// Frame validation (#107)
// ---------------------------------------------------------------------------

function frameHeader(dataLength: number): Buffer {
  const header = Buffer.alloc(SIZE_DATA_LENGTH);
  header.writeInt32BE(dataLength, 0);
  return header;
}

/** Complete the handshake, then pass each later request to `onRequest`. */
function brokerWith(onRequest: (socket: NetSocket, requestIndex: number) => void) {
  return createMockBroker((socket) => {
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(1)));
        let requestIndex = 0;
        socket.on("data", () => onRequest(socket, requestIndex++));
      });
    });
    socket.on("error", () => {});
  });
}

const REQUEST_HEADER = Buffer.alloc(8);
const REQUEST_PAYLOAD = Buffer.from([0x01]);
const CAS_INFO = Buffer.from([0x01, 0x02, 0x03, 0x04]);

test("a CAS that goes away during a request is reported as a lost connection", async () => {
  for (const [end, message] of [
    [(socket: NetSocket) => socket.end(), /ended while reading/],
    [(socket: NetSocket) => socket.destroy(), /(ended|closed) while reading/],
    [(socket: NetSocket) => socket.resetAndDestroy(), /ECONNRESET/],
  ] as const) {
    const { server, port } = await brokerWith((socket) => end(socket));

    try {
      const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
      await cas.connect();

      await assert.rejects(cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD), (error: Error) => {
        assert.ok(error instanceof ConnectionLostError);
        assert.match(error.message, message);
        return true;
      });
    } finally {
      await closeServer(server);
    }
  }
});

test("a corrupt frame is not reported as a lost connection", async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameHeader(-1)));

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    await assert.rejects(cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD), (error: Error) => {
      assert.ok(!(error instanceof ConnectionLostError));
      return true;
    });
  } finally {
    await closeServer(server);
  }
});

test("CASConnection rejects a negative frame length and retires the socket", async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameHeader(-1)));

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    await assert.rejects(
      cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD),
      /Invalid CAS frame length -1/,
    );
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection rejects a frame over the limit without waiting for its body", async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameHeader(17)));

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxFrameLength: 16 });
    await cas.connect();

    await assert.rejects(
      cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD),
      /reply of 17 bytes is over the maxReplyBytes limit of 16 bytes/,
    );
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection rejects an oversized OpenDatabase frame", async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => socket.write(frameHeader(0x7fffffff)));
    });
    socket.on("error", () => {});
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await assert.rejects(
      cas.connect(),
      /reply of 2147483647 bytes is over the maxReplyBytes limit of 1073741824 bytes/,
    );
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection accepts a frame of exactly the limit", async () => {
  const body = Buffer.alloc(32, 0xab);
  const { server, port } = await brokerWith((socket) => {
    socket.write(frameResponse(Buffer.concat([CAS_INFO, body])));
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxFrameLength: 32 });
    await cas.connect();

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    assert.deepEqual(response, body);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

/** A GET_DB_VERSION reply whose payload is exactly `payloadLength` bytes. */
function versionReply(payloadLength: number): Buffer {
  const payload = Buffer.alloc(payloadLength);
  payload.write("11.4.0.0001", SIZE_DATA_LENGTH, "latin1");
  return frameResponse(Buffer.concat([CAS_INFO, payload]));
}

test("maxReplyBytes: a reply of exactly the limit is read and the session is kept (#251)", async () => {
  const limit = 1024 * 1024;
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    connections += 1;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(connections)));
        socket.on("data", () => socket.write(versionReply(limit)));
      });
    });
  });

  try {
    const adapter = new NativeCubridAdapter({ ...DEFAULT_CONFIG, port, maxReplyBytes: limit });
    assert.equal(await adapter.ping(), "11.4.0.0001");
    assert.equal(await adapter.ping(), "11.4.0.0001");
    assert.equal(connections, 1);
    await adapter.close();
  } finally {
    await closeServer(server);
  }
});

test("maxReplyBytes: a reply one byte over the limit closes the session, which is never reused (#251)", async () => {
  const limit = 1024 * 1024;
  let connections = 0;
  const closed: number[] = [];
  const { server, port } = await createMockBroker((socket) => {
    const connection = ++connections;
    socket.on("error", () => {});
    socket.on("close", () => closed.push(connection));
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(connection)));
        socket.on("data", () => {
          if (connection === 1) {
            // Only part of the over-limit body: the client must not wait for the rest.
            socket.write(versionReply(limit + 1).subarray(0, 64 * 1024));
          } else {
            socket.write(versionReply(32));
          }
        });
      });
    });
  });

  try {
    // A client that waited for the rest of the reply would time out instead.
    const adapter = new NativeCubridAdapter({
      ...DEFAULT_CONFIG,
      port,
      maxReplyBytes: limit,
      readTimeout: 2000,
    });
    await assert.rejects(adapter.ping(), (error: Error) => {
      assert.ok(error instanceof ConnectionError);
      assert.ok(!(error.cause instanceof ConnectionLostError));
      assert.match(
        String((error.cause as Error).message),
        /reply of 1048577 bytes is over the maxReplyBytes limit of 1048576 bytes, so the connection was closed/,
      );
      return true;
    });
    const deadline = Date.now() + 5000;
    while (!closed.includes(1)) {
      assert.ok(Date.now() < deadline, "the client kept the over-limit socket open");
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    // The next request opens a new session; nothing of the rejected reply leaks into it.
    assert.equal(await adapter.ping(), "11.4.0.0001");
    assert.equal(connections, 2);
    await adapter.close();
  } finally {
    await closeServer(server);
  }
});

test("an over-limit reply to the CHECK_CAS probe replaces the session before the request (#251)", async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    const connection = ++connections;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(connection)));
        let request = 0;
        socket.on("data", () => {
          const index = request++;
          if (connection === 2) {
            socket.write(frameResponse(CAS_INFO));
          } else if (index === 0) {
            // OUT_TRAN, so the next request is preceded by a CHECK_CAS probe.
            socket.write(frameResponse(Buffer.from([0x00, 0x02, 0x03, 0x04])));
          } else {
            socket.write(Buffer.concat([frameHeader(17), CAS_INFO]));
          }
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxFrameLength: 16 });
    await cas.connect();
    await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    assert.equal(response.length, 0);
    assert.equal(cas.sessionId, 2);
    assert.equal(connections, 2);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("an over-limit reply while the session settings are sent leaves no session (#251)", async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameHeader(17)));

  try {
    const cas = new CASConnection({
      ...DEFAULT_CONFIG,
      port,
      maxFrameLength: 16,
      sessionParameters: SESSION_PARAMETERS,
    });
    await assert.rejects(cas.connect(), (error: Error) => {
      assert.match(error.message, /session settings could not be applied/);
      assert.match(String((error.cause as Error).message), /over the maxReplyBytes limit of 16/);
      return true;
    });
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection accepts a zero-length frame as CAS_INFO only", async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameResponse(CAS_INFO)));

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    assert.equal(response.length, 0);
    assert.equal(cas.isConnected, true);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection reassembles a frame split across many writes", async () => {
  const body = Buffer.alloc(4096, 0x5a);
  const framed = frameResponse(Buffer.concat([CAS_INFO, body]));
  const { server, port } = await brokerWith((socket) => {
    socket.setNoDelay(true);
    let offset = 0;
    const writeNext = (): void => {
      if (offset < framed.length) {
        socket.write(framed.subarray(offset, offset + 512));
        offset += 512;
        setImmediate(writeNext);
      }
    };
    writeNext();
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    assert.deepEqual(response, body);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection rejects a truncated frame and does not reuse the socket", async () => {
  const { server, port } = await brokerWith((socket) => {
    socket.write(frameHeader(100));
    socket.end(CAS_INFO);
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    await assert.rejects(
      cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD),
      /Connection (ended|closed) while reading/,
    );
    assert.equal(cas.isConnected, false);
    await assert.rejects(cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD), /not connected/);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection reconnects cleanly after retiring a socket", async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    const connection = ++connections;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(connection)));
        socket.once("data", () => {
          // Bytes after the bad length must not leak into the next connection.
          socket.write(
            connection === 1 ? Buffer.concat([frameHeader(-5), CAS_INFO]) : frameResponse(CAS_INFO),
          );
        });
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();
    await assert.rejects(cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD), /Invalid CAS frame/);

    await cas.connect();
    assert.equal(cas.sessionId, 2);
    await new Promise((resolve) => setImmediate(resolve));

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    assert.equal(response.length, 0);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("CASConnection sends requests after a broker redirect", async () => {
  const { server: casServer, port: casPort } = await createMockBroker((socket) => {
    socket.once("data", () => {
      socket.write(frameResponse(buildOpenDbResponse(42)));
      socket.on("data", () => socket.write(frameResponse(CAS_INFO)));
    });
  });
  const { server: broker, port: brokerPort } = await createMockBroker((socket) => {
    socket.once("data", () => socket.write(frameHeader(casPort)));
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port: brokerPort });
    await cas.connect();
    await new Promise((resolve) => setTimeout(resolve, 20));

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    assert.equal(response.length, 0);
    await cas.close();
  } finally {
    await closeServer(broker);
    await closeServer(casServer);
  }
});

test("bytes the broker sends past the redirect port never answer a read on the CAS socket (#280)", async () => {
  // Every socket used to share one receive buffer, so the broker's stray frame
  // answered OPEN_DATABASE on the CAS socket: session 666 instead of 7.
  const { server: casServer, port: casPort } = await createMockBroker((socket) => {
    socket.once("data", () => socket.write(frameResponse(buildOpenDbResponse(7))));
  });
  const { server: broker, port: brokerPort } = await createMockBroker((socket) => {
    socket.on("error", () => {});
    socket.once("data", () =>
      socket.write(Buffer.concat([frameHeader(casPort), frameResponse(buildOpenDbResponse(666))])),
    );
  });

  const cas = new CASConnection({ ...DEFAULT_CONFIG, port: brokerPort });
  try {
    await cas.connect();
    assert.equal(cas.sessionId, 7);
  } finally {
    // Closes the CAS socket even when the assertion fails, so the servers can close.
    cas.destroy();
    await closeServer(broker);
    await closeServer(casServer);
  }
});

/** CAS_INFO status of a reply: no transaction is open. */
const OUT_TRAN = Buffer.from([0x00, 0x02, 0x03, 0x04]);

/**
 * A broker whose sessions report each CAS request as `session:function code`,
 * and answer it through `onRequest`. The sessions count up from 1.
 */
async function recordingBroker(
  onRequest: (socket: NetSocket, code: number, session: number, frame: Buffer) => void,
): Promise<{ server: Server; port: number; requests: string[] }> {
  const requests: string[] = [];
  let sessions = 0;
  const { server, port } = await createMockBroker((socket) => {
    const session = ++sessions;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(session)));
        socket.on("data", (data) => {
          const code = (data as Buffer)[8]!;
          requests.push(`${session}:${code}`);
          onRequest(socket, code, session, data as Buffer);
        });
      });
    });
  });
  return { server, port, requests };
}

const REQUEST = REQUEST_PAYLOAD[0];
const CHECK_CAS: number = CASFunctionCode.CHECK_CAS;
/** The payload above is 1, which is END_TRAN's code; this one is an ordinary request. */
const STATEMENT = Buffer.from([CASFunctionCode.PREPARE_AND_EXECUTE]);

test("an OUT_TRAN reply keeps the session, verified by one CHECK_CAS before the next request", async () => {
  const replies = [OUT_TRAN, CAS_INFO, CAS_INFO];
  const { server, port, requests } = await recordingBroker((socket, code) => {
    socket.write(frameResponse(code === CHECK_CAS ? CAS_INFO : replies.shift()!));
  });

  try {
    await withConnection(port, async (cas) => {
      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
      // That reply reported a transaction, so the next request needs no probe.
      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

      assert.deepEqual(requests, [
        `1:${REQUEST}`,
        `1:${CHECK_CAS}`,
        `1:${REQUEST}`,
        `1:${REQUEST}`,
      ]);
      assert.equal(cas.connectionGeneration, 1);
    });
  } finally {
    await closeServer(server);
  }
});

test("a session settled by ensureSession() is not probed again by its request", async () => {
  // Even a server that kept reporting OUT_TRAN to CHECK_CAS gets one probe only.
  const { server, port, requests } = await recordingBroker((socket) => {
    socket.write(frameResponse(OUT_TRAN));
  });

  try {
    await withConnection(port, async (cas) => {
      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
      await cas.ensureSession();
      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

      assert.deepEqual(requests, [`1:${REQUEST}`, `1:${CHECK_CAS}`, `1:${REQUEST}`]);
    });
  } finally {
    await closeServer(server);
  }
});

test("an OUT_TRAN reply stays counted through a probe and later replies, unless it answers END_TRAN", async () => {
  const { server, port } = await recordingBroker((socket, code) => {
    socket.write(frameResponse(code === CHECK_CAS ? CAS_INFO : OUT_TRAN));
  });

  try {
    await withConnection(port, async (cas) => {
      await cas.sendAndRecv(REQUEST_HEADER, STATEMENT);
      await cas.ensureSession();

      assert.equal(cas.casInfo[0], 1);
      assert.equal(cas.outOfTransactionReplies, 1);

      await cas.sendAndRecv(REQUEST_HEADER, Buffer.from([CASFunctionCode.END_TRAN]));
      assert.equal(cas.outOfTransactionReplies, 1);
    });
  } finally {
    await closeServer(server);
  }
});

const ERROR_REPLY = Buffer.from("ffffffff0000232700", "hex");

for (const [failure, failProbe] of [
  ["closes the socket", (socket: NetSocket) => socket.destroy()],
  ["resets the socket", (socket: NetSocket) => socket.resetAndDestroy()],
  [
    "answers with an error",
    (socket: NetSocket) => socket.write(frameResponse(Buffer.concat([CAS_INFO, ERROR_REPLY]))),
  ],
  ["sends an impossible frame", (socket: NetSocket) => socket.write(frameHeader(-5))],
  ["stays silent", () => {}],
] as const) {
  test(`a CAS that ${failure} on the probe is replaced before the request is first sent`, {
    timeout: 5000,
  }, async () => {
    const { server, port, requests } = await recordingBroker((socket, code, session) => {
      if (code === CHECK_CAS && session === 1) {
        failProbe(socket);
      } else {
        socket.write(frameResponse(session === 1 ? OUT_TRAN : CAS_INFO));
      }
    });
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, readTimeout: 200 });

    try {
      await cas.connect();
      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

      assert.deepEqual(requests, [`1:${REQUEST}`, `1:${CHECK_CAS}`, `2:${REQUEST}`]);
      assert.equal(cas.connectionGeneration, 2);
      // No statement had an unknown outcome, so nothing queued may be failed.
      assert.equal(cas.failedExchanges, 0);
    } finally {
      await cas.close();
      await closeServer(server);
    }
  });
}

test("the CAS closing right after its reply is noticed without a probe on the dead socket", async () => {
  const { server, port, requests } = await recordingBroker((socket, _code, session) => {
    if (session === 1) {
      socket.end(frameResponse(OUT_TRAN));
    } else {
      socket.write(frameResponse(CAS_INFO));
    }
  });

  try {
    await withConnection(port, async (cas) => {
      await cas.sendAndRecv(REQUEST_HEADER, STATEMENT);
      await new Promise((resolve) => setTimeout(resolve, 50));

      await cas.ensureSession();

      assert.deepEqual(requests, [`1:${STATEMENT[0]}`]);
      assert.equal(cas.connectionGeneration, 2);
      assert.equal(cas.outOfTransactionReplies, 1);
    });
  } finally {
    await closeServer(server);
  }
});

const SET_DB_PARAMETER: number = CASFunctionCode.SET_DB_PARAMETER;
/** A successful SET_DB_PARAMETER reply body: result code 0. */
const SET_OK = Buffer.alloc(4);
const SESSION_PARAMETERS = [
  { parameter: 1, value: 5 },
  { parameter: 2, value: 1500 },
];

/** Parameter and value of a SET_DB_PARAMETER frame: two length-prefixed ints after the code. */
function setParameter(frame: Buffer): string {
  return `${frame.readInt32BE(13)}=${frame.readInt32BE(21)}`;
}

test("session parameters reach each new session before any request, and CHECK_CAS holds its CAS", async () => {
  // SET_DB_PARAMETER replies OUT_TRAN even on a new session, measured on CUBRID 10.2
  // to 11.4, and in that state the CAS may leave. CHECK_CAS is what keeps it.
  const set: string[] = [];
  let statements = 0;
  const { server, port, requests } = await recordingBroker((socket, code, session, frame) => {
    if (code === SET_DB_PARAMETER) {
      set.push(`${session}:${setParameter(frame)}`);
      socket.write(frameResponse(Buffer.concat([OUT_TRAN, SET_OK])));
    } else if (code === CHECK_CAS && session === 1 && statements > 0) {
      socket.destroy();
    } else if (code === CHECK_CAS) {
      socket.write(frameResponse(CAS_INFO));
    } else {
      statements += 1;
      socket.write(frameResponse(OUT_TRAN));
    }
  });
  const cas = new CASConnection({ ...DEFAULT_CONFIG, port, sessionParameters: SESSION_PARAMETERS });

  try {
    await cas.connect();
    await cas.sendAndRecv(REQUEST_HEADER, STATEMENT);
    await cas.sendAndRecv(REQUEST_HEADER, STATEMENT);

    const code = STATEMENT[0];
    assert.deepEqual(requests, [
      `1:${SET_DB_PARAMETER}`,
      `1:${SET_DB_PARAMETER}`,
      `1:${CHECK_CAS}`,
      `1:${code}`,
      `1:${CHECK_CAS}`,
      `2:${SET_DB_PARAMETER}`,
      `2:${SET_DB_PARAMETER}`,
      `2:${CHECK_CAS}`,
      `2:${code}`,
    ]);
    assert.deepEqual(set, ["1:1=5", "1:2=1500", "2:1=5", "2:2=1500"]);
    // Only the two statements count: no transaction can have ended during the setup.
    assert.equal(cas.outOfTransactionReplies, 2);
    assert.equal(cas.failedExchanges, 0);
  } finally {
    await cas.close();
    await closeServer(server);
  }
});

for (const [failure, fail] of [
  [
    "refuses a parameter",
    (socket: NetSocket) => socket.write(frameResponse(Buffer.concat([CAS_INFO, ERROR_REPLY]))),
  ],
  ["closes the socket", (socket: NetSocket) => socket.destroy()],
] as const) {
  test(`a new session that ${failure} is never used`, async () => {
    let statements = 0;
    const { server, port, requests } = await recordingBroker((socket, code, session) => {
      if (code === SET_DB_PARAMETER && session === 2) {
        fail(socket);
      } else if (code === CHECK_CAS && session === 1 && statements > 0) {
        socket.destroy();
      } else if (code === SET_DB_PARAMETER) {
        socket.write(frameResponse(Buffer.concat([OUT_TRAN, SET_OK])));
      } else if (code === CHECK_CAS) {
        socket.write(frameResponse(CAS_INFO));
      } else {
        statements += 1;
        socket.write(frameResponse(OUT_TRAN));
      }
    });
    const cas = new CASConnection({
      ...DEFAULT_CONFIG,
      port,
      sessionParameters: SESSION_PARAMETERS,
    });

    try {
      await cas.connect();
      await cas.sendAndRecv(REQUEST_HEADER, STATEMENT);

      await assert.rejects(
        cas.sendAndRecv(REQUEST_HEADER, STATEMENT),
        /session settings could not be applied/,
      );

      assert.equal(cas.isConnected, false);
      assert.equal(statements, 1);
      assert.equal(requests.at(-1), `2:${SET_DB_PARAMETER}`);
      // That session ran no statement, so whatever waits behind it stays valid.
      assert.equal(cas.failedExchanges, 0);
    } finally {
      await cas.close();
      await closeServer(server);
    }
  });
}

test("a silent CAS during session setup is reported as a read timeout", {
  timeout: 5000,
}, async () => {
  const { server, port } = await recordingBroker(() => {});
  const cas = new CASConnection({
    ...DEFAULT_CONFIG,
    port,
    readTimeout: 100,
    sessionParameters: SESSION_PARAMETERS,
  });

  try {
    await assert.rejects(cas.connect(), ReadTimeoutError);
    assert.equal(cas.isConnected, false);
  } finally {
    await cas.close();
    await closeServer(server);
  }
});

test("setSessionParameters applies to the open session and to every session after it", async () => {
  const set: string[] = [];
  const { server, port, requests } = await recordingBroker((socket, code, session, frame) => {
    if (code === SET_DB_PARAMETER) {
      set.push(`${session}:${setParameter(frame)}`);
    }
    socket.write(
      frameResponse(code === SET_DB_PARAMETER ? Buffer.concat([OUT_TRAN, SET_OK]) : CAS_INFO),
    );
  });

  try {
    await withConnection(port, async (cas) => {
      await cas.setSessionParameters(SESSION_PARAMETERS);
      assert.deepEqual(set, ["1:1=5", "1:2=1500"]);
      assert.equal(requests.at(-1), `1:${CHECK_CAS}`);

      await cas.discardSession(true);
      await cas.ensureSession();
      assert.deepEqual(set, ["1:1=5", "1:2=1500", "2:1=5", "2:2=1500"]);
    });
  } finally {
    await closeServer(server);
  }
});

test("setSessionParameters on a closed connection only records them", async () => {
  const { server, port, requests } = await recordingBroker((socket, code) => {
    socket.write(
      frameResponse(code === SET_DB_PARAMETER ? Buffer.concat([OUT_TRAN, SET_OK]) : CAS_INFO),
    );
  });
  const cas = new CASConnection({ ...DEFAULT_CONFIG, port });

  try {
    // Without parameters a session gets nothing extra, as before.
    await withConnection(port, async (plain) => {
      await plain.sendAndRecv(REQUEST_HEADER, STATEMENT);
    });
    assert.deepEqual(requests, [`1:${STATEMENT[0]}`]);
    requests.length = 0;

    await cas.setSessionParameters(SESSION_PARAMETERS);
    assert.deepEqual(requests, []);

    await cas.connect();
    assert.deepEqual(requests, [
      `2:${SET_DB_PARAMETER}`,
      `2:${SET_DB_PARAMETER}`,
      `2:${CHECK_CAS}`,
    ]);
  } finally {
    await cas.close();
    await closeServer(server);
  }
});

test("setSessionParameters that fails drops the session, so it cannot run with the old values", async () => {
  const { server, port } = await recordingBroker((socket, code) => {
    socket.write(
      frameResponse(code === SET_DB_PARAMETER ? Buffer.concat([CAS_INFO, ERROR_REPLY]) : CAS_INFO),
    );
  });

  try {
    await withConnection(port, async (cas) => {
      await assert.rejects(
        cas.setSessionParameters(SESSION_PARAMETERS),
        /session settings could not be applied/,
      );
      assert.equal(cas.isConnected, false);
    });
  } finally {
    await closeServer(server);
  }
});

test("CASConnection retries a failed connect without inheriting the old socket's death", async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    const connection = ++connections;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(connection === 1 ? frameHeader(-1) : frameResponse(buildOpenDbResponse(2)));
        socket.on("data", () => socket.write(frameResponse(CAS_INFO)));
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await assert.rejects(cas.connect(), /Invalid CAS frame/);
    await cas.connect();
    await new Promise((resolve) => setTimeout(resolve, 20));

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    assert.equal(response.length, 0);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

// ---------------------------------------------------------------------------
// Read timeout (#90)
// ---------------------------------------------------------------------------

const READ_TIMEOUT = 200;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function assertReadTimeout(error: unknown): boolean {
  assert.ok(error instanceof ReadTimeoutError);
  assert.equal(error.timeoutMs, READ_TIMEOUT);
  return true;
}

async function connectWithReadTimeout(port: number): Promise<CASConnection> {
  const cas = new CASConnection({ ...DEFAULT_CONFIG, port, readTimeout: READ_TIMEOUT });
  await cas.connect();
  return cas;
}

test("an unset readTimeout still bounds a handshake the broker never answers, without a retry", {
  timeout: 20000,
}, async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    connections += 1;
    socket.on("error", () => {});
    socket.resume();
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxConnectionRetryCount: 2 });
    const started = Date.now();

    await assert.rejects(cas.connect(), (error: unknown) => {
      assert.ok(error instanceof ReadTimeoutError);
      assert.equal(error.timeoutMs, 10_000);
      return true;
    });

    assert.ok(Date.now() - started >= 9_900);
    assert.equal(connections, 1);
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("the default handshake limit does not apply to later requests", async () => {
  let serverSide: NetSocket | undefined;
  const { server, port } = await brokerWith((socket) => {
    serverSide = socket;
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    const socket = Reflect.get(cas, "socket") as NetSocket & { timeout?: number };
    assert.ok(!socket.timeout);

    const request = cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    const settled = request.then(
      () => undefined,
      () => undefined,
    );
    while (!serverSide) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(!socket.timeout);

    serverSide.destroy();
    await settled;
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("readTimeout rejects and retires the socket when the server stops responding", {
  timeout: 5000,
}, async () => {
  let serverSocketClosed: () => void = () => {};
  const closed = new Promise<void>((resolve) => {
    serverSocketClosed = resolve;
  });
  const { server, port } = await brokerWith((socket) => {
    socket.once("close", serverSocketClosed);
  });

  try {
    const cas = await connectWithReadTimeout(port);
    const started = Date.now();

    await assert.rejects(cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD), assertReadTimeout);

    assert.ok(Date.now() - started >= READ_TIMEOUT - 10);
    assert.equal(cas.isConnected, false);
    await closed;
  } finally {
    await closeServer(server);
  }
});

for (const [name, partial] of [
  ["inside the length prefix", Buffer.from([0x00, 0x00])],
  ["right after the length prefix", frameHeader(100)],
  ["inside the body", Buffer.concat([frameHeader(100), CAS_INFO, Buffer.alloc(10)])],
] as const) {
  test(`readTimeout rejects a frame that stalls ${name}`, { timeout: 5000 }, async () => {
    const { server, port } = await brokerWith((socket) => socket.write(partial));

    try {
      const cas = await connectWithReadTimeout(port);

      await assert.rejects(cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD), assertReadTimeout);
      assert.equal(cas.isConnected, false);
    } finally {
      await closeServer(server);
    }
  });
}

test("readTimeout measures inactivity, so a slow frame that keeps arriving completes", {
  timeout: 5000,
}, async () => {
  const framed = frameResponse(Buffer.concat([CAS_INFO, Buffer.alloc(2, 0xab)]));
  const { server, port } = await brokerWith(async (socket) => {
    for (const byte of framed) {
      socket.write(Buffer.from([byte]));
      await sleep(READ_TIMEOUT / 2);
    }
  });

  try {
    const cas = await connectWithReadTimeout(port);
    const started = Date.now();

    const response = await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

    assert.ok(Date.now() - started > READ_TIMEOUT * 2);
    assert.deepEqual(response, Buffer.alloc(2, 0xab));
    assert.equal(cas.isConnected, true);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("readTimeout does not expire on an idle connection", { timeout: 5000 }, async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameResponse(CAS_INFO)));

  try {
    const cas = await connectWithReadTimeout(port);
    await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.equal((cas as any).socket.timeout, 0);
    await sleep(READ_TIMEOUT * 2);

    assert.equal(cas.isConnected, true);
    await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("readTimeout does not count time spent waiting in the queue", { timeout: 5000 }, async () => {
  const framed = frameResponse(CAS_INFO);
  const { server, port } = await brokerWith(async (socket) => {
    // Each exchange fits the limit, but two in a row do not.
    socket.write(framed.subarray(0, 4));
    await sleep(READ_TIMEOUT * 0.6);
    socket.write(framed.subarray(4));
  });

  try {
    const cas = await connectWithReadTimeout(port);

    await Promise.all([
      cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD),
      cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD),
    ]);

    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("after a readTimeout the queue moves on and queued work is not sent on a new session", {
  timeout: 5000,
}, async () => {
  let connections = 0;
  const requestsByConnection = [0, 0, 0];
  const { server, port } = await createMockBroker((socket) => {
    const connection = ++connections;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(connection)));
        socket.on("data", () => {
          requestsByConnection[connection] = (requestsByConnection[connection] ?? 0) + 1;
          if (connection > 1) {
            socket.write(frameResponse(CAS_INFO));
          }
        });
      });
    });
  });

  try {
    const cas = await connectWithReadTimeout(port);

    const stalled = cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    const queued = cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    const reconnect = cas.connect();
    const afterReconnect = cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

    await assert.rejects(stalled, assertReadTimeout);
    await assert.rejects(queued, /not connected/);
    await reconnect;
    assert.equal((await afterReconnect).length, 0);

    assert.equal(cas.sessionId, 2);
    assert.deepEqual(requestsByConnection, [0, 1, 1]);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("close() queued behind a stalled request finishes after the readTimeout", {
  timeout: 5000,
}, async () => {
  const { server, port } = await brokerWith(() => {});

  try {
    const cas = await connectWithReadTimeout(port);

    const stalled = cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
    const closing = cas.close();

    await assert.rejects(stalled, assertReadTimeout);
    await closing;
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("readTimeout bounds a request the server has stopped reading", {
  timeout: 15000,
}, async () => {
  let serverSocket: NetSocket | undefined;
  const { server, port } = await createMockBroker((socket) => {
    serverSocket = socket;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(1)));
        socket.pause();
      });
    });
  });

  try {
    const cas = await connectWithReadTimeout(port);

    // Larger than the socket buffers, so the write can never finish.
    await assert.rejects(
      cas.sendAndRecv(REQUEST_HEADER, Buffer.alloc(256 * 1024 * 1024)),
      assertReadTimeout,
    );
    assert.equal(cas.isConnected, false);
  } finally {
    serverSocket?.destroy();
    await closeServer(server);
  }
});

test("readTimeout rejects when the broker never sends the redirect port", {
  timeout: 5000,
}, async () => {
  const { server, port } = await createMockBroker((socket) => {
    socket.on("error", () => {});
    socket.resume();
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, readTimeout: READ_TIMEOUT });

    await assert.rejects(cas.connect(), assertReadTimeout);
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("readTimeout rejects when OpenDatabase is never answered, and connect can retry", {
  timeout: 5000,
}, async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    const connection = ++connections;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        if (connection > 1) {
          socket.write(frameResponse(buildOpenDbResponse(connection)));
        }
      });
    });
  });

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, readTimeout: READ_TIMEOUT });

    await assert.rejects(cas.connect(), assertReadTimeout);
    await cas.connect();

    assert.equal(cas.sessionId, 2);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

test("readTimeout bounds the replacement of a CAS that stopped answering", {
  timeout: 5000,
}, async () => {
  let connections = 0;
  const { server, port } = await createMockBroker((socket) => {
    const connection = ++connections;
    socket.on("error", () => {});
    socket.once("data", () => {
      if (connection > 1) {
        return;
      }
      socket.write(Buffer.alloc(4));
      socket.once("data", () => {
        socket.write(frameResponse(buildOpenDbResponse(connection)));
        socket.once("data", () => {
          socket.write(frameResponse(Buffer.from([0x00, 0x02, 0x03, 0x04])));
        });
      });
    });
  });

  try {
    const cas = await connectWithReadTimeout(port);
    await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

    await assert.rejects(cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD), assertReadTimeout);
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

for (const readTimeout of [undefined, 0]) {
  test(`readTimeout ${readTimeout} leaves a silent server waiting, as 1.x did`, {
    timeout: 5000,
  }, async () => {
    let serverSocket: NetSocket | undefined;
    const { server, port } = await brokerWith((socket) => {
      serverSocket = socket;
    });

    try {
      const cas = new CASConnection({
        ...DEFAULT_CONFIG,
        port,
        ...(readTimeout !== undefined && { readTimeout }),
      });
      await cas.connect();

      let settled = false;
      const pending = cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD).finally(() => {
        settled = true;
      });
      await sleep(READ_TIMEOUT * 2);

      assert.equal(settled, false);
      assert.equal(cas.isConnected, true);
      serverSocket?.destroy();
      await assert.rejects(pending, /Connection (ended|closed) while reading/);
    } finally {
      await closeServer(server);
    }
  });
}

test("a readTimeout leaves nothing that keeps the process alive", { timeout: 15000 }, async () => {
  const { server, port } = await brokerWith(() => {});
  const script = `
    import { CASConnection } from "./src/protocol/connection.ts";
    const cas = new CASConnection({
      host: "127.0.0.1", port: ${port}, database: "testdb", user: "dba", password: "",
      readTimeout: ${READ_TIMEOUT},
    });
    await cas.connect();
    await cas.sendAndRecv(Buffer.alloc(8), Buffer.from([1])).catch((error) => {
      console.log(error.name);
    });
  `;

  try {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "--eval", script],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });

    // The script never calls process.exit(), so it only ends once idle.
    const exitCode = await new Promise((resolve) => child.once("exit", resolve));

    assert.equal(exitCode, 0);
    assert.equal(output.trim(), "ReadTimeoutError");
  } finally {
    await closeServer(server);
  }
});

/** Run `use` on a connected CASConnection, then close it even if `use` failed. */
async function withConnection(
  port: number,
  use: (cas: CASConnection) => Promise<void>,
): Promise<void> {
  const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
  await cas.connect();

  try {
    await use(cas);
  } finally {
    await cas.close();
  }
}

test("CASConnection sendAndRecvOnSession stays on a released CAS's socket", async () => {
  const released = Buffer.from([0x00, 0x02, 0x03, 0x04]);
  const { server, port } = await brokerWith((socket) => socket.write(frameResponse(released)));

  try {
    await withConnection(port, async (cas) => {
      await cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);

      const response = await cas.sendAndRecvOnSession(
        cas.connectionGeneration,
        REQUEST_HEADER,
        REQUEST_PAYLOAD,
      );

      assert.notEqual(response, null);
      assert.equal(cas.connectionGeneration, 1);
    });
  } finally {
    await closeServer(server);
  }
});

test("CASConnection sendAndRecvOnSession sends nothing on a replaced session", async () => {
  const requests: number[] = [];
  const { server, port } = await brokerWith((socket, requestIndex) => {
    requests.push(requestIndex);
    socket.write(frameResponse(CAS_INFO));
  });

  try {
    await withConnection(port, async (cas) => {
      const generation = cas.connectionGeneration;
      await cas.discardSession(true);
      await cas.connect();

      const response = await cas.sendAndRecvOnSession(generation, REQUEST_HEADER, REQUEST_PAYLOAD);

      assert.equal(response, null);
      assert.deepEqual(requests, []);
    });
  } finally {
    await closeServer(server);
  }
});

test("CASConnection sendAndRecvOnSession sends nothing after the socket retired", async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameResponse(CAS_INFO)));

  try {
    await withConnection(port, async (cas) => {
      const generation = cas.connectionGeneration;
      await cas.discardSession(true);

      const response = await cas.sendAndRecvOnSession(generation, REQUEST_HEADER, REQUEST_PAYLOAD);

      assert.equal(response, null);
    });
  } finally {
    await closeServer(server);
  }
});

test("CASConnection sendAndRecvOnSession checks the session after queued work", async () => {
  const { server, port } = await brokerWith((socket) => socket.destroy());

  try {
    await withConnection(port, async (cas) => {
      // The request ahead of it fails and retires the socket.
      const failing = cas.sendAndRecv(REQUEST_HEADER, REQUEST_PAYLOAD);
      const queued = cas.sendAndRecvOnSession(
        cas.connectionGeneration,
        REQUEST_HEADER,
        REQUEST_PAYLOAD,
      );

      await assert.rejects(failing);
      assert.equal(await queued, null);
    });
  } finally {
    await closeServer(server);
  }
});

test("CASConnection sendAndRecvOnSession retires the socket when the exchange fails", async () => {
  const { server, port } = await brokerWith((socket) => socket.destroy());

  try {
    await withConnection(port, async (cas) => {
      await assert.rejects(
        cas.sendAndRecvOnSession(cas.connectionGeneration, REQUEST_HEADER, REQUEST_PAYLOAD),
      );

      assert.equal(cas.isConnected, false);
    });
  } finally {
    await closeServer(server);
  }
});

test("CASConnection discardSession drops the socket and allows reconnecting", async () => {
  const { server, port } = await brokerWith((socket) => socket.write(frameResponse(CAS_INFO)));

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await cas.connect();

    await cas.discardSession(true);
    assert.equal(cas.isConnected, false);

    await cas.connect();
    assert.equal(cas.connectionGeneration, 2);
    await cas.close();
  } finally {
    await closeServer(server);
  }
});

// ---------------------------------------------------------------------------
// maxConnectionRetryCount — retries only the TCP connection
// ---------------------------------------------------------------------------

/** A port nothing listens on: bind an ephemeral port, then release it. */
async function closedPort(): Promise<number> {
  const { server, port } = await createMockBroker(() => undefined);
  await closeServer(server);
  return port;
}

/** A broker that counts connections and answers the ClientInfoExchange with `redirect`. */
function countingBroker(redirect: number, onOpenDatabase?: (socket: NetSocket) => void) {
  const counter = { connections: 0 };
  const ready = createMockBroker((socket) => {
    counter.connections += 1;
    socket.on("error", () => undefined);
    socket.once("data", () => {
      const portBuf = Buffer.alloc(4);
      portBuf.writeInt32BE(redirect, 0);
      socket.write(portBuf);

      if (onOpenDatabase) {
        socket.once("data", () => onOpenDatabase(socket));
      }
    });
  });
  return { counter, ready };
}

test("CASConnection connect — retries a refused connection until the broker is up", async () => {
  const port = await closedPort();
  let server: Server | undefined;
  const late = setTimeout(() => {
    server = createServer((socket) => {
      socket.once("data", () => {
        socket.write(Buffer.alloc(4));
        socket.once("data", () => socket.write(frameResponse(buildOpenDbResponse(7))));
      });
    }).listen(port, "127.0.0.1");
  }, 150);

  const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxConnectionRetryCount: 5 });

  try {
    await cas.connect();
    assert.equal(cas.isConnected, true);
    assert.equal(cas.sessionId, 7);
  } finally {
    clearTimeout(late);
    await cas.close();
    if (server) await closeServer(server);
  }
});

test("CASConnection connect — a refused connection is not retried by default", async () => {
  const { counter, ready } = countingBroker(await closedPort());
  const { server, port } = await ready;

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port });
    await assert.rejects(() => cas.connect(), /Failed to connect/);
    assert.equal(counter.connections, 1);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect — retries stop after the configured count", async () => {
  // The redirect target is closed, so every attempt reaches the broker once and fails.
  const { counter, ready } = countingBroker(await closedPort());
  const { server, port } = await ready;

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxConnectionRetryCount: 2 });
    await assert.rejects(() => cas.connect(), /Failed to connect/);
    assert.equal(counter.connections, 3); // first attempt + 2 retries
    assert.equal(cas.isConnected, false);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect — rejected credentials are not retried", async () => {
  const { counter, ready } = countingBroker(0, (socket) => {
    const message = Buffer.from("Access denied\0");
    const body = Buffer.alloc(4 + 4 + 4 + message.length);
    body.writeInt32BE(-1, 4);
    body.writeInt32BE(-165, 8);
    message.copy(body, 12);
    socket.write(frameResponse(body));
  });
  const { server, port } = await ready;

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxConnectionRetryCount: 5 });
    await assert.rejects(() => cas.connect(), /Access denied/);
    assert.equal(counter.connections, 1);
  } finally {
    await closeServer(server);
  }
});

test("CASConnection connect — a handshake that fails after the socket opened is not retried", async () => {
  const { counter, ready } = countingBroker(0, (socket) => socket.destroy());
  const { server, port } = await ready;

  try {
    const cas = new CASConnection({ ...DEFAULT_CONFIG, port, maxConnectionRetryCount: 5 });
    await assert.rejects(() => cas.connect());
    assert.equal(counter.connections, 1);
  } finally {
    await closeServer(server);
  }
});

// ---------------------------------------------------------------------------
// awaitScoped(): a statement's signal also stops a wait that is not a request
// ---------------------------------------------------------------------------

test("awaitScoped returns the value when no signal stops it", async () => {
  const cas = new CASConnection(DEFAULT_CONFIG);
  assert.equal(await cas.awaitScoped(Promise.resolve(5)), 5);
  const scope = { signal: new AbortController().signal, sent: true, aborted: false };
  assert.equal(await cas.runScoped(scope, () => cas.awaitScoped(Promise.resolve(6))), 6);
  assert.equal(scope.aborted, false);
});

test("an abort stops awaitScoped; after a request was written it discards the session", async () => {
  for (const sent of [false, true]) {
    const cas = new CASConnection(DEFAULT_CONFIG);
    const controller = new AbortController();
    const reason = new Error("stop");
    const scope = { signal: controller.signal, sent, aborted: false };
    let rejectNever!: (error: Error) => void;
    const never = new Promise<never>((_resolve, reject) => {
      rejectNever = reject;
    });

    const waiting = cas.runScoped(scope, () => cas.awaitScoped(never));
    controller.abort(reason);

    await assert.rejects(waiting, (error: unknown) => error === reason);
    assert.equal(scope.aborted, true);
    assert.equal(cas.failedExchanges, sent ? 1 : 0);
    // The abandoned wait failing later is not an unhandled rejection.
    rejectNever(new Error("late"));
  }
});

test("awaitScoped with a signal already aborted does not wait", async () => {
  const cas = new CASConnection(DEFAULT_CONFIG);
  const controller = new AbortController();
  controller.abort(new Error("before"));
  const scope = { signal: controller.signal, sent: false, aborted: false };

  await assert.rejects(
    cas.runScoped(scope, () => cas.awaitScoped(new Promise(() => undefined))),
    /before/,
  );
});
