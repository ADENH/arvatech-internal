import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { session, user } from "@/db/schema";
import { seedUser } from "../helpers/actors";
import { resetDb, testDb } from "../helpers/db";

vi.mock("@/lib/mail", () => ({ sendMail: vi.fn(async () => {}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { auth } from "@/lib/auth/auth";

const FORBIDDEN_USER_KEYS = ["totpSecretEnc", "totpFailedCount", "totpLockedUntil", "totpLastStep", "totpEnabledAt", "role", "active"];
const FORBIDDEN_SESSION_KEYS = ["mfaVerified"];

describe("what the browser receives about a session", () => {
  beforeEach(resetDb);

  test("GET /api/auth/get-session exposes no TOTP, role or active internals", async () => {
    const a = await seedUser("admin", { email: "ade@arvatech.test" });
    await testDb
      .update(user)
      .set({ totpSecretEnc: "enc-secret", totpEnabledAt: new Date(), totpFailedCount: 2, totpLastStep: 123, totpLockedUntil: new Date() })
      .where(eq(user.id, a.id));
    await testDb.update(session).set({ mfaVerified: true }).where(eq(session.id, a.sessionId));

    const res = await auth.handler(
      new Request("http://localhost:3000/api/auth/get-session", { headers: { cookie: signedCookie(a.sessionToken) } }),
    );
    const raw = await res.text();
    expect(raw).toContain("ade@arvatech.test"); // a real session came back, so the absence checks mean something
    for (const key of [...FORBIDDEN_USER_KEYS, ...FORBIDDEN_SESSION_KEYS]) expect(raw, key).not.toContain(key);
    expect(raw).not.toContain("enc-secret");

    // Same through the server API, which is what the React client's getSession mirrors.
    const found = await auth.api.getSession({ headers: new Headers({ cookie: signedCookie(a.sessionToken) }) });
    for (const key of FORBIDDEN_USER_KEYS) expect(found?.user ?? {}).not.toHaveProperty(key);
    for (const key of FORBIDDEN_SESSION_KEYS) expect(found?.session ?? {}).not.toHaveProperty(key);
  });
});

/** The cookie a browser holds: Better Auth signs the token with the auth secret (HMAC-SHA256, base64). */
function signedCookie(token: string): string {
  const sig = createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(token).digest("base64");
  return `better-auth.session_token=${encodeURIComponent(`${token}.${sig}`)}`;
}
