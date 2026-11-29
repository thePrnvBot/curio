export { ArtifactGenerationFailed } from "./artifact-generation-failed";

/// -------------------- generation --------------------
export interface GeneratedArtifactBrief {
  /** Human-facing artifact title. */
  readonly title: string;
  /** Entry filename including extension, e.g. "index.html". */
  readonly filename: string;
  /** IANA media type resolved from the requested format. */
  readonly mediaType: string;
  /** Full text content of the artifact file. */
  readonly content: string;
  /** One-or-two sentence plain-language summary for the chat reply. */
  readonly summary: string;
}

/// -------------------- files --------------------

/** Entry-filename extensions the artifact renderer knows, with their IANA
 * media types. Shared by the artifact tool and the chat renderer. */
export const MEDIA_TYPES_BY_EXTENSION = {
  css: "text/css",
  html: "text/html",
  js: "text/javascript",
  json: "application/json",
  md: "text/markdown",
  svg: "image/svg+xml",
  txt: "text/plain",
  xml: "application/xml",
} as const;

export type KnownArtifactExtension = keyof typeof MEDIA_TYPES_BY_EXTENSION;

/** Derives the media type from a filename's extension. */
export function guessMediaTypeFromFilename(
  filename: string
): string | undefined {
  const extension = filename.split(".").at(-1)?.toLowerCase();
  if (extension === undefined || !(extension in MEDIA_TYPES_BY_EXTENSION)) {
    return undefined;
  }
  return MEDIA_TYPES_BY_EXTENSION[extension as KnownArtifactExtension];
}

/// -------------------- interactive artifact checks --------------------

/**
 * Artifacts are tools, not articles: a title plus one short instruction line.
 * The cap is deliberately generous for labels and live values while still
 * rejecting documents and explainer pages.
 */
export const MAX_ARTIFACT_COPY_CHARACTERS = 420;

