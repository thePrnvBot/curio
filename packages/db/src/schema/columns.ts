import { sql } from "drizzle-orm";
import { integer } from "drizzle-orm/sqlite-core";

/** SQLite stores timestamps as integer epoch milliseconds so Drizzle maps them
 * to JavaScript Date values on read and write. */
export function timestampMs(name: string) {
  return integer(name, { mode: "timestamp_ms" });
}

export function currentTimestampMs() {
  return sql`(cast((julianday('now') - 2440587.5) * 86400000 as integer))`;
}
