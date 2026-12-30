export interface PublicSessionUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly image?: string | null | undefined;
}

export interface PublicSession {
  readonly user: PublicSessionUser;
}

export function toPublicSession(session: { readonly user: PublicSessionUser } | null) {
  if (session === null) {
    return null;
  }

  const { id, name, email, image } = session.user;

  const publicSession: PublicSession = {
    user: { email, id, image, name },
  };

  return publicSession;
}
