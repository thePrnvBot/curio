/** Attachment policy shared by the prompt input and the chat route. */

/** Keep request bodies, data URLs and provider payloads bounded. */
export const MAX_CHAT_ATTACHMENT_BYTES = 8 * 1024 * 1024;
export const MAX_CHAT_ATTACHMENTS = 5;

/**
 * Aggregate decoded attachment budget: 40 MiB, matching five maximum-sized
 * uploads in the composer. Measuring decoded bytes avoids base64 overhead
 * making the effective limit depend on the data URL encoding.
 */
export const MAX_CHAT_ATTACHMENT_TOTAL_BYTES =
  MAX_CHAT_ATTACHMENTS * MAX_CHAT_ATTACHMENT_BYTES;

export const CHAT_ATTACHMENT_LIMITS = {
  maxBytes: MAX_CHAT_ATTACHMENT_BYTES,
  maxCount: MAX_CHAT_ATTACHMENTS,
  maxTotalBytes: MAX_CHAT_ATTACHMENT_TOTAL_BYTES,
} as const;

/** Extensions whose files are readable text even when the browser cannot name
 * a media type for them. Windows reports `""` (or `application/octet-stream`)
 * for most source files, which is why the extension is the fallback signal. */
const TEXT_FILE_EXTENSIONS = new Set(
  `astro bash bat bib c cc cfg clj cljs cmake cpp cs csv cts css cxx dart ex exs
   fish fs go gql gradle graphql h hcl hh hpp hrl hs htm html ini ipynb java jl
   js json json5 jsonc jsx kt kts less log lua m md mdx mk mm mts nim nix php pl
   pm properties proto ps1 py r rb rs rst sass scala scss sh sol sql svelte swift
   tex tf tfvars toml ts tsv tsx txt v vhd vhdl vue wat xml xsl yaml yml zig`
    .split(/\s+/u)
    .filter((extension) => extension.length > 0)
);

/** Extensionless files that are still plain text. */
const TEXT_FILE_NAMES = new Set([
  ".babelrc",
  ".dockerignore",
  ".editorconfig",
  ".eslintrc",
  ".gitignore",
  ".npmrc",
  ".nvmrc",
  ".prettierrc",
  "brewfile",
  "dockerfile",
  "gemfile",
  "justfile",
  "makefile",
  "procfile",
  "rakefile",
  "taskfile",
]);

const SUPPORTED_EXACT_MEDIA_TYPES = new Set([
  "application/json",
  "application/pdf",
  "text/csv",
  "text/markdown",
  "text/plain",
]);

/** Picker filter. Extension and filename patterns are deliberate: browsers
 * cannot report a MIME type for most code files. */
export const CHAT_ATTACHMENT_ACCEPT = [
  "image/*",
  "application/pdf",
  "application/json",
  "text/*",
  ...[...TEXT_FILE_EXTENSIONS].map((extension) => `.${extension}`),
  ...TEXT_FILE_NAMES,
].join(",");

/** Images are multimodal input and text is readable; everything else (video,
 * audio, archives, office binaries) is rejected rather than sent as a giant
 * data URL the provider cannot read. */
export function isSupportedChatAttachment(mediaType: string): boolean {
  const normalized = mediaType.trim().toLowerCase();
  if (normalized === "") {
    return false;
  }
  return (
    normalized.startsWith("image/") ||
    normalized.startsWith("text/") ||
    SUPPORTED_EXACT_MEDIA_TYPES.has(normalized)
  );
}

