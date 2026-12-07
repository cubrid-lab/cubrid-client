import type { CubridErrorDetails, CubridErrorKind, ExecuteManyFailure } from "./error-details.js";
import { definedErrorDetails } from "./error-details.js";

/** The leading int of a CAS error reply: CAS_ERROR_INDICATOR and DBMS_ERROR_INDICATOR. */
const ORIGINS: ReadonlyMap<number, "server" | "cas"> = new Map([
  [-1, "cas"],
  [-2, "server"],
]);

/**
 * Server error codes that have a kind. Every entry was reported by a live
 * 10.2, 11.0, 11.2 and 11.4 server unless its comment says otherwise. Codes
 * that only the CUBRID headers name, such as -73 and -76, stay unclassified.
 */
const SERVER_ERROR_KINDS: ReadonlyMap<number, CubridErrorKind> = new Map([
  [-4, "interrupted"], // ER_INTERRUPTED: cubrid killtran on a running statement.
  [-72, "deadlock"], // ER_LK_UNILATERALLY_ABORTED: the whole transaction was rolled back.
  [-74, "lock-timeout"], // ER_LK_OBJECT_TIMEOUT_CLASS_MSG: waiting on a table lock.
  [-75, "lock-timeout"], // ER_LK_OBJECT_TIMEOUT_CLASSOF_MSG: waiting on a row lock.
  // ER_TM_SERVER_DOWN_UNILATERALLY_ABORTED: the CAS lost cub_server during its
  // request, as with -199 (#365); see isLostCommitRequest().
  [-111, "connection-lost"],
  [-165, "authentication"], // ER_AU_INVALID_USER
  [-171, "authentication"], // ER_AU_INVALID_PASSWORD
  // ER_NET_SERVER_CRASHED: the CAS lost cub_server during its request. Reported by
  // a live 11.2 server after `cubrid server restart` (#362); see isLostServerRequest().
  [-199, "connection-lost"],
  // ER_OBJ_NO_CONNECT: the CAS lost cub_server to a restart, and the transaction
  // with it. Reported by a live 11.4 server after `cubrid server restart` (#306).
  [-224, "connection-lost"],
  [-493, "syntax"], // ER_PT_SYNTAX, also used for an unknown table.
  [-494, "semantic"], // ER_PT_SEMANTIC
  [-631, "not-null-violation"], // ER_NULL_CONSTRAINT_VIOLATION
  [-670, "unique-violation"], // ER_BTREE_UNIQUE_FAILED
  [-886, "unique-violation"], // ER_UNIQUE_VIOLATION_WITHKEY: print_key_value_on_unique_error=yes.
  [-922, "foreign-key-violation"], // ER_FK_INVALID: no matching parent row.
  [-924, "foreign-key-violation"], // ER_FK_RESTRICT: a child row refers to this one.
  [-967, "deadlock"], // ER_LK_OBJECT_DL_TIMEOUT_CLASS_MSG: finite lock timeout, table lock.
  [-968, "deadlock"], // ER_LK_OBJECT_DL_TIMEOUT_CLASSOF_MSG: finite lock timeout, row lock.
  [-1284, "foreign-key-violation"], // ER_TRUNCATE_PK_REFERRED: not defined by 10.2 or 11.0.
]);

/**
 * A CAS error reply. The first int of the reply says who assigned the code, and
 * only database server codes are classified. This driver does not declare
 * BROKER_RENEWED_ERROR_CODE, so the CAS shifts its own codes by 9000 into a range
 * that overlaps them: -1012 is CAS_ER_NO_MORE_DATA from the CAS, and
 * ER_CREATE_AS_SELECT_NULL_TYPE from the server.
 */
export interface CasReplyError extends Readonly<CubridErrorDetails> {}

// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: the interface only declares the readonly error details the constructor assigns
export class CasReplyError extends Error {
  constructor(message: string, indicator: number, code: number) {
    super(message);

    const origin = ORIGINS.get(indicator);
    const kind = origin === "server" ? SERVER_ERROR_KINDS.get(code) : undefined;
    Object.assign(
      this,
      definedErrorDetails({ code, ...(origin && { origin }), ...(kind && { kind }) }),
    );
  }
}

