import { createCurioServer } from "@curio/api/composition/server";

import { ENV } from "./env.server";

/** Thin web-side adapter over the API composition root. */
export const curioServer = createCurioServer(ENV);

export const {
  createChatModel,
  createCourseLesson,
  createCourseScaffold,
  curioRuntime,
  getLearningPreferences,
  recoverStaleRunsOnBoot,
  resolveChatModel,
} = curioServer;
