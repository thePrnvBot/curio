import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import * as schema from "../schema";

/**
 * Fails when the Drizzle schema in `src/schema` no longer matches the newest
 * committed migration snapshot, so drift is caught by `pnpm test` instead of
 * by hand. If this fails after a schema change, run `pnpm db:generate` from
 * the repo root and commit the generated migration alongside it.
 */

interface SnapshotEntry {
  readonly name: string;
  readonly entityType: string;
  readonly table?: string;
}

interface Snapshot {
  readonly ddl: readonly SnapshotEntry[];
}

function readNewestSnapshot(): { folder: string; snapshot: Snapshot } {
  const migrationsDir = import.meta.dirname;
  const folders = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    // drizzle-kit names migration folders `<yyyyMMddHHmmss>_<name>`, so a
    // lexical sort puts the newest snapshot last.
    .filter((name) => /^\d{14}_/u.test(name))
    .toSorted();

  const newest = folders.at(-1);
  if (newest === undefined) {
    throw new Error(
      `No migration snapshots found in ${migrationsDir}. Run "pnpm db:generate" from the repo root and commit the generated migration.`
    );
  }

  const snapshot = JSON.parse(
    readFileSync(path.join(migrationsDir, newest, "snapshot.json"), "utf-8")
  ) as Snapshot;
  return { folder: newest, snapshot };
}

function namesByTable(
  snapshot: Snapshot,
  entityType: "columns" | "indexes" | "checks"
): Map<string, readonly string[]> {
  const grouped = new Map<string, string[]>();
  for (const entry of snapshot.ddl) {
    if (entry.entityType !== entityType || entry.table === undefined) {
      continue;
    }
    const names = grouped.get(entry.table) ?? [];
    names.push(entry.name);
    grouped.set(entry.table, names);
  }
  return new Map(
    [...grouped.entries()].map(([table, names]) => [table, names.toSorted()])
  );
}

function diffNames(
  label: string,
  schemaNames: readonly string[],
  snapshotNames: readonly string[]
): string[] {
  return [
    ...schemaNames
      .filter((name) => !snapshotNames.includes(name))
      .map(
        (name) =>
          `${label} "${name}" is in the schema but not in the migration snapshot`
      ),
    ...snapshotNames
      .filter((name) => !schemaNames.includes(name))
      .map(
        (name) =>
          `${label} "${name}" is in the migration snapshot but not in the schema`
      ),
  ];
}

describe("migration drift", () => {
  it("matches the schema definitions against the newest migration snapshot", () => {
    const { folder, snapshot } = readNewestSnapshot();
    const snapshotColumns = namesByTable(snapshot, "columns");
    const snapshotIndexes = namesByTable(snapshot, "indexes");
    const snapshotChecks = namesByTable(snapshot, "checks");

    const tables = Object.values(schema).filter((value) => is(value, PgTable));

    const differences: string[] = [
      ...diffNames(
        "table",
        tables.map((table) => getTableConfig(table).name).toSorted(),
        snapshot.ddl
          .filter((entry) => entry.entityType === "tables")
          .map((entry) => entry.name)
          .toSorted()
      ),
    ];

    for (const table of tables) {
      const { checks, columns, indexes, name } = getTableConfig(table);
      differences.push(
        ...diffNames(
          `column of "${name}"`,
          columns.map((column) => column.name).toSorted(),
          snapshotColumns.get(name) ?? []
        ),
        ...diffNames(
          `index of "${name}"`,
          indexes
            .map((index) => index.config.name)
            .filter((indexName): indexName is string => indexName !== undefined)
            .toSorted(),
          snapshotIndexes.get(name) ?? []
        ),
        ...diffNames(
          `check of "${name}"`,
          checks.map((check) => check.name).toSorted(),
          snapshotChecks.get(name) ?? []
        )
      );
    }

    expect(
      differences.join("\n"),
      `The Drizzle schema has drifted from the newest migration snapshot (src/migrations/${folder}/snapshot.json).
Run "pnpm db:generate" from the repo root and commit the generated migration.
Differences:
${differences.join("\n")}`
    ).toBe("");
  });
});
