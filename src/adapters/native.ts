/**
 * Native CUBRID adapter — speaks the CAS protocol directly over TCP.
 *
 * Replaces NodeCubridAdapter by eliminating the node-cubrid dependency.
 * Implements the ConnectionLike interface used by CubridClient.
 */

import { TextDecoder } from "node:util";
import type { ExecuteManySetFailure } from "../errors/error-details.js";
import {
  CasReplyError,
  ConnectionLostError,
  ExecuteManyError,
  isLostCommitRequest,
  isLostServerRequest,
  isServerTransactionAbort,
  StreamBusyError,
} from "../errors/internal-errors.js";
import { TransactionError } from "../errors/transaction-error.js";
import { asBuffer, isBytes } from "../internals/bytes.js";
import { type ErrorKind, isAbortReason, mapError, withOutcome } from "../internals/map-error.js";
import {
  assertValidConnectionTimeout,
  assertValidExecuteOptions,
  assertValidFetchSize,
  assertValidMaxLobBytes,
  assertValidMaxReplyBytes,
  assertValidPort,
  assertValidQueryOptions,
  assertValidReadTimeout,
  assertValidRetryCount,
  assertValidStreamOptions,
  assertValidTimezone,
  assertValidTransactionOptions,
  pickTransactionOptions,
  wantsArrayRows,
} from "../internals/normalize-config.js";
import { PREPARED_STREAM } from "../internals/prepared-stream.js";
import { SESSION_STATE, type SessionState } from "../internals/session-state.js";
import { assertEncodable, assertValidCharset, type TextCharset } from "../protocol/charset.js";
import {
  CASConnection,
  type CASConnectionConfig,
  type RequestScope,
  type SessionParameter,
} from "../protocol/connection.js";
import {
  CUBRIDDataType,
  DbParameter,
  DEFAULT_MAX_LOB_BYTES,
  EndTranType,
  ISOLATION_LEVEL_CODES,
  isCallStatement,
  LOB_READ_CHUNK_SIZE,
  LOB_WRITE_CHUNK_SIZE,
  StatementType,
  TYPE_NAMES,
} from "../protocol/constants.js";
import {
  assertLiteralParams,
  assertParameterCount,
  assertPreparableSql,
  assertSingleStatement,
  assertValidCredentials,
  bindLobHandles,
  type ColumnMeta,
  type DecodedRow,
  encodePreparedParams,
  findPlaceholders,
  interpolateParams,
  isPlainInsert,
  isSingleInsert,
  isTableNamed,
  LobLocator,
  MalformedReplyError,
  mayHoldLob,
  type PrepareAndExecuteResult,
  type PreparedBinds,
  parseExecute,
  parseExecuteArray,
  parseFetch,
  parseGeneratedKeysReply,
  parseGetLastInsertId,
  parseLobNew,
  parseLobRead,
  parseLobWrite,
  parsePrepare,
  parsePrepareAndExecute,
  parseSimpleResponse,
  plainInsertTarget,
  type RowShape,
  readQueryHandle,
  readStatementType,
  setCell,
  setLobHandleSize,
  UnsupportedValueError,
  writeCloseReqHandle,
  writeConClose,
  writeEndTran,
  writeExecute,
  writeExecuteArray,
  writeFetch,
  writeGetGeneratedKeys,
  writeGetLastInsertId,
  writeLobNew,
  writeLobRead,
  writeLobWrite,
  writePrepare,
  writePrepareAndExecute,
} from "../protocol/protocol.js";
import type {
  ArrayRowOptions,
  ArrayStreamOptions,
  ClientConfig,
  ExecuteManyResult,
  ExecuteOptions,
  ExecuteResult,
  QueryOptions,
  StreamOptions,
  TransactionOptions,
} from "../types/client.js";
import {
  consumeSource,
  isLobParam,
  isStreamSource,
  type LobParam,
  LobParamError,
  lobChunks,
  type PreparedQueryParam,
  refuseLobParams,
  refuseStreamLobParams,
} from "../types/lob.js";
import type { QueryParams } from "../types/query.js";
import type { ArrayQueryResult, ColumnInfo, QueryResult, QueryResultRow } from "../types/result.js";
import { isZonedParam } from "../types/zoned-param.js";
import type { DriverAdapter } from "./base.js";
import { StreamCursor } from "./stream-cursor.js";

const DEFAULT_FETCH_SIZE = 100;

const QUERY_FAILED = "Failed to execute CUBRID query.";

/** Why destroy() refused a statement that had not reached the server. */
const DESTROYED_BEFORE_SENT = "The connection was destroyed before this statement was sent";

/**
 * Whether `sql` may run SET SYSTEM PARAMETERS: "system" followed anywhere later by
 * "parameters". Loose on purpose: a needless match only costs one more
 * backslash-mode probe. Two indexOf scans keep it linear in the SQL length.
 */
function maySetSystemParameters(sql: string): boolean {
  const lower = sql.toLowerCase();
  const system = lower.indexOf("system");
  return system !== -1 && lower.indexOf("parameters", system + 6) !== -1;
}
const BATCH_FAILED = "Failed to execute CUBRID batch.";

/**
 * Bind bytes one EXECUTE_ARRAY request carries at most, so a large batch never
 * becomes one huge frame. A single set larger than this goes alone.
 */
const EXECUTE_ARRAY_MAX_BYTES = 1024 * 1024;

/** A stream's maximum idle-consumer wait, unless configured otherwise. */
const DEFAULT_CONSUMER_TIMEOUT_MS = 5000;

/** Internal control-flow signal: an orderly iterator close is not a query error. */
const STREAM_STOPPED = Symbol("stream stopped");

/** A cancelled stream must not issue another CAS request after an in-flight reply. */
function assertStreamWanted(cursor?: StreamCursor): void {
  if (!cursor) return;
  cursor.assertNotCancelled();
  if (cursor.isStopped) throw STREAM_STOPPED;
}

/**
 * Damaged replies whose session was already dropped, and counted as an unknown
 * outcome, where the reply was read. The same error passes through
 * withQueryHandle() on its way up, which must not drop and count it again (#389).
 */
const sessionDiscardedFor = new WeakSet<object>();

/**
 * Fatal so a CLOB that is not UTF-8 is refused, not silently given U+FFFD. With
 * charset "iso-8859-1" every byte is a character and nothing is refused.
 */
const CLOB_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The connection a query was issued on, and its failure count at that moment. */
interface IssuedOn {
  cas: CASConnection;
  failedExchanges: number;
}

/** A statement that has not started yet. See inTurn(). */
interface WaitingStatement {
  since: number;
  refuse: (reason: Error) => void;
}

/** Whether any parameter renders differently under the two backslash modes. */
function needsBackslashMode(params: QueryParams): boolean {
  return params.some((value) => {
    if (
      value === null ||
      value === undefined ||
      typeof value === "boolean" ||
      typeof value === "number" ||
      typeof value === "bigint" ||
      value instanceof Date ||
      isBytes(value) ||
      isZonedParam(value)
    ) {
      return false;
    }
    return /[\\\r\n]/.test(String(value));
  });
}

function toSessionParameters({
  isolationLevel,
  lockTimeout,
}: TransactionOptions): SessionParameter[] {
  return [
    ...(isolationLevel === undefined
      ? []
      : [{ parameter: DbParameter.ISOLATION_LEVEL, value: ISOLATION_LEVEL_CODES[isolationLevel] }]),
    ...(lockTimeout === undefined
      ? []
      : [{ parameter: DbParameter.LOCK_TIMEOUT, value: lockTimeout }]),
  ];
}

export class NativeCubridAdapter implements DriverAdapter {
  private cas: CASConnection | null = null;
  /** The CAS a running close() took out of `cas`, so destroy() can still reach it. */
  private closingCas: CASConnection | null = null;
  /** Set by destroy(); this adapter never opens a session again. */
  private destroyed = false;
  private autoCommit = true;

  /** What every session of this connection must hold. See setTransactionOptions(). */
  private transactionOptions: TransactionOptions;

  /**
   * Server backslash-escaping mode, negotiated once per physical session via
   * `SELECT CHAR_LENGTH('\\')`. `null` until negotiated. `true` means the CUBRID
   * default `no_backslash_escapes=yes` (backslash is a literal char); `false`
   * means backslash-escape processing is active. See `negotiateBackslashEscapes`.
   */
  private noBackslashEscapes: boolean | null = null;
  /** Session (`connectionGeneration`) that `noBackslashEscapes` was measured on. */
  private backslashModeGeneration: number | null = null;

  /**
   * Session that holds the open transaction's statements. Set by the first
   * statement rather than by beginTransaction(): a CAS that went away between
   * transactions is legitimately replaced on that first statement, before there
   * is any work to lose.
   */
  private transactionGeneration: number | null = null;

  /**
   * `cas.outOfTransactionReplies` just before the transaction's first statement,
   * or null with no statement sent yet. See transactionEnded().
   */
  private transactionEndReplies: number | null = null;

  /**
   * The reply that said the server rolled back the open transaction on its own.
   * The session is still healthy, but its next statement would start a new
   * server transaction, and a commit would persist that statement alone. So
   * until the caller acknowledges it, this counts as a lost transaction.
   */
  private transactionAbort: CasReplyError | null = null;

  /**
   * The connection's `unknownOutcomes` when the open manual transaction began,
   * or null in autocommit mode. COMMIT and ROLLBACK report an unknown outcome
   * when any request of the transaction had one, even when they were refused
   * before sending: the driver cannot prove what the server kept (#254).
   */
  private transactionUnknownOutcomes: number | null = null;

  /**
   * Whether the last manual transaction ended with an unknown outcome, kept until
   * the next beginTransaction() so a rollback() after a failed commit() says so.
   */
  private lastTransactionUnknown = false;

  /**
   * The session's last generated AUTO_INCREMENT value as this adapter last saw
   * it: `undefined` for none, `null` when a statement may have changed it unseen.
   * See readExecuteResult().
   */
  private insertIdBaseline: string | undefined | null;
  /** Session (`connectionGeneration`) that `insertIdBaseline` describes. */
  private insertIdGeneration: number | null = null;

  /**
   * Tail of the statement queue; see inTurn(). It never rejects, so one failed
   * statement cannot block the ones behind it.
   */
  private statementQueue: Promise<void> = Promise.resolve();

  /** Statements behind the running one, which a stalled stream can make refuse. */
  private readonly waitingStatements = new Set<WaitingStatement>();

  /** Every stream between its first read and its end, so close() can stop them. */
  private readonly openCursors = new Set<StreamCursor>();

  /** The stream whose turn is waiting for its consumer to ask for more rows. */
  private heldBy: StreamCursor | null = null;

  /** Timer of the next possible refusal. See watchHeldTurn(). */
  private refusalTimer: NodeJS.Timeout | null = null;

  /** See ClientOptions.timezone. */
  private readonly utcDates: boolean;

  /** See ClientOptions.charset. */
  private readonly charset: TextCharset;

  constructor(private readonly config: ClientConfig) {
    assertValidCredentials(config);
    assertValidPort(config.port);
    assertValidConnectionTimeout(config.connectionTimeout);
    assertValidReadTimeout(config.readTimeout);
    assertValidRetryCount(config.maxConnectionRetryCount);
    assertValidMaxLobBytes(config.maxLobBytes);
    assertValidMaxReplyBytes(config.maxReplyBytes);
    assertValidFetchSize(config.fetchSize);
    assertValidTimezone(config.timezone);
    assertValidCharset(config.charset);
    assertValidTransactionOptions(config);
    this.transactionOptions = pickTransactionOptions(config);
    this.utcDates = config.timezone === "utc";
    this.charset = config.charset ?? "utf-8";
  }

  /** The zone DATE, TIME, TIMESTAMP and DATETIME values are decoded in: `timezone`, or `"local"`. */
  get timezone(): "local" | "utc" {
    return this.utcDates ? "utc" : "local";
  }

  async connect(): Promise<void> {
    const cas = this.getOrCreateCAS();

    try {
      await cas.connect();
    } catch (error) {
      // Opening a session sends no statement.
      throw withOutcome(mapError("connection", error, "Failed to connect to CUBRID."), false);
    }
  }

