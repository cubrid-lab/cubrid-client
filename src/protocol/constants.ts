/**
 * CUBRID CAS protocol constants.
 *
 * Values are derived from the CUBRID CCI/CAS specification and verified
 * against pycubrid, cubrid-go, and node-cubrid reference implementations.
 */

// ---------------------------------------------------------------------------
// Broker handshake
// ---------------------------------------------------------------------------

/** Magic string sent during broker handshake. */
export const CAS_MAGIC = "CUBRK";

/**
 * Magic string sent during broker handshake when TLS is requested.
 * The server detects SSL clients via `IS_SSL_CLIENT` (strncmp == "CUBRS").
 * Verified against CUBRID source: src/broker/cas_protocol.h
 *   SRV_CON_CLIENT_MAGIC_STR_SSL "CUBRS".
 */
export const CAS_MAGIC_SSL = "CUBRS";

/** Client type identifier — JDBC-compatible client. */
export const CLIENT_JDBC = 3;

/** CAS protocol version negotiated during handshake. */
export const CAS_PROTO_INDICATOR = 0x40;
export const CAS_PROTOCOL_VERSION = 7; // Match node-cubrid; enables v2+ column info and v5+ shard fields
export const CAS_VERSION = CAS_PROTO_INDICATOR | CAS_PROTOCOL_VERSION;

// ---------------------------------------------------------------------------
// Wire sizes
// ---------------------------------------------------------------------------

export const SIZE_BYTE = 1;
export const SIZE_SHORT = 2;
export const SIZE_INT = 4;
export const SIZE_LONG = 8;
export const SIZE_FLOAT = 4;
export const SIZE_DOUBLE = 8;
export const SIZE_DATETIME = 14; // 7 × int16
export const SIZE_OID = 8;
export const SIZE_CAS_INFO = 4;
export const SIZE_DATA_LENGTH = 4;
export const SIZE_BROKER_INFO = 8;

/** Fixed size of OpenDatabase credential blocks. */
export const OPEN_DB_FIELD_SIZE = 32;
/**
 * Longest database name, user or password, in UTF-8 bytes, that OpenDatabase
 * carries intact. The CAS writes a NUL into the last byte of each 32-byte field
 * before reading it (src/broker/cas.c, `db_user[SRV_CON_DBUSER_SIZE - 1] = '\0'`
 * and its siblings, in CUBRID 10.2 to 11.4), so a 32nd byte is dropped there.
 */
export const OPEN_DB_MAX_VALUE_BYTES = OPEN_DB_FIELD_SIZE - 1;
/** Extended info filler size in OpenDatabase. */
export const OPEN_DB_FILLER_SIZE = 512;
/** Reserved filler size in OpenDatabase. */
export const OPEN_DB_RESERVED_SIZE = 20;
/** Total size of an OpenDatabase request payload. */
export const OPEN_DB_TOTAL_SIZE =
  OPEN_DB_FIELD_SIZE * 3 + OPEN_DB_FILLER_SIZE + OPEN_DB_RESERVED_SIZE; // 628

// ---------------------------------------------------------------------------
// CAS function codes
// ---------------------------------------------------------------------------

export enum CASFunctionCode {
  END_TRAN = 1,
  PREPARE = 2,
  EXECUTE = 3,
  GET_DB_PARAMETER = 4,
  SET_DB_PARAMETER = 5,
  CLOSE_REQ_HANDLE = 6,
  FETCH = 8,
  SCHEMA_INFO = 9,
  GET_DB_VERSION = 15,
  EXECUTE_BATCH = 20,
  EXECUTE_ARRAY = 21,
  CON_CLOSE = 31,
  CHECK_CAS = 32,
  GET_GENERATED_KEYS = 34,
  LOB_NEW = 35,
  LOB_WRITE = 36,
  LOB_READ = 37,
  GET_LAST_INSERT_ID = 40,
  PREPARE_AND_EXECUTE = 41,
}

// ---------------------------------------------------------------------------
// Transaction types (used with END_TRAN)
// ---------------------------------------------------------------------------

export enum EndTranType {
  COMMIT = 1,
  ROLLBACK = 2,
}

// ---------------------------------------------------------------------------
// Session parameters (used with SET_DB_PARAMETER)
// ---------------------------------------------------------------------------

