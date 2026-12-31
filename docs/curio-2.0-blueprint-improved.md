# Curio 2.0 — Rebuild Blueprint

Purpose: implementation blueprint for rebuilding Curio — the AI learning-tutor app — as v2.0. It is intended for engineers and coding agents. The goal is materially better performance, reliability, UX, UI, accessibility, AI quality, and developer experience without changing the product's core surface.

**Review date:** 2026-12-31. **External-version snapshot:** 2026-12-31. Recheck versions and API signatures at implementation time; this is not a substitute for reading the installed package's matching documentation.

**Evidence policy:** every statement below belongs to one of four classes: (1) repository inventory supplied by the author, (2) vendor/API fact checked against linked documentation, (3) empirical result limited to the study conditions, or (4) Curio design decision/acceptance target. The repository inventory was not independently audited. A documentation check does not prove that the installed driver, deployment topology, or browser combination behaves as documented; those require the acceptance checks named below. Experimental APIs are marked as such.

**How to read:** sections 0-1 describe the product and reported 1.0 pains. Section 2 defines the target architecture and version decisions. Sections 3-9 cover seven quality areas: performance, reliability, UX, UI, accessibility, developer experience, and AI-feature quality. Section 10 gives the phased build order. Section 11 defines the agent-workflow contract. Section 12 is a compact source index and section 13 records version-sensitive evidence checked on the review date; key claims also carry links inline. When an API reference conflicts with this plan, follow the installed version's official API. When two sources conflict, record the conflict and validate it with a small test rather than silently choosing one.

---

## 0. Product thesis for 2.0

Curio is an AI Director: a tutoring chat that turns a conversation into a durable course. The surface stays the same in 2.0:

- Director chat with tools (create_course, create_lesson, ask_user, web_search, web_read, find_video, start_rabbit_hole)
- Courses: sections, lessons in five kinds (video, cards, animation, recap quiz, guided explanation), completion, badges
- Guided explanation player: narrated timeline, code focus with floating cursor, Anatomy figures
- Rabbit Hole: disposable proxied browsing session, trail digest into recap notes or a course
- Artifacts: model-generated interactive HTML in sandboxed iframes
- BYO OpenAI-compatible provider, Better Auth, local Kokoro TTS narration

2.0 pillars (the "why" behind every later section):

1. Persisted work is never silently lost — committed user actions and generated outputs are durable; recovery uses persisted checkpoints, full replay for AI SDK chat, and a per-run cursor for domain events. Do not promise survival for unsent text or ephemeral view state unless a separate draft-persistence feature implements it.
2. Speed is a budget, not an accident — define and measure latency and responsiveness budgets by interaction type, device class, and percentile.
3. Trust is a feature — citations at claim level, evaluated generation, honest tool traces.
4. Craft is systematic — tokens, type, motion, and states designed once, applied everywhere.
5. The repo is agent-friendly — tests provide fast feedback, skills encode repeatable procedures, and concise AGENTS.md files carry standing repository rules.

---

## 1. Where 1.0 stands (measured inventory)

Stack: pnpm monorepo. apps/web: TanStack Start, TanStack Router + Query, @trpc/tanstack-react-query, httpBatchLink, staleTime 60s, preload "intent". packages/api: Effect v4 services (Context.Service, Data.TaggedError, composition/runtime.ts) + tRPC routers. packages/db: Drizzle 1.0.0-rc.4, libSQL, 14 tables, push-managed local. packages/ui: shadcn/base-ui + Streamdown/Shiki. better-auth. AI SDK ai@7 / @ai-sdk/react@4. Vite 8 (Rolldown), React 19, Zod 4, oxlint/ultracite/oxfmt. No automated tests (README confirms; docs claiming vitest coverage are stale).

Reported measured pains (2026-12-30 repository snapshot):

> This document review had access to the blueprint, not the source repository. Treat the component sizes, line counts, dependency versions, and zero-test claim below as audit findings supplied by the author. Before implementation, rerun the inventory against the current commit and record the commit SHA plus the commands used.

| # | Pain | Evidence |
|---|---|---|
| P1 | Six giant components with lint suppressions for no-giant-component | settings.tsx 1595, chat.tsx 1537, rabbit-hole-window.tsx 1490, courses.$courseId.tsx 1035, guided-explanation-player.tsx 1092, command-palette.tsx 855 |
| P2 | Orchestration monolith | api/chat.ts (909 lines) does auth + rate limit + validation + history + recovery + tools + model resolution + streaming + rollback; run logic split between durable-chat.ts (697, web app) and stores; no Director-run service |
| P3 | In-process state everywhere | abort controllers, chunk notifiers, rate limiters, rabbit-hole registry, lesson-generator in-flight set, LRU model cache, nextSeqByRunId map — single-node only |
| P4 | Polling instead of push | chat resume polls DB every 1s; course page polls get 2.5s + getLesson 2s; abort polls 100ms; voice sweep every 10min fetches all courses/lessons |
| P5 | O(n) transcript rewrites | replaceMessages deletes+reinserts all chat_message rows per run end; messages stored as one JSON parts blob; getChat loads whole transcript into loader |
| P6 | Zero SQLite PRAGMAs | no WAL, busy_timeout, foreign_keys anywhere, despite concurrent write traffic |
| P7 | Hand-managed invalidation | ~6 components invalidate caches ad hoc; full courses.pathKey() invalidation on every tool output during streaming and every chat finish |
| P8 | Two lesson-generation write paths | Director tool vs detached background fiber can diverge |
| P9 | Duplicated logic and stale docs | rate-limit math duplicated in two routes; NOT_FOUND parsing duplicated; prompt contracts duplicated across -chat-instructions.ts (134), curio-baseline-style.ts (427), anatomy-figure-guide.ts; docs/guided-explanation.md and docs/rabbit-hole.md drifted |
| P10 | Main-thread and payload waste | attachments inlined as data URLs (8MiB/file, 40MiB aggregate); Shiki + focus computation + tone synth on main thread; chunk write amplification (transaction per 100ms batch) |

Clean seams to preserve: the voice subsystem is well isolated behind voice-manager.ts (~3.6k lines / 13 files); the store ports/adapter split in packages/api is idiomatic Effect; the courses and runs schema core is sound.

---

## 2. Target architecture 2.0

Keep the monorepo shape and the stack identity. Upgrade and fix these specific points:

| Area | 1.0 | 2.0 decision |
|---|---|---|
| AI SDK | ai@7.0.x, @ai-sdk/react@4 | Upgrade to a tested AI SDK 7.1 patch and matching React package. AI SDK 7 requires Node 22+ and is ESM-only. Node 26 is the current LTS at this review date; pilot it across CI, deployment, libSQL, and tooling. Retain Node 24 only for a documented compatibility blocker: it is now Maintenance LTS and is scheduled for EOL in April 2028; Node 22 reaches EOL in April 2027. Use the typed UI Message Stream for chat messages and chat tool parts; do not force course or Rabbit Hole domain events into chat messages merely to claim one protocol everywhere. Sources: https://vercel.com/blog/ai-sdk-7-1 , https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol , https://github.com/vercel/ai/blob/main/content/docs/08-migration-guides/23-migration-guide-7-0.mdx , https://github.com/nodejs/Release/blob/main/schedule.json |
| TypeScript | ^6.0.3 | TypeScript 7.1 became stable on 2026-12-17. Pilot it and measure this monorepo before making it the only compiler path. Microsoft's 8–12× full-build figure is a TypeScript 7 benchmark on selected repositories, not a Curio forecast. Correctly separate the config changes: TS 6.0 introduced defaults such as `strict: true` and `types: []`; TS 7.0 turns several deprecated options into errors, including `baseUrl` and `moduleResolution: "node10"`. Audit each `tsconfig`, editor, test runner, and bundler; declare required ambient types and use project-relative `paths`. Sources: https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/ , https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ , https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/ |
| SQLite | libSQL, no pragmas | Keep file-backed SQLite only for a single-host deployment. Prove that the exact libSQL driver and URL mode support the required PRAGMAs, immediate transactions, and consistent backups. Enable WAL once and verify SQLite returns `wal`; set `busy_timeout`, `foreign_keys`, and `synchronous` on every physical connection. Select `FULL` unless the product explicitly accepts the power-loss window of `NORMAL`. WAL has one writer and requires all database processes on the same host; use PostgreSQL if workers must span hosts. Sources: https://www.sqlite.org/wal.html , https://sqlite.org/pragma.html , https://www.sqlite.org/lang_transaction.html , https://orm.drizzle.team/docs/sqlite/transactions |
| Server runtime | ManagedRuntime, orchestration mostly in web app | Move orchestration into a `DirectorRun` service in `packages/api`. Store run state, completed steps, and replayable events in Curio-owned tables. Effect fibers provide scoped process execution, not durable execution by themselves; a boot-time/periodic database claim loop must recover work. Effect v4 `PersistedQueue` is marked **unstable** and delivers at least once. Evaluate it behind an adapter, or use a managed workflow engine when operating a worker fleet is preferable to owning leases. Sources: https://effect.website/docs/v4/api/effect/persistence/PersistedQueue , https://effect.website/docs/v4/concurrency/fibers |
| Drizzle | 1.0.0-rc.4, push-managed | Do **not** describe Drizzle 1.0 as stable: the official release index lists 1.0.0-rc.6 (2026-11-20) as the latest 1.0 candidate at this snapshot. Keep the current ORM/Kit pair pinned until a deliberate upgrade PR proves compatibility, or test the matching RC pair against a copy of the database. If choosing the stable channel, evaluate the 0.45 line separately; do not assume it is a drop-in upgrade from the 1.0 RC. Use committed migrations for deployed DBs, apply them in a single deployment migration step, and keep `db:push` local-only. Sources: https://orm.drizzle.team/docs/latest-releases , https://orm.drizzle.team/docs/migrations |
| pnpm | 11.8.0 | Pin a tested pnpm 11.25-or-later release for task-level workspace scheduling. Keep the `allowBuilds` policy and catalog. Set `catalog.mode` only after deciding whether catalogs are advisory or mandatory. pnpm 11.25 is a feature floor, not a recommended pin. Sources: https://pnpm.io/blog/releases/11.25 , https://pnpm.io/catalogs , https://pnpm.io/settings/build |
| Effect | v4 core (good) | Keep Effect for server services, typed errors, resource scopes, retries, and observability where it already helps. Treat individual modules separately: `PersistedQueue` is currently marked unstable. Do not expand Effect into UI/content code without a measured trial in this repository. Sources: https://effect.website/blog/releases/effect/40 , https://effect.website/docs/v4/api/effect/persistence/PersistedQueue , https://kody.codes/blog/i-gave-effect-a-real-trial |