  /**
   * See {@link QueryOptions} for `signal` and a per-statement `readTimeout`, and
   * {@link ArrayRowOptions} for `rowMode`. An invalid option rejects before
   * anything is queued or sent.
   */
  query<T extends readonly unknown[] = unknown[]>(
    sql: string,
    params: QueryParams | undefined,
    options: ArrayRowOptions,
  ): Promise<T[]>;
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: QueryParams,
    options?: QueryOptions,
  ): Promise<T[]>;
  async query(sql: string, params?: QueryParams, options?: QueryOptions): Promise<unknown[]> {
    return (await this.queryResult(sql, params, options)).rows;
  }

  queryResult<T extends readonly unknown[] = unknown[]>(
    sql: string,
    params: QueryParams | undefined,
    options: ArrayRowOptions,
  ): Promise<ArrayQueryResult<T>>;
  queryResult<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: QueryParams,
    options?: QueryOptions,
  ): Promise<QueryResult<T>>;
  async queryResult(
    sql: string,
    params?: QueryParams,
    options?: QueryOptions,
  ): Promise<QueryResult | ArrayQueryResult> {
    assertValidQueryOptions(options);
    const values = literalOrRefuse(sql, params, QUERY_FAILED, this.charset);
    const cas = this.getOrCreateCAS();
    const issued: IssuedOn = { cas, failedExchanges: cas.failedExchanges };
    const shape = rowShape(options);
    return this.inTurn(
      "query",
      QUERY_FAILED,
      () => this.queryNow(sql, values, issued, undefined, shape),
      options,
    );
  }

  /**
   * Reads a result one server reply at a time. See `CubridClient.stream()` for the
   * contract. The statement is issued by the first read, like any other statement
   * in the queue, and keeps its turn until it has released its query handle.
   */
  stream<T extends readonly unknown[] = unknown[]>(
    sql: string,
    params: QueryParams | undefined,
    options: ArrayStreamOptions,
  ): AsyncGenerator<T, void, undefined>;
  stream<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: QueryParams,
    options?: StreamOptions,
  ): AsyncGenerator<T, void, undefined>;
  /**
   * The signature of {@link Streamable.stream}, so a union of this type with
   * `Streamable` or `ConnectionLike` stays callable. Never chosen by a direct call.
   */
  stream<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: QueryParams,
    options?: StreamOptions,
  ): AsyncIterable<T>;
  stream(
    sql: string,
    params?: QueryParams,
    options?: StreamOptions,
  ): AsyncGenerator<unknown, void, undefined> {
    assertValidStreamOptions(options);
    // Read once here, so the blob()/clob() refusal stays synchronous and checks
    // the same values that are sent.
    const values = params === undefined ? undefined : Array.from(params);
    refuseStreamLobParams(values);
    return this.streamRows(sql, values, options, options?.binding === "prepared");
  }

  /**
   * How the client asks this adapter for `stream()` with `binding: "prepared"`,
   * having removed the option. See PREPARED_STREAM.
   */
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: called by the client through the symbol
  private [PREPARED_STREAM](
    sql: string,
    params: QueryParams | undefined,
    options: StreamOptions | undefined,
  ): AsyncGenerator<unknown, void, undefined> {
    // Not through stream(), which a subclass may override and so run literals.
    assertValidStreamOptions(options);
    const values = params === undefined ? undefined : Array.from(params);
    refuseStreamLobParams(values);
    return this.streamRows(sql, values, options, true);
  }

  private async *streamRows(
    sql: string,
    params: QueryParams | undefined,
    options: StreamOptions | undefined,
    prepared: boolean,
  ): AsyncGenerator<unknown, void, undefined> {
    const signal = options?.signal;
    signal?.throwIfAborted();
    const binds = prepared ? bindOrRefuse(sql, params, QUERY_FAILED, this.charset) : undefined;
    const values = prepared ? undefined : literalOrRefuse(sql, params, QUERY_FAILED, this.charset);

    const cursor = new StreamCursor(options?.consumerTimeout ?? DEFAULT_CONSUMER_TIMEOUT_MS);
    const fetchSize = options?.fetchSize ?? this.config.fetchSize ?? DEFAULT_FETCH_SIZE;
    const onAbort = (): void => cursor.cancel(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    this.openCursors.add(cursor);

    try {
      const cas = this.getOrCreateCAS();
      const issued: IssuedOn = { cas, failedExchanges: cas.failedExchanges };
      cursor.run(
        this.inTurn("query", QUERY_FAILED, async () => {
          if (cursor.begin()) {
            await this.streamNow(cursor, sql, values, binds, fetchSize, issued, rowShape(options));
          }
        }),
      );

      for (;;) {
        const rows = await cursor.take();
        if (rows === null) {
          return;
        }

        for (const row of rows) {
          cursor.assertNotCancelled();
          yield row;
          cursor.activityAt = Date.now();
        }
      }
    } finally {
      signal?.removeEventListener("abort", onAbort);
      this.openCursors.delete(cursor);
      await cursor.close();
    }
  }

  async execute(
    sql: string,
    params?: QueryParams,
    options?: ExecuteOptions,
  ): Promise<ExecuteResult> {
    assertValidExecuteOptions(options);
    const values = literalOrRefuse(
      sql,
      params,
      "Failed to execute CUBRID statement.",
      this.charset,
    );
    const cas = this.getOrCreateCAS();
    const issued: IssuedOn = { cas, failedExchanges: cas.failedExchanges };
    return this.inTurn(
      "query",
      "Failed to execute CUBRID statement.",
      () => this.executeNow(sql, values, issued, undefined, wantsKeys(sql, options)),
      options,
    );
  }

  queryPrepared<T extends readonly unknown[] = unknown[]>(
    sql: string,
    params: readonly PreparedQueryParam[] | undefined,
    options: ArrayRowOptions,
  ): Promise<T[]>;
  queryPrepared<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: readonly PreparedQueryParam[],
    options?: QueryOptions,
  ): Promise<T[]>;
  async queryPrepared(
    sql: string,
    params?: readonly PreparedQueryParam[],
    options?: QueryOptions,
  ): Promise<unknown[]> {
    return (await this.queryResultPrepared(sql, params, options)).rows;
  }

  queryResultPrepared<T extends readonly unknown[] = unknown[]>(
    sql: string,
    params: readonly PreparedQueryParam[] | undefined,
    options: ArrayRowOptions,
  ): Promise<ArrayQueryResult<T>>;
  queryResultPrepared<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: readonly PreparedQueryParam[],
    options?: QueryOptions,
  ): Promise<QueryResult<T>>;
  async queryResultPrepared(
    sql: string,
    params?: readonly PreparedQueryParam[],
    options?: QueryOptions,
  ): Promise<QueryResult | ArrayQueryResult> {
    assertValidQueryOptions(options);
    const binds = bindOrRefuse(sql, params, "Failed to execute CUBRID query.", this.charset);
    const cas = this.getOrCreateCAS();
    const issued: IssuedOn = { cas, failedExchanges: cas.failedExchanges };
    const shape = rowShape(options);
    return this.inTurn(
      "query",
      QUERY_FAILED,
      () => this.queryNow(sql, undefined, issued, binds, shape),
      options,
    );
  }

  async executePrepared(
    sql: string,
    params?: readonly PreparedQueryParam[],
    options?: ExecuteOptions,
  ): Promise<ExecuteResult> {
    assertValidExecuteOptions(options);
    const binds = bindOrRefuse(sql, params, "Failed to execute CUBRID statement.", this.charset);
    const cas = this.getOrCreateCAS();
    const issued: IssuedOn = { cas, failedExchanges: cas.failedExchanges };
    return this.inTurn(
      "query",
      "Failed to execute CUBRID statement.",
      () => this.executeNow(sql, undefined, issued, binds, wantsKeys(sql, options)),
      options,
    );
  }

  /**
   * Runs one INSERT, UPDATE, DELETE or MERGE once per set in `paramSets`: one
   * PREPARE, then EXECUTE_ARRAY requests on that handle, split by size, each
   * carrying as many sets as fit. See `CubridClient.executeMany()` for the contract.
   *
   * The SQL and every value are checked and encoded when this is called, before
   * anything is queued or sent; an empty `paramSets` resolves without sending.
   */
  async executeMany(
    sql: string,
    paramSets: readonly QueryParams[],
    options?: QueryOptions,
  ): Promise<ExecuteManyResult> {
    assertValidQueryOptions(options);
    const sets = bindManyOrRefuse(sql, paramSets, this.charset);
    if (sets.length === 0) {
      options?.signal?.throwIfAborted();
      return { affectedRows: 0, results: [] };
    }

    const cas = this.getOrCreateCAS();
    const issued: IssuedOn = { cas, failedExchanges: cas.failedExchanges };
    return this.inTurn(
      "query",
      BATCH_FAILED,
      () => this.executeManyNow(sql, sets, issued),
      options,
    );
  }

  private async executeManyNow(
    sql: string,
    sets: readonly PreparedBinds[],
    issued: IssuedOn,
  ): Promise<ExecuteManyResult> {
    try {
      // commitAfter: in autocommit mode the batch is one transaction, committed
      // only after every set succeeded and rolled back otherwise.
      return await this.runOnSession(
        sql,
        undefined,
        issued,
        true,
        true,
        (cas, reply, generation) => this.executeArray(cas, reply, sets, generation),
        true,
      );
    } catch (error) {
      this.bindSessionLostByFirstStatement();
      this.recordTransactionAbort(error instanceof ExecuteManyError ? error.serverAbort : error);
      throw mapError("query", error, BATCH_FAILED);
    } finally {
      // Its INSERTs, committed or not, may have changed the session's value.
      this.forgetInsertId();
    }
  }

  /**
   * Sends the sets on the handle in a PREPARE reply, on the session that prepared
   * it. A SELECT, a statement without markers and a set whose size differs from
   * the server's marker count are refused before any set runs: the CAS would run a
   * SELECT for nothing, run nothing at all without a marker, and split values into
   * sets by the marker count without checking that they fill them.
   *
   * After a request with a failed set, the rest are not sent: the batch has failed.
   */
  private async executeArray(
    cas: CASConnection,
    prepareReply: Buffer,
    sets: readonly PreparedBinds[],
    generation: number,
  ): Promise<ExecuteManyResult> {
    const statement = parsePrepare(prepareReply, this.charset);
    if (statement.statementType === StatementType.SELECT) {
      throw new Error("executeMany() cannot run a SELECT: it reports affected rows, not rows");
    }
    if (statement.bindCount === 0) {
      throw new Error(
        "executeMany() needs a statement with at least one ? marker; the server runs nothing without one",
      );
    }
    const mismatch = sets.findIndex((set) => set.count !== statement.bindCount);
    if (mismatch !== -1) {
      throw new Error(
        `Parameter count mismatch: the statement has ${statement.bindCount} markers, ` +
          `parameter set ${mismatch} has ${sets[mismatch]!.count} values`,
      );
    }

    const results: Array<number | null> = [];
    const failures: ExecuteManySetFailure[] = [];
    const failed: CasReplyError[] = [];
    for (let start = 0; start < sets.length && failed.length === 0; ) {
      const end = requestEnd(sets, start);
      const { header, payload } = writeExecuteArray(
        statement.queryHandle,
        sets.slice(start, end),
        cas.casInfo,
      );
      const reply = await this.exchangeOnSession(cas, generation, header, payload);

      for (const outcome of parseExecuteArray(reply, end - start, cas.protoVersion)) {
        if (typeof outcome === "number") {
          results.push(outcome);
          continue;
        }
        failures.push({
          index: results.length,
          code: outcome.code ?? 0,
          ...(outcome.origin && { origin: outcome.origin }),
          ...(outcome.kind && { kind: outcome.kind }),
          message: outcome.message,
        });
        results.push(null);
        failed.push(outcome);
      }
      start = end;
    }

    const first = failed[0];
    if (first !== undefined) {
      const executed = results.length;
      while (results.length < sets.length) {
        results.push(null);
      }
      throw new ExecuteManyError(
        first,
        {
          results,
          failures,
          executed,
          rolledBack: this.autoCommit,
        },
        failed,
      );
    }

    const counts = results as number[];
    return { affectedRows: counts.reduce((sum, count) => sum + count, 0), results: counts };
  }

  private async executeNow(
    sql: string,
    params: QueryParams | undefined,
    issued: IssuedOn,
    binds: PreparedBinds | undefined,
    generatedKeys: boolean,
  ): Promise<ExecuteResult> {
    try {
      if (!generatedKeys) {
        await this.readInsertIdBaseline(sql);
      }
      return await this.runStatement(
        sql,
        params,
        issued,
        (cas, result, generation) =>
          this.readExecuteResult(cas, result, sql, generatedKeys, generation),
        true,
        binds,
        generatedKeys,
      );
    } catch (error) {
      this.forgetInsertId();
      this.bindSessionLostByFirstStatement();
      this.recordTransactionAbort(error);
      throw mapError("query", error, "Failed to execute CUBRID statement.");
    }
  }

  private async queryNow(
    sql: string,
    params: QueryParams | undefined,
    issued: IssuedOn,
    binds: PreparedBinds | undefined,
    shape: RowShape,
  ): Promise<DecodedResult> {
    try {
      return await this.executeQuery(sql, params, issued, binds, shape);
    } catch (error) {
      // If the first transactional statement lost its session before the
      // post-response bind, remember that failed generation. A ping/reconnect
      // must never make subsequent statements commit on a replacement CAS.
      this.forgetInsertId();
      this.bindSessionLostByFirstStatement();
      this.recordTransactionAbort(error);
      throw mapError("query", error, "Failed to execute CUBRID query.");
    }
  }

  private async streamNow(
    cursor: StreamCursor,
    sql: string,
    params: QueryParams | undefined,
    binds: PreparedBinds | undefined,
    fetchSize: number,
    issued: IssuedOn,
    shape: RowShape,
  ): Promise<void> {
    /**
     * A prepared autocommit SELECT whose rows were all delivered or that its
     * consumer left early: only its deferred END_TRAN follows.
     */
    let windowsDone: CASConnection | undefined;
    /** The value of a CALL, which can write: handed over only once it is committed. */
    let callRows: DecodedRow[] = [];
    try {
      await this.runStatement(
        sql,
        params,
        issued,
        async (cas, result) => {
          this.forgetInsertId();

          if (result.statementType === StatementType.SELECT) {
            // A prepared statement's autocommit transaction is ended by runOnSession().
            await this.streamWindows(
              cursor,
              cas,
              result,
              fetchSize,
              shape,
              binds === undefined && result.resultInfos.length < 2,
            );
            if (binds && this.autoCommit) {
              windowsDone = cas;
            }
          } else if (isCallStatement(result.statementType)) {
            const { rows, columns } = await this.fetchCallValue(
              cas,
              result,
              binds === undefined,
              shape,
            );
            if (columns.some(mayHoldLob)) {
              const generation = cas.connectionGeneration;
              await this.loadLobs(cas, generation, rows, columns, binds === undefined, cursor);
            }
            callRows = rows;
          }
        },
        false,
        binds,
        false,
        shape,
      );
      if (callRows.length > 0) {
        await this.offerRows(cursor, callRows, false);
      }
    } catch (error) {
      // As endReadTransaction() does for a literal stream: the rows are delivered
      // or no longer wanted and the statement only read, so a failed END_TRAN is
      // not thrown at the consumer, whether it reads the last window or leaves with
      // `break`. Nothing more goes on that session, so nothing inherits it.
      if (windowsDone) {
        if (windowsDone.isConnected) {
          await windowsDone.discardSession(false);
        }
        return;
      }
      throw this.queryFailure(error);
    }
  }

  private queryFailure(error: unknown): Error {
    // If the first transactional statement lost its session before the
    // post-response bind, remember that failed generation. A ping/reconnect
    // must never make subsequent statements commit on a replacement CAS.
    this.forgetInsertId();
    this.bindSessionLostByFirstStatement();
    this.recordTransactionAbort(error);
    return mapError("query", error, QUERY_FAILED);
  }

  /**
   * Keep these settings on every session of this connection, in place of what was
   * set before and leaving any option not given as it is. close() goes back to
   * the configured values, so an adapter reused after a transaction inherits none.
   *
   * Refused inside a transaction: the server would apply it to the running
   * transaction at once, so reads before and after it could follow different
   * levels, while the caller believes the whole transaction ran under one.
   */
  async setTransactionOptions(options: TransactionOptions): Promise<void> {
    assertValidTransactionOptions(options);
    return this.inTurn("transaction", "Failed to apply transaction options.", () =>
      this.setTransactionOptionsNow(options),
    );
  }

  private async setTransactionOptionsNow(options: TransactionOptions): Promise<void> {
    if (!this.autoCommit) {
      throw new TransactionError(
        "Transaction options cannot change inside a transaction, so nothing was sent.",
      );
    }

    try {
      this.transactionOptions = { ...this.transactionOptions, ...pickTransactionOptions(options) };
      await this.cas?.setSessionParameters(toSessionParameters(this.transactionOptions));
    } catch (error) {
      throw mapError("connection", error, "Failed to apply transaction options.");
    }
  }

  async beginTransaction(): Promise<void> {
    return this.inTurn("transaction", "Failed to start transaction.", () =>
      this.beginTransactionNow(),
    );
  }

  private async beginTransactionNow(): Promise<void> {
    try {
      const cas = this.getOrCreateCAS();

      // Starting over here would hide that acknowledged statements are gone.
      // rollback() acknowledges the loss and clears this state. An abort has no
      // generation yet when it answered the backslash probe of the first statement.
      if (this.transactionGeneration !== null || this.transactionAbort !== null) {
        this.assertTransactionSession(cas);
      }

      if (!cas.isConnected) {
        await cas.connect();
      }

      if (this.autoCommit) {
        this.transactionUnknownOutcomes = cas.unknownOutcomes;
        this.lastTransactionUnknown = false;
      }
      this.autoCommit = false;
    } catch (error) {
      throw mapError("transaction", error, "Failed to start transaction.");
    }
  }

  async commit(): Promise<void> {
    return this.inTurn("transaction", "Failed to commit transaction.", () => this.commitNow());
  }

  private async commitNow(): Promise<void> {
    const cas = this.getOrCreateCAS();

    try {
      await this.dropSessionIfTransactionEnded(cas);

      if (!cas.isConnected) {
        throw this.notConnectedError(cas);
      }

      this.assertTransactionSession(cas);

      const { header, payload } = writeEndTran(EndTranType.COMMIT, cas.casInfo);
      const responsePayload = await cas.sendAndRecv(header, payload);
      parseSimpleResponse(responsePayload);

      // Replacing a session inside sendAndRecv() would have committed an empty
      // one, so this success must still be checked.
      this.assertTransactionSession(cas);
      this.endTransaction();
    } catch (error) {
      // A damaged COMMIT reply may have followed a commit the server applied.
      // Count the outcome before dropping the session, like a lost COMMIT reply.
      if (error instanceof MalformedReplyError) {
        await cas.discardSession(true);
      }
      await this.dropSessionIfCommitLost(cas, error);
      const outcomeUnknown = this.transactionOutcomeUnknown(cas);
      this.recordTransactionAbort(error);
      await this.dropSessionIfServerLost(cas);
      this.endTransactionIfSessionLost(cas);
      throw withOutcome(
        mapError("transaction", error, "Failed to commit transaction."),
        outcomeUnknown,
      );
    }
  }

  async rollback(): Promise<void> {
    return this.inTurn("transaction", "Failed to roll back transaction.", () => this.rollbackNow());
  }

  private async rollbackNow(): Promise<void> {
    const cas = this.getOrCreateCAS();

    try {
      if (!cas.isConnected) {
        throw this.notConnectedError(cas);
      }

      const { header, payload } = writeEndTran(EndTranType.ROLLBACK, cas.casInfo);
      const responsePayload = await cas.sendAndRecv(header, payload);
      parseSimpleResponse(responsePayload);

      this.endTransaction();
    } catch (error) {
      // The ROLLBACK may have run before its reply was damaged. Drop the
      // session so the transaction cannot be committed later, and report the
      // outcome as unknown, as for a lost ROLLBACK reply.
      if (error instanceof MalformedReplyError) {
        await cas.discardSession(true);
      }
      const outcomeUnknown = this.transactionOutcomeUnknown(cas);
      this.recordTransactionAbort(error);
      await this.dropSessionIfServerLost(cas);
      this.endTransactionIfSessionLost(cas);
      throw withOutcome(
        mapError("transaction", error, "Failed to roll back transaction."),
        outcomeUnknown,
      );
    }
  }

  async close(): Promise<void> {
    for (const cursor of this.openCursors) {
      cursor.cancel(
        withOutcome(
          mapError(
            "query",
            new ConnectionLostError("The connection was closed while this stream was open"),
            QUERY_FAILED,
          ),
          cursor.hasBegun,
        ),
      );
    }

    return this.queueStatement(() => this.closeNow());
  }

  private async closeNow(): Promise<void> {
    this.transactionOptions = pickTransactionOptions(this.config);

    // A destroyed adapter keeps its destroyed CAS, so nothing can open another.
    if (!this.cas || this.destroyed) {
      return;
    }

    const cas = this.cas;
    this.cas = null;
    this.closingCas = cas;
    this.noBackslashEscapes = null;
    this.backslashModeGeneration = null;
    this.insertIdBaseline = undefined;
    this.insertIdGeneration = null;
    this.endTransaction();

    try {
      // Send CON_CLOSE and tear down the socket as a single queued critical
      // section, so the close frame never interleaves with an in-flight query
      // (issue #39). The hook only runs while a live socket is present.
      await cas.close(async () => {
        const { header, payload } = writeConClose(cas.casInfo);
        await cas.send(header, payload);
      });
    } catch (error) {
      // CON_CLOSE is sent without waiting for a reply, and it ends the session.
      throw withOutcome(mapError("connection", error, "Failed to close CUBRID connection."), false);
    } finally {
      this.closingCas = null;
    }
  }

  /**
   * Tear the connection down now, without waiting for the statement running on
   * it: its socket closes at once and nothing more is sent, not even CON_CLOSE.
   * The server then ends the session and rolls back its open transaction.
   *
   * The running statement rejects with kind `connection-lost`; its outcome on the
   * server is unknown and it is never retried. Every statement waiting behind it
   * and every later call rejects the same way without sending anything, and an
   * open stream ends with that error. This adapter never opens another session;
   * close() afterwards resolves. Synchronous and idempotent.
   */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    // Before setting the flag: a destroyed adapter must still hold a CAS, so
    // that every later call meets a destroyed one instead of opening a session.
    const cas = this.getOrCreateCAS();
    this.destroyed = true;

    if (this.refusalTimer) {
      clearTimeout(this.refusalTimer);
      this.refusalTimer = null;
    }
    const waiting = [...this.waitingStatements];
    this.waitingStatements.clear();
    for (const statement of waiting) {
      statement.refuse(new ConnectionLostError(`${DESTROYED_BEFORE_SENT}; nothing was sent`));
    }
    for (const cursor of this.openCursors) {
      // A stream whose statement was sent may have a request in flight.
      cursor.cancel(
        withOutcome(
          mapError(
            "query",
            new ConnectionLostError("The connection was destroyed while this stream was open"),
            QUERY_FAILED,
          ),
          cursor.hasBegun,
        ),
      );
    }

    cas.destroy();
    this.closingCas?.destroy();
  }

  async ping(): Promise<string> {
    return this.inTurn("connection", "Health check failed.", () => this.pingNow());
  }

  /**
   * For the pool: whether this session may go to another caller. Read
   * synchronously when a lease ends, so nothing queued can change it meanwhile.
   * See docs/adr/0008-pool-reuse-invariant.md.
   */
  private [SESSION_STATE](): SessionState {
    return {
      inTransaction:
        !this.autoCommit || this.transactionGeneration !== null || this.transactionAbort !== null,
      busy: this.openCursors.size > 0 || this.heldBy !== null || this.waitingStatements.size > 0,
      failedExchanges: this.cas?.failedExchanges ?? 0,
      unknownOutcomes: this.cas?.unknownOutcomes ?? 0,
      connected: this.cas?.isConnected ?? false,
    };
  }

  private async pingNow(): Promise<string> {
    try {
      const cas = this.getOrCreateCAS();

      if (!cas.isConnected) {
        await cas.connect();
      }

      return await cas.ping(!this.autoCommit);
    } catch (error) {
      throw mapError("connection", error, "Health check failed.");
    }
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  /**
   * Run `statement` after every statement issued before it has settled.
   *
   * One query is several CAS requests (execute, FETCHes, handle release), and
   * CASConnection only keeps those frames apart. A statement that ran between
   * them would be unsafe: on CUBRID 10.2 to 11.4 the end of a transaction closes
   * every other cursor on the session, and in autocommit mode that end comes
   * with DML, an error, a ping or another query's last row. The next FETCH of
   * the first query would then fail, or read whatever now has that handle
   * number. So at most one query lifecycle is live at a time. Autocommit could
   * not do better; an open
   * transaction could, but its commit and rollback would still have to wait.
   *
   * Nothing runs here but this adapter's own statements, so a statement can
   * never wait on its own turn. Waiting does not count towards readTimeout.
   *
   * `options` belong to the statement (#150). A signal already aborted rejects
   * at once, and one aborted while the statement waits takes it out of the
   * queue; either way nothing is sent. Once its turn comes, see runScoped().
   */
  private inTurn<T>(
    kind: ErrorKind,
    failureMessage: string,
    statement: () => Promise<T>,
    options?: QueryOptions,
  ): Promise<T> {
    const signal = options?.signal;
    if (signal?.aborted) {
      return Promise.reject(signal.reason);
    }
    if (this.destroyed) {
      return Promise.reject(
        withOutcome(
          mapError(
            kind,
            new ConnectionLostError(`${DESTROYED_BEFORE_SENT}; nothing was sent`),
            failureMessage,
          ),
          false,
        ),
      );
    }

    let waiting!: WaitingStatement;
    let leave = (_reason: unknown): void => {};
    const refused = new Promise<never>((_resolve, reject) => {
      waiting = {
        since: Date.now(),
        // Refused before its turn, so nothing of it was sent.
        refuse: (reason) => reject(withOutcome(mapError(kind, reason, failureMessage), false)),
      };
      leave = reject;
    });

    const onQueuedAbort = (): void => {
      if (this.waitingStatements.delete(waiting)) {
        leave(signal?.reason);
      }
    };
    signal?.addEventListener("abort", onQueuedAbort, { once: true });

    this.waitingStatements.add(waiting);
    this.watchHeldTurn();

    const turn = this.queueStatement(async () => {
      signal?.removeEventListener("abort", onQueuedAbort);
      // A refused statement keeps its place in the queue but must not run.
      if (!this.waitingStatements.delete(waiting)) {
        return undefined as T;
      }
      const outcomeUnknown = this.outcomeTracker();
      try {
        return await (options && (signal || options.readTimeout !== undefined)
          ? this.runScoped(statement, { signal, readTimeout: options.readTimeout })
          : statement());
      } catch (error) {
        // The caller's abort reason is passed on unchanged, never marked.
        throw isAbortReason(error, signal) ? error : withOutcome(error, outcomeUnknown());
      }
    });

    const settled = Promise.race([turn, refused]);
    if (!signal) {
      return settled;
    }
    return settled.finally(() => signal.removeEventListener("abort", onQueuedAbort));
  }

  /**
   * Runs a statement whose turn has come with its own limits on every request
   * it sends, FETCH, LOB_READ and END_TRAN included. An abort once a request is
   * written retires the socket, as a read timeout does: the reply may still
   * come, and it must never answer another request. The statement then rejects
   * with the signal's reason, whatever else failed, and is never sent again.
   * Its outcome on the server is unknown; inside a transaction the transaction
   * is lost, which the next statement reports.
   */
  private async runScoped<T>(
    statement: () => Promise<T>,
    limits: { signal: AbortSignal | undefined; readTimeout: number | undefined },
  ): Promise<T> {
    const { signal } = limits;
    const scope: RequestScope = { ...limits, sent: false, aborted: false };
    let result: T;

    try {
      result = await this.getOrCreateCAS().runScoped(scope, statement);
    } catch (error) {
      if (scope.aborted && signal) {
        throw signal.reason;
      }
      throw error;
    }

    if (scope.aborted && signal) {
      throw signal.reason;
    }
    return result;
  }

  /**
   * Call when a statement's turn starts; the function it returns tells, once the
   * statement has failed, whether a request of it may have reached the server
   * without a reply saying what it did (#254). The statement queue runs one
   * statement at a time, so every such request counted meanwhile is this one's.
   * A connection opened by the statement itself starts its count at 0.
   */
  private outcomeTracker(): () => boolean {
    const cas = this.cas;
    const before = cas?.unknownOutcomes ?? 0;
    return () => ((cas ?? this.cas)?.unknownOutcomes ?? 0) !== before;
  }

  private queueStatement<T>(statement: () => Promise<T>): Promise<T> {
    const turn = this.statementQueue.then(statement);
    // The tail drops the result, so an idle connection does not keep its rows.
    const settled = (): void => undefined;
    this.statementQueue = turn.then(settled, settled);
    return turn;
  }

  /**
   * Arms the timer that refuses statements stuck behind a held stream, at the
   * earliest moment one of them could have waited `consumerTimeout` with no sign of
   * the consumer. Reading only the timestamps here keeps a row's cost at one
   * assignment: a consumer that is still reading just moves the deadline.
   */
  private watchHeldTurn(): void {
    const cursor = this.heldBy;
    if (!cursor || this.refusalTimer || this.waitingStatements.size === 0) {
      return;
    }

    const deadline = (statement: WaitingStatement): number =>
      Math.max(statement.since, cursor.activityAt) + cursor.consumerTimeout;
    let soonest = Number.POSITIVE_INFINITY;
    for (const statement of this.waitingStatements) {
      soonest = Math.min(soonest, deadline(statement));
    }

    this.refusalTimer = setTimeout(
      () => {
        this.refusalTimer = null;
        const now = Date.now();

        for (const statement of this.waitingStatements) {
          if (this.heldBy === cursor && now >= deadline(statement)) {
            this.waitingStatements.delete(statement);
            statement.refuse(
              new StreamBusyError(
                `This statement waited ${cursor.consumerTimeout}ms behind a stream whose ` +
                  "consumer asked for no row. A statement awaited while iterating stream() " +
                  "on the same connection can never run: finish or close the stream first, " +
                  "or use transaction() or another client. Nothing was sent.",
              ),
            );
          }
        }

        this.watchHeldTurn();
      },
      Math.max(0, soonest - Date.now()),
    );
  }

  /** Hands rows over and, while more can follow, waits for the consumer to ask for them. */
  private async offerRows(cursor: StreamCursor, rows: DecodedRow[], more: boolean): Promise<void> {
    const offered = cursor.offer(rows, more);

    if (more) {
      this.heldBy = cursor;
      this.watchHeldTurn();
      await offered;
      this.heldBy = null;

      if (this.refusalTimer) {
        clearTimeout(this.refusalTimer);
        this.refusalTimer = null;
      }
    }
  }

  /**
   * Feeds a stream from an open cursor, one window at a time and only on demand.
   *
   * LOB content is read when the consumer reaches its row, so `maxLobBytes` limits
   * one row and a stream holds one row's content, not a window's. Reads must not
   * be followed by the END_TRAN that query() sends after them: in autocommit mode
   * that would close this cursor (-1012), so it waits until the cursor is finished.
   *
   * An autocommit SELECT reports IN_TRAN until it reaches its last row, and closing
   * its handle earlier does not end that transaction: on CUBRID 10.2 to 11.4 the
   * session keeps its table lock, and its CAS, until the next statement. So a stream
   * that stops early commits. It changed nothing unless the SQL text did, and an
   * autocommit statement that ran is committed anyway. For a text of several
   * statements runStatement() commits, so that a failed COMMIT reaches the consumer.
   */
  private async streamWindows(
    cursor: StreamCursor,
    cas: CASConnection,
    result: PrepareAndExecuteResult<DecodedRow>,
    fetchSize: number,
    shape: RowShape,
    endsReadTransaction: boolean,
  ): Promise<void> {
    const generation = cas.connectionGeneration;
    const lobColumns = result.columns.some(mayHoldLob);
    let rows = result.rows;
    let fetched = rows.length;
    let lobsRead = false;
    let replyDamaged = false;

    try {
      for (;;) {
        const lastWindow = fetched >= result.totalTupleCount;

        if (lobColumns) {
          for (const [index, row] of rows.entries()) {
            if (cursor.isStopped) {
              return;
            }
            // Detach the delivered row: decoded FETCH windows may remain referenced
            // by the query response while the consumer holds a large BLOB/CLOB.
            const delivered = Array.isArray(row) ? [...row] : { ...row };
            // Mark LOB activity before awaiting a read: a server error or abort
            // must still release the autocommit read transaction.
            lobsRead = this.measureLobs([delivered], result.columns, "row").total > 0 || lobsRead;
            await this.loadRowLobs(cas, generation, delivered, result.columns, cursor);
            await this.offerRows(cursor, [delivered], !lastWindow || index < rows.length - 1);
          }
        } else if (rows.length > 0) {
          await this.offerRows(cursor, rows, !lastWindow);
        }

        if (lastWindow || cursor.isStopped) {
          return;
        }

        rows = await this.fetchWindow(cas, generation, result, fetched, fetchSize, shape);
        fetched += rows.length;
      }
    } catch (error) {
      if (error === STREAM_STOPPED) return;
      replyDamaged = error instanceof MalformedReplyError;
      throw error;
    } finally {
      if (
        endsReadTransaction &&
        this.autoCommit &&
        !replyDamaged &&
        (lobsRead || fetched < result.totalTupleCount)
      ) {
        await this.endReadTransaction(cas, generation);
      }
    }
  }

  private executeQuery(
    sql: string,
    params: QueryParams | undefined,
    issued: IssuedOn,
    binds: PreparedBinds | undefined,
    shape: RowShape,
  ): Promise<DecodedResult> {
    const read = async (
      cas: CASConnection,
      reply: PrepareAndExecuteResult<DecodedRow>,
    ): Promise<DecodedResult> => {
      let result = reply;
      // Any statement may generate a value that nobody reads, a SELECT too when it
      // calls a stored function that inserts, so a later execute() on this session
      // could not tell it from its own.
      this.forgetInsertId();

      if (isCallStatement(result.statementType)) {
        result = await this.fetchCallValue(cas, result, binds === undefined, shape);
      } else if (result.statementType !== StatementType.SELECT) {
        return { rows: [], columns: [] };
      }

      const allRows = [...result.rows];
      const generation = cas.connectionGeneration;
      // runStatement() ends the transaction of a prepared statement and of a text of
      // several statements. fetchCallValue() has already ended that of a CALL.
      const endsReadTransaction =
        binds === undefined &&
        (result.resultInfos.length < 2 || isCallStatement(result.statementType));

      if (result.totalTupleCount > allRows.length) {
        try {
          await this.fetchRemaining(cas, result, allRows, shape);
        } catch (error) {
          // An autocommit SELECT stays IN_TRAN until its last row is fetched, so
          // a FETCH that fails partway leaves the session holding the table lock,
          // and its CAS, until the next statement (#214). Ending it here keeps the
          // caller's error. Nothing may follow a damaged reply: its session is dropped.
          if (endsReadTransaction && !(error instanceof MalformedReplyError)) {
            await this.endReadTransaction(cas, generation);
          }
          throw error;
        }
      }

      if (result.columns.some(mayHoldLob)) {
        await this.loadLobs(cas, generation, allRows, result.columns, endsReadTransaction);
      }

      // The rows have the shape `shape` asked parsing for.
      return { rows: allRows, columns: result.columns.map(toColumnInfo) } as DecodedResult;
    };

    return this.runStatement(sql, params, issued, read, false, binds, false, shape);
  }

  /**
   * Counts a statement's affected rows and, after one INSERT, reads its generated
   * AUTO_INCREMENT value while the handle is open and before COMMIT. See
   * ExecuteResult for when `lastInsertId` is set.
   */
  private async readExecuteResult(
    cas: CASConnection,
    result: PrepareAndExecuteResult<DecodedRow>,
    sql: string,
    generatedKeys: boolean,
    generation: number,
  ): Promise<ExecuteResult> {
    let affectedRows = 0;
    for (const { statementType, resultCount } of result.resultInfos) {
      if (statementType !== StatementType.SELECT && resultCount > 0) {
        affectedRows += resultCount;
      }
    }

    const executed: ExecuteResult = { affectedRows };
    const [only, ...others] = result.resultInfos;
    const oneInsert = only?.statementType === StatementType.INSERT && others.length === 0;

    if (generatedKeys) {
      // The keys belong to this statement's handle, so nothing else can be
      // mistaken for them; the session's last insert id may have changed.
      this.forgetInsertId();
      if (oneInsert) {
        const { header, payload } = writeGetGeneratedKeys(result.queryHandle, cas.casInfo);
        const reply = await this.exchangeOnSession(cas, generation, header, payload);
        const { key, keylessRows } = parseGeneratedKeysReply(reply);
        setInsertId(
          executed,
          key ?? (keylessRows > 0 ? await this.readKeylessKey(cas, sql, generation) : undefined),
        );
      }
      return executed;
    }

    if (!oneInsert || !isPlainInsert(sql)) {
      // Any statement can set the session's value, even one that changed no row:
      // CREATE TABLE ... AS SELECT into an AUTO_INCREMENT column, or a SELECT whose
      // stored function inserts. Nor can it be told which of several statements,
      // or which routine run by one, generated it.
      this.forgetInsertId();
      return executed;
    }

    const text = await this.fetchLastInsertId(cas, generation);
    // The value belongs to the session: on CUBRID 10.2 to 11.4 nothing clears it,
    // not COMMIT, ROLLBACK or a failed statement, and an INSERT into a table
    // without AUTO_INCREMENT reports it again. Two tables can also generate the
    // same number, so nothing in the reply says whether this statement generated
    // it. A value that differs from the one seen just before the statement is
    // new; an equal one is ambiguous and reported as no id, because a wrong id is
    // worse than none.
    this.followInsertIdSession(cas);
    const generated =
      text !== undefined && this.insertIdBaseline !== null && text !== this.insertIdBaseline;
    this.insertIdBaseline = text;
    if (generated) {
      setInsertId(executed, text);
    }
    return executed;
  }

  /**
   * The key of an INSERT whose GET_GENERATED_KEYS reply listed its rows without
   * naming a key column, which CUBRID 11.x does after a table's OIDs are reused
   * (see parseGeneratedKeysReply(), #297). The reply still proves the statement
   * generated a key, so the session's last insert id, read before COMMIT on the
   * same session, is the first key it generated, when nothing else in it can have
   * drawn one first: the SQL must be plainInsertTarget() (no routine call, no ON
   * DUPLICATE KEY UPDATE; 11.x refuses a triggered INSERT with generatedKeys) and
   * its table must have exactly one AUTO_INCREMENT column, read from the columns
   * PREPARE reports for `SELECT * FROM` it, each reported as that table's (not,
   * say, a view's base table). Anything else, a refused PREPARE included (no
   * SELECT privilege, say), reports no key: never a guess (#247). A server abort
   * (-72) fails the statement instead, and a damaged reply drops the session.
   */
  private async readKeylessKey(
    cas: CASConnection,
    sql: string,
    generation: number,
  ): Promise<string | undefined> {
    const table = plainInsertTarget(sql);
    if (table === undefined) {
      return undefined;
    }
    const { header, payload } = writePrepare(`SELECT * FROM ${table}`, cas.casInfo, this.charset);
    const reply = await this.exchangeOnSession(cas, generation, header, payload);
    const handle = readQueryHandle(reply);
    let columns: readonly ColumnMeta[];
    try {
      columns = parsePrepare(reply, this.charset).columns;
    } catch (error) {
      // A damaged reply may not have ended where its frame said, so nothing more
      // is sent on this session: the statement's withQueryHandle() drops it.
      if (error instanceof MalformedReplyError) {
        throw error;
      }
      if (handle !== null) {
        await this.closeQueryHandle(cas, handle, generation);
      }
      // A server abort (-72) rolled the statement back with its transaction, so
      // it fails like any statement would; only a refused PREPARE means no key.
      if (error instanceof CasReplyError && !isServerTransactionAbort(error)) {
        return undefined;
      }
      throw error;
    }
    if (handle !== null) {
      await this.closeQueryHandle(cas, handle, generation);
    }
    // A view over a table with two AUTO_INCREMENT columns can show only one, so
    // every column must come from the target table itself.
    const ownColumns = columns.every((column) =>
      isTableNamed(table, column.tableName, this.config.user),
    );
    const keyColumns = columns.filter((column) => column.isAutoIncrement).length;
    return ownColumns && keyColumns === 1 ? this.fetchLastInsertId(cas, generation) : undefined;
  }

  /**
   * Sends one statement and hands its decoded reply to `use` while the handle
   * is open.
   *
   * `commitAfter` runs an autocommit statement as a transaction that ends only
   * after `use`: the generated AUTO_INCREMENT value lives in the session, and a
   * commit lets the CAS go, so a question asked after the autocommit flag could
   * reach a new session that holds no value. The statement is then committed with
   * END_TRAN, or rolled back if anything failed.
   *
   * `binds`, encoded when the call was made, sends PREPARE and EXECUTE with
   * typed binds instead of SQL text holding the values. The handle belongs to this one call and is released
   * like any other, so it can never outlive its session or be reused. Prepared
   * statements always end by END_TRAN in autocommit mode, so a failed PREPARE,
   * which leaves the session in a transaction, is rolled back.
   *
   * The CAS can leave the transaction of an autocommit text of several statements
   * open, for example after `INSERT ...; SELECT 1` or `SELECT 1; INSERT ...`, also
   * once the last row was fetched. It is committed after `use`, or rolled back if
   * `use` failed. Other statements send nothing more: the server committed them.
   */
  private async runStatement<R>(
    sql: string,
    params: QueryParams | undefined,
    issued: IssuedOn,
    use: (
      cas: CASConnection,
      result: PrepareAndExecuteResult<DecodedRow>,
      generation: number,
    ) => Promise<R>,
    commitAfter = false,
    binds?: PreparedBinds,
    generatedKeys = false,
    shape: RowShape = "object",
  ): Promise<R> {
    return this.runOnSession(
      sql,
      params,
      issued,
      commitAfter,
      binds !== undefined,
      async (cas, reply, generation) => {
        const result = binds
          ? await this.executeHandle(cas, reply, binds, generation, generatedKeys, shape)
          : parsePrepareAndExecute(reply, cas.protoVersion, this.utcDates, this.charset, shape);
        if (binds || commitAfter || !this.autoCommit || result.resultInfos.length < 2) {
          return use(cas, result, generation);
        }
        let value: R;
        try {
          value = await use(cas, result, generation);
        } catch (error) {
          if (!(error instanceof MalformedReplyError)) {
            await this.rollbackLeftOpen(cas, generation);
          }
          throw error;
        }
        await this.commitLeftOpen(cas, generation);
        return value;
      },
      false,
      generatedKeys,
    );
  }

  /**
   * The session and transaction handling of runStatement(). It sends PREPARE when
   * `prepared`, otherwise PREPARE_AND_EXECUTE, and `run` gets the reply while its
   * handle is open, with the session generation every follow-up request must reach.
   */
  private async runOnSession<R>(
    sql: string,
    params: QueryParams | undefined,
    issued: IssuedOn,
    commitAfter: boolean,
    prepared: boolean,
    run: (cas: CASConnection, reply: Buffer, generation: number) => Promise<R>,
    discardIfRollbackFails = false,
    generatedKeys = false,
  ): Promise<R> {
    const cas = this.getOrCreateCAS();

    // Reconnecting here would drop the earlier statements of this transaction
    // and let a later commit() persist only the ones that follow.
    await this.dropSessionIfTransactionEnded(cas);
    this.assertTransactionSession(cas);

    // A query that was waiting when an earlier request ended with an unknown
    // outcome fails too, even if that session opened after this query was
    // issued or a ping has since reconnected. Running it on a new session would
    // hide that the statements before it may not have completed, and a hung
    // server would hold every waiting query for its own readTimeout. The next
    // query issued reconnects.
    if (cas === issued.cas && cas.failedExchanges !== issued.failedExchanges) {
      throw new Error("CASConnection is not connected");
    }

    // Settle the session before binding: a CAS that has gone is replaced by the
    // next request, which could otherwise be a different session than the one the
    // backslash mode was measured on.
    await cas.ensureSession();

    // Only a backslash, CR or LF is escaped differently by the two modes, and only
    // a backslash in a quoted span of the SQL can move its markers, so anything
    // else binds the same on every session and skips the probe.
    const resolvedSql =
      !prepared && params !== undefined
        ? interpolateParams(
            sql,
            params,
            needsBackslashMode(params) || findPlaceholders(sql) === undefined
              ? await this.ensureBackslashMode(cas)
              : true,
          )
        : sql;

    // SET SYSTEM PARAMETERS can change no_backslash_escapes for this session, so a
    // statement that may do so makes the next bound statement measure it again.
    if (maySetSystemParameters(sql)) {
      this.noBackslashEscapes = null;
    }

    const deferCommit = (commitAfter || prepared) && this.autoCommit;
    // The statement commits itself: its reply is the only one that can say it did.
    const commitsOnExecute = !prepared && this.autoCommit && !deferCommit;
    const { header, payload } = prepared
      ? writePrepare(sql, cas.casInfo, this.charset)
      : writePrepareAndExecute(
          resolvedSql,
          commitsOnExecute,
          cas.casInfo,
          this.charset,
          generatedKeys,
        );

    // Before the first statement a ping may truthfully report OUT_TRAN.
    if (!this.autoCommit && this.transactionGeneration === null) {
      this.transactionEndReplies = cas.outOfTransactionReplies;
    }

    // Taken after the exchange: sending can replace a session whose CAS has gone,
    // and the statement then ran on the new session that COMMIT must reach.
    let generation = cas.connectionGeneration;
    let executeReply: Buffer | undefined;
    let commitSent = false;
    let unknownAtCommit = 0;
    try {
      const responsePayload = await cas.sendAndRecv(header, payload);
      executeReply = responsePayload;
      generation = cas.connectionGeneration;

      const finished = await this.withQueryHandle(cas, responsePayload, async () => {
        await this.bindTransactionSession(cas);

        const value = await run(cas, responsePayload, generation);
        if (deferCommit) {
          commitSent = true;
          unknownAtCommit = cas.unknownOutcomes;
          await this.endStatementTransaction(cas, EndTranType.COMMIT, generation);
        }
        return value;
      });

      // A FETCH or the handle's release may have reported the end of the
      // transaction, so this statement cannot be called part of it.
      if (this.transactionEnded(cas)) {
        await cas.discardSession(false);
        throw new ConnectionLostError("Connection lost during transaction");
      }
      return finished;
    } catch (error) {
      // An error reply holds no handle, and parsing it is the first thing that throws.
      if (commitsOnExecute && executeReply && readQueryHandle(executeReply) === null) {
        await this.dropSessionIfCommitLost(cas, error);
      }
      if (deferCommit) {
        // A CALL can have written before its FETCH or COMMIT failed.
        const discard =
          discardIfRollbackFails ||
          (executeReply !== undefined && isCallStatement(readStatementType(executeReply)));
        const rolledBack = await this.endStatementTransaction(
          cas,
          EndTranType.ROLLBACK,
          generation,
        ).catch(async (rollbackError: unknown) => {
          // A batch whose sets partly ran may still be on the session, and the next
          // autocommit statement would commit it; the server discards it with the session.
          // Once COMMIT was sent the batch may have been committed whatever its reply
          // said. Before that, a ROLLBACK the server answered leaves nothing in doubt;
          // only a damaged reply does.
          if (discard && cas.isConnected && cas.connectionGeneration === generation) {
            await cas.discardSession(commitSent || !(rollbackError instanceof CasReplyError));
          }
          return false;
        });
        // Once the server answered COMMIT with an error, only a ROLLBACK it answered
        // settles the batch, and a refused one discards the session above. A
        // destroy() can leave none sent, or tear the session down before that
        // discard; nothing else counted the outcome then, and no session is left.
        if (
          discard &&
          commitSent &&
          error instanceof CasReplyError &&
          !rolledBack &&
          cas.unknownOutcomes === unknownAtCommit
        ) {
          cas.recordUnknownOutcome();
        }
      }
      throw error;
    }
  }

  /**
   * Sends EXECUTE for the handle in a PREPARE reply. It must reach the session
   * that prepared it: on any other session the same number is another statement
   * or nothing. The CAS ignores extra values, so the count is checked against
   * the server's here.
   */
  private async executeHandle(
    cas: CASConnection,
    prepareReply: Buffer,
    binds: PreparedBinds,
    generation: number,
    generatedKeys: boolean,
    shape: RowShape,
  ): Promise<PrepareAndExecuteResult<DecodedRow>> {
    const statement = parsePrepare(prepareReply, this.charset);
    if (statement.bindCount !== binds.count) {
      throw new Error(
        `Parameter count mismatch: the statement has ${statement.bindCount} markers, got ${binds.count} values`,
      );
    }

    const ready = binds.lobs ? await this.uploadLobs(cas, generation, binds) : binds;
    const { header, payload } = writeExecute(statement, ready, cas.casInfo, generatedKeys);
    const reply = await this.exchangeOnSession(cas, generation, header, payload);
    return parseExecute(reply, statement, cas.protoVersion, this.utcDates, this.charset, shape);
  }

  /**
   * Uploads every blob() and clob() parameter of `binds` on the session that
   * prepared the statement, after PREPARE so bad SQL fails before any upload, and
   * returns the binds with each LOB's handle in place. The LOBs belong to the
   * statement's transaction: runOnSession() commits or rolls back an autocommit
   * statement, and a caller's transaction stays the caller's. A handle is never
   * reused: each statement creates its own.
   */
  private async uploadLobs(
    cas: CASConnection,
    generation: number,
    binds: PreparedBinds,
  ): Promise<PreparedBinds> {
    const handles: Buffer[] = [];
    for (const { param } of binds.lobs ?? []) {
      handles.push(await this.uploadLob(cas, generation, param));
    }
    return bindLobHandles(binds, handles);
  }

  /**
   * LOB_NEW, then one LOB_WRITE per LOB_WRITE_CHUNK_SIZE bytes, each checked to
   * have stored everything sent. The source is read only as fast as the writes
   * are answered, and the handle EXECUTE gets states the size written.
   */
  private async uploadLob(
    cas: CASConnection,
    generation: number,
    param: LobParam,
  ): Promise<Buffer> {
    consumeSource(param.source);
    const type = param.kind === "blob" ? CUBRIDDataType.BLOB : CUBRIDDataType.CLOB;
    const chunks = lobChunks(param, LOB_WRITE_CHUNK_SIZE, this.charset);
    let handle: Buffer;
    let offset = 0;
    try {
      const created = writeLobNew(type, cas.casInfo);
      handle = parseLobNew(
        await this.exchangeOnSession(cas, generation, created.header, created.payload),
        type,
      );
      for (;;) {
        // The signal also stops a wait on the source, not only on the server.
        const next = await cas.awaitScoped(chunks.next());
        if (next.done) {
          break;
        }
        const { header, payload } = writeLobWrite(handle, offset, next.value, cas.casInfo);
        const reply = await this.exchangeOnSession(cas, generation, header, payload);
        offset += parseLobWrite(reply, next.value.length);
      }
    } catch (error) {
      // Not awaited: a source that never yields would hold the statement.
      chunks.return(undefined).catch(() => undefined);
      destroySource(param);
      throw error;
    }
    return setLobHandleSize(handle, offset);
  }

  private async exchangeOnSession(
    cas: CASConnection,
    generation: number,
    header: Buffer,
    payload: Buffer,
  ): Promise<Buffer> {
    const reply = await cas.sendAndRecvOnSession(generation, header, payload);
    if (!reply) {
      throw new ConnectionLostError("Connection lost before the prepared statement finished");
    }
    return reply;
  }

  /**
   * Ends the transaction of a statement run by runStatement(commitAfter), on its
   * own session. Resolves false when that session is gone and nothing was sent.
   */
  private async endStatementTransaction(
    cas: CASConnection,
    type: EndTranType,
    generation: number,
  ): Promise<boolean> {
    const { header, payload } = writeEndTran(type, cas.casInfo);
    const responsePayload = await cas.sendAndRecvOnSession(generation, header, payload);
    if (responsePayload) {
      try {
        parseSimpleResponse(responsePayload);
      } catch (error) {
        if (error instanceof MalformedReplyError) {
          // A damaged END_TRAN says nothing about what the server did. Drop the
          // session and count the outcome as unknown, whether this was the
          // deferred COMMIT or the ROLLBACK of a failed autocommit statement.
          await cas.discardSession(true);
          sessionDiscardedFor.add(error);
        }
        if (type === EndTranType.COMMIT) {
          await this.dropSessionIfCommitLost(cas, error);
        }
        throw error;
      }
      return true;
    }
    if (type === EndTranType.COMMIT) {
      // The session that ran the statement is gone, and so are its changes.
      throw new ConnectionLostError("Connection lost before the statement was committed");
    }
    return false;
  }

  /** Sends GET_LAST_INSERT_ID and returns the session's value, or undefined if it has none. */
  private async fetchLastInsertId(
    cas: CASConnection,
    generation?: number,
  ): Promise<string | undefined> {
    const { header, payload } = writeGetLastInsertId(cas.casInfo);
    const reply =
      generation === undefined
        ? await cas.sendAndRecv(header, payload)
        : await this.exchangeOnSession(cas, generation, header, payload);
    return parseGetLastInsertId(reply);
  }

  /** A new session starts with no value, whatever the last one held. */
  private followInsertIdSession(cas: CASConnection): void {
    if (this.insertIdGeneration !== cas.connectionGeneration) {
      this.insertIdGeneration = cas.connectionGeneration;
      this.insertIdBaseline = undefined;
    }
  }

  /** The statement that just ran or failed may have changed the session's value. */
  private forgetInsertId(): void {
    if (this.cas) {
      this.followInsertIdSession(this.cas);
      this.insertIdBaseline = null;
    }
  }

  /**
   * When the baseline is unknown, read the server's value before a statement that
   * may ask for it: see readExecuteResult().
   */
  private async readInsertIdBaseline(sql: string): Promise<void> {
    const cas = this.getOrCreateCAS();
    this.followInsertIdSession(cas);
    if (this.insertIdBaseline !== null || !isPlainInsert(sql)) {
      return;
    }
    this.assertTransactionSession(cas);
    if (cas.isConnected) {
      try {
        const value = await this.fetchLastInsertId(cas);
        this.followInsertIdSession(cas);
        this.insertIdBaseline = value;
      } catch (error) {
        // This read is outside withQueryHandle(), so a damaged reply, which may
        // not have ended where its frame said, must drop the session here.
        if (error instanceof MalformedReplyError) {
          // Inside a transaction this drops uncommitted work without a reply saying so.
          await cas.discardSession(true);
        }
        throw error;
      }
    }
  }

  /**
   * Run `use`, then release the query handle held by `response` however `use`
   * ended. The handle is read first because decoding the response can fail
   * after the server has already allocated it. A discarded session has no
   * handle left to release, and closeQueryHandle() sends nothing on it.
   */
  private async withQueryHandle<R>(
    cas: CASConnection,
    response: Buffer,
    use: () => Promise<R>,
  ): Promise<R> {
    const queryHandle = readQueryHandle(response);
    const generation = cas.connectionGeneration;

    try {
      return await use();
    } catch (error) {
      // A damaged reply may not have ended where its frame said, so another
      // request here could read stale bytes as its answer, or wait forever.
      // The server rolls back the session's work and frees its handles.
      // A step inside `use` may have dropped the session already, as the deferred
      // COMMIT does; discarding it again would count one failed request twice.
      if (error instanceof MalformedReplyError && !sessionDiscardedFor.has(error)) {
        await cas.discardSession(true);
      }
      throw error;
    } finally {
      if (queryHandle !== null) {
        await this.closeQueryHandle(cas, queryHandle, generation);
      }
    }
  }

  /** True when an open transaction's session is gone, or the server rolled it back. */
  private isTransactionSessionLost(cas: CASConnection): boolean {
    if (this.autoCommit) {
      return false;
    }

    return (
      this.transactionAbort !== null ||
      !cas.isConnected ||
      (this.transactionGeneration !== null &&
        cas.connectionGeneration !== this.transactionGeneration)
    );
  }

  /** Nothing was lost if this adapter never held a transaction on a session. */
  private notConnectedError(cas: CASConnection): Error {
    const message = "Not connected";
    return this.isTransactionSessionLost(cas)
      ? new ConnectionLostError(message)
      : new Error(message);
  }

  private assertTransactionSession(cas: CASConnection): void {
    // Keeping the reply as the cause reports the same code and kind as the
    // statement that failed, so a caller can tell this is worth a retry.
    if (this.transactionAbort !== null) {
      throw new Error("The server already rolled back this transaction, so nothing was sent", {
        cause: this.transactionAbort,
      });
    }

    if (this.isTransactionSessionLost(cas)) {
      throw new ConnectionLostError("Connection lost during transaction");
    }
  }

  /**
   * Called after a statement ran. If the session changed underneath it, that
   * statement is open on the new session, so drop the session rather than
   * let a later autocommit query persist work reported here as failed.
   *
   * The same goes for a transaction the server reports as over. See
   * transactionEnded().
   */
  private async bindTransactionSession(cas: CASConnection): Promise<void> {
    if (!this.autoCommit && this.transactionGeneration === null) {
      this.transactionGeneration = cas.connectionGeneration;
    }

    if (this.isTransactionSessionLost(cas) || this.transactionEnded(cas)) {
      await cas.discardSession(false);
      throw new ConnectionLostError("Connection lost during transaction");
    }
  }

  /**
   * Whether any reply since the transaction's first statement, END_TRAN aside,
   * said no transaction is open. Every reply inside a transaction says IN_TRAN on
   * CUBRID 10.2 to 11.4, even after -72, so this would mean the earlier statements
   * are gone and the next one would start over on a healthy session. It covers
   * FETCH, handle releases and pings too, because any later reply overwrites the
   * status, and a later statement would make it look open again.
   */
  private transactionEnded(cas: CASConnection): boolean {
    return (
      !this.autoCommit &&
      this.transactionEndReplies !== null &&
      cas.outOfTransactionReplies !== this.transactionEndReplies
    );
  }

  /** Dropping the session turns this into a lost transaction, which everything checks. */
  private async dropSessionIfTransactionEnded(cas: CASConnection): Promise<void> {
    if (cas.isConnected && this.transactionEnded(cas)) {
      await cas.discardSession(false);
    }
  }

  /** Retain a failed first statement's session so reconnection cannot hide it. */
  private bindSessionLostByFirstStatement(): void {
    if (
      !this.autoCommit &&
      this.transactionGeneration === null &&
      this.cas &&
      !this.cas.isConnected
    ) {
      this.transactionGeneration = this.cas.connectionGeneration;
    }
  }

  /**
   * -199 or -111 answering a request that commits, COMMIT or a statement sent
   * with the autocommit flag: cub_server may have committed it before the CAS
   * lost the reply (#362, #365). It ends like a lost reply would: the session is
   * dropped and counted as an unknown outcome, which every later report of it reads.
   */
  private async dropSessionIfCommitLost(cas: CASConnection, error: unknown): Promise<void> {
    if (!isLostCommitRequest(error)) {
      return;
    }
    // Counted first: a destroy() that has already run, or that runs before the
    // discard is reached, leaves the outcome just as unknown.
    cas.recordUnknownOutcome();
    if (cas.isConnected) {
      await cas.discardSession(false);
    }
  }

  /**
   * After -199 the CAS has lost cub_server, so unlike after -72 its session is
   * not healthy: a live 11.2 CAS answered the next statement with -224. A commit()
   * or rollback() that ends the transaction without a successful ROLLBACK drops
   * it. Every reply is in hand, so this adds no unknown outcome.
   */
  private async dropSessionIfServerLost(cas: CASConnection): Promise<void> {
    if (isLostServerRequest(this.transactionAbort) && cas.isConnected) {
      await cas.discardSession(false);
    }
  }

  private recordTransactionAbort(error: unknown): void {
    if (!this.autoCommit && isServerTransactionAbort(error)) {
      this.transactionAbort = error;
    }
  }

  /** Whether a request of the open manual transaction has an unknown outcome. */
  private transactionOutcomeUnknown(cas: CASConnection | null): boolean {
    return (
      this.lastTransactionUnknown ||
      (this.transactionUnknownOutcomes !== null &&
        cas !== null &&
        cas.unknownOutcomes !== this.transactionUnknownOutcomes)
    );
  }

  private endTransaction(): void {
    this.lastTransactionUnknown = this.transactionOutcomeUnknown(this.cas);
    this.transactionUnknownOutcomes = null;
    this.autoCommit = true;
    this.transactionGeneration = null;
    this.transactionEndReplies = null;
    this.transactionAbort = null;
  }

  /** The server discarded the work, so there is nothing left to end. */
  private endTransactionIfSessionLost(cas: CASConnection): void {
    if (this.isTransactionSessionLost(cas)) {
      this.endTransaction();
    }
  }

  private getOrCreateCAS(): CASConnection {
    if (!this.cas) {
      const casConfig: CASConnectionConfig = {
        host: this.config.host,
        port: this.config.port,
        database: this.config.database,
        user: this.config.user,
        password: this.config.password,
        ...(this.config.connectionTimeout !== undefined && {
          connectionTimeout: this.config.connectionTimeout,
        }),
        ...(this.config.maxConnectionRetryCount !== undefined && {
          maxConnectionRetryCount: this.config.maxConnectionRetryCount,
        }),
        ...(this.config.readTimeout !== undefined && {
          readTimeout: this.config.readTimeout,
        }),
        ...(this.config.maxReplyBytes !== undefined && {
          maxFrameLength: this.config.maxReplyBytes,
        }),
        sessionParameters: toSessionParameters(this.transactionOptions),
        ...this.resolveSslConfig(),
      };
      this.cas = new CASConnection(casConfig);
    }

    return this.cas;
  }

  /**
   * Translate the public `ssl` option (boolean | ClientSSLOptions) into the flat
   * TLS fields understood by CASConnectionConfig. Returns an empty object when
   * SSL is disabled so the non-SSL path is untouched.
   */
  private resolveSslConfig(): Partial<CASConnectionConfig> {
    const ssl = this.config.ssl;
    if (!ssl) {
      return {};
    }
    if (ssl === true) {
      return { ssl: true };
    }
    return {
      ssl: true,
      ...(ssl.rejectUnauthorized !== undefined && {
        rejectUnauthorized: ssl.rejectUnauthorized,
      }),
      ...(ssl.ca !== undefined && { ca: isBytes(ssl.ca) ? asBuffer(ssl.ca) : ssl.ca }),
      ...(ssl.servername !== undefined && { servername: ssl.servername }),
    };
  }

  /**
   * Return the negotiated backslash-escaping mode for the current connection,
   * probing again whenever the session has changed since it was measured.
   */
  private async ensureBackslashMode(cas: CASConnection): Promise<boolean> {
    if (
      this.noBackslashEscapes === null ||
      this.backslashModeGeneration !== cas.connectionGeneration
    ) {
      const generation = cas.connectionGeneration;
      this.noBackslashEscapes = await this.negotiateBackslashEscapes(cas);
      this.backslashModeGeneration = generation;
    }
    return this.noBackslashEscapes;
  }

  /**
   * Probe the live server to determine whether backslash-escape processing is
   * active, mirroring the CUBRID JDBC/pycubrid strategy.
   *
   * Sends `SELECT CHAR_LENGTH('\\')` (a literal two-backslash string):
   *   - result `2` -> backslash is a literal character
   *     (`no_backslash_escapes=yes`, the CUBRID default) -> returns `true`.
   *   - result `1` -> backslash-escape processing is on -> returns `false`.
   *
   * Any other result is treated as unknown and rejected rather than guessed,
   * because guessing wrong silently corrupts every string parameter.
   */
  private async negotiateBackslashEscapes(cas: CASConnection): Promise<boolean> {
    const { header, payload } = writePrepareAndExecute(
      "SELECT CHAR_LENGTH('\\\\')",
      // Never autocommit: that would commit an open transaction, and in autocommit
      // mode end the turn of the session the statement is about to bind on.
      false,
      cas.casInfo,
    );
    const responsePayload = await cas.sendAndRecv(header, payload);

    return this.withQueryHandle(cas, responsePayload, async () => {
      // Reads one INT: the timezone option has nothing to apply to.
      const result = parsePrepareAndExecute(responsePayload, cas.protoVersion);
      const firstRow = result.rows[0];
      const length = firstRow ? Number(Object.values(firstRow)[0]) : NaN;

      if (length === 2) {
        return true;
      }
      if (length === 1) {
        return false;
      }
      throw new Error(
        `Unable to determine CUBRID backslash-escaping mode: CHAR_LENGTH probe ` +
          `returned ${String(length)} (expected 1 or 2). Refusing to guess, as an ` +
          `incorrect mode silently corrupts string parameters.`,
      );
    });
  }

  private async fetchRemaining(
    cas: CASConnection,
    result: PrepareAndExecuteResult<DecodedRow>,
    allRows: DecodedRow[],
    shape: RowShape,
  ): Promise<void> {
    const generation = cas.connectionGeneration;
    const fetchSize = this.config.fetchSize ?? DEFAULT_FETCH_SIZE;

    while (allRows.length < result.totalTupleCount) {
      const rows = await this.fetchWindow(
        cas,
        generation,
        result,
        allRows.length,
        fetchSize,
        shape,
      );
      allRows.push(...rows);
    }
  }

  /**
   * Reads the value of a CALL or EVALUATE, which the CAS sends only in reply to a
   * FETCH, and returns the result with it.
   *
   * `commitsOnExecute` marks a statement sent with the autocommit flag. The CAS
   * commits a CALL only when its value has been sent, so without this FETCH the
   * work of the procedure would be rolled back with the session. If the server
   * refuses the FETCH, the CALL is rolled back, so the error means it did nothing.
   * A value of a type this driver cannot decode leaves the result without a row.
   *
   * In a text of several statements, such as `CALL ...; INSERT ...`, the reply to
   * the statement can say that everything is committed already. The value is gone
   * then, and a FETCH would fail with -1012 for work that is kept: no row either.
   * A ROLLBACK in the text closes the value too, but the reply still says that a
   * transaction is open. A FETCH would fail, or read the result of a later statement.
   */
  private async fetchCallValue(
    cas: CASConnection,
    result: PrepareAndExecuteResult<DecodedRow>,
    commitsOnExecute: boolean,
    shape: RowShape,
  ): Promise<PrepareAndExecuteResult<DecodedRow>> {
    const generation = cas.connectionGeneration;
    const rows = [...result.rows];
    const ownsTransaction = commitsOnExecute && this.autoCommit;
    const rolledBack = result.resultInfos.some(
      ({ statementType }) => statementType === StatementType.ROLLBACK_WORK,
    );
    let totalTupleCount = rolledBack ? rows.length : result.totalTupleCount;
    if (ownsTransaction && cas.lastReplyOutOfTransaction) {
      return { ...result, totalTupleCount: rows.length };
    }
    try {
      await this.fetchRemaining(cas, { ...result, totalTupleCount }, rows, shape);
    } catch (error) {
      if (error instanceof UnsupportedValueError) {
        // The CALL ran and the whole reply was read. Failing it now would tell the
        // caller to run it again, so only the value is missing.
        totalTupleCount = rows.length;
      } else {
        if (ownsTransaction) {
          await this.dropSessionIfCommitLost(cas, error);
        }
        if (ownsTransaction && !(error instanceof MalformedReplyError)) {
          await this.rollbackLeftOpen(cas, generation);
        }
        throw error;
      }
    }
    if (ownsTransaction) {
      await this.commitLeftOpen(cas, generation);
    }
    return { ...result, rows, totalTupleCount };
  }

  /**
   * Commits a statement or text that was sent with the autocommit flag, if the
   * server still reports an open transaction.
   */
  private async commitLeftOpen(cas: CASConnection, generation: number): Promise<void> {
    // A session lost since the last reply still has the work to commit, so this asks
    // for the reply and not for the session: the COMMIT then fails as it should.
    if (cas.lastReplyOutOfTransaction) {
      return;
    }
    const unknownAtCommit = cas.unknownOutcomes;
    try {
      await this.endStatementTransaction(cas, EndTranType.COMMIT, generation);
    } catch (error) {
      // A refused COMMIT can leave the work open, and the next autocommit
      // statement on this session would commit it.
      if (error instanceof CasReplyError) {
        await this.rollbackLeftOpen(cas, generation, unknownAtCommit);
      }
      throw error;
    }
  }

  /**
   * Rolls back failed autocommit work that is still open, or drops its session if
   * the server refuses. `unknownAtCommit` is the count of unknown outcomes before a
   * COMMIT that the server refused: from then on only an answered ROLLBACK says what
   * became of the work, also when a destroy() leaves no session to roll back.
   */
  private async rollbackLeftOpen(
    cas: CASConnection,
    generation: number,
    unknownAtCommit?: number,
  ): Promise<void> {
    if (cas.lastReplyOutOfTransaction) {
      return;
    }
    const rolledBack = await this.endStatementTransaction(
      cas,
      EndTranType.ROLLBACK,
      generation,
    ).catch(async () => {
      if (cas.isConnected && cas.connectionGeneration === generation) {
        await cas.discardSession(unknownAtCommit !== undefined);
      }
      return false;
    });
    if (!rolledBack && cas.unknownOutcomes === unknownAtCommit) {
      cas.recordUnknownOutcome();
    }
  }

  /** Sends one FETCH for the rows after the first `fetched`, and returns its rows. */
  private async fetchWindow(
    cas: CASConnection,
    generation: number,
    result: PrepareAndExecuteResult<DecodedRow>,
    fetched: number,
    fetchSize: number,
    shape: RowShape,
  ): Promise<DecodedRow[]> {
    const { header, payload } = writeFetch(result.queryHandle, fetched, fetchSize, cas.casInfo);
    // The handle exists only on this session, and FETCH is not a new request
    // that could be probed or moved to another one.
    const fetchPayload = await cas.sendAndRecvOnSession(generation, header, payload);
    if (fetchPayload === null) {
      throw new ConnectionLostError("Connection lost during FETCH");
    }
    const fetchResult = parseFetch(
      fetchPayload,
      result.columns,
      this.utcDates,
      this.charset,
      shape,
      isCallStatement(result.statementType),
    );

    // Returning a partial result as success silently corrupts the query
    // contract. The execute response still promises more rows here.
    if (fetchResult.tupleCount <= 0) {
      throw new Error(
        `CUBRID FETCH returned no rows before the expected ${result.totalTupleCount} rows`,
      );
    }
    if (
      fetchResult.rows.length !== fetchResult.tupleCount ||
      fetched + fetchResult.tupleCount > result.totalTupleCount
    ) {
      throw new Error("CUBRID FETCH returned an inconsistent row count");
    }

    return fetchResult.rows;
  }

  /**
   * Replace every LOB locator in `rows` with its content: a Buffer for a BLOB and
   * a string for a CLOB. A row never leaves the driver holding a locator.
   *
   * This runs inside the query's own turn because a locator cannot be kept: on
   * CUBRID 10.2 to 11.4 a later commit of a DELETE or UPDATE, or a rollback,
   * deletes the file it names, and there is no request that holds it or releases
   * it. The session is pinned for the same reason a query handle's release is:
   * sendAndRecv() could move to a new session after an autocommit reply.
   *
   * The sizes are checked before the first read, so a result over the limit
   * costs no LOB transfer and no memory.
   */
  private async loadLobs(
    cas: CASConnection,
    generation: number,
    rows: DecodedRow[],
    columns: readonly ColumnMeta[],
    endsReadTransaction: boolean,
    cursor?: StreamCursor,
  ): Promise<void> {
    const { cells, total } = this.measureLobs(rows, columns, "query");
    let replyDamaged = false;

    try {
      for (const { row, index, name, lob } of cells) {
        setCell(
          row,
          index,
          name,
          decodeLob(
            name,
            lob,
            await this.readLob(cas, generation, name, lob, cursor),
            this.charset,
          ),
        );
      }
    } catch (error) {
      replyDamaged = error instanceof MalformedReplyError;
      throw error;
    } finally {
      // An empty LOB sends no LOB_READ, and nothing may follow a damaged reply.
      if (total > 0 && !replyDamaged && endsReadTransaction) {
        await this.endReadTransaction(cas, generation);
      }
    }
  }

  /** Loads one row of a stream and returns whether that sent a LOB_READ. See streamWindows(). */
  private async loadRowLobs(
    cas: CASConnection,
    generation: number,
    row: DecodedRow,
    columns: readonly ColumnMeta[],
    cursor?: StreamCursor,
  ): Promise<boolean> {
    const { cells, total } = this.measureLobs([row], columns, "row");

    for (const { index, name, lob } of cells) {
      assertStreamWanted(cursor);
      setCell(
        row,
        index,
        name,
        decodeLob(name, lob, await this.readLob(cas, generation, name, lob, cursor), this.charset),
      );
    }

    return total > 0;
  }

  /** Finds the LOB cells of `rows` and refuses them if their content is over the limit. */
  private measureLobs(
    rows: DecodedRow[],
    columns: readonly ColumnMeta[],
    scope: "query" | "row",
  ): { cells: LobCell[]; total: number } {
    const limit = this.config.maxLobBytes ?? DEFAULT_MAX_LOB_BYTES;
    const cells: LobCell[] = [];
    let total = 0;

    for (const row of rows) {
      for (const { index, name, value: lob } of rowCells(row, columns)) {
        if (!(lob instanceof LobLocator)) {
          continue;
        }
        total += lob.size;
        if (total > limit) {
          throw new UnsupportedValueError(
            `CUBRID column "${name}" takes this ${scope}'s LOB content to ${total} bytes, ` +
              `over the maxLobBytes limit of ${limit}`,
          );
        }
        cells.push({ row, index, name, lob });
      }
    }

    return { cells, total };
  }

  private async readLob(
    cas: CASConnection,
    generation: number,
    name: string,
    lob: LobLocator,
    cursor?: StreamCursor,
  ): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let received = 0;

    while (received < lob.size) {
      assertStreamWanted(cursor);
      const length = Math.min(lob.size - received, LOB_READ_CHUNK_SIZE);
      const { header, payload } = writeLobRead(lob.handle, received, length, cas.casInfo);
      const response = await cas.sendAndRecvOnSession(generation, header, payload);

      if (response === null) {
        throw new ConnectionLostError("CASConnection is not connected");
      }

      const chunk = parseLobRead(response, length);
      // The reply has now been consumed; cancellation may interrupt before
      // any subsequent LOB_READ or another column, never mid-frame.
      assertStreamWanted(cursor);
      if (chunk.length === 0) {
        throw new UnsupportedValueError(
          `CUBRID column "${name}" holds ${received} of its declared ${lob.size} LOB bytes`,
        );
      }

      chunks.push(chunk);
      received += chunk.length;
    }

    return Buffer.concat(chunks, received);
  }

  /**
   * LOB_READ opens a transaction on the server, so an autocommit session is left
   * with one after its statement finished, and CAS_INFO stops reporting it as
   * releasable: an idle client would keep its CAS. Nothing was changed, so this
   * only ends that. Inside a caller's transaction there is nothing to do.
   */
  private async endReadTransaction(cas: CASConnection, generation: number): Promise<void> {
    if (!this.autoCommit) {
      return;
    }

    try {
      const { header, payload } = writeEndTran(EndTranType.COMMIT, cas.casInfo);
      const responsePayload = await cas.sendAndRecvOnSession(generation, header, payload);

      if (responsePayload) {
        parseSimpleResponse(responsePayload);
      }
    } catch {
      // The rows are complete and must still be returned, but this reply cannot
      // be trusted to have left the stream aligned, so nothing more goes on this
      // session, not even the query handle's release.
      if (cas.isConnected) {
        await cas.discardSession(false);
      }
    }
  }

  /**
   * Best-effort release on the session that created the handle, so a cleanup
   * failure cannot replace the caller's own error. If that session is gone the
   * server has dropped the handle with it and nothing is sent.
   */
  private async closeQueryHandle(
    cas: CASConnection,
    queryHandle: number,
    generation: number,
  ): Promise<void> {
    try {
      const { header, payload } = writeCloseReqHandle(queryHandle, cas.casInfo);
      const responsePayload = await cas.releaseOnSession(generation, header, payload);

      if (responsePayload) {
        parseSimpleResponse(responsePayload);
      }
    } catch {
      // Best-effort cleanup — ignore errors
    }
  }
}

