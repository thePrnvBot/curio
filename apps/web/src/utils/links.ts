/** Trims sentence punctuation and unmatched closing parentheses off a URL match. */
export function trimUrlPunctuation(candidate: string) {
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

const RELATIVE_URL_BASE = "https://redirect.invalid";

function hasControlCharacter(value: string) {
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
export function sanitizeRedirectTarget(candidate: string | undefined) {
  if (candidate === undefined || !candidate.startsWith("/")) {
    return null;
  }

  if (candidate.startsWith("//") || candidate.includes("\\")) {
    return null;
  }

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
