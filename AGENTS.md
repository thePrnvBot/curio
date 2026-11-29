# Curio

AI chat learning app ("Director" / Courses) built as a pnpm monorepo with TanStack Start, Vercel AI SDK, tRPC, Drizzle (Postgres) and Effect TypeScript.

## Effect TypeScript

The project uses `effect` v4 (currently `effect@^4.1.4`), installed as a normal package dependency.

When writing Effect code, consult the installed package sources under `node_modules/effect` for the actual API surface, and the existing code under `packages/api` for this project's idioms. Treat those as the source of truth for `Schema`, `Effect`, `Layer`, `Option`, and the runtime/Layer composition used in `packages/api`.

- Do not assume a v3-era API: constructors such as `Schema.Struct`, `Schema.Array`, `Schema.Literal`, `Schema.decodeUnknownOption`, `Schema.isMinLength` should be confirmed against the installed package before use.
- Match the Effect patterns already used in `packages/api`:
  - Services are declared with `Context.Service<Self, Contract>()("curio/Name")` — `Context.Tag` no longer exists in v4; do not use it.
  - Domain failures are `Data.TaggedError` classes, one class per file.
  - Public contract methods return `Effect<Success, ErrorUnion>` with requirements `R = never`: dependencies belong at Layer construction (`composition/runtime.ts`), never in the service interface.
  - When several stores share an error-wrapping shape, use the shared parameterized helper in `infrastructure/store-errors.ts` instead of re-implementing it; it preserves lookup failures (`ChatNotFound`-style) so ownership conflicts map to 404, not 500.

## Testing

- Tests run with Vitest through a workspace config (`vitest.config.ts` at the root, project configs under `packages/db/vitest.config.ts`, `packages/api/vitest.config.ts` and `apps/web/vitest.config.ts`).
- Run the full suite with `pnpm test` and coverage with `pnpm test:coverage`.
- `apps/web` tests use `jsdom` and `@testing-library/jest-dom` (setup in `apps/web/src/test/setup.ts`).
- The three local gates are `pnpm lint`, `pnpm check-types`, and `pnpm test`; run all three before committing. CI (`.github/workflows/ci.yml`) runs the same trio server-side on push and pull request.
- Do not configure Vitest to pass when no tests are found: an empty suite must fail the gate instead of passing vacuously.
- When adding new pure helpers (e.g. parsers, validators, URL filters), export them and add unit tests in the same directory using the existing `.test.ts` convention.
- `packages/db` includes a drift test that compares the Drizzle schema against the newest migration snapshot; if it fails after a schema change, run `pnpm db:generate` and commit the migration.
- Local databases are **push-managed** (created with `drizzle-kit push`, no migration history), so `db:migrate` will fail on them with "already exists". After a schema change run `pnpm db:push` to apply it locally; the generated migration is for deployed databases.

## Dependencies

- Shared versions live in the `catalog` section of `pnpm-workspace.yaml` — reference new shared deps as `"package": "catalog:"` instead of pinning per manifest.
- The web app runs stock **Vite 8 (Rolldown)** through its own `vite` CLI: `pnpm dev`, `pnpm build` and `pnpm check-types` do not go through the Vite+ (`vp`) wrapper. Vite+ stays installed as an optional dev convenience (`pnpm staged`, `pnpm hooks:setup`); machines whose Windows Application Control policy blocks its unsigned native bindings can still run and build the app, because Rolldown's native binding is the only bundler requirement.
- The `overrides` section carries security floors (tinypool, sharp, undici, seroval, @vitest/mocker, minimatch). Read its comments before touching dependency versions.
- `kokoro-js` requires `@huggingface/transformers` v3 — do not bump transformers to 4.x until kokoro-js supports it.