/**
 * Checks a statement sent as SQL text when it is called, before it waits for its
 * turn or sends anything, as bindOrRefuse() does for a prepared one: every value,
 * and the number of values against the SQL's `?` markers. Only when the server's
 * backslash mode decides where the markers are is the count checked later, once
 * that mode is known and still before the statement is sent. Without `params` the
 * SQL is sent as written.
 *
 * Returns a copy of the values, read once: an accessor or a Proxy could otherwise
 * answer the backslash-mode check and the rendering differently. A blob() or
 * clob() value is refused first, with the TypeError of refuseLobParams().
 */
function literalOrRefuse(
  sql: string,
  params: QueryParams | undefined,
  message: string,
  charset: TextCharset,
): QueryParams | undefined {
  const values = params === undefined ? undefined : Array.from(params);
  if (values !== undefined) {
    refuseLobParams(values);
  }
  try {
    assertEncodable(sql, charset, "SQL text");
    if (values === undefined) {
      return undefined;
    }
    assertLiteralParams(values, charset);
    const markers = findPlaceholders(sql);
    if (markers !== undefined) {
      assertParameterCount(markers.length, values.length);
    }
    return values;
  } catch (error) {
    // Refused when called: nothing was sent.
    throw withOutcome(mapError("query", error, message), false);
  }
}

