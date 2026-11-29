/**
 * `accept` matching for file inputs.
 *
 * Browsers only use `accept` to filter the picker; drag-and-drop and an
 * "all files" override still deliver anything, so the same rules have to be
 * applied in code. Extension patterns (`.ts`) are supported on purpose:
 * Windows browsers report no MIME type for many source files, so matching on
 * `File.type` alone would reject every code file a learner drags in.
 *
 * Pattern kinds:
 * - `image/*` (contains a `/`) — MIME type prefix.
 * - `.ts` (starts with a dot) — filename suffix.
 * - `Dockerfile` (anything else) — exact filename, case-insensitive.
 */
export interface AcceptableFile {
  readonly name: string;
  readonly type: string;
}

export function fileMatchesAccept(
  file: AcceptableFile,
  accept: string | undefined
): boolean {
  const patterns = (accept ?? "")
    .split(",")
    .map((pattern) => pattern.trim().toLowerCase())
    .filter((pattern) => pattern.length > 0);
  if (patterns.length === 0) {
    return true;
  }
  const name = file.name.toLowerCase();
  const mediaType = file.type.toLowerCase();
  return patterns.some((pattern) => {
    if (pattern.includes("/")) {
      return pattern.endsWith("/*")
        ? mediaType.startsWith(pattern.slice(0, -1))
        : mediaType === pattern;
    }
    if (pattern.startsWith(".")) {
      return name.endsWith(pattern);
    }
    return name === pattern;
  });
}
