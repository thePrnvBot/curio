/**
 * The one design system for generated content.
 *
 * It serves three call sites:
 * - `CURIO_BASELINE_STYLE` is embedded verbatim by the lesson generator, and
 *   only for the animation kind — the one lesson kind whose output is an
 *   HTML document.
 * - `withCurioArtifactBaseline` injects it into HTML artifacts in the chat
 *   preview, so a model that ignores the prompt still lands on Curio's
 *   colours, type scale and components.
 * - `CURIO_ARTIFACT_DESIGN_RULES` is the prose half of the contract and is
 *   appended to the Director's instructions.
 *
 * Tokens mirror `packages/ui/src/styles/globals.css`: warm paper neutrals, a
 * monochrome action layer, and teal reserved for meaning (links, live state,
 * progress). Artifacts therefore sit inside the app instead of on top of it.
 * The artifact vocabulary is instrument-shaped — labeled readouts with units,
 * a trace strip, presets, a real slider — so a generated tool reads as lab
 * equipment for its subject rather than a generic dashboard. Everything
 * resolves in light and dark, and the scheme can be forced to match the
 * app's class-based theme rather than the OS preference.
 */

const BASELINE_MARKER = "data-curio-baseline";
const SCHEME_MARKER = "data-curio-scheme";

const HEAD_OPEN = /<head(?:\s[^>]*)?>/iu;
const HTML_OPEN = /<html(?:\s[^>]*)?>/iu;
const DOCTYPE = /<!doctype[^>]*>/iu;

export type ArtifactColorScheme = "light" | "dark";

/**
 * Interactive building blocks the design rules may name. These are
 * deliberately topic-agnostic: the same primitives compose an engineering
 * lab, a calculator, a simulator, a visualizer or an audio toy.
 *
 * Document primitives (headings, prose, tables, step lists, notes) remain in
 * the stylesheet for lesson material and older artifacts, but are not part of
 * the artifact contract: artifacts are instruments, not articles. `.eyebrow`
 * stays in the CSS for lesson documents while leaving this list — the
 * artifact rules ban ALL-CAPS eyebrow labels.
 */
export const CURIO_ARTIFACT_CLASSES = [
  "page",
  "page--wide",
  "lede",
  "stack",
  "row",
  "row--between",
  "spread",
  "grid",
  "grid--2",
  "grid--3",
  "workbench",
  "workbench__side",
  "card",
  "card--quiet",
  "card__head",
  "list",
  "list__item",
  "readouts",
  "readout",
  "readout__label",
  "readout__value",
  "readout__unit",
  "stat",
  "stat__value",
  "stat__label",
  "meter",
  "meter__fill",
  "trace",
  "trace__entry",
  "trace__label",
  "trace__value",
  "slider",
  "slider__head",
  "slider__readout",
  "slider__ticks",
  "slider__tick",
  "dial",
  "dial__marker",
  "dial__value",
  "keys",
  "key",
  "pads",
  "pad",
  "switch",
  "switch__track",
  "segmented",
  "segment",
  "presets",
  "preset",
  "pill",
  "pill--accent",
  "tag",
  "btn",
  "btn--ghost",
  "btn--sm",
  "field",
  "hint",
  "editor",
  "table-wrap",
  "toolbar",
  "note",
  "note--success",
  "note--warning",
  "note--danger",
  "note--info",
  "stage",
  "console",
  "mono",
  "muted",
  "accent",
  "center",
  "sr-only",
] as const;

const LIGHT_TOKENS = [
  "--bg:oklch(97.6% 0.006 150)",
  "--surface:oklch(99.3% 0.003 150)",
  "--muted:oklch(95.2% 0.007 150)",
  "--ink:oklch(27% 0.012 160)",
  "--ink-soft:oklch(48.5% 0.014 155)",
  "--line:oklch(91.2% 0.008 150)",
  "--accent:oklch(52% 0.11 160)",
  "--accent-ink:oklch(98.5% 0.01 160)",
  "--accent-soft:oklch(52% 0.11 160 / 12%)",
  "--success:oklch(53% 0.12 160)",
  "--warning:oklch(67% 0.15 78)",
  "--danger:oklch(57.7% 0.22 27)",
  "--info:oklch(58% 0.14 242)",
].join(";");