/**
 * Checks the SQL and encodes the values when a prepared method is called, before
 * it waits for its turn or sends anything: a refused statement must not read the
 * insert id, open a session or be probed. The binds are a snapshot, so changing
 * the array afterwards does not change what is sent.
 */
function bindOrRefuse(
  sql: string,
  params: readonly PreparedQueryParam[] | undefined,
  message: string,
  charset: TextCharset,
): PreparedBinds {
  try {
    assertPreparableSql(sql);
    assertEncodable(sql, charset, "SQL text");
    return encodePreparedParams(params ?? [], charset);
  } catch (error) {
    // Refused when called: nothing was sent.
    throw withOutcome(mapError("query", error, message), false);
  }
}

/**
 * bindOrRefuse() for executeMany(): every set is checked and encoded before
 * anything is sent, and all sets must have the same number of values.
 */
function bindManyOrRefuse(
  sql: string,
  paramSets: readonly QueryParams[],
  charset: TextCharset,
): PreparedBinds[] {
  try {
    if (!Array.isArray(paramSets)) {
      throw new TypeError("paramSets must be an array of parameter arrays");
    }
    assertPreparableSql(sql);
    assertSingleStatement(sql);
    assertEncodable(sql, charset, "SQL text");

    // Array.from() visits holes, which map() would skip.
    const sets = Array.from(paramSets, (params, index) => {
      if (!Array.isArray(params)) {
        throw new TypeError(`parameter set ${index} is not an array`);
      }
      if (params.some(isLobParam)) {
        throw new LobParamError(
          `parameter set ${index} holds a blob() or clob() value, which executeMany() cannot ` +
            "send; use executePrepared() for each row",
        );
      }
      return encodePreparedParams(params, charset);
    });
    const mismatch = sets.findIndex((set) => set.count !== sets[0]!.count);
    if (mismatch !== -1) {
      throw new Error(
        `Parameter count mismatch: parameter set ${mismatch} has ${sets[mismatch]!.count} ` +
          `values, parameter set 0 has ${sets[0]!.count}`,
      );
    }
    return sets;
  } catch (error) {
    // Refused when called: nothing was sent.
    throw withOutcome(mapError("query", error, BATCH_FAILED), false);
  }
}