/** Basename of a path the browser may report for a dropped file. */
function attachmentBasename(filename: string): string {
  const normalized = filename.trim().toLowerCase().replaceAll("\\", "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

function attachmentExtension(name: string): string {
  const lastDot = name.lastIndexOf(".");
  return lastDot > 0 && lastDot < name.length - 1
    ? name.slice(lastDot + 1)
    : "";
}

/**
 * True when the filename is a format the Director can read as text. Only the
 * extension or an exact known filename counts — an unknown binary must not be
 * shipped to the model as mojibake.
 */
export function isTextChatAttachment(filename: string): boolean {
  const name = attachmentBasename(filename);
  if (name === "") {
    return false;
  }
  if (TEXT_FILE_NAMES.has(name) || name.startsWith(".env")) {
    return true;
  }
  return TEXT_FILE_EXTENSIONS.has(attachmentExtension(name));
}

/**
 * Media type to send for a staged file. A file the browser already typed is
 * kept as-is; an untyped file with a readable-text name becomes `text/plain`
 * so the provider turns it into text instead of rejecting the part.
 */
export function normalizeChatAttachmentMediaType(file: {
  readonly filename?: string | undefined;
  readonly mediaType?: string | undefined;
}): string {
  const mediaType = file.mediaType?.trim().toLowerCase() ?? "";
  if (isSupportedChatAttachment(mediaType)) {
    return mediaType;
  }
  if (file.filename !== undefined && isTextChatAttachment(file.filename)) {
    return "text/plain";
  }
  return mediaType;
}

/** Rewrites staged file parts so every readable file carries a media type the
 * provider accepts. */
export function withNormalizedChatAttachmentMediaTypes<
  T extends {
    readonly filename?: string | undefined;
    readonly mediaType: string;
  },
>(files: readonly T[]): T[] {
  return files.map((file) => ({
    ...file,
    mediaType: normalizeChatAttachmentMediaType(file),
  }));
}

/** User-facing explanation for a rejected attachment. */
export function describeUnsupportedAttachment(file: {
  readonly filename?: string;
  readonly mediaType?: string;
}): string {
  const label =
    file.filename === undefined || file.filename === ""
      ? "That file"
      : `"${file.filename}"`;
  const mediaType = file.mediaType?.toLowerCase() ?? "";
  if (mediaType.startsWith("video/")) {
    return `${label} is a video. Curio can read images, documents and code, not videos yet.`;
  }
  if (mediaType.startsWith("audio/")) {
    return `${label} is audio. Curio can read images, documents and code, not audio yet.`;
  }
  return `${label} isn't a supported attachment. Add an image, PDF, or a text or code file instead.`;
}

export interface ChatAttachmentSizeLimits {
  readonly maxBytes: number;
  readonly maxCount: number;
  readonly maxTotalBytes: number;
}

export type ChatAttachmentValidation =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: string;
      readonly status: 400 | 413;
    };

function attachmentLabel(filename: string | undefined): string {
  return filename === undefined || filename === ""
    ? "Attachment"
    : `Attachment "${filename}"`;
}

function formatByteLimit(bytes: number): string {
  const mib = 1024 * 1024;
  return bytes >= mib && bytes % mib === 0
    ? `${bytes / mib} MiB`
    : `${bytes} bytes`;
}

function isBase64Character(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    character === "+" ||
    character === "/"
  );
}

/** Decodes percent escapes without using URI decoding, which would turn a
 * base64 payload's arbitrary bytes into UTF-8 and reject otherwise valid URLs. */
function decodeBase64Payload(payload: string): string | null {
  if (!payload.includes("%")) {
    return payload.replaceAll(/[\t\n\f\r ]/gu, "");
  }

  let decoded = "";
  for (let index = 0; index < payload.length; index += 1) {
    const character = payload[index];
    if (character === undefined) {
      return null;
    }
    if (character !== "%") {
      decoded += character;
      continue;
    }
    const hex = payload.slice(index + 1, index + 3);
    if (!/^[0-9A-Fa-f]{2}$/u.test(hex)) {
      return null;
    }
    const byte = Number.parseInt(hex, 16);
    if (byte > 0x7f) {
      return null;
    }
    decoded += String.fromCodePoint(byte);
    index += 2;
  }
  return decoded.replaceAll(/[\t\n\f\r ]/gu, "");
}

/** Exact decoded size, with padding validated so malformed base64 is a client
 * error instead of a provider-conversion failure later in the route. */