/**
 * ER_LK_UNILATERALLY_ABORTED. Before replying, the server rolled the whole
 * transaction back. The live 10.2, 11.0, 11.2 and 11.4 servers did that after a
 * deadlock and under rollback_on_lock_escalation, while -74, -75, -967 and -968
 * left the transaction open. The reply cannot tell these apart any other way:
 * after -72 too, CAS_INFO[0] still says the transaction is active.
 */
const SERVER_ABORTED_TRANSACTION = -72;

/**
 * ER_NET_SERVER_CRASHED. It does not come from cub_server: the CAS raises it
 * when its own request to cub_server failed on the wire, before or after
 * cub_server received it (network_cl.c), and aborts its side of the transaction
 * (tran_abort_only_client()). So the open transaction is lost as after -72, but
 * a request that could commit, a COMMIT or a statement sent with the autocommit
 * flag, may have been committed before the reply was lost.
 */
const LOST_SERVER_REQUEST = -199;

/** A server reply saying the open transaction is gone: -72, or -199 (#362). */
export function isServerTransactionAbort(error: unknown): error is CasReplyError {
  return (
    error instanceof CasReplyError &&
    error.origin === "server" &&
    (error.code === SERVER_ABORTED_TRANSACTION || error.code === LOST_SERVER_REQUEST)
  );
}

/** The server's -199 reply itself. */
export function isLostServerRequest(error: unknown): error is CasReplyError {
  return (
    error instanceof CasReplyError &&
    error.origin === "server" &&
    error.code === LOST_SERVER_REQUEST
  );
}

/**
 * ER_TM_SERVER_DOWN_UNILATERALLY_ABORTED. The CAS's client library raises it on
 * the same failed request as -199: set_server_error() sets -199, then, on the
 * first failure since it connected, boot_server_die_or_changed() calls
 * tran_abort_only_client(true), which sets -111 over it (network_cl.c, boot_cl.c). A live 11.2 and 11.4 CAS answered an
 * INSERT sent with the autocommit flag with -111 during `cubrid server restart`,
 * and the row was committed (#365).
 */
const SERVER_DOWN_ABORTED = -111;

/**
 * -199 or -111: the CAS lost cub_server during its request, which may have been
 * committed if it could commit. Only -199 ends an open transaction like -72.
 */
export function isLostCommitRequest(error: unknown): error is CasReplyError {
  return (
    error instanceof CasReplyError &&
    error.origin === "server" &&
    (error.code === LOST_SERVER_REQUEST || error.code === SERVER_DOWN_ABORTED)
  );
}

/** The socket to the CAS went away, or the session that held a transaction is gone. */
export class ConnectionLostError extends Error {
  readonly kind: CubridErrorKind = "connection-lost";
}

/**
 * A refusal before anything of the operation was sent, such as a call on a
 * closed client: its outcome is known (#254).
 */
export class NotSentError extends Error {
  readonly outcomeUnknown = false;
}

/** A statement stopped waiting behind a stream whose consumer stopped asking for rows. */
export class StreamBusyError extends Error {
  readonly kind: CubridErrorKind = "stream-busy";
}

/**
 * The server reported one or more sets of an `executeMany()` as failed. It
 * carries the first failure's code, origin and kind, so it maps to the same
 * error class as that failure would alone, and the outcome of every set.
 */
export interface ExecuteManyError extends Readonly<CubridErrorDetails> {}

// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: the interface only declares the readonly error details the constructor assigns
export class ExecuteManyError extends Error {
  /**
   * A set that failed with -72 or -199, if any: the whole transaction is then
   * gone. With autocommit off the CAS fails the whole request instead, so
   * this is defensive, but such a set must never let a later commit through.
   */
  readonly serverAbort: CasReplyError | undefined;

  constructor(first: CasReplyError, batch: ExecuteManyFailure, outcomes: readonly CasReplyError[]) {
    const index = batch.failures[0]?.index ?? 0;
    super(`Parameter set ${index} failed: ${first.message}`, { cause: first });
    Object.assign(this, definedErrorDetails(first), { batch });
    this.serverAbort = outcomes.find(isServerTransactionAbort);
  }
}
