import { tool } from "ai";
import type { ToolSet } from "ai";

import {
  ASK_USER_TOOL_NAME,
  askUserInputSchema,
} from "../domain/tool-contracts";

export { ASK_USER_TOOL_NAME } from "../domain/tool-contracts";

export interface AskUserQuestionInput {
  readonly question: string;
  readonly options: readonly string[];
}

export function createAskUserTool() {
  return {
    [ASK_USER_TOOL_NAME]: tool({
      description:
        "Ask the user up to four multiple-choice questions to understand their " +
        "learning goals, level, and preferences. Use this before creating a " +
        "course, and whenever details are needed to proceed. Every question " +
        "MUST include 2 to 4 short answer options.",
      inputSchema: askUserInputSchema,
    }),
  } satisfies ToolSet;
}
