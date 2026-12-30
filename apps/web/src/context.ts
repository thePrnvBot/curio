import type { Context as ApiContext } from "@curio/api/context";

import { db, auth } from "./services";

export async function createContext({ req }: { req: Request }) {
  const session = await auth.api.getSession({
    headers: req.headers,
  });

  const context: ApiContext = {
    db,
    session,
  };

  return context;
}

export type Context = Awaited<ReturnType<typeof createContext>>;
