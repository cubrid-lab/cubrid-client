export interface ConnectionConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

const DEFAULT_PORT = 33000;

/**
 * `decodeURIComponent()` throws a bare `URIError` on malformed percent-encoding. Report it
 * as the same kind of error as the other URL problems, and name only the part that is
 * malformed: the value itself may be a password and is never put into the message.
 */
function decodePart(value: string, what: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error(`Connection URL contains invalid percent-encoding in the ${what}.`);
  }
}

export function parseConnectionString(url: string): ConnectionConfig {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid CUBRID connection URL.");
  }

  if (parsed.protocol !== "cubrid:") {
    throw new Error("Connection URL must use cubrid:// protocol.");
  }

  const { hostname } = parsed;
  if (!hostname) {
    throw new Error("Connection URL must include a host.");
  }

  const rawDatabase = parsed.pathname.replace(/^\//, "");

  // An encoded slash (`%2F`) is still allowed inside the name; a literal one starts another segment.
  // `URL` has already resolved `.` and `..` segments, so `/db/../other` would arrive here as
  // `/other`; the path as written shows the extra segment.
  const writtenPath = /^[^:/?#]+:\/\/[^/?#]*\/([^?#]*)/.exec(url.trim())?.[1] ?? "";
  if (rawDatabase.includes("/") || writtenPath.includes("/")) {
    throw new Error("Connection URL must contain only the database name in its path.");
  }

  const database = decodePart(rawDatabase, "database name");

  if (!database) {
    throw new Error("Connection URL must include a database name.");
  }

  const port = parsed.port ? Number(parsed.port) : DEFAULT_PORT;

  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("Connection URL contains an invalid port.");
  }

  return {
    host: hostname.startsWith("[") ? hostname.slice(1, -1) : hostname,
    port,
    database,
    user: decodePart(parsed.username, "user"),
    password: decodePart(parsed.password, "password"),
  };
}
