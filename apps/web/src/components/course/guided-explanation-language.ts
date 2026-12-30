/** Guesses a useful Shiki language hint when authored code omits one. */
export function guidedCodeLanguageHint(
  language: string | undefined,
  source: string
) {
  const aliases = new Map<string, string>([
    ["cjs", "javascript"],
    ["go", "go"],
    ["js", "javascript"],
    ["jsx", "jsx"],
    ["mjs", "javascript"],
    ["shell", "bash"],
    ["sh", "bash"],
    ["ts", "typescript"],
    ["tsx", "tsx"],
    ["yml", "yaml"],
    ["zsh", "bash"],
  ]);

  const languageHint = language?.trim().toLowerCase();

  const genericHints = new Set([
    "",
    "code",
    "none",
    "plain",
    "plaintext",
    "text",
  ]);

  if (languageHint !== undefined && !genericHints.has(languageHint)) {
    return aliases.get(languageHint) ?? languageHint;
  }

  if (/\bdef\s+\w+\s*\(|:\s*$/mu.test(source) && !/[;{]\s*$/mu.test(source)) {
    return "python";
  }

  if (
    /^\s*(?:CREATE TABLE|INSERT INTO|SELECT\s|UPDATE\s|ALTER TABLE)/imu.test(
      source
    )
  ) {
    return "sql";
  }

  if (
    source.startsWith("#!") ||
    /^\s*(?:cd |sudo |npm |pnpm |yarn |git |curl |echo )/mu.test(source)
  ) {
    return "bash";
  }

  if (
    /^\s*(?:const |let |import |export |function |async function)/mu.test(
      source
    ) ||
    source.includes("=>")
  ) {
    return "typescript";
  }

  if (/\bfunc\s+\w+\s*\(/u.test(source)) {
    return "go";
  }

  if (/\bfn\s+\w+\s*\(|\blet\s+mut\s/u.test(source)) {
    return "rust";
  }

  if (/\{\s*"[^"]*"\s*:/u.test(source)) {
    return "json";
  }

  return "text";
}