const DARK_TOKENS = [
  "--bg:oklch(10.5% 0.004 160)",
  "--surface:oklch(16.3% 0.005 160)",
  "--muted:oklch(20.5% 0.006 160)",
  "--ink:oklch(93% 0.006 150)",
  "--ink-soft:oklch(72% 0.01 150)",
  "--line:oklch(100% 0 0 / 9%)",
  "--accent:oklch(78% 0.13 160)",
  "--accent-ink:oklch(8% 0.004 160)",
  "--accent-soft:oklch(78% 0.13 160 / 16%)",
  "--success:oklch(76% 0.12 160)",
  "--warning:oklch(78% 0.14 78)",
  "--danger:oklch(70% 0.18 22)",
  "--info:oklch(74% 0.13 235)",
].join(";");

const BASELINE_CSS = `
:root{color-scheme:light dark;${LIGHT_TOKENS};--radius:12px;--radius-sm:8px;--measure:46rem;--measure-wide:72rem;--font-sans:"Geist Variable",Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--font-mono:"Geist Mono Variable",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root:not([data-curio-scheme="light"]){${DARK_TOKENS}}}
:root[data-curio-scheme="dark"]{color-scheme:dark;${DARK_TOKENS}}
:root[data-curio-scheme="light"]{color-scheme:light}
*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font-sans);font-size:1rem;line-height:1.6;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
.page{max-width:var(--measure);margin:0 auto;padding:clamp(1.5rem,4vw,3rem) clamp(1.25rem,5vw,2rem) 4rem}
.page--wide{--measure:var(--measure-wide)}
h1,h2,h3,h4{margin:0 0 .6rem;font-weight:600;line-height:1.15;letter-spacing:-.02em}
h1{font-size:clamp(1.7rem,1.2rem + 1.8vw,2.4rem);margin-bottom:1rem;letter-spacing:-.025em}
h2{font-size:1.3rem;letter-spacing:-.015em;margin-top:2.75rem}
h3{font-size:1.05rem;margin-top:1.75rem}
h4{font-size:.95rem;margin-top:1.5rem}
h1+h2,h2+h3,h3+h4,h2+p,h3+p,h2+.lede,h2+.eyebrow{margin-top:.5rem}
p{margin:0 0 1rem;max-width:68ch}
.lede{margin:0 0 1.75rem;max-width:60ch;font-size:1.1rem;line-height:1.55;color:var(--ink-soft)}
.eyebrow{display:block;margin:0 0 .6rem;font-size:.7rem;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-soft)}
ul,ol{margin:0 0 1rem;padding-left:1.1rem;max-width:68ch}
li{margin:.3rem 0}
li::marker{color:var(--ink-soft)}
a{color:var(--accent);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}
a:hover{text-decoration-thickness:2px}
strong{font-weight:600}
small{font-size:.8rem;color:var(--ink-soft)}
hr{height:0;margin:2.5rem 0;border:0;border-top:1px solid var(--line)}
blockquote{margin:1.75rem 0;padding:.2rem 0 .2rem 1rem;border-left:2px solid var(--accent);color:var(--ink-soft)}
blockquote p{margin:0 0 .5rem}
figure{margin:1.5rem 0}
figcaption{margin-top:.45rem;font-size:.78rem;color:var(--ink-soft)}
.stack>*+*{margin-top:.85rem}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem;margin:0 0 1rem}
.row--between{justify-content:space-between}
.row>*{margin:0}
.spread{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:1rem;margin:0 0 1rem}
.spread>*{margin:0}
.grid,.grid--2,.grid--3{display:grid;gap:.85rem;margin:1.25rem 0}
.grid{grid-template-columns:repeat(auto-fit,minmax(13rem,1fr))}
.grid--2{grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))}
.grid--3{grid-template-columns:repeat(auto-fit,minmax(10.5rem,1fr))}
.grid>*,.grid--2>*,.grid--3>*{margin:0}
.workbench{display:grid;grid-template-columns:minmax(0,1fr) minmax(14rem,20rem);gap:1rem;margin:1rem 0;align-items:start}
.workbench>*{margin:0}
.workbench__side{display:grid;gap:.8rem;align-content:start}
@media (max-width:720px){.workbench{grid-template-columns:1fr}}
.list{display:grid;gap:.35rem;margin:1rem 0;padding:0;list-style:none}
.list__item{display:flex;align-items:center;justify-content:space-between;gap:.75rem;margin:0;padding:.55rem .75rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm)}
.card{margin:0 0 1rem;padding:1.15rem 1.25rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
.card--quiet{background:transparent}
.card__head{display:flex;align-items:flex-start;justify-content:space-between;gap:.75rem;margin-bottom:.6rem}
.card__head>*{margin:0}
.card>:last-child,.card__head>:last-child{margin-bottom:0}
.card h2,.card h3,.card h4{margin-top:0}
.readouts{display:flex;flex-wrap:wrap;margin:1rem 0;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);overflow:hidden}
.readout{flex:1 1 0;min-width:6.5rem;padding:.55rem .85rem}
.readout + .readout{border-left:1px solid var(--line)}
.readout__label{display:block;font-size:.72rem;font-weight:500;color:var(--ink-soft)}
.readout__value{display:block;margin-top:.1rem;font-family:var(--font-mono);font-size:1.1rem;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums}
.readout__unit{margin-left:.15rem;font-size:.7em;font-weight:500;color:var(--ink-soft)}
.stat{padding:1rem 1.1rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
.stat__value{display:block;font-family:var(--font-mono);font-size:1.65rem;font-weight:600;letter-spacing:-.02em;line-height:1.15;font-variant-numeric:tabular-nums}
.stat__label{display:block;margin-top:.25rem;font-size:.72rem;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-soft)}
.meter{height:.5rem;margin:.45rem 0 0;background:var(--muted);border-radius:999px;overflow:hidden}
.meter__fill{height:100%;width:0;background:var(--accent);border-radius:inherit;transition:width .2s ease}
.pill,.tag{display:inline-flex;align-items:center;gap:.35rem;padding:.15rem .6rem;border:1px solid var(--line);border-radius:999px;font-size:.75rem;font-weight:500;line-height:1.5;color:var(--ink-soft);white-space:nowrap}
.pill--accent{border-color:var(--accent);color:var(--accent)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;min-height:2.5rem;padding:.5rem 1rem;border:1px solid transparent;border-radius:var(--radius-sm);background:var(--ink);color:var(--bg);font:inherit;font-size:.875rem;font-weight:500;line-height:1.2;text-decoration:none;cursor:pointer}
.btn:hover{opacity:.88}
.btn--ghost{background:transparent;border-color:var(--line);color:var(--ink)}
.btn--sm{min-height:2.25rem;padding:.3rem .7rem;font-size:.8rem}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn:active,.segment:active,.preset:active{transform:translateY(1px)}
:where(a,button,input,select,textarea,summary,[tabindex],[role=slider]):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
label{display:block;margin:0 0 .3rem;font-size:.8rem;font-weight:500}
input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]),select,textarea{width:100%;min-height:2.25rem;padding:.45rem .65rem;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font:inherit;font-size:.9rem}
textarea{min-height:6rem;resize:vertical}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;min-height:2.5rem;margin:0;background:transparent;cursor:grab}
input[type=range]:active{cursor:grabbing}
input[type=range]::-webkit-slider-runnable-track{height:.5rem;border:1px solid var(--line);border-radius:999px;background:var(--muted)}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:1.25rem;height:1.25rem;margin-top:calc(1px - .375rem);border:2px solid var(--bg);border-radius:50%;background:var(--ink)}
input[type=range]:active::-webkit-slider-thumb,input[type=range]:focus-visible::-webkit-slider-thumb{background:var(--accent)}
input[type=range]::-moz-range-track{height:.5rem;border:1px solid var(--line);border-radius:999px;background:var(--muted)}
input[type=range]::-moz-range-thumb{width:1.25rem;height:1.25rem;border:2px solid var(--bg);border-radius:50%;background:var(--ink)}
input[type=range]:active::-moz-range-thumb,input[type=range]:focus-visible::-moz-range-thumb{background:var(--accent)}
input[type=checkbox],input[type=radio]{accent-color:var(--accent)}
input::placeholder,textarea::placeholder{color:var(--ink-soft);opacity:.8}
button:disabled,input:disabled,select:disabled,textarea:disabled{opacity:.5;cursor:not-allowed}
.field{display:grid;gap:.3rem;margin:0 0 .9rem}
.field>label{margin:0}
.hint{margin:0;font-size:.75rem;line-height:1.5;color:var(--ink-soft)}
.editor{font-family:var(--font-mono);font-size:.82rem;line-height:1.55;min-height:12rem;resize:vertical}
.slider{display:grid;gap:.15rem;margin:0 0 .9rem}
.slider__head{display:flex;align-items:baseline;justify-content:space-between;gap:.75rem}
.slider__head label{margin:0}
.slider__readout{font-family:var(--font-mono);font-size:.82rem;font-weight:600;font-variant-numeric:tabular-nums}
.slider__ticks{display:flex;justify-content:space-between;padding:0 .625rem;pointer-events:none}
.slider__tick{display:block;width:1px;height:6px;background:var(--line)}
.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem;margin:1rem 0;padding:.7rem .8rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
.toolbar>*{margin:0}
.toolbar .field,.toolbar .slider,.toolbar .presets{margin:0}
.segmented{display:inline-flex;padding:2px;background:var(--muted);border:1px solid var(--line);border-radius:var(--radius-sm)}
.segment{display:inline-flex;align-items:center;justify-content:center;min-height:2.25rem;padding:.3rem .8rem;border:0;border-radius:calc(var(--radius-sm) - 2px);background:transparent;color:var(--ink-soft);font:inherit;font-size:.78rem;font-weight:500;cursor:pointer}
.segment[aria-pressed="true"]{background:var(--surface);color:var(--ink)}
.presets{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem;margin:0 0 1rem}
.presets>*{margin:0}
.preset{display:inline-flex;align-items:center;justify-content:center;min-height:2.5rem;padding:.35rem .95rem;border:1px solid var(--line);border-radius:999px;background:var(--surface);color:var(--ink);font:inherit;font-size:.78rem;font-weight:500;cursor:pointer}
.preset:hover{border-color:var(--ink-soft)}
.preset[aria-pressed="true"]{border-color:var(--accent);background:var(--accent-soft);color:var(--accent)}
.dial{position:relative;display:grid;place-items:center;width:4.5rem;height:4.5rem;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:50%;cursor:grab;touch-action:none;user-select:none}
.dial:active{cursor:grabbing}
.dial::before{content:"";position:absolute;inset:6px;border-radius:50%;background:var(--muted)}
.dial__marker{position:absolute;top:calc(50% - 1.6rem);left:50%;width:2px;height:1.35rem;margin-left:-1px;background:var(--accent);border-radius:999px;transform:rotate(var(--angle,0deg));transform-origin:50% 100%}
.dial__value{position:relative;font-family:var(--font-mono);font-size:.78rem;font-weight:600;font-variant-numeric:tabular-nums}
.keys{display:flex;gap:2px;margin:1rem 0;padding:.35rem;background:var(--muted);border:1px solid var(--line);border-radius:var(--radius-sm);overflow:hidden}
.key{flex:1 1 0;min-width:1.6rem;height:4.5rem;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:6px;color:var(--ink-soft);font:inherit;font-size:.7rem;font-weight:600;cursor:pointer;touch-action:manipulation;user-select:none;transition:background-color .08s ease,color .08s ease}
.key:hover{background:var(--muted)}
.key:active,.key[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.pads{display:grid;grid-template-columns:repeat(auto-fit,minmax(2.75rem,1fr));gap:.4rem;margin:1rem 0}
.pad{aspect-ratio:1;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);cursor:pointer;touch-action:manipulation;transition:background-color .08s ease,border-color .08s ease}
.pad:active,.pad[aria-pressed="true"]{background:var(--accent);border-color:var(--accent)}
.switch{display:inline-flex;align-items:center;gap:.5rem;min-height:2.5rem;cursor:pointer;user-select:none}
.switch input{position:absolute;opacity:0;pointer-events:none}
.switch__track{position:relative;flex:none;width:2.25rem;height:1.25rem;background:var(--muted);border:1px solid var(--line);border-radius:999px;transition:background-color .15s ease,border-color .15s ease}
.switch__track::after{content:"";position:absolute;top:2px;left:2px;width:calc(1.25rem - 6px);height:calc(1.25rem - 6px);background:var(--surface);border-radius:50%;transition:transform .15s ease}
.switch input:checked + .switch__track{background:var(--accent);border-color:var(--accent)}
.switch input:checked + .switch__track::after{background:var(--accent-ink);transform:translateX(1rem)}
.switch input:focus-visible + .switch__track{outline:2px solid var(--accent);outline-offset:2px}
.stage{position:relative;margin:1.25rem 0;padding:1rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden}
.stage>canvas,.stage>svg,.stage>img,.stage>video,.stage>audio{display:block;width:100%;height:auto;border-radius:var(--radius-sm)}
.trace{margin:1rem 0;padding:.45rem .85rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:.75rem;line-height:1.6;overflow-y:auto;max-height:9.5rem}
.trace__entry{display:flex;align-items:baseline;justify-content:space-between;gap:1rem;padding:.18rem 0;border-bottom:1px solid var(--line)}
.trace__entry:last-child{border-bottom:0}
.trace__label{color:var(--ink-soft);white-space:nowrap}
.trace__value{font-variant-numeric:tabular-nums;text-align:right}
.console{margin:1rem 0;padding:.8rem 1rem;background:var(--muted);border:1px solid var(--line);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:.78rem;line-height:1.7;white-space:pre-wrap;overflow:auto;max-height:18rem}
.table-wrap{margin:1.25rem 0;overflow-x:auto}
.table-wrap table{margin:0}
table{width:100%;margin:1.25rem 0;border-collapse:collapse;font-size:.9rem}
caption{margin-bottom:.5rem;font-size:.8rem;color:var(--ink-soft);text-align:left}
th{padding:.5rem .75rem .5rem 0;border-bottom:1px solid var(--line);font-size:.7rem;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-soft);text-align:left}
td{padding:.6rem .75rem .6rem 0;border-bottom:1px solid var(--line);vertical-align:top;text-align:left}
.kv{display:grid;grid-template-columns:minmax(6rem,auto) 1fr;gap:.35rem 1rem;margin:1rem 0;font-size:.9rem}
.kv dt{color:var(--ink-soft)}
.kv dd{margin:0}
.steps{display:grid;gap:.65rem;margin:1.25rem 0;padding:0;list-style:none;counter-reset:step}
.steps>li{position:relative;margin:0;padding-left:2rem}
.steps>li::before{counter-increment:step;content:counter(step);position:absolute;top:.05rem;left:0;display:grid;place-items:center;width:1.35rem;height:1.35rem;border:1px solid var(--line);border-radius:999px;color:var(--ink-soft);font-family:var(--font-mono);font-size:.68rem;font-weight:600}
.note{margin:1rem 0;padding:.75rem 1rem;background:var(--accent-soft);border-left:2px solid var(--accent);border-radius:0 var(--radius-sm) var(--radius-sm) 0;font-size:.9rem;color:var(--ink)}
.note--success{background:color-mix(in oklab,var(--success) 10%,transparent);border-color:var(--success)}
.note--warning{background:color-mix(in oklab,var(--warning) 12%,transparent);border-color:var(--warning)}
.note--danger{background:color-mix(in oklab,var(--danger) 10%,transparent);border-color:var(--danger)}
.note--info{background:color-mix(in oklab,var(--info) 10%,transparent);border-color:var(--info)}
.note p:last-child{margin-bottom:0}
details{margin:1rem 0;padding:.7rem .9rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm)}
summary{cursor:pointer;font-weight:500}
details[open] summary{margin-bottom:.6rem}
code,kbd,samp{font-family:var(--font-mono);font-size:.875em}
code{padding:.12em .35em;border-radius:5px;background:var(--muted)}
pre{margin:0 0 1.25rem;padding:1rem;border:1px solid var(--line);border-radius:10px;background:var(--muted);overflow-x:auto}
pre code{padding:0;background:none;font-size:.85rem;line-height:1.6}
kbd{padding:.1em .4em;border:1px solid var(--line);border-radius:5px;background:var(--surface)}
img,video,canvas{display:block;max-width:100%;height:auto}
audio{display:block;width:100%;margin:.5rem 0}
.mono{font-family:var(--font-mono);font-variant-numeric:tabular-nums}
.muted{color:var(--ink-soft)}
.accent{color:var(--accent)}
.center{text-align:center}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
::selection{background:var(--accent);color:var(--accent-ink)}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}
`.trim();