/** CCI_PARAM_*. There is no autocommit entry: the CAS ignores that parameter. */
export enum DbParameter {
  ISOLATION_LEVEL = 1,
  /** In milliseconds. The server reads any negative value as no limit. */
  LOCK_TIMEOUT = 2,
}

/** Server isolation levels. CUBRID 10.2 to 11.4 refuse every other number with -1157. */
export const ISOLATION_LEVEL_CODES = {
  "read committed": 4,
  "repeatable read": 5,
  serializable: 6,
} as const;

// ---------------------------------------------------------------------------
// Prepare options
// ---------------------------------------------------------------------------

export const PREPARE_NORMAL = 0x00;
export const EXECUTE_NORMAL = 0x00;
export const EXECUTE_QUERY_ALL = 0x02;
/**
 * CCI_EXEC_RETURN_GENERATED_KEYS: makes an INSERT keep the rows it generated an
 * AUTO_INCREMENT value for, so GET_GENERATED_KEYS can return them. Same value
 * in the CUBRID 10.2 to 11.4 headers (src/cci/cas_cci.h, src/broker/broker_cas_cci.h).
 */
export const EXECUTE_RETURN_GENERATED_KEYS = 0x40;

// ---------------------------------------------------------------------------
// CUBRID data types (wire type codes)
// Source: T_CCI_U_TYPE (CCI_U_TYPE_*) in CUBRID/cubrid src/broker/broker_cas_cci.h
// ---------------------------------------------------------------------------

export enum CUBRIDDataType {
  NULL = 0,
  CHAR = 1,
  STRING = 2,
  NCHAR = 3,
  VARNCHAR = 4,
  BIT = 5,
  VARBIT = 6,
  NUMERIC = 7,
  INT = 8,
  SHORT = 9,
  MONETARY = 10,
  FLOAT = 11,
  DOUBLE = 12,
  DATE = 13,
  TIME = 14,
  TIMESTAMP = 15,
  SET = 16,
  MULTISET = 17,
  SEQUENCE = 18,
  OBJECT = 19,
  RESULTSET = 20,
  BIGINT = 21,
  DATETIME = 22,
  BLOB = 23,
  CLOB = 24,
  ENUM = 25,
  TIMESTAMPTZ = 29,
  TIMESTAMPLTZ = 30,
  DATETIMETZ = 31,
  DATETIMELTZ = 32,
  JSON = 34,
}

// ---------------------------------------------------------------------------
// Statement types (from CAS response)
// ---------------------------------------------------------------------------

// Values are the CUBRID CCI/CAS T_CCI_CUBRID_STMT ids (CUBRID/cubrid
// src/cci/cas_cci.h; CALL_SP and UNKNOWN are macros there). Names follow the
// CCI names; there is no short alias such as CREATE or DROP because CREATE
// INDEX, CREATE TRIGGER etc. have their own ids. Only ids verified against
// CCI, node-cubrid and pycubrid are listed.
export enum StatementType {
  ALTER_CLASS = 0,
  ALTER_SERIAL = 1,
  COMMIT_WORK = 2,
  REGISTER_DATABASE = 3,
  CREATE_CLASS = 4,
  CREATE_INDEX = 5,
  CREATE_TRIGGER = 6,
  CREATE_SERIAL = 7,
  DROP_DATABASE = 8,
  DROP_CLASS = 9,
  DROP_INDEX = 10,
  DROP_LABEL = 11,
  DROP_TRIGGER = 12,
  DROP_SERIAL = 13,
  EVALUATE = 14,
  RENAME_CLASS = 15,
  ROLLBACK_WORK = 16,
  GRANT = 17,
  REVOKE = 18,
  UPDATE_STATS = 19,
  INSERT = 20,
  SELECT = 21,
  UPDATE = 22,
  DELETE = 23,
  CALL = 24,
  GET_STATS = 41,
  CALL_SP = 0x7e,
  UNKNOWN = 0x7f,
}

/** Statements whose result is one row with one value, sent only in reply to a FETCH. */
export function isCallStatement(statementType: StatementType): boolean {
  return (
    statementType === StatementType.CALL ||
    statementType === StatementType.CALL_SP ||
    statementType === StatementType.EVALUATE
  );
}

