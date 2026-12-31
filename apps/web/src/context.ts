import type { Context as ApiContext } from "@curio/api/context";

import { db } from "./services";

export function createContext() {
  const context: ApiContext = {
    db,
  };

  return context;
}

export type Context = Awaited<ReturnType<typeof createContext>>;
