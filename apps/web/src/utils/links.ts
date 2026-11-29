/** Trims sentence punctuation and unmatched closing parentheses off a URL match. */
export function trimUrlPunctuation(candidate: string): string {
  let url = candidate.replace(/[.,;:!?]+$/u, "");
  while (url.endsWith(")")) {
    const opens = url.match(/\(/gu)?.length ?? 0;
    const closes = url.match(/\)/gu)?.length ?? 0;
    if (closes <= opens) {
      break;
    }
    url = url.slice(0, -1);
  }
  return url;
}

/* The URL parser browsers use for same-origin references; the origin value is
 * irrelevant, it only anchors the relative parse. */
const RELATIVE_URL_BASE = "https://redirect.invalid";

/** C0 control characters (U+0000 through U+001F) break URL parsing in ways
 * browsers treat ambiguously; a code-point walk avoids regex control-class
 * escapes entirely. */
function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && codePoint <= 0x1f) {
      return true;
    }
  }
  return false;
}

/**
 * Returns `candidate` when it is safe to treat as a same-app redirect target,
 * otherwise null.
 *
 * A value is safe only when it is root-relative ("/courses/..."), starts with
 * exactly one slash (so "//evil.example" cannot pivot to another origin),
 * contains no backslashes or control characters (browsers treat those
 * ambiguously), and parses back to this app's origin. Absolute URLs and
 * anything malformed are rejected rather than repaired.
 */
export function sanitizeRedirectTarget(
  candidate: string | undefined
): string | null {
  if (candidate === undefined || !candidate.startsWith("/")) {
    return null;
  }
  if (candidate.startsWith("//") || candidate.includes("\\")) {
    return null;
  }
  // The URL spec percent-encodes some C0 controls in paths instead of
  // rejecting them, so reject them here before any parsing happens.
  if (hasControlCharacter(candidate)) {
    return null;
  }
  try {
    const parsed = new URL(candidate, RELATIVE_URL_BASE);
    return parsed.origin === RELATIVE_URL_BASE ? candidate : null;
  } catch {
    return null;
  }
}
