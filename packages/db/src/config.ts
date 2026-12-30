import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface DatabaseConfig {
  DATABASE_URL: string;
}

function findWorkspaceRoot() {
  let directory = process.cwd();

  while (true) {
    if (existsSync(path.resolve(directory, "pnpm-workspace.yaml"))) {
      return directory;
    }

    const parent = path.dirname(directory);

    if (parent === directory) {
      return process.cwd();
    }

    directory = parent;
  }
}

/** Accepts SQLite file paths, `file:` URLs, `:memory:` and remote libSQL URLs.
 * Relative file paths resolve from the workspace root so the web app and
 * drizzle-kit always open the same database file. */
export function resolveDatabaseUrl(databaseUrl: string) {
  const value = databaseUrl.trim();

  if (value === ":memory:" || /^[a-z][a-z0-9+.-]*:\/\//iu.test(value)) {
    return value;
  }

  const pathPart = value.startsWith("file:") ? value.slice(5) : value;

  if (pathPart === ":memory:" || pathPart.startsWith("//")) {
    return value;
  }

  const absolutePath = path.isAbsolute(pathPart)
    ? pathPart
    : path.resolve(findWorkspaceRoot(), pathPart);

  return pathToFileURL(absolutePath).href;
}