/** The baseline stylesheet as a ready-to-embed `<style>` element. */
export const CURIO_BASELINE_STYLE = `<style ${BASELINE_MARKER}>\n${BASELINE_CSS}\n</style>\n`;

/**
 * The prose half of the contract: how to build an artifact that belongs in
 * Curio. Shared by the Director's chat instructions and the artifact
 * generator, so both paths describe the same system. Eight sections, each
 * one concrete and checkable.
 */
export const CURIO_ARTIFACT_DESIGN_RULES = [
  "ARTIFACT DESIGN CONTRACT — every artifact is an instrument the user operates with live state: one screen, one toolbar, expressive controls.",
  "",
  "1. Start from the subject's real instrument — and pick the right tool family.",
  "- Supported families, all equally first-class: engineering/scientific lab; calculator, estimator or unit converter; simulator or model; visualizer, sketchpad or editor; data/CSV/JSON explorer; planner, decision matrix or scheduler; game, puzzle or strategy board; audio/music/DSP toy; interactive reference or trainer with live state.",
  "- Borrow the topic's own equipment, not a generic dashboard: a pendulum lab shows labeled measurement readouts, a trace strip of samples and one length slider; a chord tool shows keys, a waveform and an interval readout; a synth shows dials, keys or pads and a scope stage; a CSV explorer shows an .editor, a sortable data table and summary .stat values.",
  "- The subject drives the layout and control metaphors; fonts and colours stay on the baseline tokens.",
  "- Match the control to the value: .dial for continuous rotation, .keys for discrete notes/steps/choices, .pads for grids, .switch for binary, .segmented for modes, .slider for one obvious dimension, .editor for multiline/code/data input, .list for selectable rows. A wall of .btn buttons is never a way to pick values.",
  "- If the request does not respond to input, it is not an artifact: answer in chat instead of calling create_artifact.",
  "",
  "2. Strict layout contract — one screen, one stage, one toolbar.",
  '- Required skeleton: <main class="page"> (use .page--wide for multi-column tools) containing exactly one short <h1>, at most one .lede instruction line, one .toolbar of controls, at most one .stage for the live result, and live output via .stage, .readouts, .trace or .console. Every artifact must pass these structural checks.',
  "- Use .workbench with .workbench__side for stage-plus-inspector layouts, .grid/.grid--2/.grid--3 for parallel readout or control groups, and .readouts/.stat for numbers. Do not stack multiple competing stages.",
  '- No hero banners, no "Welcome to ..." copy, no footers, no nav bars, no card grids. Chrome recedes; the stage is the hero.',
  "- .card is rare — at most two genuinely separate clusters (.card--quiet and .card__head support that exception), never one card per control.",
  "- More than one screen of scrolling means the artifact is too big: remove controls, not text.",
  "",
  "3. Motion answers the user, nothing else.",
  "- No entrance animations, no fade-and-slide-ins, no hover transitions on static surfaces.",
  "- Motion is for press feedback, value changes, the .trace strip updating and the stage redrawing.",
  "- Animate with requestAnimationFrame and stop work when paused. The baseline enforces prefers-reduced-motion; never fight it.",
  "",
  "4. Strict slop blacklist — enforced by the tool.",
  "- No gradients of any kind, no box-shadows, no text-shadows, no glows, no blur or backdrop-filter/filter drop-shadow; 1px --line borders do the separating.",
  "- Use the baseline tokens only — never hard-code #fff, #000, rgb(), hsl(), oklch() or named colours, and never redeclare baseline --tokens. Teal (--accent) carries meaning (focus, links, the live state); primary actions stay monochrome (--ink on --bg). Radius: 12px panels, 8px controls, 999px pills.",
  "- No invented statistics, quotes, testimonials, logos, prices, dates, people or citations; label assumptions as assumptions.",
  '- No placeholder copy ("Lorem ipsum", "Your headline here", "Company Name") and no empty widgets.',
  "- No emoji anywhere; if a mark is essential, draw one inline SVG path in currentColor.",
  '- No ALL-CAPS eyebrow labels or .eyebrow, no "WORD — fragment" labels, no "·"-joined meta strings, no decorative "→" on controls or links, no numbered markers unless the content is a real sequence.',
  "- No alert(), confirm() or prompt(): the sandbox blocks them and the tool looks frozen. Report outcomes inline — a .note, or a .trace or .console entry.",
  "- No external stylesheets, scripts, fonts, images, iframes or url() assets. No network requests (fetch, XHR, WebSocket, EventSource, sendBeacon). No frameworks, CDNs, module scripts or inline event handler attributes.",
  "- Exactly one plain inline <script> inside <body>, at the end of the document. Bind every event there.",
  "",
  "5. Affordance and keyboard floor.",
  "- Every control telegraphs how it works: the baseline .slider looks grabbable, the .switch looks flippable, .keys look pressable. Keep it that way.",
  "- Hit areas at least 40px: .btn, .slider rows, .segment and .preset chips are sized for a thumb; wrap .switch rows in a <label> so the whole row toggles.",
  "- Every interactive control has an accessible name — inner text, a <label for>, aria-label or aria-labelledby. Unnamed controls are rejected.",
  '- Keyboard: focus-visible rings come with the baseline. Arrow keys step .slider inputs (set step to a sensible increment) and .dial (role="slider" with aria-valuemin, aria-valuemax, aria-valuenow, plus Home/End); .keys and .pads use aria-pressed; .segment uses aria-pressed for the current mode.',
  "- Audio starts from a user gesture only, with play/stop and a sensible volume; Web Audio API, short envelopes, conservative gain, oscillators stopped when done. Never autoplay.",
  "",
  "6. Copy rules inside artifacts.",
  '- Sentence case, active voice, plain words: "Start", "Reset", "Compare", "Record".',
  '- Label readouts with their units — "1.4 m/s", "12°", "220 Hz" — as .readout__value plus .readout__unit.',
  '- Errors say what happened and what to do next ("Angle must be under 90° — try 45°"), shown in a .note, never a dialog.',
  "- Empty data invites action: one line saying what to press. Never leave a blank rectangle.",
  "",
  "7. Deterministic first render.",
  "- The artifact must never open broken or empty: controls start at sensible values, the .stage shows a real initial state, .readouts and the .trace show the first measurement, and a data explorer seeds a small sample dataset or invites paste.",
  "- No Math.random on first paint: fix or seed randomness, and vary it only after the user acts.",
  "",
  "8. Test the instrument mentally before writing it.",
  "- Decide before the HTML: the starting value of every control, what the stage shows at those values, and what the first .readout and .trace line say. Write those defaults into the document.",
  "- Example: a pendulum starts at 1.0 m and 15°, the stage draws the first swing frame, the readout shows T = 2.01 s.",
  "",
  "The baseline vocabulary — HTML artifacts automatically receive Curio's baseline stylesheet: tokens, type scale, form styling and these topic-agnostic primitives. Compose them first; a bespoke part (black piano keys, a rotary scale, an oscilloscope grid) may add a short scoped <style> built on the tokens — never redeclared tokens or a parallel utility layer.",
  "- Shell: .page for a narrow tool, .page--wide for multi-column work; .workbench with .workbench__side for stage + inspector; .stack, .row and .row--between for rhythm and control bars; .spread for a title with an action; .grid, .grid--2 and .grid--3 for parallel readouts or control groups; .list and .list__item for selectable rows.",
  "- Readouts: .readouts with one .readout per measurement — a .readout__label and a live .readout__value with its .readout__unit (mono, tabular numerals). .stat, .stat__value and .stat__label are the card-style sibling for one hero number; .meter and .meter__fill show a bounded value.",
  "- Record: .trace with .trace__entry rows of .trace__label and .trace__value — the scrolling strip of measured samples that makes a tool feel like an instrument. Freeform log text goes in .console. Live tabular data uses .table-wrap around a semantic table.",
  '- Controls: .field and .hint for labelled inputs; .editor for multiline code/JSON/CSV input; .slider with .slider__head, a live .slider__readout and .slider__ticks / .slider__tick marks; .dial, .dial__marker and .dial__value for rotation; .keys and .key for notes or steps; .pads and .pad for grids; .switch and .switch__track for binary; .segmented and .segment for modes; .presets and .preset to restore known-good configurations (mark the active one aria-pressed="true"); .toolbar to hold one row of controls.',
  "- Actions: .btn is for actions only (start, stop, reset), never a bank of value buttons; .btn--ghost and .btn--sm are its variants.",
  "- Stage: .stage for canvas, SVG, video or audio output; .console for monospace logs.",
  "- Guidance: .note with .note--success, .note--warning, .note--danger or .note--info is the inline replacement for dialogs — use it for in-stage hints and boundary errors.",
  "- Status: .pill, .pill--accent and .tag, always with words so colour is never the only signal.",
  "- Utilities: .mono, .muted, .accent, .center, .sr-only.",
  "- Lesson blocks (.steps, .kv) are for lesson documents, not artifacts; .table-wrap is allowed only for live data output inside the tool.",
  "",
  "For a diagram inside an interactive tool, use inline SVG in a .stage with short labels. Markdown and SVG-only files are not artifacts: answer in chat.",
].join("\n");

