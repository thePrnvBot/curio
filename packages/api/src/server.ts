/**
 * Public server-surface barrel for the web app's TanStack Start routes.
 * Server routes import from here instead of reaching into infrastructure
 * modules directly, keeping the package dependency direction explicit.
 */
export { GUIDED_FIGURE_GUIDE } from "./infrastructure/anatomy-figure-guide";

export {
  createArtifactTool,
  CREATE_ARTIFACT_TOOL_NAME,
} from "./infrastructure/artifact-create-tool";

export {
  ASK_USER_TOOL_NAME,
  createAskUserTool,
} from "./infrastructure/ask-user-tool";

export {
  createCourseTool,
  CREATE_COURSE_TOOL_NAME,
  CREATE_LESSON_TOOL_NAME,
} from "./infrastructure/course-create-tool";

export { CURIO_ARTIFACT_DESIGN_RULES } from "./domain/curio-baseline-style";

export { proxyRabbitHoleRequest } from "./infrastructure/rabbit-hole/proxy";

export { proxyBasePath } from "./domain/rabbit-hole-proxy-url";

export {
  endRabbitHoleSession,
  findActiveRabbitHoleForChat,
  getRabbitHoleSession,
  purgeRabbitHoleSession,
} from "./infrastructure/rabbit-hole/sessions";

export type { StoredRabbitHoleSession } from "./infrastructure/rabbit-hole/sessions";

export {
  createRabbitHoleTool,
  START_RABBIT_HOLE_TOOL_NAME,
} from "./infrastructure/rabbit-hole/start-tool";

export { createSlidingWindowLimiter } from "./infrastructure/rate-limiter";

export type {
  SlidingWindowRateLimitDecision,
  SlidingWindowRateLimitOptions,
  SlidingWindowRateLimiter,
} from "./infrastructure/rate-limiter";

export {
  createVideoTools,
  FIND_VIDEO_TOOL_NAME,
  VERIFY_VIDEO_TOOL_NAME,
} from "./infrastructure/video-tools";

export {
  createWebTools,
  WEB_READ_TOOL_NAME,
  WEB_SEARCH_TOOL_NAME,
} from "./infrastructure/web-tools";