function base64ByteLength(payload: string): number | null {
  const decoded = decodeBase64Payload(payload);
  if (decoded === null) {
    return null;
  }
  const firstPadding = decoded.indexOf("=");
  const dataLength = firstPadding === -1 ? decoded.length : firstPadding;
  const paddingLength = decoded.length - dataLength;
  if (paddingLength > 2) {
    return null;
  }
  for (let index = 0; index < dataLength; index += 1) {
    const character = decoded[index];
    if (character === undefined || !isBase64Character(character)) {
      return null;
    }
  }
  for (let index = dataLength; index < decoded.length; index += 1) {
    if (decoded[index] !== "=") {
      return null;
    }
  }

  const remainder = dataLength % 4;
  if (
    remainder === 1 ||
    (paddingLength > 0 && decoded.length % 4 !== 0) ||
    (paddingLength === 1 && remainder !== 3) ||
    (paddingLength === 2 && remainder !== 2)
  ) {
    return null;
  }
  return Math.floor((dataLength * 3) / 4);
}

function utf8CodePointByteLength(codePoint: number): number {
  if (codePoint <= 127) {
    return 1;
  }
  if (codePoint <= 2047) {
    return 2;
  }
  return codePoint <= 65_535 ? 3 : 4;
}

/** Percent escapes represent one byte each; literal characters contribute
 * their UTF-8 bytes, just as they do when a data URL is decoded. */
function plainDataUrlByteLength(payload: string): number | null {
  let bytes = 0;
  for (let index = 0; index < payload.length; index += 1) {
    if (payload[index] === "%") {
      const hex = payload.slice(index + 1, index + 3);
      if (!/^[0-9A-Fa-f]{2}$/u.test(hex)) {
        return null;
      }
      bytes += 1;
      index += 2;
      continue;
    }
    const codePoint = payload.codePointAt(index);
    if (codePoint === undefined) {
      return null;
    }
    bytes += utf8CodePointByteLength(codePoint);
    if (codePoint > 65_535) {
      index += 1;
    }
  }
  return bytes;
}

/** Returns null for a malformed URL or a URL that would require remote fetch. */
function dataUrlByteLength(url: string): number | null {
  if (url.slice(0, 5).toLowerCase() !== "data:") {
    return null;
  }
  const commaIndex = url.indexOf(",");
  if (commaIndex === -1) {
    return null;
  }
  const metadata = url.slice(5, commaIndex);
  const payload = url.slice(commaIndex + 1);
  const isBase64 = metadata
    .split(";")
    .some((parameter) => parameter.toLowerCase() === "base64");
  return isBase64 ? base64ByteLength(payload) : plainDataUrlByteLength(payload);
}

/**
 * Enforces the composer policy on untrusted submitted file parts. The optional
 * limits make the budget rules independently testable without allocating tens
 * of MiB; production callers use the shared composer constants above.
 */
export function validateChatAttachments(
  files: readonly { readonly filename?: string; readonly url: string }[],
  limits: ChatAttachmentSizeLimits = CHAT_ATTACHMENT_LIMITS
): ChatAttachmentValidation {
  if (files.length > limits.maxCount) {
    return {
      error: `A message can include at most ${limits.maxCount} attachments`,
      ok: false,
      status: 400,
    };
  }

  let totalBytes = 0;
  for (const file of files) {
    const decodedBytes = dataUrlByteLength(file.url);
    const label = attachmentLabel(file.filename);
    if (decodedBytes === null) {
      return {
        error: `${label} must be a valid data URL`,
        ok: false,
        status: 400,
      };
    }
    if (decodedBytes > limits.maxBytes) {
      return {
        error: `${label} exceeds the ${formatByteLimit(limits.maxBytes)} attachment limit`,
        ok: false,
        status: 413,
      };
    }
    totalBytes += decodedBytes;
    if (totalBytes > limits.maxTotalBytes) {
      return {
        error: `Attachments exceed the ${formatByteLimit(limits.maxTotalBytes)} total limit`,
        ok: false,
        status: 413,
      };
    }
  }
  return { ok: true };
}