### 2.1 Decisions challenged against alternatives

| Decision | Why Curio chooses it | Alternative and change trigger |
|---|---|---|
| Curio-owned run/step/event tables | Curio must recover domain work and enforce lesson idempotency; the application database is the durable contract. | Use Inngest/Trigger.dev or another managed workflow service if deployment becomes multi-host/serverless or operating leases, worker draining, and retries is more expensive than the service dependency. Do not run both a custom lease engine and a second authoritative workflow store. |
| SQLite WAL for one host | The current reported deployment is single-host and local development is SQLite-based. | Move to PostgreSQL before adding cross-host workers, network-mounted DB files, or sustained writer contention. WAL is not a distributed database and does not provide parallel writers. |
| Full replay for AI SDK chat | AI SDK `useChat({ resume: true })` rebuilds an interrupted response from a replay beginning with its original `start` chunk. | A suffix/cursor protocol needs a custom transport and durable client parser/message state. Do not pass an arbitrary `Last-Event-ID` cursor to the built-in transport and assume it can resume after reload. |
| Local Kokoro as default narration | It avoids sending lesson text to a speech provider and reuses the existing isolated worker. | Offer hosted streaming speech only as an explicit opt-in fallback. AI SDK `experimental_streamSpeech` is experimental and requires a provider that implements the extension; it is not a drop-in Kokoro server. |
| Small local eval suite first | Curio has no reported production trace corpus yet; a second observability vendor cannot establish quality without reviewed examples. | Start with versioned JSON fixtures and deterministic checks. Add one trace/eval backend after data-retention and residency requirements are selected; add Promptfoo only if its CI/red-team features fill a demonstrated gap. |

Three structural moves define v2:

1. **One run owner:** a `DirectorRun` domain service in `packages/api` owns admission, execution, checkpoints, stop, recovery, and run status. The web layer authenticates, starts/reads/stops runs, and renders them; it does not own orchestration state.
2. **One generation path:** Director tools and background generation call the same lesson-generation service, validators, and persistence methods.
3. **Persist then publish:** database checkpoints and their respective logs are authoritative; SSE is a delivery mechanism and notification channel, not the durable store. Use AI SDK UI Message Stream for chat messages and typed run events for course/Rabbit Hole progress. Define typed Query invalidation helpers beside each feature's mutation/query layer rather than creating a global cache owner.

---

## 3. Performance and streaming

### 3.1 High-level principles

