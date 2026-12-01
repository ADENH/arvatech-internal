import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { session, user } from "@/db/schema";
import { assertRole, AuthError, getActorBySessionToken, type Actor } from "@/lib/auth/actor";
import { seedUser } from "../helpers/actors";
import { resetDb, testDb } from "../helpers/db";

function actor(role: Actor["role"], over: Partial<Actor> = {}): Actor {
  return { id: "u1", name: "U", email: "u@x.test", role, sessionId: "s1", mfaVerified: true, totpEnrolled: true, ...over };
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof AuthError ? e.code : `not-AuthError: ${String(e)}`;
  }
  return undefined;
}

describe("assertRole", () => {
  test("viewer cannot pass editor; editor passes viewer; admin passes all", () => {
    expect(codeOf(() => assertRole(actor("viewer"), "editor"))).toBe("forbidden");
    expect(codeOf(() => assertRole(actor("viewer"), "admin"))).toBe("forbidden");
    expect(codeOf(() => assertRole(actor("viewer"), "viewer"))).toBeUndefined();
    expect(codeOf(() => assertRole(actor("editor"), "viewer"))).toBeUndefined();
    expect(codeOf(() => assertRole(actor("editor"), "editor"))).toBeUndefined();
    expect(codeOf(() => assertRole(actor("editor"), "admin"))).toBe("forbidden");
    for (const min of ["viewer", "editor", "admin"] as const) {
      expect(codeOf(() => assertRole(actor("admin"), min))).toBeUndefined();
    }
  });

  test("assertRole throws mfa_required when session not MFA-verified", () => {
    expect(codeOf(() => assertRole(actor("admin", { mfaVerified: false }), "viewer"))).toBe("mfa_required");
  });
});

describe("getActorBySessionToken", () => {
  beforeEach(resetDb);

  test("returns the actor with role, MFA and TOTP state read from the database", async () => {
    const a = await seedUser("editor", { email: "budi@arvatech.test", name: "Budi", mfaVerified: false });
    expect(await getActorBySessionToken(a.sessionToken)).toEqual({
      id: a.id,
      name: "Budi",
      email: "budi@arvatech.test",
      role: "editor",
      sessionId: a.sessionId,
      mfaVerified: false,
      totpEnrolled: false,
    });

    await testDb.update(user).set({ totpEnabledAt: new Date() }).where(eq(user.id, a.id));
    await testDb.update(session).set({ mfaVerified: true }).where(eq(session.id, a.sessionId));
    expect(await getActorBySessionToken(a.sessionToken)).toMatchObject({ mfaVerified: true, totpEnrolled: true });
  });

  test("unknown or expired session → null", async () => {
    const a = await seedUser("admin");
    expect(await getActorBySessionToken("no-such-token")).toBeNull();
    expect(await getActorBySessionToken("")).toBeNull();
    await testDb.update(session).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(session.id, a.sessionId));
    expect(await getActorBySessionToken(a.sessionToken)).toBeNull();
  });

  // Review Focus 3
  test("deactivated user's existing session is rejected", async () => {
    const a = await seedUser("editor"); // creates user + session with mfaVerified=true
    await testDb.update(user).set({ active: false }).where(eq(user.id, a.id));
    expect(await getActorBySessionToken(a.sessionToken)).toBeNull();
  });

  test("demoted editor cannot write on next request", async () => {
    const a = await seedUser("editor");
    await testDb.update(user).set({ role: "viewer" }).where(eq(user.id, a.id));
    const fresh = await getActorBySessionToken(a.sessionToken);
    expect(() => assertRole(fresh!, "editor")).toThrow(AuthError);
  });
});