/** The end of the EXECUTE_ARRAY request that starts at `start`; see EXECUTE_ARRAY_MAX_BYTES. */
function requestEnd(sets: readonly PreparedBinds[], start: number): number {
  let size = sets[start]!.bytes.length;
  let end = start + 1;
  while (end < sets.length && size + sets[end]!.bytes.length <= EXECUTE_ARRAY_MAX_BYTES) {
    size += sets[end]!.bytes.length;
    end++;
  }
  return end;
}

/** A stream source is read only once, so a failed upload releases one that can be destroyed. */
function destroySource(param: LobParam): void {
  const source = param.source as { destroy?: unknown };
  if (isStreamSource(param.source) && typeof source.destroy === "function") {
    (source.destroy as () => void).call(source);
  }
}

/** Rows of either shape with their columns: a QueryResult or an ArrayQueryResult. */
type DecodedResult = QueryResult | ArrayQueryResult;

/** The row shape valid options ask for. */
function rowShape(options: QueryOptions | StreamOptions | undefined): RowShape {
  return wantsArrayRows(options) ? "array" : "object";
}

/** A LOB locator in a decoded row: its position for an array row, its name for both. */
interface LobCell {
  row: DecodedRow;
  index: number;
  name: string;
  lob: LobLocator;
}

/**
 * The cells of a decoded row. An object row yields its own keys, in their order,
 * so a column that a later same-named one replaced is not there and its LOB is
 * never read. An array row yields every column, named by its metadata.
 */
