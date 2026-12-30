import type {
  RabbitHoleHighlight,
  RabbitHoleMedia,
} from "@curio/api/infrastructure/rabbit-hole/types";

import {
  activeRabbitHoleSchema,
  rabbitHoleEndPayloadSchema,
  rabbitHoleHighlightResponseSchema,
  rabbitHoleNoteResponseSchema,
  rabbitHoleSnapshotSchema,
} from "./rabbit-hole-schemas";
import type {
  RabbitHoleEndPayload,
  RabbitHoleSnapshot,
} from "./rabbit-hole-schemas";

interface RabbitHoleFailure {
  readonly ok: false;
  readonly status: number;
}

interface RabbitHoleSnapshotSuccess {
  readonly ok: true;
  readonly snapshot: RabbitHoleSnapshot;
}

interface RabbitHoleEndSuccess {
  readonly ok: true;
  readonly payload: RabbitHoleEndPayload;
}

interface RabbitHoleHighlightSuccess {
  readonly ok: true;
  readonly highlight: RabbitHoleHighlight;
}

type RabbitHoleTrackBody =
  | {
      readonly kind: "activity";
      readonly scroll?: number | undefined;
      readonly title?: string | undefined;
      readonly url: string;
    }
  | {
      readonly kind: "page";
      readonly media?: readonly RabbitHoleMedia[] | undefined;
      readonly scroll?: number | undefined;
      readonly text?: string | undefined;
      readonly title?: string | undefined;
      readonly url: string;
    };

type RabbitHoleRequestBody =
  | RabbitHoleTrackBody
  | { readonly quote: string }
  | { readonly text: string };

async function postJson(url: string, body?: RabbitHoleRequestBody) {
  const init: RequestInit = {
    credentials: "include",
    method: "POST",
  };

  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }

  return await fetch(url, init);
}

export async function fetchActiveRabbitHoleSessionId(chatId: string) {
  const response = await fetch(
    `/api/rabbit-hole/active?chatId=${encodeURIComponent(chatId)}`,
    { credentials: "include" }
  );

  if (!response.ok) {
    return null;
  }

  const body: unknown = await response.json();
  const parsed = activeRabbitHoleSchema.safeParse(body);

  return parsed.success ? parsed.data.sessionId : null;
}

export async function isRabbitHoleSessionAlive(sessionId: string) {
  const response = await fetch(
    `/api/rabbit-hole/${encodeURIComponent(sessionId)}`,
    { credentials: "include" }
  );

  return response.ok;
}

export async function loadRabbitHoleSnapshot(sessionId: string) {
  const response = await fetch(
    `/api/rabbit-hole/${encodeURIComponent(sessionId)}`,
    { credentials: "include" }
  );

  if (!response.ok) {
    const failure: RabbitHoleFailure = {
      ok: false,
      status: response.status,
    };

    return failure;
  }

  const body: unknown = await response.json();
  const parsed = rabbitHoleSnapshotSchema.safeParse(body);

  if (!parsed.success) {
    const failure: RabbitHoleFailure = { ok: false, status: 0 };

    return failure;
  }

  const success: RabbitHoleSnapshotSuccess = {
    ok: true,
    snapshot: parsed.data,
  };

  return success;
}

export async function endRabbitHoleSession(sessionId: string) {
  const response = await postJson(
    `/api/rabbit-hole/${encodeURIComponent(sessionId)}/end`
  );

  if (!response.ok) {
    const failure: RabbitHoleFailure = {
      ok: false,
      status: response.status,
    };

    return failure;
  }

  const body: unknown = await response.json();
  const parsed = rabbitHoleEndPayloadSchema.safeParse(body);

  if (!parsed.success) {
    const failure: RabbitHoleFailure = { ok: false, status: 0 };

    return failure;
  }

  const success: RabbitHoleEndSuccess = {
    ok: true,
    payload: parsed.data,
  };

  return success;
}

export async function saveRabbitHoleNote(sessionId: string, text: string) {
  const response = await postJson(
    `/api/rabbit-hole/${encodeURIComponent(sessionId)}/note`,
    { text }
  );

  if (!response.ok) {
    return null;
  }

  const body: unknown = await response.json();
  const parsed = rabbitHoleNoteResponseSchema.safeParse(body);

  return parsed.success ? parsed.data.note : null;
}

export async function addRabbitHoleHighlight(
  sessionId: string,
  quote: string
) {
  const response = await postJson(
    `/api/rabbit-hole/${encodeURIComponent(sessionId)}/highlight`,
    { quote }
  );

  if (!response.ok) {
    const failure: RabbitHoleFailure = {
      ok: false,
      status: response.status,
    };

    return failure;
  }

  const body: unknown = await response.json();
  const parsed = rabbitHoleHighlightResponseSchema.safeParse(body);

  if (!parsed.success) {
    const failure: RabbitHoleFailure = { ok: false, status: 0 };

    return failure;
  }

  const success: RabbitHoleHighlightSuccess = {
    ok: true,
    highlight: parsed.data.highlight,
  };

  return success;
}

export async function discardRabbitHoleSession(sessionId: string) {
  const response = await postJson(
    `/api/rabbit-hole/${encodeURIComponent(sessionId)}/discard`
  );

  return response.ok;
}

export async function forgetRabbitHoleSession(sessionId: string) {
  try {
    await discardRabbitHoleSession(sessionId);
  } catch (error: unknown) {
    console.warn("Rabbit Hole discard after wrap-up failed", error);
  }
}

export async function trackRabbitHole(
  sessionId: string,
  body: RabbitHoleTrackBody
) {
  try {
    await postJson(
      `/api/rabbit-hole/${encodeURIComponent(sessionId)}/track`,
      body
    );
  } catch (error: unknown) {
    console.warn("Rabbit Hole track request failed", error);
  }
}
