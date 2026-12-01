import { randomBytes, randomUUID } from "node:crypto";
import { session, user, type Role } from "@/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { testDb } from "./db";

type SeedUserOptions = Partial<{ email: string; name: string; active: boolean; mfaVerified: boolean }>;

/** Insert a user plus a live session row (MFA verified unless told otherwise). */
export async function seedUser(role: Role, over: SeedUserOptions = {}): Promise<Actor & { sessionToken: string }> {
  const id = randomUUID();
  const email = (over.email ?? `${role}-${id.slice(0, 8)}@example.test`).toLowerCase();
  const name = over.name ?? `User ${role}`;
  await testDb.insert(user).values({ id, email, name, role, active: over.active ?? true, emailVerified: true });

  const sessionId = randomUUID();
  const sessionToken = randomBytes(24).toString("base64url");
  const mfaVerified = over.mfaVerified ?? true;
  await testDb.insert(session).values({
    id: sessionId,
    token: sessionToken,
    userId: id,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    mfaVerified,
  });

  return { id, name, email, role, sessionId, mfaVerified, totpEnrolled: false, sessionToken };
}
