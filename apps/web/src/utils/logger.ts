const isProduction =
  typeof process !== "undefined" && process.env?.NODE_ENV === "production";

type LogLevel = "debug" | "error" | "info" | "warn";

// oxlint-disable-next-line anti-slop/no-unknown-type-aliases -- the logger accepts arbitrary runtime values and serializes them
type LogValue = unknown;

function serializeArgument(argument: LogValue) {
  if (argument instanceof Error) {
    const serializedError = {
      message: argument.message,
      name: argument.name,
      stack: argument.stack,
    };

    return serializedError;
  }

  return argument;
}

function emit(level: LogLevel, message: string, args: readonly LogValue[]) {
  if (level === "debug" && isProduction) {
    return;
  }

  if (isProduction) {
    console[level](
      JSON.stringify({
        args: args.map(serializeArgument),
        level,
        message,
        time: new Date().toISOString(),
      })
    );

    return;
  }

  console[level](message, ...args);
}

/**
 * Isomorphic logger used by server routes and client error paths. In
 * production it emits one structured JSON line per event; in development it
 * stays readable in the terminal.
 */
export const logger = {
  debug: (message: string, ...args: LogValue[]) => {
    emit("debug", message, args);
  },
  error: (message: string, error: LogValue, ...args: LogValue[]) => {
    emit("error", message, [error, ...args]);
  },
  info: (message: string, ...args: LogValue[]) => {
    emit("info", message, args);
  },
  warn: (message: string, ...args: LogValue[]) => {
    emit("warn", message, args);
  },
};
