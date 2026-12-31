import { randomUUID } from "node:crypto";

import type {
  RabbitHoleNote,
  RabbitHoleState,
  RabbitHoleVisit,
} from "../../domain/rabbit-hole";

export type {
  RabbitHoleDigestResult,
  RabbitHoleEndPayload,
  RabbitHoleHighlight,
  RabbitHoleMedia,
  RabbitHoleNote,
  RabbitHolePageSummary,
  RabbitHoleSnapshot,
  RabbitHoleState,
  RabbitHoleStats,
  RabbitHoleStatus,
  RabbitHoleTrackerMessage,
  RabbitHoleVisit,
  RabbitHoleViewport,
} from "../../domain/rabbit-hole";

export type RabbitHoleEvent =
  | { readonly type: "state"; readonly state: RabbitHoleState }
  | {
      readonly type: "visits";
      readonly visits: readonly RabbitHoleVisit[];
    }
  | { readonly type: "notes"; readonly notes: readonly RabbitHoleNote[] }
  | { readonly type: "ended" };

export function createRabbitHoleId() {
  return `rh_${randomUUID().replaceAll("-", "")}`;
}

export function createVisitId() {
  return `visit_${randomUUID().replaceAll("-", "")}`;
}

export function createNoteId() {
  return `note_${randomUUID().replaceAll("-", "")}`;
}

export function createHighlightId() {
  return `highlight_${randomUUID().replaceAll("-", "")}`;
}
