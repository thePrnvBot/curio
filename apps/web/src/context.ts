import type { Context as ApiContext } from "@curio/api/context";

export function createContext() {
  const context: ApiContext = {};

  return context;
}

export type Context = ApiContext;