- Measure input acknowledgement, first visible content, tool duration, and completion separately. Curio policy: acknowledge under 1 s; after 10 s show the current step and Stop; never invent a percent complete for opaque model work. Nielsen's 0.1/1/10-second limits are response-time guidance, not service-level objectives. A 2026 CHI study found 2-second outputs were rated less thoughtful/useful than 9- or 20-second outputs for its Creation/Advice tasks; it does not justify adding artificial delay. Measure perceived quality and latency together. Sources: https://www.nngroup.com/articles/response-times-3-important-limits/ , https://hcirxiv.org/2026.chi.440/
- Do not SSR the full transcript; hydrate a recent window only (https://tanstack.com/start/latest/docs/framework/react/guide/selective-ssr).
- Throttle publication, not processing (https://ai-sdk.dev/docs/ai-sdk-ui/chatbot).
- Cache aggressively at every layer that is stable: vendor chunks, model weights, highlighted code, TTS audio.
- Instrument the stages separately: user action → server acknowledgement → provider request → first provider token → first visible content → tool completion → final persisted snapshot. Report p50/p95 (and p99 where volume supports it), grouped by task, provider/model, region, and device class. A single aggregate TTFT can hide a slow tool or a slow renderer.

### 3.2 Streaming protocol and resumability (low level)

- POST `/api/chat` stays a TanStack Start server route. The server validates persisted `UIMessage[]`, calls `convertToModelMessages`, runs `streamText`, converts the result with `toUIMessageStream`, and returns `createUIMessageStreamResponse`. Keep the transport boundary typed; do not make route code the run owner. Sources: https://ai-sdk.dev/docs/getting-started/tanstack-start , https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence.
- Use AI SDK's UI Message Stream for chat text and tool parts. Keep course and Rabbit Hole progress in versioned domain events with stable `eventId` and per-run `seq`; those events have different ownership and replay rules. Do not expose private chain-of-thought as a stream part. Source: https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol.
- **Built-in chat resume is full replay.** Load the recent validated `UIMessage[]` into `useChat`'s `messages` option. Persist the chat's `activeRunId` plus the run's active `streamId` and assistant `messageId`. `GET /api/chat/:id/stream` returns `204` when idle; otherwise it replays the active stored UI stream from its original `start` chunk. `useChat({ resume: true })` reconnects on mount and after a network-interrupted stream becomes visible again. The default transport does not provide an arbitrary database cursor contract. AI SDK's documented `resumable-stream` example uses Redis; a SQLite-backed store is Curio-owned adapter code, not an SDK feature. Sources: https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams , https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol.

  ```tsx
  const transport = new DefaultChatTransport({
    api: "/api/chat",
    resumeStreamIsReplay: true,
  });

  const chat = useChat({
    id: chatId,
    messages: initialMessages,
    resume: true,
    transport,
    throttle: 50,
  });
  ```

- A custom cursor protocol is valid only with a custom transport and explicit restored message/parser state. `resumeStreamIsReplay: false` means “the server sends only the suffix”; it does not make a page reload resumable by itself. After reload, use full replay unless a separately tested persistence adapter restores the partial message and cursor. Do not claim exactly-once token delivery.
- Disconnect is not Stop. Refresh, navigation, and tab close detach the reader; an explicit Stop endpoint requests cancellation, persists the partial UI message, updates the run, and clears the active pointer only if it still references the same run/lease. Never call Stop from component unmount cleanup. Source: https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams.
- Commit each UI-stream batch before publishing it. A committed `ui_stream_chunks` row is replayable; a token still buffered in memory is not. Set and test `maxUncommittedStreamTailMs` (for example, 100 ms) or persist every published chunk. If worker recovery starts a new provider attempt, assign a new `streamId`, supersede/reset the prior partial UI attempt, and replay only one coherent stream; never concatenate output from two provider attempts. The UI-stream log is authoritative for chat replay; `run_events` is authoritative for course/Rabbit Hole events. An in-process notifier may wake SSE readers, but a missed notification must be repaired by querying the relevant DB log. Pub/sub is not authoritative.
- AI SDK 7.1 provides `maxRetries` and `streamRetries` with different retry scopes. Map Curio's timeout budget to the exact installed SDK/provider options; names such as `firstChunkMs` are Curio policy fields, not assumed SDK option names. Bound total attempts across SDK and Effect retries so nested retry layers cannot multiply calls. `reset-step` must replace failed partial step output. Retry only retryable provider errors, and only repeat side-effecting tools with durable idempotency keys. Sources: https://ai-sdk.dev/docs/ai-sdk-core/error-handling , https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text.
- Persist UIMessage (not stripped ModelMessage); validate stored messages with validateUIMessages before convertToModelMessages; treat chat IDs as opaque tokens (https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence).

### 3.3 Rendering the stream (low level)

- `useChat({ throttle: 50 })` is an initial UI-publication setting, not a processing delay: stream processing and callbacks remain immediate and the latest messages publish before `ready` or `error`. Measure on Curio; do not treat 50 ms as a universal optimum. Source: https://ai-sdk.dev/docs/reference/ai-sdk-ui/use-chat.
- Use one shared Chat instance in React context where multiple surfaces need the same conversation state; components should subscribe narrowly and avoid redundant derived state. Different subscribers may use different publication throttles. Source: https://ai-sdk.dev/cookbook/next/use-shared-chat-context.
- Treat React Compiler as a measured optimization, not a prerequisite. Pilot it on chat/course routes with the Vite/Rolldown-compatible plugin from the current React installation guide; compare production profiles and compiler diagnostics before enabling it repository-wide. Source: https://react.dev/learn/react-compiler/installation.
- Streamdown streaming mode + isAnimating for the live message; static mode for completed messages; module-scope plugin/component props — inline functions defeat its block memoization (https://streamdown.ai/docs/memoization).
- Virtualize only after a transcript profile shows DOM or scroll cost. When enabled, use TanStack Virtual chat mode: `anchorTo: "end"`, `followOnAppend: true`, a measured `scrollEndThreshold` (80 px is a starting point), stable message-ID keys, and row measurement; prepend older messages without moving the visible anchor. Keep a Jump-to-latest control and do not use `column-reverse`. Source: https://tanstack.com/virtual/latest/docs/chat.
- Fallback for non-virtualized surfaces: content-visibility: auto + contain-intrinsic-size (7x render-time reduction in web.dev demo) (https://web.dev/articles/content-visibility).
- Composer in its own component so typing never re-renders the message list (https://ai-sdk.dev/cookbook/next/markdown-chatbot-with-memoization).
- useOptimistic only for actions useChat does not own (lesson completion, rename/delete, reactions) — never duplicate the user message useChat appends (https://react.dev/reference/react/useOptimistic).
- Do not put token rendering behind a Suspense boundary. Use Suspense for lazy heavy surfaces and framework-supported data loading, not as a way to observe state fetched in event handlers or Effects. Source: https://react.dev/reference/react/Suspense.

### 3.4 Initial load and bundling (low level)

- Chat route ssr: 'data-only': auth + recent-message page load server-side, transcript renders client-side (https://tanstack.com/start/latest/docs/framework/react/guide/selective-ssr).
- Deferred Hydrate (when={visible/idle}) for below-fold heavy widgets: course shelves, previews. Never for composer, navigation, or LCP area (https://tanstack.com/start/latest/docs/framework/react/guide/deferred-hydration).
- Enable Router `autoCodeSplitting`; keep `__root` small because it cannot be code-split. Use intent preloading for likely navigation. Set `defaultPreloadStaleTime: 0` only when TanStack Query owns the data freshness policy; Router's preload cache and Query's cache are separate. Sources: https://tanstack.com/router/latest/docs/guide/code-splitting , https://tanstack.com/router/latest/docs/guide/preloading.
- Vite 8: build.rolldownOptions.output.codeSplitting groups (React vendor / AI SDK / Markdown / TTS-Transformers), not manualChunks; minSize/maxSize are targets; strictExecutionOrder is the correctness escape hatch for side-effect ordering (https://vite.dev/guide/build , https://rolldown.rs/in-depth/manual-code-splitting).
- `optimizeDeps.include` is a development pre-bundling control; it can prevent Vite dev-server re-optimization but does not reduce production bundle bytes. For production, put Transformers.js, Kokoro, ONNX Runtime, and Shiki behind lazy/worker entry points and inspect the emitted chunks. Source: https://vite.dev/guide/dep-pre-bundling.
- Address the reported main-thread and payload waste directly: lazy-load Shiki languages/themes and cache highlighted output by content hash; avoid highlighting off-screen code; profile focus/selection calculations and move them to a worker only when long tasks show a measurable win. Replace inline base64/data-URL attachment payloads with streamed or multipart uploads to a storage adapter. Persist an opaque `attachmentId` plus owner, MIME type, byte size, checksum, and storage key; authorize every read, enforce per-file and aggregate quotas, validate actual content type, and clean up abandoned uploads. Keep binary bytes out of chat-message JSON and model prompts; pass bounded attachment references and extracted content instead.
- Avoid broad barrel imports where they defeat tree-shaking or pull server-only modules into client graphs. Use `server.warmup` only to improve dev-server startup for measured hot files; it is not a production bundle optimization. Source: https://vite.dev/guide/performance.
- Experimental and not load-bearing: chunkImportMap, bundledDev (https://vite.dev/blog/announcing-vite8-1).

### 3.5 Voice and local inference (low level)

- Keep Kokoro model loading, tokenization, and inference in a dedicated worker; create it on first Play intent, not page load. Use worker WebGPU only on the supported browser/runtime matrix; fall back to the supported WASM path when worker WebGPU is unavailable. Preparation and model execution can block the main thread. Sources: https://web.dev/articles/client-side-ai-performance , https://huggingface.co/docs/transformers.js/tutorials/react.
- Device/dtype policy: prefer WebGPU when available and supported by the pinned model/runtime; otherwise use the supported WASM quantized path. Treat the exact dtype, quantization, and download size as model-version-specific configuration, not a universal browser matrix. Run a capability preflight, gate large downloads using device constraints and Save-Data, and provide a user-visible fallback when initialization or GPU execution fails. Sources: https://github.com/hexgrad/kokoro/blob/main/kokoro.js/README.md , https://web.dev/articles/client-side-ai-performance.
- Weights cache: use Transformers.js `env.useBrowserCache` and a Curio-specific `env.cacheKey` where Cache Storage is available. The library's browser cache is Cache API-backed; do not copy large model files into a hand-rolled IndexedDB cache without a measured reason. Cache entries are evictable, not durable: expose download status/size, handle quota and eviction, and retain a fallback path. Version model URLs and use immutable caching only when the URL identifies immutable bytes. Sources: https://huggingface.co/docs/transformers.js/api/env , https://developer.chrome.com/docs/ai/cache-models.
- Synthesize in sentence chunks (512-token context limit incl. padding; assert under 510 per call) with one-chunk lookahead; TextSplitterStream for live narration; cancel pending synthesis on pause/seek; handle GPUDevice.lost (https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX , https://github.com/hexgrad/kokoro/blob/main/kokoro.js/README.md).
- Remove the reported 10-minute full-course synthesis sweep. Synthesize on demand and cache a bounded LRU. A hosted speech provider can be offered as a user-approved fallback; AI SDK 7.1 `experimental_streamSpeech` is experimental and provider-dependent, not a guaranteed server implementation. Source: https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-speech.
- 1.0 defect to fix: voice-worker warmed on every authenticated page load once enabled+consented — move to intent-triggered warmup.

---

## 4. Reliability and backend

### 4.1 High-level principles

- Delivery is at-least-once; handlers must be idempotent. Use stable run/step/event IDs and unique constraints so redelivery cannot duplicate persisted output. Sources: https://www.inngest.com/docs/durable-execution/best-practices , https://effect.website/docs/v4/api/effect/persistence/PersistedQueue
- Commit each completed unit (outline, lesson, assessment) and its checkpoint before acknowledging the work item. After recovery, reuse committed outputs and schedule only steps whose durable checkpoint is absent or invalid. A provider call can still happen twice if the process dies after receiving the provider response but before committing it; exactly-once external model execution is not promised. Side-effecting tools require provider-supported idempotency keys or a reconciliation step. Sources: https://www.inngest.com/docs/durable-execution/durable-workflows , https://trigger.dev/docs/how-it-works
- Background work must have an owner: workers forked with forkScoped inside a Layer, drain finalizer on shutdown; no unowned forkDetach loops. Source: https://effect.website/docs/v4/concurrency/fibers
- LLM calls are untrusted dependencies: timeouts, jittered exponential retries, and a circuit breaker belong inside one policy object used by every provider call.
- Retry policy has one total attempt/elapsed-time budget. Avoid `SDK retries × Effect retries × job retries` multiplying into an unbounded cost/latency tail. Record the final provider classification and attempt count without logging credentials or prompts.

### 4.2 Durable runs (low level)

The durability contract is: **persist state before publishing it; replay from the database; tolerate duplicate delivery; fence stale workers.** The database is authoritative. In-memory notifications are an optimization only.

- Schema: `generation_runs` stores `id`, owning chat/course/user IDs, explicit state, attempt budget, `available_at`, lease owner/expiry/version, the active chat `stream_id` and assistant message ID when applicable, request payload, error summary, and timestamps. States are `queued`, `running`, `stop_requested`, `succeeded`, `stopped`, and `failed`. An expired lease is a recovery condition, not a `crashed` terminal state. `generation_steps` stores one row per `(run_id, step_id)` and the validated output/checkpoint. `run_events` stores domain events with stable event IDs, type, schema version, payload, sequence, timestamp, and producer lease version. A separate `ui_stream_chunks` append log stores serialized AI SDK UI Message Stream chunks by `stream_id` and sequence for full chat replay. A restarted provider attempt must get an explicit reset/supersede boundary and a coherent replay; do not concatenate attempts. Enforce unique per-run domain-event sequence/ID and per-stream chunk sequence; never mix chat chunks with course/Rabbit Hole domain events.

  ```sql
  CREATE TABLE generation_runs (
    id TEXT PRIMARY KEY,
    chat_id TEXT,
    course_id TEXT,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (
      status IN ('queued', 'running', 'stop_requested',
                 'succeeded', 'stopped', 'failed')
    ),
    attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    max_attempts INTEGER NOT NULL CHECK (max_attempts > 0),
    available_at INTEGER NOT NULL,
    lease_owner TEXT,
    lease_expires_at INTEGER,
    lease_version INTEGER NOT NULL DEFAULT 0,
    stream_id TEXT,
    assistant_message_id TEXT,
    payload TEXT NOT NULL,
    error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (chat_id IS NOT NULL OR course_id IS NOT NULL),
    CHECK (
      status <> 'running'
      OR (lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
    )
  );

  CREATE UNIQUE INDEX one_active_run_per_chat
    ON generation_runs(chat_id)
    WHERE status IN ('queued', 'running', 'stop_requested');

  CREATE TABLE run_events (
    run_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    event_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    payload TEXT NOT NULL,
    lease_version INTEGER,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (run_id, seq),
    UNIQUE (run_id, event_id),
    FOREIGN KEY (run_id) REFERENCES generation_runs(id)
  );

  CREATE TABLE ui_stream_chunks (
    run_id TEXT NOT NULL,
    stream_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    schema_version INTEGER NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (stream_id, seq),
    FOREIGN KEY (run_id) REFERENCES generation_runs(id)
  );
  ```

- Claim leases atomically. Increment the fencing token on every successful claim. Before writing a checkpoint or event, require the same owner/version and a live lease inside the same short write transaction. Example claim:

  ```sql
  UPDATE generation_runs
  SET status = 'running',
      lease_owner = :worker_id,
      lease_expires_at = :lease_deadline,
      lease_version = lease_version + 1,
      attempt = attempt + 1,
      updated_at = :now
  WHERE id = :run_id
    AND available_at <= :now
    AND attempt < max_attempts
    AND (
      status = 'queued'
      OR (status = 'running' AND lease_expires_at <= :now)
    )
  RETURNING lease_version;
  ```

  A worker that gets no returned row does not own the run. A stale worker's fenced update must affect zero rows; abort the transaction before inserting output. Heartbeat only while the worker is healthy. Recover due, expired `running` rows on boot and periodically. A separate exhausted-run sweep must mark due queued or expired running rows `failed` when `attempt >= max_attempts`; otherwise the claim guard would leave them unclaimable. If a `stop_requested` lease expires, finalize it as `stopped` rather than reclaiming it.
- Curio-owned run tables are authoritative. Effect v4 `PersistedQueue` provides at-least-once delivery and SQL storage but is currently unstable. If evaluated, isolate it behind a port, keep the domain checkpoint/event schema authoritative, and run migrations once from the deployment schema owner. Do not let each worker run queue migrations. Sources: https://effect.website/docs/v4/api/effect/persistence/PersistedQueue , https://trigger.dev/docs/runs.
- For a single-host SQLite deployment, a database claim loop can serve as the work queue; do not add a queue broker without a requirement. Keep a separate provider-call semaphore and per-user/provider admission limits. A process-local semaphore is not a deployment-wide limit. For multi-host execution, move the run/lease store to a supported shared database or use a managed workflow engine. Source: https://effect.website/docs/v4/concurrency/semaphore.
- Commit each step result, its `completed` state, and its completion event in one transaction before acknowledging work. If a valid completed checkpoint already exists, return it instead of regenerating it. Use a durable operation key for tool side effects. A unique constraint prevents duplicate rows; it does not prevent duplicate provider charges or external side effects.
- Enforce one active run per chat with the partial unique index above. Start is idempotent: if insertion conflicts with an active run, read and return that run. Do not convert an expected duplicate start into a generic `409`. Keep partial stream data only as long as needed for recovery; after persisting the final `UIMessage` snapshot, compact/expire UI chunks according to a documented retention policy while preserving required audit events.

### 4.3 SQLite discipline (low level)

- Configure WAL at controlled bootstrap and verify the returned mode. Set connection-scoped PRAGMAs on every physical connection before serving requests. Example for a driver that supports these PRAGMAs:

  ```sql
  PRAGMA journal_mode = WAL;

  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = FULL;
  ```

  `busy_timeout=5000` is an initial policy, not a cure for sustained lock contention; record `SQLITE_BUSY` rates and transaction duration. WAL allows readers alongside one writer, not multiple simultaneous writers. It requires all processes to run on the same host and does not work over a network filesystem. If the driver ignores or virtualizes a PRAGMA, fail the bootstrap check rather than claiming the setting is active. Sources: https://www.sqlite.org/wal.html , https://sqlite.org/pragma.html.
- Use Drizzle's SQLite transaction option `{ behavior: "immediate" }` for short, known-write transactions. `BEGIN IMMEDIATE` acquires the write reservation before the first read/write sequence; it can still return `SQLITE_BUSY`. Never hold a transaction open across an LLM/network call or unrelated `await`. Sources: https://www.sqlite.org/lang_transaction.html , https://orm.drizzle.team/docs/sqlite/transactions.
- Use `synchronous=FULL` for committed run/checkpoint data unless the product explicitly accepts the power-loss window of `NORMAL`. In WAL mode, `NORMAL` preserves database consistency but can lose recent committed transactions after OS crash or power loss; `FULL` syncs the WAL at commit. Use the SQLite backup API or a driver-supported consistent snapshot; do not copy only the main DB file while committed pages may still be in `-wal`. Test restore into a clean database. Sources: https://sqlite.org/pragma.html , https://www.sqlite.org/wal.html , https://www.sqlite.org/backup.html.
- Set a measurable stream flush interval and maximum uncommitted tail. Batch short UI chunk writes only if the declared recovery window is acceptable. Commit the batch before notifying SSE readers. Domain-event readers query `run_events` by cursor; chat resume replays the active `ui_stream_chunks` sequence from its original `start` chunk. A notification can wake either reader, and a timed DB recheck repairs missed notifications. Do not poll per token and do not treat notification delivery as data.
- Fix the transcript model: append-only `chat_message` rows with stable sequence numbers; never delete and reinsert the entire transcript to finish a run. Persist each committed message/part at a documented checkpoint and keep the event/chunk log separate from the final message snapshot. `getChat` loads a bounded recent window plus a cursor for older history, not the entire transcript.

### 4.4 Effect policies for provider calls (low level)

- Put per-attempt timeouts inside the retry policy. Retry only transient, tagged provider errors with exponential backoff plus jitter and a finite attempt/elapsed-time budget; honor `Retry-After` within a documented maximum. Do not retry validation, authorization, or policy errors. Let one layer own each retry class: SDK stream retries for supported mid-stream provider failures, Effect for provider-call startup failures, and the run worker for restart/recovery. Source: https://effect.website/docs/v4/error-management/retrying.
- Add a circuit breaker only after defining its scope and storage. Key it by provider origin/model family, expose open/half-open/closed state and transition counts, and ensure the retry/timeout nesting records the intended outcome. Do not use an in-memory breaker as a cross-process control. If using Effect's persistence module, verify its stability and storage semantics before depending on it. Source: https://effect.website/docs/v4/api/effect/persistence/CircuitBreaker.
- Defects and programming errors are not provider-transient failures. Represent retryable, rate-limited, invalid-request, and permanent provider failures as distinct tagged errors so retry predicates remain narrow. For side-effecting tools, retry only with a durable idempotency key or an explicit reconciliation step.

### 4.5 tRPC + Query + SSR correctness (low level)

- Use `@trpc/tanstack-react-query`; tRPC marks the classic `@trpc/react-query` integration deprecated. Invalidate with the typed `queryFilter()`/`pathFilter()` helpers; do not hand-write tRPC query keys. Sources: https://trpc.io/docs/client/tanstack-react-query/setup , https://trpc.io/docs/client/tanstack-react-query/usage
- useMutation.retry stays 0 for non-idempotent mutations (run start); query retry predicate skips 4xx (BAD_REQUEST/UNAUTHORIZED/NOT_FOUND). Sources: https://tanstack.com/query/latest/docs/framework/react/reference/useMutation , https://tanstack.com/query/latest/docs/framework/react/guides/query-retries
- Put typed invalidation helpers beside the owning feature's mutation/query layer. Components call feature hooks, not `invalidateQueries` with raw keys. Do not centralize every mutation into a global cache god-object.

  ```ts
  export async function invalidateAfterLessonComplete(
    queryClient: QueryClient,
    trpc: ReturnType<typeof useTRPC>,
    courseId: string,
  ) {
    await Promise.all([
      queryClient.invalidateQueries(
        trpc.course.byId.queryFilter({ id: courseId }),
      ),
      queryClient.invalidateQueries(trpc.course.list.pathFilter()),
    ]);
  }
  ```

- Create a fresh `QueryClient` per server request and install `setupRouterSsrQueryIntegration`. Set freshness per query family; do not apply a blanket `staleTime >= 30s` when run status or permissions require fresher data. Use blocking loader prefetch for critical route data and non-blocking prefetch only for content with a correct pending state. Sources: https://tanstack.com/start/latest/docs/framework/react/guide/tanstack-query , https://tanstack.com/router/latest/docs/integrations/query.
- Do not use httpBatchStreamLink on routers whose procedures set cookies — it cannot set headers once streaming starts. Keep httpBatchLink. Source: https://trpc.io/docs/client/links/httpBatchStreamLink
- Error hygiene: normalize internal errors to a generic public message and log the cause only server-side. Do not return driver/SQL details in the tRPC error shape. Sources: https://trpc.io/docs/server/error-handling , https://trpc.io/docs/server/error-formatting.

### 4.6 Auth hardening (low level)

- Mount `/api/auth` with Better Auth's TanStack Start handler. Put `tanstackStartCookies()` last in the plugin array. Use `createServerFn` plus `auth.api.getSession({ headers })` for route guards, then re-check ownership in every data handler. Source: https://better-auth.com/docs/integrations/tanstack.
- Better Auth's request-handler CSRF/origin protections apply to requests that reach `auth.handler`; a direct `auth.api` call skips them, even when browser headers are passed. Every custom cookie-authenticated state-changing route must enforce a trusted `Origin`/CSRF policy. Keep `SameSite=Lax` and Fetch Metadata protections enabled; never disable CSRF/origin checks as a workaround. Source: https://better-auth.com/docs/reference/security.
- Configure a shared/database rate-limit store for multi-process deployment, and verify the configured storage rather than assuming it is shared. Better Auth's production default is 100 requests per 10 seconds; use `customRules` for sign-in paths. `auth.api` calls are not covered by Better Auth's client-request limiter, so apply Curio API limits separately. Configure `trustedProxies`/`ipAddressHeaders` for the actual proxy chain; Better Auth returns `X-Retry-After` on rate-limit responses. Source: https://better-auth.com/docs/concepts/rate-limit.
- If cookieCache is enabled keep maxAge short (revocations lag until expiry) or disable it on sensitive operations. Source: https://better-auth.com/docs/concepts/session-management
- Send Cache-Control: private, no-store on personalized HTML/streams — private alone lets the browser cache retain responses after sign-out. Source: https://tanstack.com/start/latest/docs/framework/react/guide/production-checklist
- Authorization in every handler/middleware, not just route guards — server functions and routes are independently callable endpoints; include resource-ownership checks. Source: https://tanstack.com/start/latest/docs/framework/react/guide/authentication-server-primitives

### 4.7 Observability (low level)

- Name every service method with Effect.fn("Service.method") so spans/logs carry stable names; wrap each generation step and LLM call in withSpan with runId/step/courseId annotations. Sources: https://effect.website/docs/v4/observability/logging , https://effect.website/docs/v4/observability/tracing
- Effect's JSON logger is the baseline; add Otlp.layer (logs+metrics+traces, resource.serviceName) when a collector exists; flush in shutdown finalizers. Source: https://effect.website/docs/v4/api/effect/observability/Otlp
- Log messages inside spans become trace events automatically via Logger.tracerLogger. Source: https://effect.website/docs/v4/api/effect/Logger
- Graceful shutdown: stop intake, drain queue with Effect.timeout, and log leftovers from a Layer finalizer. The Effect Node platform's `NodeRuntime.runMain` wires SIGINT/SIGTERM interruption; the runner is marked unstable, so verify its shutdown behavior against the pinned version. Sources: https://effect.website/docs/v4/api/effect/Layer , https://effect.website/docs/v4/api/platform-node/NodeRuntime
- Observability must not become a data-exfiltration path: redact API keys, auth headers, uploaded file contents, and sensitive user data; make prompt/response capture configurable with retention limits and access controls. Prefer hashes, IDs, token counts, source IDs, and evaluator outputs when full content is not needed.

---

## 5. UX

### 5.1 Streaming conversation

- Do not force-scroll a reader who has left the live edge. Auto-follow only while the reader is already at the bottom/live edge; manual scrolling away, keyboard navigation, text selection, opening a link, or searching pauses follow mode. Anchor a new response beneath the user's submitted message; Stop, Retry, Regenerate, and errors must not jump the viewport. Provide a clear Jump-to-latest control. Sources: https://www.nngroup.com/articles/ai-chatbots-design-guidelines/ , https://ui.shadcn.com/docs/components/base/message-scroller
- Answer first, then depth: truncated-pyramid responses (direct answer, 2-3-sentence paragraphs, scannable formatting, clickable follow-up buttons); streamed verbosity intensifies overload. Source: https://www.nngroup.com/articles/less-chat-more-answer/
- Send and Stop share one slot. Stop freezes the partial answer in place, marks it Stopped, offers Retry/Regenerate; failures show an inline plain-language error adjacent to the affected turn and never silently delete or jump. Sources: https://ai-sdk.dev/docs/ai-sdk-ui/chatbot , https://www.nngroup.com/articles/error-message-guidelines/
- Suggested prompts are buttons, not text; opening messages state what the bot can do; stop repeating declined follow-ups. Sources: https://www.nngroup.com/articles/ai-chatbots-design-guidelines/ , https://ui.shadcn.com/docs/ai-elements/base/suggestion

### 5.2 Trust layer

- Cite source-backed factual claims at the claim or paragraph level. Each citation must resolve to a real source and, where possible, the supporting passage. Provide an accessible focusable citation control and a `Sources (n)` list with title, publisher, date, and deep link. Distinguish sourced claims from the tutor's explanation, inference, or synthesis; never fabricate citations or imply that every sentence has direct source coverage. Sources: https://www.nngroup.com/articles/explainable-ai/ , https://ui.shadcn.com/docs/ai-elements/base/inline-citation , https://ui.shadcn.com/docs/ai-elements/base/sources
- Do not expose or simulate private chain-of-thought. When useful, show a collapsed **Activity** or **Approach** summary derived from observable steps (for example, sources searched, files inspected, validation performed), not hidden internal reasoning. Label uncertainty and unresolved checks plainly. Sources: https://www.nngroup.com/articles/explainable-ai/ , https://ui.shadcn.com/docs/ai-elements/base/reasoning
- Tool transparency: show one line per call with accurate states (Queued, Running, Succeeded, Failed, Denied, Cancelled), timing, and a concise result. Expandable inputs/outputs must redact secrets, private user data, and excessive page content. Require explicit approval for external, destructive, financial, or otherwise consequential side effects; ordinary internal course writes may follow the user's clear intent and permission model. Sources: https://ui.shadcn.com/docs/ai-elements/base/tool , https://vercel.com/blog/ai-sdk-7

### 5.3 Latency and loading states

- Render the optimistic user message immediately. Show a real operation name when work takes more than a few seconds and a Stop control after 10 seconds. Show percent only when based on countable completed work; otherwise use an indeterminate indicator and truthful step labels. Source: https://www.nngroup.com/articles/progress-indicators/.
- Use skeletons for data containers whose final geometry is known; do not make a fake transcript from shimmering text blocks. Treat spinner delay/minimum-duration values as measured design tokens, not research constants. Source: https://www.nngroup.com/articles/skeleton-screens/.
- Narration generating state: spinner + "Generating narration" copy; if autoplay is blocked, open paused on a large play button. Source: https://docs.scrimba.com/explain/player-controls

### 5.4 Course navigation and learning loop

- "Up next" is the primary navigation; the chapter map is an always-available orientation drawer (current/completed/upcoming in a simple hierarchy). Novices benefit from program control; returning learners get visible jump-ahead rather than opaque hard locks. Sources: https://onlinelibrary.wiley.com/doi/10.1002/9781119239086.ch15 , https://www.learningguild.com/articles/research-what-is-the-learning-effect-of-a-course-map-on-advanced-learners
- Basic navigation on every lesson screen (forward, back, replay, exit, menu) plus a "Lesson n of N" indicator. Source: https://onlinelibrary.wiley.com/doi/10.1002/9781119239086.ch15
- Make practice the default path: Continue leads to the practice/assessment event; bypassing it is a deliberate choice. Source: https://alison.com/course/532/resource/file/Chapter_14_Who_s_in_Control_Guidelines_for_e-Learning_Navigation.pdf
- Persist and expose state in the URL and DB: lesson id, completion, last playback timestamp/code section, review schedule; returning users see "Continue: Lesson 3 of 7, 2:14". Sources: https://vercel.com/design/guidelines , https://www.nngroup.com/articles/visibility-system-status/
- Cards and recaps use retrieval practice: prompt → self-recall → reveal → Again/Hard/Good/Easy. Support keyboard 1–4 and a control-based alternative; display the next due interval computed by the selected schedule. Version the FSRS algorithm/configuration and preserve each review event. The cited 145% result is one one-week study of an elaborate retrieval procedure versus a single read with no further activity; its repeated-read condition showed a different result. It is not Curio's retention forecast. Sources: https://docs.ankiweb.net/manual/studying , https://docs.ankiweb.net/faqs/what-spaced-repetition-algorithm , https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm , https://www.nngroup.com/articles/test-taking-enhances-learning/ , https://doi.org/10.1126/science.1199327
- Guided explanation player to Scrimba-grade: timeline segmented per code section with hover previews (title + time); synced active-line highlight; captions on by default with the current word highlighted; 0.8x-2.5x speed; remembered settings; named prev/next lesson; "Explain from here" built from current files + highlighted lines + pause point, with Back returning to the exact moment. Sources: https://docs.scrimba.com/explain/player-controls , https://docs.scrimba.com/explain/scrims

### 5.5 States: empty, error, optimistic, toasts

- Empty states communicate status and link directly to populating actions (capability line + 3-4 clickable starter prompts for new chat; one primary action for no courses); loading is never shown as empty. Sources: https://www.nngroup.com/articles/empty-state-interface-design/ , https://ui.shadcn.com/docs/components/base/empty
- Optimistic UI contract: apply where success is likely (composer, toggles), reconcile on server response, roll back with inline error on failure; quiz grading waits for server confirmation. Sources: https://vercel.com/design/guidelines , https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates
- Toast policy: one root Sonner Toaster; deterministic ids (save-course:{id}, narration:{lessonId}) so updates replace in place; toast.promise transitions; duration Infinity for action toasts (Undo/Retry); toasts never the only error surface for chat. Sources: https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/persistent-toast-notifications , https://sonner.emilkowal.ski/toast , https://github.com/emilkowalski/skills/blob/main/skills/ask-sonner/SKILL.md

### 5.6 Rabbit Hole UX

- A resizable, nonmodal side sheet or split panel — never a fullscreen modal takeover; chat and composer stay reachable. Sources: https://www.nngroup.com/articles/modal-nonmodal-dialog/ , https://www.nngroup.com/articles/ai-chatbots-design-guidelines/
- Before opening a page, show title + domain + favicon + one-line reason (information scent; link labels specific and sincere). Inside, a back/forward trail; on close, return to the exact lesson timestamp/code line. Sources: https://www.nngroup.com/articles/information-scent/ , https://docs.scrimba.com/explain/scrims
- Label the surface "Rabbit Hole — proxied page" and provide an explicit End control. These are Curio trust/safety decisions. The cited co-browsing study involved 29 online-banking participants and reports significantly reduced task time with co-browsing; it does not support the draft's specific 12.6-to-8.4-minute or frame-rating claims. Validate Curio's layout in its own usability study. Source: https://doi.org/10.1007/978-3-030-19135-1_1

---

## 6. UI and design system

### 6.1 Tokens and theming

- Semantic emerald brand tokens (--primary, --ring, --sidebar-primary, chart accents) defined once in :root and .dark, exposed via @theme inline; OKLCH colors; every brand fill paired with its -foreground; set color-scheme so native controls match. Sources: https://ui.shadcn.com/docs/theming , https://tailwindcss.com/docs/theme , https://ui.shadcn.com/docs/tailwind-v4
- Dark mode without FOUC on TanStack Start: shadcn's ScriptOnce bootstrap pattern (apply stored/system theme before hydration). next-themes is Next.js-only — not required here. Sources: https://ui.shadcn.com/docs/dark-mode/tanstack-start , https://ui.shadcn.com/docs/dark-mode/next
- Base UI styling via className/state/data-attributes; prefer CSS transitions over CSS animations for popups (cancellable mid-flight). Sources: https://base-ui.com/react/handbook/styling , https://base-ui.com/react/handbook/animation

### 6.2 Typography and rendering

- Adopt shadcn Typeset with three presets (chat answers / lesson reading / recap-static) controlled by --typeset-size, --typeset-leading, --typeset-flow; user text-size control; reading measure 45-85 characters, ~150% line-height. Sources: https://ui.shadcn.com/docs/typeset , https://www.smashingmagazine.com/2014/09/balancing-line-length-font-size-responsive-web-design/ , https://www.nngroup.com/articles/legibility-readability-comprehension/
- Streamdown: streaming mode + isAnimating for live content, static mode for completed recaps/lessons (https://streamdown.ai/docs/usage).
- No single best font — provide a size control. Meet WCAG contrast: at least 4.5:1 for normal text and 3:1 for large text; meaningful non-text controls and graphical information also need the applicable 3:1 contrast. Sources: https://www.nngroup.com/articles/best-font-for-online-reading/ , https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html

### 6.3 Motion

- Motion presets defined once: fast 150ms (popovers/chrome), base 250-300ms (panels), springs only for direct-manipulation (guided cursor). MotionConfig reducedMotion="user" globally (default is "never" — it must be configured); useReducedMotion() for bespoke alternatives. Sources: https://motion.dev/docs/react-motion-config , https://motion.dev/docs/react-accessibility , https://motion.dev/docs/react-transitions
- Default to transform/opacity animations and keep them interruptible; never use `transition: all`. For automatically moving/blinking/scrolling content that lasts more than five seconds alongside other content, provide Pause/Stop/Hide as required by WCAG 2.2.2. Motion triggered by interaction is a separate criterion and needs a reduced-motion alternative at AAA. Sources: https://vercel.com/design/guidelines , https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html , https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html

### 6.4 Attention hierarchy and component architecture

- Linear's principle: do not compete for attention you have not earned. Stage = composer + current lesson + current answer; everything else (sidebar, chapter map, tool traces, metadata, chrome) recedes; structure felt, not seen. Source: https://linear.app/now/behind-the-latest-design-refresh
- Every screen has all states designed: empty, sparse, dense, loading, error, offline — with a next step or recovery path (Vercel bar). Source: https://vercel.com/design/guidelines
- Break the six reported monoliths along explicit ownership seams: settings into per-section routes/panels; chat into runtime shell, message list, composer, and typed tool parts; course page into player, chapter rail, and data hooks; Rabbit Hole into overlay host, notes rail, and tracker protocol; guided player into timeline hook, stage, and focus controller; command palette into registry, search/index logic, and result groups. Reuse shadcn AI Elements (Base UI) patterns where they fit, but validate accessibility, theming, and TanStack compatibility before adopting components. Sources: https://ui.shadcn.com/docs/ai-elements , https://ui.shadcn.com/docs/ai-elements/base/chat
- The original Vercel AI Elements project says it is moving to shadcn/ui and is deprecated at the end of November 2026. Use the shadcn/ui AI Elements documentation for new work; do not build new dependencies on the retired CLI/registry. Source: https://github.com/vercel/ai-elements/ ; https://ui.shadcn.com/docs/ai-elements

---

## 7. Accessibility (WCAG 2.2 AA floor)

- Keep streamed token updates out of a live region that announces every delta. Use a pre-mounted `role="status"` for discrete lifecycle changes (Generating, Ready, Stopped, Couldn't finish); expose completed transcript entries through a labelled log/history pattern and test the actual announcement behavior with a screen-reader/browser pair. `role="log"` is implicitly polite, so do not mark the entire rapidly mutating transcript as a log without testing. Sources: https://www.w3.org/TR/wai-aria-1.2/ , https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA23.html , https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22.html.
- Single-character shortcuts must be turn-off-able, remappable, or active only while the relevant component has focus (WCAG 2.1.4). A shortcuts/help panel is a Curio feature, not a requirement of WCAG 3.2.6; when help is provided, place that help mechanism consistently across views. Sources: https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html , https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html.
- Timeline scrubbing needs a non-drag alternative (buttons, arrows) for 2.5.7; pointer targets at least 24x24 CSS px (2.5.8; 44px mobile per Vercel). Sources: https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ , https://vercel.com/design/guidelines
- Dialogs: true modal only for blocking/destructive decisions (focus in, Tab trapped, Esc, focus returns); nonmodal side sheets for maps and rabbit hole. Sources: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/ , https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/dialog
- Sticky headers/input must never fully hide focused controls (2.4.11); no redundant re-entry of profile data across course creation (3.3.7). Source: https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/
- Every iframe gets a descriptive title. Serve generated artifacts and proxied pages from a dedicated, cookie-less origin that is not same-origin with the app. Start with the narrowest `sandbox` permissions; do not combine `allow-scripts` and `allow-same-origin` for same-origin content. Apply a restrictive CSP (including a deliberate `connect-src` policy), and expose any parent-page capability through a narrow, schema-validated `postMessage`/MessageChannel bridge. Sources: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe , https://web.dev/articles/sandboxed-iframes

---

## 8. Developer experience

### 8.1 Engineering enforcement pyramid

Use the pyramid as the build-system design rule: prevent defects in the codebase first, catch them with static analysis second, prove behavior with verification third, document the remaining human procedure in prose fourth, and spend human review on the narrowest/highest-risk decisions. Cost rises toward human review. A prose rule that a compiler, schema, lint rule, or test can enforce is an implementation defect in the guardrail stack.

| Stage | Enforce with | Curio contract |
|---|---|---|
| Codebase | Module boundaries, typed APIs, database constraints, single owners | `apps/web` calls `packages/api`; it does not write run tables. `DirectorRun` is the only run-state owner. Runtime schemas validate browser/model input. DB constraints enforce active-run uniqueness, event sequence uniqueness, and valid states. Package `exports` prevent importing private implementation files. |
| Static analysis | TypeScript, oxlint, oxfmt, dependency checks | Strict typecheck and lint/format checks are required on every PR. Reject unsafe suppressions and unauthorized cross-layer imports. Keep one formatter and one linter. |
| Verification | Unit/integration/contract/E2E tests and runtime invariants | Test ownership, idempotency, lease fencing, stream replay, cancellation, migrations, auth, SSRF policy, and keyboard/screen-reader flows. Validate user/model/DB data at runtime; TypeScript types do not validate network input. |
| Prose | `AGENTS.md`, task-specific Skills, runbooks | State only constraints that tools cannot express. Give each procedure exact entry conditions, commands, expected result, failure recovery, and owner. Keep routine implementation detail out of root instructions. |
| Human review | Required PR approval and security/data review | Review schema migrations, auth/permission changes, outbound-network policy, personal-data handling, external side effects, and AI quality rubrics. Do not spend review time checking formatting or manually re-running standard tests. |

Promote every repeated defect to the highest effective stage: review comment → regression test or type constraint → static rule/schema invariant → documented exception only when it cannot be encoded. Prose supplements enforcement; it never replaces it.

Curio source policy: authored source files contain no comments. Do not add explanatory comments, TODO/FIXME comments, or compiler-suppression comments; express intent in names, types, tests, and versioned Markdown documentation. Enforce this with a parser-based CI check over authored source extensions, not a regex that can misread URLs and string literals. Keep generated/vendor files outside the authored-source check and do not edit them to satisfy the rule.

### 8.2 Testing (reported baseline: zero automated tests)

- Build the first suite in this order: (1) Node integration tests for `packages/api` services against isolated temporary SQLite files using `@effect/vitest`, `TestClock`, and Layer test doubles; serialize tests that share one SQLite file; (2) tRPC contract tests via `createCallerFactory` for auth, ownership, validation, and error codes; (3) a small set of Vitest Browser Mode component tests for browser-only behavior; (4) Playwright end-to-end smoke tests for the 2-4 critical user journeys. Keep browser component tests and E2E tests focused rather than duplicating the whole suite. Sources: https://vitest.dev/guide/projects , https://effect.website/docs/v4/testing/testclock , https://trpc.io/docs/server/server-side-calls , https://vitest.dev/guide/browser/component-testing , https://playwright.dev/docs/best-practices
- Use Vitest 5.1.1+ and `test.projects`; the old `workspace` configuration is deprecated. TanStack Start's own Vitest integration is documented as experimental, so keep it behind a tested configuration and do not make the full test strategy depend on it. Suggested projects: `api-integration`, `web-server`, `web-client` (Browser Mode), and `e2e`. Sources: https://vitest.dev/guide/projects , https://tanstack.com/start/latest/docs/framework/react/guide/testing
- Deterministic seeding via drizzle-seed (seeded pRNG, reset()) with a db:seed script; tests create their own temp DBs. Source: https://orm.drizzle.team/docs/seed-overview
- Real offline AI mode: route model access through a provider registry; select a mock provider through validated test configuration; assert tool-call sequences. Import `MockLanguageModelV4` from `ai/test` and `simulateReadableStream` from `ai`. Sources: https://ai-sdk.dev/docs/ai-sdk-core/testing , https://ai-sdk.dev/docs/ai-sdk-core/provider-management.
- MSW at the network boundary with onUnhandledRequest: 'error'. Source: https://vitest.dev/guide/mocking/requests

### 8.3 Type checking

- Pilot TypeScript 7.1 with representative packages and editor/build integrations before switching the monorepo. Record cold/warm build times, memory, diagnostics, declaration output, and editor behavior. Run `tsc --extendedDiagnostics`; add project references only when measurements justify the graph complexity. Keep tRPC context types small so provider clients do not inflate every procedure's type-checking cost. Sources: https://github.com/microsoft/TypeScript/wiki/Performance , https://www.typescriptlang.org/docs/handbook/project-references.html , https://trpc.io/docs/server/context.
- Set strictness explicitly. Add ambient `types` per package rather than relying on automatic discovery. Example package policy:

  ```json
  {
    "compilerOptions": {
      "strict": true,
      "noUncheckedIndexedAccess": true,
      "exactOptionalPropertyTypes": true,
      "noImplicitOverride": true
    }
  }
  ```

  TypeScript checks static assignments, not browser, model, or database input; runtime schemas remain mandatory at those boundaries.

### 8.4 Lint, format, CI

- Single ownership: oxfmt owns formatting (`oxfmt --check`); oxlint owns linting (`oxlint --deny-warnings`). Do not also run Biome's formatter/linter. Oxlint type-aware linting remains preview/alpha in the reviewed docs; pilot `tsrs` or `tsgolint` first on `packages/api`. If enabled, run `oxlint --type-aware --type-check` after package build, but keep whole-project `tsc --noEmit` as the type authority. Sources: https://oxc.rs/docs/guide/usage/linter/ci , https://oxc.rs/docs/guide/usage/linter/type-aware , https://oxc.rs/blog/2026-11-17-faster-type-aware-linting-with-tsrs.
- pnpm 11: use the `allowBuilds` map (the older `onlyBuiltDependencies` setting was removed in 11.0); retain strict dependency-build policy; review `minimumReleaseAge` and its trusted-package exceptions deliberately. Use `pnpm install --frozen-lockfile` in CI and pin the exact pnpm release. Sources: https://pnpm.io/blog/releases/11.0 , https://pnpm.io/settings/build , https://pnpm.io/continuous-integration
- CI: one PR + main workflow using the exact Node version selected in Phase 0 (prefer Node 26; permit Node 24 only with a documented compatibility blocker) and pinned pnpm versions, frozen-lockfile install, and SHA-pinned actions. Run formatting, lint, typecheck, the Vitest projects, Playwright smoke tests, `check:no-source-comments`, migration consistency, and a fresh-database migrate/restore smoke test. Start with Chromium; retain traces on retry. Enable affected-only filters only after the full baseline is green and keep a scheduled full-suite run. Cache the pnpm store and supported TypeScript build metadata. Sources: https://pnpm.io/continuous-integration , https://playwright.dev/docs/ci , https://orm.drizzle.team/docs/drizzle-kit-check.
- Turborepo deferred until cacheable expensive tasks repeat across machines; use pnpm 11.25 workspace tasks (dependsOn) for build ordering first. Sources: https://turborepo.dev/docs/crafting-your-repository/caching , https://pnpm.io/workspace-task-orchestration
- Hooks: pre-commit runs only fast staged formatting + safe non-type-aware autofixes (oxfmt then oxlint --fix, sequentially); type-aware lint, tsc, tests live in CI/pre-push. Use Lefthook (single Go binary, globs, stage_fixed) or Husky+lint-staged; do not make vp staged the required hook owner while Vite+ remains optional. Sources: https://lefthook.dev/ , https://github.com/lint-staged/lint-staged/blob/main/README.md , https://viteplus.dev/guide/commit-hooks
- Env validation: @t3-oss/env-core split into env/server.ts (process.env, runtimeEnvStrict) and env/client.ts (VITE_ prefix, emptyStringAsUndefined); read env inside handlers, never at module scope on the client path. Sources: https://env.t3.gg/docs/core , https://tanstack.com/start/latest/docs/framework/react/guide/environment-variables

### 8.5 Local workflow

- db:push + deterministic db:seed + drizzle studio for local; committed migrations applied once in a deployment migration step, not independently by every app/worker at boot; never run db:migrate against push-managed local DBs (existing footgun documented in AGENTS.md). Sources: https://orm.drizzle.team/docs/faq , https://orm.drizzle.team/docs/drizzle-kit-studio
- Volta pins Node + package manager per project. Source: https://docs.volta.sh/guide/

---

## 9. AI feature quality (evals, guardrails, tools)

### 9.1 Generation architecture: workflow first

- Course generation is a workflow, not an unconstrained autonomous agent: brief → outline → validate objectives/coverage → grounded lesson drafts → validate each lesson → assessment generation → deterministic checks + calibrated judge checks → bounded repair loop → publish. Persist each stage and version the prompt, schema, model/provider, source set, and evaluation rubric used. Reserve open-ended tool loops for genuinely exploratory Director chat. Sources: https://www.anthropic.com/engineering/building-effective-agents , https://huyenchip.com/2025/01/07/agents.html
- Decouple planning from execution; validate the plan before spending tokens on execution; evaluate plan failures, tool failures, and efficiency. Source: https://huyenchip.com/2025/01/07/agents.html
- Schema-valid is not truth-valid: structured output guarantees shape only — validate business rules the schema cannot express (objective coverage, answer-key consistency, grounding, no placeholders). Source: https://developers.openai.com/api/docs/guides/structured-outputs.md
- Tool design: fewer, higher-impact, namespaced tools (course_outline, course_write_lesson, course_build_assessment, course_validate); return meaningful IDs, paginate/truncate, include examples; consolidate multi-step flows. Sources: https://www.anthropic.com/research/writing-tools-for-agents , https://vercel.com/blog/ai-sdk-6
- Unify the two lesson-generation paths (P8) into one service; the Director tool and background generation share validation and persistence.

### 9.2 Evals (start now, grow with production)

- Start before production traffic exists: create a small, expert-reviewed set of representative briefs, expected course structures, and known failure cases. Once traces are available, review a diverse sample (aim for ~100 when volume permits), build a compact failure taxonomy, then add evaluators for observed failures. Do not pretend synthetic traces are production evidence. Sources: https://hamel.dev/blog/posts/field-guide/ , https://www.lennysnewsletter.com/p/building-eval-systems-that-improve
- Start with a Curio-owned evaluator interface, a small versioned fixture set, and deterministic checks in Vitest. Add exactly one trace/evaluation backend only after privacy, retention, access-control, and hosting requirements are written down. Langfuse supports datasets, experiments, and online/offline evaluation; Promptfoo provides local evaluation and red-team workflows. They overlap; do not install both by default. Sources: https://langfuse.com/docs/evaluation/overview , https://www.promptfoo.dev/docs/intro/
- Method: use binary pass/fail labels for criteria with a clear definition; avoid false precision from 1-5 scores. Run deterministic code checks on every PR. Use one clearly scoped judge per subjective dimension, calibrate against human labels, inspect false-pass and false-fail rates, randomize comparison order, and keep a held-out set to detect overfitting. Grow the golden set from both curated examples and reviewed production failures; report sample size and confidence rather than treating a small set as statistically conclusive. Sources: https://eugeneyan.com/writing/product-evals , https://docs.braintrust.dev/evaluate/best-practices
- Rubric dimensions for course generation: structural contract (code), objective coverage (code+judge), factual grounding/citation integrity (code+judge), assessment quality (code+judge), pedagogy/level fit (judge), safety (fast guardrail first), originality (n-gram code check + judge), cost/latency (trace metrics).

### 9.3 Guardrails and web safety

- Layered guardrails: fast deterministic request-path checks, asynchronous calibrated judges, and explicit approval for consequential side effects. Bind every approval server-side to the user, run, tool-call ID, normalized argument hash, and expiry. Never trust a client boolean such as `approved: true`; verify approval at execution time. Use AI SDK's approval UI only after verifying the installed version's exact API. Sources: https://www.lennysnewsletter.com/p/building-eval-systems-that-improve , https://vercel.com/blog/ai-sdk-7
- SSRF: treat every Rabbit Hole, `web_read`, attachment, and provider URL as hostile. Prefer a pinned, maintained guarded-fetch transport (AI SDK documents `guarded-fetch` for Node) plus network-layer egress denial. The transport must connect to the validated IP, not perform a second unchecked DNS lookup. Validate every A/AAAA answer against loopback, private, link-local, multicast, metadata, and other special-use ranges; reject URL credentials; allow only HTTP/HTTPS; validate every redirect hop; cap time, bytes, decompression, and content types. Domain allowlists alone do not stop DNS rebinding. If the HTTP client cannot pin the validated destination, deny the request rather than implement a validate-then-default-fetch flow. Sources: https://ai-sdk.dev/docs/advanced/secure-url-fetching , https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
- 1.0 gap: the proxy can reach localhost/internal hosts. Block private and metadata egress in code and at the network layer before any non-local deployment. Serve proxied HTML and generated artifacts from a dedicated origin with no app cookies; treat returned page content as untrusted prompt-injection material and never let it override system/tool policy.
- BYO OpenAI-compatible provider URLs are a separate outbound-network trust boundary: normalize the configured origin, apply the same guarded transport, and deny loopback/private/link-local/metadata destinations by default. Support local models only through an explicit trusted self-hosted configuration, not a request parameter. Keep provider credentials server-side, encrypt them at rest, and redact them from logs, traces, and errors. Enterprise private endpoints require an administrator-managed allowlist and audit record.
- Model-generated interactive HTML is untrusted code. Render it only in the isolated artifact origin, apply a restrictive CSP, limit sandbox permissions, and expose parent capabilities through a narrow validated message bridge. Never pass auth cookies, local storage, privileged API clients, or arbitrary parent `window` objects into the iframe.

---

## 10. Build order (each phase ships independently verifiable)

Phase 0 — Baseline and foundations (week 1): record source commit and dependency inventory; add characterization tests for current run/stop/reload behavior; capture build, typecheck, route-load, transcript, and stream-latency baselines; install pyramid gates for formatting, lint, typecheck, runtime tests, and source-comment rejection; pilot Node 26 against the full toolchain, libSQL driver, CI, and deployment target; pin Node 26 if it passes, otherwise pin tested Node 24 with a documented blocker and migration trigger; pin a tested pnpm 11.25+ release; validate TypeScript 7.1 in a small package; validate PRAGMAs and backup/restore on the actual libSQL driver; split server/client env validation. Acceptance: clean-checkout CI passes; baseline numbers are stored; SQLite reports WAL and connection PRAGMAs; restore passes. Do not combine a TypeScript migration, Drizzle channel change, and database schema rewrite in one PR.

Phase 1 — Reliability core (weeks 2-4): extract `DirectorRun`; add app-owned run, step, lease, and event tables; make Start/Stop idempotent; persist output before publish; add fencing tokens and lease recovery; implement full replay for AI SDK chat and sequenced cursor replay for domain events; unify lesson generation; move deployed migrations into one migration step. Acceptance: kill the worker before provider call, after provider response, before checkpoint commit, after checkpoint commit, and before work acknowledgement. Recovery must not duplicate persisted lessons or domain events. A provider call may repeat if the process dies after provider response but before commit; do not claim exactly-once model execution. Reload and second-tab tests must confirm the documented full-replay behavior; Stop preserves partial output.

Phase 2 — Performance (weeks 4-6): tune `useChat` publication throttling; share Chat state narrowly; pilot React Compiler; split Streamdown streaming/static rendering; virtualize only when profiles justify it; load transcript history by cursor; use data-only SSR for chat; split production chunks; move Kokoro to an intent-triggered worker with on-demand synthesis and bounded caching. Acceptance: report TTFT p50/p95 by task/provider; target p50 under 2 s for the defined standard request class; report INP/LCP/CLS at p75 on named devices/routes (initial targets: INP ≤200 ms, LCP ≤2.5 s, CLS ≤0.1); confirm no regression in answer quality, memory, or accessibility. `optimizeDeps` is not counted as a production optimization. Source: https://web.dev/articles/vitals.

Phase 3 — UX/UI system (weeks 6-9): semantic tokens, Typeset presets, motion policy, reader-controlled chat scrolling, accessible citations and observable tool activity, course navigation, player controls, FSRS review, and empty/error/toast states; split the six reported monoliths. Acceptance: core screens have documented empty/loading/error/offline/dense states; keyboard navigation and shortcuts work; reduced motion, contrast, focus visibility, and iframe isolation pass review.

Phase 4 — AI quality (weeks 9-11): complete the unified lesson workflow; version prompts/schemas/model settings; add deterministic validators, calibrated judges, trace redaction, and bounded repair; consolidate tools. Acceptance: deterministic evals run on every PR; judge results are reviewed against human labels; the failure taxonomy and known limitations are documented; every run has an inspectable trace with sensitive content redacted by policy.

Phase 5 — Accessibility + security hardening (weeks 11-12): WCAG 2.2 AA review; screen-reader lifecycle announcements; keyboard and non-drag alternatives; iframe isolation/CSP; SSRF egress controls; CSRF/origin checks; database-backed rate limits; private no-store headers. Acceptance: automated accessibility checks plus manual keyboard/screen-reader review on core flows; adversarial SSRF/redirect/DNS-rebinding tests for Rabbit Hole, web reads, and configured provider endpoints; generated-artifact escape tests; auth and resource-ownership tests.

Phase 6 — Agent workflow (parallel, from week 1): AGENTS.md rewrite; skills library; @effect/vitest patterns; verify-learn-ui Playwright loop. Acceptance: an agent can run the full feedback loop unaided.

---

## 11. Agent-workflow contract (AGENTS.md + skills)

- `AGENTS.md` is the source of repository-wide standing rules: project map, commands, conventions, boundaries, do-not rules, and verification requirements. Codex composes global and directory-level instruction files and has a 32 KiB combined project-instruction budget by default; that limit is Codex-specific, not an AGENTS.md standard. Keep root guidance concise and use nested files only where rules differ. Link to this blueprint instead of copying its plan into `AGENTS.md`. Sources: https://agents.md/ , https://learn.chatgpt.com/docs/agent-configuration/agents-md.
- Living documentation: when the agent repeats a mistake, codify the fix in AGENTS.md. Source: https://learn.chatgpt.com/guides/best-practices
- If CLAUDE.md exists it must import AGENTS.md (@AGENTS.md) rather than duplicate it — duplicates drift. Source: https://code.claude.com/docs/en/memory
- Procedures that need invocation-specific detail live in Agent Skills, not root `AGENTS.md`. A Skill is a folder with `SKILL.md` frontmatter (name and a description that says what it does and when to use it), optional scripts/references/assets, and progressive disclosure. Keep each Skill narrowly scoped; use scripts for deterministic steps instead of asking the agent to reproduce them from prose. Sources: https://agentskills.io/specification , https://www.anthropic.com/research/equipping-agents-for-the-real-world-with-agent-skills.
- Authoring rules from Anthropic's team: build evals before prose (3+ scenarios); highest-signal section is Gotchas built from real failures; verification skills had the most measurable impact; match specificity to fragility (scripts for deterministic/fragile work); do not state the obvious. Sources: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices , https://claude.dev/blog/lessons-from-building-claude-code-how-we-use-skills/
- Curio's initial skill set: (1) verify-learn-ui — Playwright-driven UI verification loop; (2) qa-course-content — runs the eval rubric against generated courses; (3) curio-db-migration — schema change procedure (generate, review, push/migrate discipline); (4) generate-course — the workflow pipeline contract. Install shadcn's official skill for UI work; TanStack Intent can version package-bound skills later. Sources: https://ui.shadcn.com/docs/skills , https://tanstack.com/blog/from-docs-to-agents
- Treat the Effect-agent result as one practitioner's controlled benchmark, not a universal ranking of Effect versus plain TypeScript. The reported score difference is a reason to measure agent success in this repository, not to reject Effect categorically. Keep Effect where 1.0 already uses it well; document local patterns and test whether agents can follow them. Do not introduce Effect into UI/content code or new agent-authored areas without a repo-specific trial. Sources: https://kody.codes/blog/i-gave-effect-a-real-trial , https://effect.website/blog/releases/effect/40
- Feedback loops for agents (non-negotiable): `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm check:no-source-comments`, and `pnpm verify-learn-ui` each run one deterministic gate. A repeated human review comment becomes a failing check or regression test at the highest practical pyramid stage. Sources: https://www.aihero.dev/essential-ai-coding-feedback-loops-for-type-script-projects , https://simonwillison.net/2025/Oct/7/vibe-engineering/.

---

## 12. Source index (grouped)

The implementation bullets above link to the relevant page at the point of use. This index keeps the main source hubs easy to revisit; it is not a claim that every recommendation is mandated by a vendor.

- **AI SDK:** [AI SDK 7.1 release](https://vercel.com/blog/ai-sdk-7-1), [UI Message Stream Protocol](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol), [chatbot and resumable streams](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams), [message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence), [useChat reference](https://ai-sdk.dev/docs/reference/ai-sdk-ui/use-chat), [testing](https://ai-sdk.dev/docs/ai-sdk-core/testing), [secure URL fetching](https://ai-sdk.dev/docs/advanced/secure-url-fetching).
- **TanStack / tRPC:** [TanStack Start selective SSR](https://tanstack.com/start/latest/docs/framework/react/guide/selective-ssr), [deferred hydration](https://tanstack.com/start/latest/docs/framework/react/guide/deferred-hydration), [testing](https://tanstack.com/start/latest/docs/framework/react/guide/testing), [Router code splitting](https://tanstack.com/router/latest/docs/guide/code-splitting), [Virtual chat](https://tanstack.com/virtual/latest/docs/chat), [tRPC TanStack Query integration](https://trpc.io/docs/client/tanstack-react-query/setup), [tRPC error handling](https://trpc.io/docs/server/error-handling).
- **TypeScript / build tooling:** [TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), [TypeScript 7.1](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/), [Node.js release schedule](https://github.com/nodejs/Release/blob/main/schedule.json), [Vite 8.1](https://vite.dev/blog/announcing-vite8-1), [pnpm 11.25](https://pnpm.io/blog/releases/11.25), [Vitest projects](https://vitest.dev/guide/projects), [Oxlint type-aware linting](https://oxc.rs/docs/guide/usage/linter/type-aware).
- **Effect / persistence:** [Effect 4.0 release](https://effect.website/blog/releases/effect/40), [PersistedQueue API and stability status](https://effect.website/docs/v4/api/effect/persistence/PersistedQueue), [fibers](https://effect.website/docs/v4/concurrency/fibers), [retrying](https://effect.website/docs/v4/error-management/retrying), [NodeRuntime](https://effect.website/docs/v4/api/platform-node/NodeRuntime).
- **SQLite / Drizzle:** [SQLite WAL](https://www.sqlite.org/wal.html), [SQLite PRAGMAs](https://sqlite.org/pragma.html), [SQLite transactions](https://www.sqlite.org/lang_transaction.html), [Drizzle SQLite transactions](https://orm.drizzle.team/docs/sqlite/transactions), [Drizzle latest releases](https://orm.drizzle.team/docs/latest-releases), [Drizzle migrations](https://orm.drizzle.team/docs/migrations).
- **Auth / security:** [Better Auth TanStack integration](https://better-auth.com/docs/integrations/tanstack), [Better Auth security](https://better-auth.com/docs/reference/security), [Better Auth rate limits](https://better-auth.com/docs/concepts/rate-limit), [OWASP SSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html), [sandboxed iframes](https://web.dev/articles/sandboxed-iframes).
- **UX / learning:** [NN/g response-time limits](https://www.nngroup.com/articles/response-times-3-important-limits/), [AI chatbot guidelines](https://www.nngroup.com/articles/ai-chatbots-design-guidelines/), [progress indicators](https://www.nngroup.com/articles/progress-indicators/), [retrieval practice overview](https://www.nngroup.com/articles/test-taking-enhances-learning/), [Anki studying](https://docs.ankiweb.net/manual/studying), [FSRS algorithm](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm), [Scrimba player controls](https://docs.scrimba.com/explain/player-controls).
- **Design system / accessibility:** [shadcn AI Elements](https://ui.shadcn.com/docs/ai-elements), [shadcn theming](https://ui.shadcn.com/docs/theming), [Base UI styling](https://base-ui.com/react/handbook/styling), [Streamdown](https://streamdown.ai/docs), [Motion reduced-motion guidance](https://motion.dev/docs/react-accessibility), [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/).
- **Agent workflow:** [Agent Skills specification](https://agentskills.io/specification), [Anthropic skill best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices), [Codex AGENTS.md instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [OpenAI guidance on skills and prompts](https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra).

---

## 13. Version and evidence register (2026-12-31)

These checks correct or qualify version-sensitive statements in the original draft. They are a snapshot, not a promise that these versions remain latest when implementation begins.

| Area | Verified at review | Implementation implication |
|---|---|---|
| AI SDK / Node.js | AI SDK 7.1 was announced 2026-12-03 and requires Node 22 or later. Node 26 is current LTS; Node 24 entered Maintenance LTS in 2026-10 and is scheduled for EOL 2028-04-30; Node 22 is scheduled for EOL 2027-04-30. | Pilot Node 26 across the actual provider, driver, CI, and deployment matrix. Retain Node 24 only for a documented compatibility blocker. Verify all provider adapters and `@ai-sdk/react` versions together. [AI SDK release](https://vercel.com/blog/ai-sdk-7-1) · [7.0 migration guide](https://github.com/vercel/ai/blob/main/content/docs/08-migration-guides/23-migration-guide-7-0.mdx) · [Node.js schedule](https://github.com/nodejs/Release/blob/main/schedule.json) |
| TypeScript | 7.1 stable announced 2026-12-17. TS 6.0 introduced defaults including `strict: true` and `types: []`; TS 7.0 removed deprecated options such as `baseUrl` and `moduleResolution: "node10"`. The 8–12× full-build claim is Microsoft's selected-repository benchmark. | Pilot 7.1 and migrate config in separate changes. Do not attribute all config changes to TS 7. [TS 6.0](https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/) · [TS 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) · [TS 7.1](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/) |
| Vite | Vite 8.1 released 2026-06-23. | The release reference is valid; test Rolldown plugins and chunk behavior in Curio's build. [Release](https://vite.dev/blog/announcing-vite8-1) |
| pnpm | pnpm 11.25 introduced task-level workspace orchestration on 2026-08-29; later 11.x releases exist. | `11.25+` is a feature floor, not necessarily the version to pin. Choose and pin a tested current release. [11.25 release](https://pnpm.io/blog/releases/11.25) |
| Vitest / TanStack Start | Vitest 5.1 released 2026-11-02. TanStack Start's testing integration currently documents Vitest 5.1.1+ and labels its support experimental. | Keep the Start plugin integration isolated and test it on the chosen patch. [Vitest 5.1](https://vitest.dev/blog/vitest-5-1) · [TanStack testing](https://tanstack.com/start/latest/docs/framework/react/guide/testing) |
| Drizzle | The official release index lists v1.0.0-rc.6 (2026-11-20); it does not show a stable v1.0 release at this snapshot. | Remove the instruction to “upgrade to stable Drizzle 1.0.” Decide deliberately between the 0.45 stable channel and a pinned v1 RC; do not switch channels as incidental cleanup. [Release index](https://orm.drizzle.team/docs/latest-releases) |
| Effect | Effect 4.0 released 2026-09-30. `PersistedQueue` and its SQL layers are marked unstable in the current API reference. | Effect 4 itself is released; the specific queue module remains experimental. Keep it behind an adapter or use Curio-owned run tables. [Effect 4.0](https://effect.website/blog/releases/effect/40) · [PersistedQueue](https://effect.website/docs/v4/api/effect/persistence/PersistedQueue) |
| AI Elements | The original Vercel project says it is moving to shadcn/ui and deprecated at the end of November 2026. | Start from shadcn/ui's AI Elements; do not introduce new reliance on the old CLI. [Original project notice](https://github.com/vercel/ai-elements) · [shadcn AI Elements](https://ui.shadcn.com/docs/ai-elements) |
| AI SDK resume | `DefaultChatTransport` treats `useChat({ resume: true })` as a full replay by default, beginning with the original `start` chunk; `resumeStreamIsReplay: false` is for suffix-only endpoints. The SDK's documented `resumable-stream` setup uses Redis. | Use full replay for reload. A SQLite stream store and arbitrary cursor are Curio adapters/custom transport, not built-in SDK features. [Resume docs](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams) · [useChat](https://ai-sdk.dev/docs/reference/ai-sdk-ui/use-chat) |
| SQLite | WAL supports concurrent readers with a single writer, requires same-host processes, and `synchronous=NORMAL` may lose recent commits on OS/power failure. | SQLite is valid only for the single-host target. Verify actual libSQL PRAGMA/backup behavior; choose PostgreSQL for multi-host workers. [WAL](https://www.sqlite.org/wal.html) · [PRAGMAs](https://sqlite.org/pragma.html) · [Backup API](https://www.sqlite.org/backup.html) |
| Better Auth | Direct `auth.api` calls skip request-handler origin/CSRF checks and are outside the client-request rate limiter. | Add Curio origin and rate-limit checks to custom cookie-authenticated routes. [Security](https://better-auth.com/docs/reference/security) · [Rate limit](https://better-auth.com/docs/concepts/rate-limit) |
| Oxlint type-aware | Current docs label type-aware linting preview/alpha; `tsrs` and `tsgolint` are backends and the feature is not a replacement for `tsc`. | Keep normal lint/typecheck gates mandatory; pilot type-aware lint in one package and remove it if diagnostics or compatibility are unstable. [Type-aware docs](https://oxc.rs/docs/guide/usage/linter/type-aware) |
| Learning studies | CHI 2026's latency result is limited to its Creation/Advice tasks. The cited co-browsing paper has 29 online-banking participants and does not report the draft's 12.6-to-8.4-minute figures or frame ratings. | Treat latency, navigation, and frame decisions as Curio hypotheses. Remove the unsupported co-browsing numbers and validate locally. [CHI 2026](https://hcirxiv.org/2026.chi.440/) · [Co-browsing study](https://doi.org/10.1007/978-3-030-19135-1_1) |

### Review limitations

- Repository line counts, installed versions, SQLite behavior, and current run/stop behavior remain author-reported baseline facts; they were not independently inspected in this document-only review.
- Primary sources were checked for the version, streaming, persistence, auth, SSRF, accessibility, and cited-study claims recorded above. The code examples are design examples, not compiled application code. Verify each API against the exact pinned package and actual libSQL driver before implementation.
- Performance thresholds are Curio targets, not measured outcomes. Promote them to release gates only after sampling named routes, devices, request classes, and production telemetry.
- No application lint, typecheck, tests, build, or database operation was run; scope was limited to web research and this document.
