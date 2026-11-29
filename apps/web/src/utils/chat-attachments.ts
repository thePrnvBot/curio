/** Attachment policy shared by the prompt input and the chat route. */

/** Keep request bodies, data URLs and provider payloads bounded. */
export const MAX_CHAT_ATTACHMENT_BYTES = 8 * 1024 * 1024;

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
