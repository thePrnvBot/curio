<h1 align="center">Curio</h1>

<p align="center">
  <strong>Learn anything, your way.</strong><br />
  An AI Director that turns a conversation into a course you can keep.
</p>

<p align="center">
  <a href="#project-status"><img src="https://img.shields.io/badge/status-active%20MVP-63d3a4?style=flat-square" alt="Status: active MVP" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-63d3a4?style=flat-square" alt="License: MIT" /></a>
  <a href="https://pnpm.io"><img src="https://img.shields.io/badge/pnpm-11-63d3a4?style=flat-square" alt="pnpm 11" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-6-63d3a4?style=flat-square" alt="TypeScript 6" /></a>
</p>

Curio is an AI-powered learning app built around a conversational agent called **the Director**. You tell it what you want to learn; it asks a few questions about your level and goals, plans a course, and then writes the lessons — video prose, card decks, interactive animations, graded quizzes and narrated code walkthroughs — directly in the chat.

Everything is self-hosted and open source. You can run it with your own model key, or plug in an OpenAI-compatible provider from Settings.

> **Status:** active MVP. Expect rough edges, especially around deployment and the optional third-party integrations described below.

---

## Contents

- [Why Curio](#why-curio)
- [Features](#features)
- [Lesson formats](#lesson-formats)
- [Local narration](#local-narration)
- [How a course gets built](#how-a-course-gets-built)
- [Rabbit Hole](#rabbit-hole)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Available scripts](#available-scripts)
- [Deployment notes](#deployment-notes)
- [Security](#security)
- [Project status](#project-status)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## Why Curio

- **Talk to learn.** No course builder, no lesson editor. The Director interviews you in chat and builds the structure as the conversation moves.
- **The right format for the idea.** A concept gets a video. A vocabulary gets cards. A mechanism gets an animation. A mental model gets a quiz. Code gets a narrated walkthrough with a cursor that points at the line being discussed.
- **Progress that survives.** Transcripts, course structure, completed lessons and badges live in SQLite. Agent runs are committed chunk by chunk, so closing the tab or dropping the connection does not throw the work away.

## Features

- **Director chat** — streaming agent chat with visible tool calls, web search, page reading, clarifying questions and a session-files rail for every link, artifact, image, video and file in the conversation.
- **Durable runs** — each turn is claimed once, streamed to whichever tab is watching, and persisted before it is marked done. Reopening a chat replays the run; a second tab gets `409` instead of starting a duplicate generation.
- **Courses** — sections and lessons in five formats, with progress that picks up where you left off, per-lesson completion and completion badges on the Courses page.
- **Rabbit Hole** — a disposable, proxied browser the learner drives themselves, with per-page capture and Director notes, digested into recap notes or a course on exit.
- **Artifacts** — the Director builds compact interactive HTML tools directly in the chat: engineering labs, calculators, simulators, visualizers and audio demos. Each artifact is stored with the transcript and rendered inline in a sandboxed frame, with Curio's baseline stylesheet and design primitives so every tool feels native to the app.
- **Guided explanations** — step-by-step narrated explanations with code focus and a moving cursor.
- **Local narration** — guided explanations can be read aloud by Kokoro-82M inside a dedicated Web Worker, preferring WebGPU with a quantized WASM fallback. No lesson text leaves the browser.
- **Bring your own model** — use the server default or save an OpenAI or OpenAI-compatible provider from Settings.
- **One-time onboarding** — a short first-run slideshow introduces the Director, lesson formats and settings, then takes you straight to chat.
- **Learning preferences** — free-text guidance for how the Director should teach you — pace, depth, tone, examples, study strategies — added to the chat instructions.
- **Theming and polish** — light/dark/system themes with a pre-paint theme script (no flash), interaction sounds (opt-in), and a responsive mobile dock with proper drawer focus management.

## Lesson formats

<p>
  <img src="docs/media/lesson-types.svg" alt="Five lesson kinds: video, cards, animation, recap quiz and guided explanation" width="100%" />
</p>

| Format | What it does |
| --- | --- |
| **Video** | An embedded video or media clip with teaching prose around it. |
| **Cards** | A deck of short, scannable cards — key ideas one at a time. |
| **Animation** | A self-contained HTML animation in a sandboxed iframe, for mechanisms that need to move. |
| **Recap** | Two to four multiple-choice questions with explanations, a score and a retry loop. |
| **Guided explanation** | A timed, narrated walkthrough: steps reveal code or diagrams, focused lines stay bright, and a cursor points at the exact token being discussed. |

The Director picks the mix from the course brief rather than forcing every topic through the same template.

## Local narration

Guided explanations can be read aloud entirely on the learner's machine. Narration is opt-in: nothing downloads until the learner accepts the voice disclosure in Settings.

- **Engine** — Kokoro-82M runs directly on Transformers.js 4.4.0 inside a dedicated worker. The worker prefers the patched fp32 ONNX graph through ONNX Runtime Web's native WebGPU execution provider and falls back to the quantized q8 graph on WASM.
- **Lifecycle** — opening a narrated lesson or choosing **Prepare voice** in Settings loads the selected engine plan, runs a real warmup sentence, and validates the output before reporting ready. Nothing is warmed from the app shell.
- **Validation and recovery** — every clip is checked for NaNs, clipping, static noise, and trailing silence before playback or caching. WebGPU load, warmup, runtime, timeout, and device-loss failures terminate the worker and rebuild it cleanly on WASM.
- **Scheduling** — synthesis is serialized in one worker. Playback uses one-sentence lookahead and no longer prefetches every remaining lesson sentence, so Play is not queued behind bulk background work.
- **Caching** — finished lines are stored in IndexedDB under a versioned provider key (`kokoro-web-v4`); voice style files are fetched from a pinned revision and cached separately.
- **Engine stack** — `@huggingface/transformers` 4.4.0, `onnxruntime-web` 1.31.1, and a locally bundled asyncify WASM runtime. The six Kokoro LSTM nodes stay on CPU while the vocoder runs on WebGPU.
- **GPU selection** — WebGPU can only choose from adapters the browser exposes. On Windows, browsers generally bind the whole browser to one GPU and ignore `powerPreference`; to use a dedicated NVIDIA or AMD card, set the browser to **High performance** in Windows Settings → System → Display → Graphics and restart it. Chromium users can alternatively enable `chrome://flags/#force-high-performance-gpu`.

## How a course gets built

<p>
  <img src="docs/media/director-run.svg" alt="Sequence of one Director run: message, run claim, streaming tool calls, committed transcript chunks, replay on reconnect, crash recovery" width="100%" />
</p>

<p><sub>How one turn is claimed, streamed and committed — and what happens when the stream drops.</sub></p>

The Director is instructed to:

1. Ask a few multiple-choice questions about the learner's level and goals with `ask_user`.
2. Create a course outline with `create_course` (sections plus empty lessons).
3. Fill every lesson in order with `create_lesson` — video prose, card decks, quiz questions, HTML animations, guided explanations.
4. Optionally publish a standalone deliverable with `create_artifact`.

Course and chat data live in SQLite. Agent runs are committed to the database chunk by chunk, so reopening a chat replays the run instead of re-requesting the model. Submitting a message claims a per-chat running run atomically; a second tab gets `409` instead of starting a duplicate generation. The transcript is persisted before the run is marked `done`, and a crashed process hands back its committed partial text on the next load.

Course lessons are filled by a detached background fiber. The course page polls the structure and swaps in content as it lands, so leaving the page never cancels the model work.

## Rabbit Hole

<p>
  <img src="docs/media/rabbit-hole.svg" alt="Rabbit Hole flow: the Director opens a proxied browser, captures the trail in memory, then turns it into recap notes or a course" width="100%" />
</p>

<p><sub>The proxied browser and its in-memory trail, from start tool to wrap-up.</sub></p>

A Rabbit Hole is a disposable, proxied browser session that the Director can summon from chat. There is no server-side Chromium and no frame stream: the page loads in an iframe through a local reverse proxy, so it is genuinely interactive and cheap to run.

- The learner types a URL or search in the omnibox, then clicks, scrolls, selects, types and plays media directly in the page.
- Every visit records the URL, title, dwell time, scroll depth and a capped chunk of visible text, plus notes, highlights and media.
- Ending the session produces a polished digest and a deterministic trail digest. Choosing **Recap notes** or **Build a course** sends that material back to the Director as a normal chat turn.
- The raw trail is never written to SQLite; it is purged 30 minutes after the session ends, and a watchdog closes sessions after 45 minutes.

Read the [Rabbit Hole deep dive](docs/rabbit-hole.md) for the proxy rewriting, cookie isolation, tracker protocol and current limits.

## Tech stack

| Layer | Choice |
| --- | --- |
| App framework | [TanStack Start](https://tanstack.com/start) + React 19 |
| API | [tRPC](https://trpc.io) and TanStack Start server routes |
| AI | [Vercel AI SDK](https://sdk.vercel.ai) |
| Effects / DI | [Effect](https://effect.website) v4 |
| Database | SQLite (libSQL) + [Drizzle ORM](https://orm.drizzle.team) |
| UI | Tailwind CSS v4, shadcn/ui primitives, Base UI |
| Markdown / code | [Streamdown](https://streamdown.ai) + Shiki |
| Local narration | Kokoro-82M via Transformers.js 4.4.0 + ONNX Runtime Web 1.31.1 (native WebGPU EP, WASM fallback) |
| Tooling | pnpm workspaces, Vite 8 (Rolldown), Oxlint/Oxfmt (Ultracite) |

## Repository layout

```
curio/
├── apps/
│   └── web/                 # TanStack Start app: routes, UI, server routes
├── packages/
│   ├── api/                 # Domain, services, infrastructure, tRPC routers
│   │   └── src/
│   │       ├── domain/          # Pure types + typed errors
│   │       ├── services/        # Effect Context contracts (ports)
│   │       ├── infrastructure/  # Drizzle, AI SDK, web adapters
│   │       ├── routers/         # tRPC procedures
│   │       └── composition/     # Runtime/Layer wiring
│   ├── db/                  # Drizzle schema, migrations, seed scripts
│   ├── ui/                  # Shared shadcn/ui + AI Elements components
│   └── config/              # Shared TypeScript config
└── docs/                    # Design notes + README illustrations
```

The dependency direction is `domain → services → infrastructure → composition`. `packages/api/src/composition/server.ts` wires concrete adapters into a single Effect runtime and exposes the operations the web app needs; `apps/web/src/services.ts` is a thin environment adapter. Routers never construct database or model clients themselves, and the web app does not import `@curio/db` or infrastructure adapters directly.

## Getting started

### Quick start

```bash
pnpm install
cp apps/web/.env.example apps/web/.env   # fill in the required variables
pnpm db:push
pnpm dev
```

Open <http://localhost:3001> and follow the short onboarding tour. The detailed steps below explain each part.

### Prerequisites

- Node.js with Corepack enabled
- [pnpm](https://pnpm.io) 11 (the repo pins `pnpm@11.8.0`)
- An OpenAI or OpenAI-compatible API key for the server default model

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment

```bash
cp apps/web/.env.example apps/web/.env
```

On Windows, copy the file with `Copy-Item apps/web/.env.example apps/web/.env` or in Explorer. Then fill in `DATABASE_URL`, `MODEL_SETTINGS_ENCRYPTION_KEY` and the AI provider variables. See [Environment variables](#environment-variables).

Generate a secret with:

```bash
openssl rand -base64 32
# or, without OpenSSL:
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

### 3. Create the database schema

For local development, push the schema directly:

```bash
pnpm db:push
```

For an environment that tracks migrations, apply the checked-in migrations instead:

```bash
pnpm db:migrate
```

> `db:push` and `db:migrate` are alternative workflows. Do not mix them against the same database unless you know how Drizzle's migration journal is set up.

### 4. Run the app

```bash
pnpm dev
```

Open <http://localhost:3001>. The first visit shows a one-time onboarding slideshow and then opens **Chat**, where you can ask the Director to build a course. The web app is pinned to port `3001` in `apps/web/vite.config.ts`.

### 5. Point it at a model (optional)

The server default provider comes from `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL`. To use a different provider, open **Settings → Model provider**, choose OpenAI or OpenAI-compatible, and save a key. Saved keys are encrypted at rest.

### Troubleshooting

| Symptom | Fix |
| --- | --- |
| `409` when sending from a second tab | A run is already streaming for that chat. This is intentional — stop or finish it in the other tab. |
| `web_read` returns an install hint | Install the [Obscura](https://docs.obscura.sh) CLI and put it on `PATH`, or set `OBSCURA_BIN`. |
| A lesson says its content is on its way | The lesson predates the current content pipeline. Ask the Director to rebuild the course lesson. |
| Schema changes are not applying | Use either `pnpm db:push` or `pnpm db:migrate` consistently against the same database. |
| Narration is slow, or uses the integrated GPU instead of the dedicated GPU | Open **Settings → Narration GPU** and choose a GPU option when available. On Windows, browsers use one GPU for the whole browser and ignore `powerPreference`; set your browser to **High performance** in Windows Settings → System → Display → Graphics, then restart it. If WebGPU is unavailable or fails validation, Curio rebuilds the worker on WASM automatically. Browser console lines prefixed with `[narration]` show the selected engine and fallback reason. |

## Environment variables

Core server configuration is validated in `apps/web/src/env.server.ts`.

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | SQLite file URL, e.g. `file:./local.db`. Relative paths resolve from the workspace root. |
| `MODEL_SETTINGS_ENCRYPTION_KEY` | no | At least 32 chars. Encrypts saved model keys at rest; defaults to a built-in local key when unset. Set a dedicated value in production and keep it stable. |
| `AI_BASE_URL` | yes | Base URL of an OpenAI or OpenAI-compatible API. |
| `AI_API_KEY` | yes | Server default model API key. |
| `AI_MODEL` | yes | Model ID used by default, e.g. `gpt-4o-mini`. |
| `AI_PROTOCOL` | no | `chat-completions` (default) or `responses`. |
| `AI_STRUCTURED_OUTPUTS` | no | `true` (default) sends JSON Schema response formats. Set `false` for gateways that reject them. |
| `OBSCURA_BIN` | no | Path/name of the Obscura CLI used by `web_read`. |
| `OBSCURA_STEALTH` | no | Set to `1` to pass `--stealth` to Obscura. |

Model settings are stored in the `model_settings` table. API keys are encrypted at rest with AES-256-GCM (versioned `enc:v1:` values; legacy plaintext rows are read and re-encrypted on the next save) and are never returned by the API; responses expose only `hasApiKey`. A custom OpenAI-compatible `baseUrl` requires a saved API key: the server `AI_API_KEY` is never sent to user-supplied hosts.

### Optional integrations

- **Obscura** (`web_read`) — install the [Obscura](https://docs.obscura.sh) CLI and make sure it is on `PATH`, or set `OBSCURA_BIN`. Without it, web search still works and `web_read` returns an install hint.

### Artifacts

Artifacts are handled locally. The `create_artifact` tool validates that the artifact is interactive HTML — at least one real control and a script, every control with an accessible name, no blocking `alert()`/`confirm()`/`prompt()` dialogs — and enforces the strict layout and design contract: a `.page` shell, one short `h1`, one `.toolbar`, at most one `.stage`, a live output surface, capped visible copy, at most two `.card` clusters and four `.btn` actions, baseline tokens only, and no gradients, shadows, blur, hard-coded colors, external assets, network requests, emoji, extra scripts or inline event handlers. Static documents, pages and SVG-only graphics stay in chat. The HTML is persisted with the tool call, so the transcript can reopen and re-render the artifact later. No external publisher, storage bucket or API key is involved. After an artifact renders, the Director keeps its reply to one short sentence or nothing; the artifact is the answer.

HTML artifacts receive `CURIO_BASELINE_STYLE` at preview time and render inside `sandbox="allow-scripts allow-forms"` — a null origin with no access to app cookies, storage or the parent DOM. The baseline provides topic-agnostic building blocks (layout, workbench, cards, lists, tables, editors, stats, meters, form controls, toolbars, segmented controls, rotary dials, key and pad grids, switches, stages, consoles, status pills and semantic colours) plus lab refinements — labeled range sliders with tick marks and live readouts, unit-bearing readout rows, a scrolling trace strip for recorded measurements, preset chips, and an inline note for guidance and boundary errors — that compose engineering labs, calculators, simulators, visualizers, editors, data explorers, planners, games and audio demos without topic-specific classes. Artifacts are built as instruments — one screen, one stage, one toolbar, expressive controls, a deterministic first paint — not card galleries or rows of identical buttons. `CURIO_ARTIFACT_DESIGN_RULES` is the matching prompt contract (it grounds each artifact in its subject's real instruments or tool family, forbids the generated-default look, and sets the affordance, keyboard, copy and anti-slop bars) and is appended to the Director's instructions.

## Available scripts

| Command              | What it does                                |
| -------------------- | ------------------------------------------- |
| `pnpm dev`           | Start the web app in development mode.      |
| `pnpm dev:web`       | Start only the web app.                     |
| `pnpm build`         | Build the web app in production mode.       |
| `pnpm check-types`   | Type-check every package.                   |
| `pnpm check`         | Ultracite checks and workspace type checks. |
| `pnpm lint`          | Run Oxlint.                                 |
| `pnpm format`        | Run Oxfmt.                                  |
| `pnpm test`          | Run the Vitest suite.                       |
| `pnpm fix`           | Apply Ultracite fixes and formatting.       |
| `pnpm db:push`       | Push the Drizzle schema to the database.    |
| `pnpm db:generate`   | Generate a migration from schema changes.   |
| `pnpm db:migrate`    | Apply checked-in migrations.                |
| `pnpm db:studio`     | Open Drizzle Studio.                        |

## Deployment notes

- Curio is a long-running Node server, not a set of stateless edge functions. Durable agent runs keep process-local abort controllers/registrations in memory, so prefer a single persistent instance (or sticky sessions) unless you add shared coordination.
- Run migrations before starting the app: `pnpm db:migrate`. Keep the SQLite database file on persistent storage in production.
- Curio has no account or login layer and is meant for a single local user. Put it behind your own access control before exposing it publicly, especially if you pay for model usage.
- Generated artifacts and lesson animations render in an iframe sandboxed with `allow-scripts allow-forms` and a null origin. They cannot read Curio cookies or storage, but they can still make outbound network requests. Treat model-generated HTML as untrusted content.
- Rabbit Hole sessions live in the server process. Restarting the server drops open sessions, and the proxy is intended for local or single-user deployments.

## Security

- Never commit `apps/web/.env`; only `.env.example` belongs in git.
- Curio is single-user and ships without an account layer. Chat, course, artifact and settings routes are unauthenticated; do not expose the app to untrusted networks without an access proxy or your own auth.
- `web_read` rejects loopback, private, link-local and reserved addresses. It validates the initial URL and every HTTP redirect hop, and rejects hostnames that resolve to private addresses. It still cannot see JavaScript/meta-refresh redirects or DNS rebinding between the check and the browser fetch. If you need strong isolation, run the reader behind egress filtering or in a network-restricted sandbox.
- Saved API keys are encrypted with AES-256-GCM before they are stored in SQLite. Set a dedicated `MODEL_SETTINGS_ENCRYPTION_KEY` in production and keep it stable: rotating it makes previously saved keys unreadable (re-enter them in Settings).
- A custom OpenAI-compatible `baseUrl` requires a saved API key. The server `AI_API_KEY` is never sent to user-supplied hosts. Use the server default provider if you want to rely on the deployment key.
- Model-rendered markdown does not load remote images by default; `data:` and `blob:` images are allowed. The document CSP is intentionally image-only (`img-src 'self' data: blob:`) so narration model downloads and lesson video/media embeds keep working, while the `SafeMarkdownImage` component adds a second image layer. Use an inline `data:` image or a local asset for rich media; do not add remote origins to `img-src` without an explicit allowlist/proxy.
- Rabbit Hole proxies real pages for the learner. The proxy can reach localhost and internal hosts, and the iframe is sandboxed without same-origin access. Treat the feature as trusted-local until an egress proxy or host allowlist is added.

## Project status

Curio is an active MVP built for local and single-user deployments first:

- Single server process: durable run coordination, Rabbit Hole sessions, rate-limit buckets and abort controllers are in memory.
- CI runs lint and type-check on push and pull request. Focused Vitest suites cover narration engine planning, audio validation, and phonemization (`pnpm test`).
- AI routes and every mutating tRPC procedure are rate limited in memory (a multi-instance deployment needs a shared store).
- Optional integrations (Obscura) degrade gracefully but are not required for the core flow.
- The UI and content schemas are still moving; breaking changes are possible.

### Dependency policy

- The audited production tree has no known runtime advisories. `pnpm audit --recursive` currently reports only dev-toolchain findings from the optional Vite+ wrapper; each is documented next to the security-floor overrides in `pnpm-workspace.yaml`. The app itself runs and builds on stock Vite 8, so those findings never affect `pnpm dev` or `pnpm build`.
- Security floors (`tinypool`, `sharp`, `undici`, `seroval`, `@vitest/mocker`, `minimatch`) are pinned as overrides so transitive ranges cannot reintroduce patched advisories.
- Local narration pins `@huggingface/transformers` to 4.4.0 with `onnxruntime-web` 1.31.1 (native WebGPU EP) and bundles the asyncify WASM runtime locally; moving either version requires revalidating adapter selection, LSTM CPU fallback, model files, and output validation.
- TypeScript is held on 6.x while the 7.x native-compiler migration settles across the Vite+/Oxc toolchain.

## Documentation

- [Rabbit Hole](docs/rabbit-hole.md) — proxied browser architecture, capture, lifecycle and limits.
- [Guided explanations](docs/guided-explanation.md) — the narrated code/diagram lesson format and its milestones.

## Contributing

1. Fork and create a feature branch.
2. Run the local gates — `pnpm lint` and `pnpm check-types` — before opening a pull request. Use `pnpm fix` to apply formatting and lint fixes; CI runs the same gates.
3. Keep domain contracts in `packages/api/src/domain` and `services` free of framework imports.
4. Match the surrounding patterns: services are `Context.Service`s (`Context.Tag` no longer exists in Effect v4), domain failures are `Data.TaggedError`s, and runtime wiring lives in `packages/api/src/composition` with `apps/web/src/services.ts` as the thin env adapter.
5. After changing the Drizzle schema, run `pnpm db:generate`, review and commit the migration, then use `pnpm db:push` for push-managed local databases.

## License

[MIT](LICENSE)
