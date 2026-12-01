import { and, eq, gt } from "drizzle-orm";
import { headers as requestHeaders } from "next/headers";
import { db } from "@/db/client";
import { session, user, type Role } from "@/db/schema";

export type Actor = {
  id: string;
  name: string;
  email: string;
  role: Role;
  sessionId: string;
  mfaVerified: boolean;
  totpEnrolled: boolean;
};

export type AuthErrorCode = "unauthenticated" | "mfa_required" | "forbidden";

export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode) {
    super(code);
    this.name = "AuthError";
  }
}

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 };

/**
 * Resolve a session token to the current actor. Reads the session and the user row on every call
 * (no caching), so deactivation, role changes and MFA state take effect on the next request.
 * Null when the session is unknown or expired, or the user is inactive.
 */
export async function getActorBySessionToken(token: string): Promise<Actor | null> {
  if (!token) return null;
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      totpEnabledAt: user.totpEnabledAt,
      sessionId: session.id,
      mfaVerified: session.mfaVerified,
    })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(and(eq(session.token, token), gt(session.expiresAt, new Date())));
  if (!row || !row.active) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    sessionId: row.sessionId,
    mfaVerified: row.mfaVerified,
    totpEnrolled: row.totpEnabledAt !== null,
  };
}

/** The actor behind a request's session cookie, or null. */
export async function getActor(headers: Headers): Promise<Actor | null> {
  // Imported lazily: auth.ts imports this module, and pure callers of this module need no Better Auth instance.
  const { auth } = await import("./auth");
  const found = await auth.api.getSession({ headers });
  if (!found) return null;
  return getActorBySessionToken(found.session.token);
}

/** The current request's actor, or throw: unauthenticated → mfa_required → forbidden (below `min`, default viewer). */
export async function requireActor(opts: { min?: Role; allowPendingMfa?: boolean } = {}): Promise<Actor> {
  const actor = await getActor(await requestHeaders());
  if (!actor) throw new AuthError("unauthenticated");
  if (!actor.mfaVerified && !opts.allowPendingMfa) throw new AuthError("mfa_required");
  if (RANK[actor.role] < RANK[opts.min ?? "viewer"]) throw new AuthError("forbidden");
  return actor;
}

/** Guard for every service function: the session must have passed TOTP and the role must reach `min`. */
export function assertRole(actor: Actor, min: Role): void {
  if (!actor.mfaVerified) throw new AuthError("mfa_required");
  if (RANK[actor.role] < RANK[min]) throw new AuthError("forbidden");
}