function rowCells(
  row: DecodedRow,
  columns: readonly ColumnMeta[],
): Array<{ index: number; name: string; value: unknown }> {
  if (Array.isArray(row)) {
    return row.map((value, index) => ({ index, name: columns[index]?.name ?? "", value }));
  }
  return Object.entries(row).map(([name, value]) => ({ index: -1, name, value }));
}

function toColumnInfo(column: ColumnMeta): ColumnInfo {
  const typeName = (id: number): string => TYPE_NAMES[id] ?? `UNKNOWN(${id})`;
  return {
    name: column.name,
    type: typeName(column.type),
    ...(column.elementType === undefined ? {} : { elementType: typeName(column.elementType) }),
    precision: column.precision,
    scale: column.scale,
    nullable: column.isNullable,
  };
}

function decodeLob(
  name: string,
  lob: LobLocator,
  content: Buffer,
  charset: TextCharset,
): Buffer | string {
  if (lob.type === CUBRIDDataType.BLOB) {
    return content;
  }
  if (charset === "iso-8859-1") {
    return content.toString("latin1");
  }

  try {
    return CLOB_DECODER.decode(content);
  } catch (error) {
    throw new UnsupportedValueError(`CUBRID CLOB column "${name}" is not valid UTF-8`, {
      cause: error,
    });
  }
}

/**
 * `generatedKeys` for one INSERT or REPLACE only: the flag is never sent with
 * another statement, where it would change nothing but could make an INSERT later
 * in an `a; b` string fail on 11.x.
 */
function wantsKeys(sql: string, options: ExecuteOptions | undefined): boolean {
  return options?.generatedKeys === true && isSingleInsert(sql);
}

/** A `number` while the id is a safe integer, a `bigint` beyond that. */
function setInsertId(executed: ExecuteResult, text: string | undefined): void {
  if (text === undefined) {
    return;
  }
  const id = BigInt(text);
  executed.lastInsertId =
    id >= BigInt(Number.MIN_SAFE_INTEGER) && id <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(id)
      : id;
}