// ---------------------------------------------------------------------------
// Type name mapping (for metadata)
// ---------------------------------------------------------------------------

export const TYPE_NAMES: Record<number, string> = {
  [CUBRIDDataType.NULL]: "NULL",
  [CUBRIDDataType.CHAR]: "CHAR",
  [CUBRIDDataType.STRING]: "VARCHAR",
  [CUBRIDDataType.NCHAR]: "NCHAR",
  [CUBRIDDataType.VARNCHAR]: "VARNCHAR",
  [CUBRIDDataType.BIT]: "BIT",
  [CUBRIDDataType.VARBIT]: "VARBIT",
  [CUBRIDDataType.NUMERIC]: "NUMERIC",
  [CUBRIDDataType.INT]: "INT",
  [CUBRIDDataType.SHORT]: "SMALLINT",
  [CUBRIDDataType.MONETARY]: "MONETARY",
  [CUBRIDDataType.FLOAT]: "FLOAT",
  [CUBRIDDataType.DOUBLE]: "DOUBLE",
  [CUBRIDDataType.DATE]: "DATE",
  [CUBRIDDataType.TIME]: "TIME",
  [CUBRIDDataType.TIMESTAMP]: "TIMESTAMP",
  [CUBRIDDataType.DATETIME]: "DATETIME",
  [CUBRIDDataType.TIMESTAMPTZ]: "TIMESTAMPTZ",
  [CUBRIDDataType.TIMESTAMPLTZ]: "TIMESTAMPLTZ",
  [CUBRIDDataType.DATETIMETZ]: "DATETIMETZ",
  [CUBRIDDataType.DATETIMELTZ]: "DATETIMELTZ",
  [CUBRIDDataType.BLOB]: "BLOB",
  [CUBRIDDataType.CLOB]: "CLOB",
  [CUBRIDDataType.ENUM]: "ENUM",
  [CUBRIDDataType.BIGINT]: "BIGINT",
  [CUBRIDDataType.OBJECT]: "OBJECT",
  [CUBRIDDataType.SET]: "SET",
  [CUBRIDDataType.MULTISET]: "MULTISET",
  [CUBRIDDataType.SEQUENCE]: "SEQUENCE",
  [CUBRIDDataType.RESULTSET]: "RESULTSET",
  [CUBRIDDataType.JSON]: "JSON",
};

/**
 * Default of the `maxReplyBytes` client option: the largest CAS reply body
 * (DATA_LENGTH) accepted, 1 GiB. A reply is never preallocated, so memory grows
 * only as its bytes arrive; the limit stops a corrupt or hostile length from
 * growing it further.
 *
 * Measured on CUBRID 10.2 and 11.4 (#251): a FETCH reply holds about 16 KiB of
 * rows, or one whole row when a row is larger, so a row's size is the reply's;
 * column metadata was 161 KiB for 1600 columns; LOB_READ replies hold at most
 * LOB_READ_CHUNK_SIZE; an executeMany() request whose ~116000 sets all failed
 * got a 15 MiB reply. One VARCHAR row of 4 x 200 MiB arrived as a
 * single 800 MiB reply on 11.4, so valid replies approach this limit and it is
 * not lowered in 1.x. A stock broker restarts a CAS that grows past 1 GiB
 * (APPL_SERVER_MAX_SIZE_HARD_LIMIT), so only a raised server limit sends more.
 */
export const DEFAULT_MAX_FRAME_LENGTH = 1024 * 1024 * 1024;

/** Default of the `maxLobBytes` client option: 64 MiB of content per query. */
export const DEFAULT_MAX_LOB_BYTES = 64 * 1024 * 1024;

/**
 * Bytes one LOB_READ asks for. CUBRID 10.2 to 11.4 answer with at most 81908
 * bytes whatever is requested and report the shorter count, so a read loops.
 */
export const LOB_READ_CHUNK_SIZE = 128 * 1024;

/**
 * Bytes one LOB_WRITE carries at most, as the official JDBC driver sends
 * (CUBRIDBlob.BLOB_MAX_IO_LENGTH). Every request but a LOB's last is this size.
 */
export const LOB_WRITE_CHUNK_SIZE = 128 * 1024;
