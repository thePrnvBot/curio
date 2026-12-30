
import { z } from "zod";

const MAX_CAUSE_NESTING_DEPTH = 4;

const stringCauseSchema = z.string();
const objectCauseSchema = z.instanceof(Object);
const errorTextSchema = z.object({ errorText: z.string() });

export function describeCause(cause: unknown, nestingDepth = 0): string {
  const stringCause = stringCauseSchema.safeParse(cause);

  if (stringCause.success) {
    return stringCause.data;
  }

  if (cause instanceof Error) {
    const errorDescription = `${cause.name}: ${cause.message}`;

    if (nestingDepth >= MAX_CAUSE_NESTING_DEPTH) {
      return errorDescription;
    }

    if ("cause" in cause && cause.cause !== undefined && cause.cause !== null) {
      return `${errorDescription} (${describeCause(cause.cause, nestingDepth + 1)})`;
    }

    return errorDescription;
  }

  if (objectCauseSchema.safeParse(cause).success) {
    const errorText = errorTextSchema.safeParse(cause);

    return errorText.success ? errorText.data.errorText : JSON.stringify(cause);
  }

  return "unknown cause";
}