function schemeScript(scheme: ArtifactColorScheme): string {
  return `<script ${SCHEME_MARKER}>document.documentElement.setAttribute("data-curio-scheme","${scheme}");</script>\n`;
}

/** Splices `insertion` into `html` at `index`, leaving the rest untouched. */
function insertAt(html: string, index: number, insertion: string): string {
  return html.slice(0, index) + insertion + html.slice(index);
}

/**
 * Guarantees the baseline stylesheet (and, when given, an exact colour scheme)
 * on an HTML artifact. Idempotent: a document that already carries one is
 * returned unchanged. The payload is inserted before the artifact's own styles
 * so anything the artifact deliberately styles still wins.
 */
export function withCurioArtifactBaseline(
  html: string,
  scheme?: ArtifactColorScheme
): string {
  const needsStyle = !html.includes(BASELINE_MARKER);
  const needsScheme = scheme !== undefined && !html.includes(SCHEME_MARKER);
  if (!needsStyle && !needsScheme) {
    return html;
  }

  const insertion =
    (needsStyle ? CURIO_BASELINE_STYLE : "") +
    (needsScheme ? schemeScript(scheme) : "");

  const headOpen = HEAD_OPEN.exec(html);
  if (headOpen !== null) {
    return insertAt(html, headOpen.index + headOpen[0].length, insertion);
  }
  const htmlOpen = HTML_OPEN.exec(html);
  if (htmlOpen !== null) {
    return insertAt(html, htmlOpen.index + htmlOpen[0].length, insertion);
  }
  // Inserting before the doctype would drop the document into quirks mode.
  const doctype = DOCTYPE.exec(html);
  if (doctype !== null) {
    return insertAt(html, doctype.index + doctype[0].length, insertion);
  }
  return insertion + html;
}