/** Visible text with scripts, styles, tags and entities removed. */
export function visibleArtifactText(html: string): string {
  return html
    .replaceAll(/<(?<tag>script|style)\b[^>]*>[\s\S]*?<\/\k<tag>>/giu, " ")
    .replaceAll(/<[^>]+>/gu, " ")
    .replaceAll(/&[a-z#0-9]+;/giu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

/** An artifact must have a control and script; otherwise it is static copy. */
export function isInteractiveArtifactHtml(html: string): boolean {
  const hasControl = /<(?:input|button|select|textarea|canvas)\b/iu.test(html);
  const hasScript = /<script\b/iu.test(html);
  return hasControl && hasScript;
}

/** Artifacts should feel like instruments, not dashboards of cards. */
export const MAX_ARTIFACT_CARDS = 2;
/** Buttons are actions (start, stop, reset), not a grid of values. */
export const MAX_ARTIFACT_BUTTONS = 4;

/**
 * Counts elements whose class token is `name` or a BEM-style variant of it
 * (`name--modifier`, `name__part`). Used to keep artifacts from collapsing
 * into card galleries and walls of identical buttons.
 */
export function countArtifactClassUsage(html: string, name: string): number {
  let count = 0;
  for (const match of html.matchAll(/class\s*=\s*"(?<classes>[^"]*)"/giu)) {
    const classes = match.groups?.classes;
    if (classes === undefined) {
      continue;
    }
    const tokens = classes.split(/\s+/u);
    for (const token of tokens) {
      if (
        token === name ||
        token.startsWith(`${name}--`) ||
        token.startsWith(`${name}__`)
      ) {
        count += 1;
      }
    }
  }
  return count;
}

/// -------------------- blocking dialog checks --------------------

/**
 * Blocking dialogs do nothing inside the sandboxed artifact frame
 * (`allow-scripts allow-forms` carries no `allow-modals`), so a tool that
 * calls one looks frozen to the user. These names are not part of any
 * reasonable artifact vocabulary, so the scan is deliberately blunt.
 */
const BLOCKING_DIALOG_PATTERN = /\b(?<fn>alert|confirm|prompt)\s*\(/giu;

/** Blocking dialog calls found in the document, e.g. ["alert(", "confirm("]. */
export function findBlockingDialogCalls(html: string): readonly string[] {
  const found = new Set<string>();
  for (const match of html.matchAll(BLOCKING_DIALOG_PATTERN)) {
    found.add(`${match.groups?.fn ?? ""}(`);
  }
  return [...found];
}

/** Rejection copy when an artifact would freeze on a blocking dialog. */
export const BLOCKING_DIALOG_REJECTION =
  "Artifacts cannot use alert(), confirm() or prompt(): the sandboxed frame blocks them and the tool would look frozen to the user. Report the outcome inline instead — a .note beside the stage, or a .trace or .console entry.";

/// -------------------- accessible name checks --------------------

const CONTROL_OPEN_PATTERN =
  /<(?<tag>input|button|select|textarea)\b(?<attrs>[^>]*)>/giu;

/** Attributes that name a control on their own. */
const NAMING_ATTRIBUTE_PATTERN =
  /\b(?:aria-label|aria-labelledby|title)\s*=\s*["'\w]/iu;

/** Input types whose own value (or alt text) is the accessible name. */
const SELF_NAMED_INPUT_TYPES = new Set(["button", "image", "reset", "submit"]);

/** Reads a single-token attribute (`type`, `id`, `for`, `value`, `alt`). */
function controlAttribute(attrs: string, name: string): string | undefined {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*["']?(?<value>[\\w-]+)`,
    "iu"
  ).exec(attrs);
  return match?.groups?.value;
}

/** Every id that some `<label for="...">` in the document points at. */
function labelForIds(html: string): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const open of html.matchAll(/<label\b[^>]*>/giu)) {
    const target = controlAttribute(open[0], "for");
    if (target !== undefined) {
      ids.add(target);
    }
  }
  return ids;
}

interface LabelBoundary {
  readonly at: number;
  readonly open: boolean;
}

/** Open/close label positions, used to tell whether a control sits inside a
 * wrapping `<label>` — the .switch and .slider patterns rely on it. */
function labelBoundaries(html: string): readonly LabelBoundary[] {
  const boundaries: LabelBoundary[] = [];
  for (const match of html.matchAll(/<label\b[^>]*>|<\/label\s*>/giu)) {
    boundaries.push({
      at: match.index ?? 0,
      open: !match[0].startsWith("</"),
    });
  }
  return boundaries;
}

function isInsideLabel(
  at: number,
  boundaries: readonly LabelBoundary[]
): boolean {
  let inside = false;
  for (const boundary of boundaries) {
    if (boundary.at >= at) {
      break;
    }
    inside = boundary.open;
  }
  return inside;
}

/** True when the element's text content (tags stripped) is non-empty. */
function hasLabelledInnerText(
  html: string,
  from: number,
  tag: string
): boolean {
  const close = html.slice(from).search(new RegExp(`</${tag}\\s*>`, "iu"));
  if (close === -1) {
    return false;
  }
  const inner = html.slice(from, from + close);
  return inner.replaceAll(/<[^>]+>/gu, " ").trim().length > 0;
}

/** True when an input needs no accessible name of its own: hidden inputs
 * are not controls, and submit/image buttons name themselves via their
 * value or alt text. */
function isInputExemptFromNaming(attrs: string): boolean {
  const type = controlAttribute(attrs, "type")?.toLowerCase() ?? "text";
  if (type === "hidden") {
    return true;
  }
  if (SELF_NAMED_INPUT_TYPES.has(type)) {
    const selfName = type === "image" ? "alt" : "value";
    return controlAttribute(attrs, selfName) !== undefined;
  }
  return false;
}

/**
 * Finds interactive controls without an accessible name: no inner text, no
 * associated `<label>`, no aria-label, aria-labelledby or title. Buttons,
 * keys and pads count their inner text; inputs, selects and textareas count
 * an aria attribute, a title or a wrapping / `for`-pointing `<label>`.
 * Descriptors are per-tag ordinals ("input #2") so the model can find the
 * offenders in one pass. Hidden inputs are skipped: they are not controls.
 */
export function findUnnamedControls(html: string): readonly string[] {
  const labelledIds = labelForIds(html);
  const boundaries = labelBoundaries(html);
  const counters = new Map<string, number>();
  const unnamed: string[] = [];
  for (const match of html.matchAll(CONTROL_OPEN_PATTERN)) {
    const { attrs = "", tag } = match.groups ?? {};
    if (tag === undefined) {
      continue;
    }
    if (tag === "input" && isInputExemptFromNaming(attrs)) {
      continue;
    }
    const order = (counters.get(tag) ?? 0) + 1;
    counters.set(tag, order);
    const id = controlAttribute(attrs, "id");
    const at = match.index ?? 0;
    const named =
      NAMING_ATTRIBUTE_PATTERN.test(attrs) ||
      (id !== undefined && labelledIds.has(id)) ||
      isInsideLabel(at, boundaries) ||
      (tag === "button" &&
        hasLabelledInnerText(html, at + match[0].length, tag));
    if (!named) {
      unnamed.push(`${tag} #${order}`);
    }
  }
  return unnamed;
}

/** Rejection copy naming the first offenders so one retry can fix them all. */
export function unnamedControlsRejection(controls: readonly string[]): string {
  const shown = controls.slice(0, 4).join(", ");
  const extra = controls.length > 4 ? `, and ${controls.length - 4} more` : "";
  return `Artifacts must give every control an accessible name: found ${controls.length} unnamed ${controls.length === 1 ? "control" : "controls"} (${shown}${extra}). Name each one with inner text, a <label for>, aria-label or aria-labelledby so keyboard and screen-reader users can operate the tool.`;
}
