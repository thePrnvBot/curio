import { z } from "zod";

export const rabbitHoleMediaSchema = z.object({
  kind: z.enum(["video", "audio", "embed"]),
  title: z.string().optional(),
  url: z.string(),
});

export const rabbitHoleVisitSchema = z.object({
  dwellMs: z.number(),
  enteredAt: z.number(),
  excerpt: z.string(),
  id: z.string(),
  leftAt: z.number().nullable(),
  media: z.array(rabbitHoleMediaSchema),
  scrollDepth: z.number(),
  title: z.string(),
  url: z.string(),
});

export const rabbitHoleNoteSchema = z.object({
  at: z.number(),
  id: z.string(),
  reply: z.string().optional(),
  text: z.string(),
  title: z.string(),
  url: z.string(),
});

export const rabbitHoleHighlightSchema = z.object({
  at: z.number(),
  id: z.string(),
  quote: z.string(),
  title: z.string(),
  url: z.string(),
});

export const rabbitHoleStateSchema = z.object({
  canGoBack: z.boolean(),
  canGoForward: z.boolean(),
  chatId: z.string(),
  endedAt: z.number().nullable(),
  id: z.string(),
  loading: z.boolean(),
  proxyToken: z.string(),
  startedAt: z.number(),
  status: z.enum(["starting", "ready", "ended", "error"]),
  title: z.string(),
  topic: z.string().nullable(),
  url: z.string(),
  viewport: z.object({
    height: z.number(),
    width: z.number(),
  }),
});

export const rabbitHoleStatsSchema = z.object({
  durationMs: z.number(),
  highlights: z.number(),
  media: z.number(),
  notes: z.number(),
  pages: z.number(),
});

export const rabbitHolePageSummarySchema = z.object({
  dwellMs: z.number(),
  highlightCount: z.number(),
  id: z.string(),
  mediaCount: z.number(),
  noteCount: z.number(),
  scrollDepth: z.number(),
  title: z.string(),
  url: z.string(),
});

export const rabbitHoleEndPayloadSchema = z.object({
  digest: z.string(),
  pages: z.array(rabbitHolePageSummarySchema),
  sourceDigest: z.string(),
  stats: rabbitHoleStatsSchema,
  topic: z.string().nullable(),
});

export const rabbitHoleSnapshotSchema = z.object({
  highlights: z.array(rabbitHoleHighlightSchema).optional(),
  notes: z.array(rabbitHoleNoteSchema),
  state: rabbitHoleStateSchema,
  visits: z.array(rabbitHoleVisitSchema),
});

export const activeRabbitHoleSchema = z.object({
  sessionId: z.string().nullable(),
});

export const rabbitHoleNoteResponseSchema = z.object({
  note: rabbitHoleNoteSchema,
});

export const rabbitHoleHighlightResponseSchema = z.object({
  highlight: rabbitHoleHighlightSchema,
});

export const rabbitHoleVisitsEventSchema = z.object({
  visits: z.array(rabbitHoleVisitSchema),
});

export const rabbitHoleNotesEventSchema = z.object({
  notes: z.array(rabbitHoleNoteSchema),
});

export const rabbitHoleTrackerMessageSchema = z.object({
  __curio: z.literal(true),
  event: z
    .enum(["activity", "error", "page", "ready", "selection"])
    .optional(),
  media: z.array(rabbitHoleMediaSchema).optional(),
  quote: z.string().optional(),
  requestId: z.string().optional(),
  scroll: z.number().optional(),
  sessionId: z.string().optional(),
  text: z.string().optional(),
  title: z.string().optional(),
  token: z.string().optional(),
  url: z.string().optional(),
});

export type RabbitHoleEndPayload = z.infer<
  typeof rabbitHoleEndPayloadSchema
>;

export type RabbitHoleSnapshot = z.infer<typeof rabbitHoleSnapshotSchema>;

export type RabbitHoleTrackerMessage = z.infer<
  typeof rabbitHoleTrackerMessageSchema
>;
