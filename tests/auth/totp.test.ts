import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { generate } from "otplib";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { auditLog, backupCode, session, user } from "@/db/schema";
import { AuthError } from "@/lib/auth/actor";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { DomainError } from "@/services/errors";
import {
  confirmEnrollment, resetTotp, resetTotpByEmail, startEnrollment, verifyTotp,
} from "@/services/totp";
import { seedUser } from "../helpers/actors";
import { resetDb, testDb } from "../helpers/db";

beforeEach(resetDb);

type Seeded = Awaited<ReturnType<typeof seedUser>>;

// Second-aligned "now" well inside the seeded sessions' 24 h lifetime.
const T0 = () => new Date(Math.floor(Date.now() / 1000) * 1000);
const at = (base: Date, seconds: number) => new Date(base.getTime() + seconds * 1000);

function secretOf(otpauthUrl: string): string {
  const secret = new URL(otpauthUrl).searchParams.get("secret");
  if (!secret) throw new Error("no secret in otpauth URL");
  return secret;
}

function codeAt(secret: string, when: Date): Promise<string> {
  return generate({ secret, epoch: Math.floor(when.getTime() / 1000), algorithm: "sha1", digits: 6, period: 30 });
}

/** A 6-digit code that is valid in none of the steps around `when` (so it is certainly wrong). */
async function wrongCodeAt(secret: string, when: Date): Promise<string> {
  const valid = new Set([await codeAt(secret, at(when, -30)), await codeAt(secret, when), await codeAt(secret, at(when, 30))]);
  for (let n = 0; ; n++) {
    const c = String(n).padStart(6, "0");
    if (!valid.has(c)) return c;
  }
}

async function newSession(userId: string, over: Partial<typeof session.$inferInsert> = {}): Promise<string> {
  const id = randomUUID();
  await testDb.insert(session).values({
    id,
    token: randomBytes(24).toString("base64url"),
    userId,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    mfaVerified: false,
    ...over,
  });
  return id;
}

async function sessionRow(id: string) {
  const [row] = await testDb.select().from(session).where(eq(session.id, id));
  return row;
}

async function userRow(id: string) {
  const [row] = await testDb.select().from(user).where(eq(user.id, id));
  return row;
}

/** Enrol `u` at `now` and return the plain secret and backup codes. */
async function enroll(u: Seeded, now: Date): Promise<{ secret: string; backupCodes: string[] }> {
  const { otpauthUrl } = await startEnrollment(u.id, u.sessionId, now, testDb);
  const secret = secretOf(otpauthUrl);
  const res = await confirmEnrollment(u.id, u.sessionId, await codeAt(secret, now), now, testDb);
  if (!res.ok) throw new Error(`enrolment failed: ${res.reason}`);
  return { secret, backupCodes: res.backupCodes };
}

async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return undefined;
}

describe("crypto", () => {
  const original = process.env.TOTP_ENC_KEY;
  afterEach(() => {
    process.env.TOTP_ENC_KEY = original;
  });

  test("encryptSecret/decryptSecret round-trip; ciphertext differs each call; tampered value throws", () => {
    const plain = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const a = encryptSecret(plain);
    const b = encryptSecret(plain);
    expect(a).not.toBe(b);
    expect(a).not.toContain(plain);
    expect(decryptSecret(a)).toBe(plain);
    expect(decryptSecret(b)).toBe(plain);

    const raw = Buffer.from(a, "base64");
    expect(raw.length).toBe(12 + 16 + Buffer.byteLength(plain));
    for (const idx of [0, 12, raw.length - 1]) {
      const t = Buffer.from(raw);
      t[idx] ^= 0x01;
      expect(() => decryptSecret(t.toString("base64"))).toThrow();
    }
    expect(() => decryptSecret(raw.subarray(0, 20).toString("base64"))).toThrow();
  });

  test("a missing or wrong-length TOTP_ENC_KEY throws a clear error at use", () => {
    delete process.env.TOTP_ENC_KEY;
    expect(() => encryptSecret("x")).toThrow(/TOTP_ENC_KEY/);
    process.env.TOTP_ENC_KEY = randomBytes(16).toString("base64");
    expect(() => encryptSecret("x")).toThrow(/TOTP_ENC_KEY/);
    process.env.TOTP_ENC_KEY = randomBytes(32).toString("hex");
    expect(() => encryptSecret("x")).toThrow(/TOTP_ENC_KEY/);
  });

  test("decrypting with a different key throws", () => {
    const enc = encryptSecret("secret");
    process.env.TOTP_ENC_KEY = randomBytes(32).toString("base64");
    expect(() => decryptSecret(enc)).toThrow();
  });
});

describe("enrolment", () => {
  test("startEnrollment returns an otpauth URL with pinned parameters and a PNG data URL; TOTP stays disabled", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const { otpauthUrl, qrDataUrl } = await startEnrollment(u.id, u.sessionId, T0(), testDb);
    const url = new URL(otpauthUrl);
    expect(url.protocol).toBe("otpauth:");
    expect(url.host).toBe("totp");
    expect(decodeURIComponent(url.pathname)).toBe(`/Arvatech Internal:${u.email}`);
    expect(url.searchParams.get("issuer")).toBe("Arvatech Internal");
    expect(url.searchParams.get("algorithm")).toBe("SHA1");
    expect(url.searchParams.get("digits")).toBe("6");
    expect(url.searchParams.get("period")).toBe("30");
    expect(secretOf(otpauthUrl)).toMatch(/^[A-Z2-7]{32}$/);
    expect(qrDataUrl).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);

    const row = await userRow(u.id);
    expect(row.totpSecretEnc).not.toBeNull();
    expect(row.totpEnabledAt).toBeNull();
    expect((await sessionRow(u.sessionId)).mfaVerified).toBe(false);
  });

  test("stored secret is not the plain base32 secret", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const { otpauthUrl } = await startEnrollment(u.id, u.sessionId, T0(), testDb);
    const secret = secretOf(otpauthUrl);
    const row = await userRow(u.id);
    expect(row.totpSecretEnc).not.toBe(secret);
    expect(row.totpSecretEnc).not.toContain(secret);
    expect(decryptSecret(row.totpSecretEnc!)).toBe(secret);
  });

  test("confirmEnrollment with a valid code enables TOTP, verifies the session and returns 10 unique backup codes", async () => {
    const u = await seedUser("editor", { mfaVerified: false });
    const now = T0();
    const { otpauthUrl } = await startEnrollment(u.id, u.sessionId, now, testDb);
    const secret = secretOf(otpauthUrl);

    const bad = await confirmEnrollment(u.id, u.sessionId, await wrongCodeAt(secret, now), now, testDb);
    expect(bad).toEqual({ ok: false, reason: "invalid" });
    expect((await userRow(u.id)).totpEnabledAt).toBeNull();
    expect((await sessionRow(u.sessionId)).mfaVerified).toBe(false);

    const res = await confirmEnrollment(u.id, u.sessionId, await codeAt(secret, now), now, testDb);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.backupCodes).toHaveLength(10);
    expect(new Set(res.backupCodes).size).toBe(10);
    for (const c of res.backupCodes) expect(c).toMatch(/^[a-z2-7]{4}-[a-z2-7]{4}$/);

    const row = await userRow(u.id);
    expect(row.totpEnabledAt).toBeInstanceOf(Date);
    expect(row.totpFailedCount).toBe(0);
    expect((await sessionRow(u.sessionId)).mfaVerified).toBe(true);

    const stored = await testDb.select().from(backupCode).where(eq(backupCode.userId, u.id));
    expect(stored).toHaveLength(10);
    const hashes = stored.map((s) => s.codeHash);
    for (const c of res.backupCodes) {
      expect(hashes).not.toContain(c);
      expect(hashes).not.toContain(c.replace("-", ""));
    }
    for (const h of hashes) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  test("startEnrollment and confirmEnrollment are refused once TOTP is enabled (secret unchanged)", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { secret } = await enroll(u, now);
    const before = (await userRow(u.id)).totpSecretEnc;

    const e1 = await errorOf(startEnrollment(u.id, u.sessionId, at(now, 60), testDb));
    expect(e1).toBeInstanceOf(DomainError);
    expect((e1 as DomainError).code).toBe("totp_already_enabled");

    const e2 = await errorOf(confirmEnrollment(u.id, u.sessionId, await codeAt(secret, at(now, 60)), at(now, 60), testDb));
    expect(e2).toBeInstanceOf(DomainError);
    expect((e2 as DomainError).code).toBe("totp_already_enabled");

    expect((await userRow(u.id)).totpSecretEnc).toBe(before);
  });

  test("confirmEnrollment before startEnrollment is refused", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const e = await errorOf(confirmEnrollment(u.id, u.sessionId, "123456", T0(), testDb));
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe("totp_not_started");
  });

  test("confirmEnrollment failures count toward the same lockout", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { otpauthUrl } = await startEnrollment(u.id, u.sessionId, now, testDb);
    const secret = secretOf(otpauthUrl);
    const wrong = await wrongCodeAt(secret, now);
    for (let i = 0; i < 4; i++) {
      expect(await confirmEnrollment(u.id, u.sessionId, wrong, now, testDb)).toEqual({ ok: false, reason: "invalid" });
    }
    const fifth = await confirmEnrollment(u.id, u.sessionId, wrong, now, testDb);
    expect(fifth).toMatchObject({ ok: false, reason: "locked" });
    expect(await confirmEnrollment(u.id, u.sessionId, await codeAt(secret, now), now, testDb)).toMatchObject({
      ok: false,
      reason: "locked",
    });
    expect((await userRow(u.id)).totpEnabledAt).toBeNull();
  });
});

describe("session binding", () => {
  test("a session of another user, an unknown session, an expired session or an inactive user is refused and nothing changes", async () => {
    const victim = await seedUser("admin", { mfaVerified: false });
    const attacker = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const expired = await newSession(victim.id, { expiresAt: at(now, -1) });

    for (const sid of [attacker.sessionId, "no-such-session", expired]) {
      const e = await errorOf(startEnrollment(victim.id, sid, now, testDb));
      expect(e).toBeInstanceOf(AuthError);
      expect((e as AuthError).code).toBe("unauthenticated");
    }
    expect((await userRow(victim.id)).totpSecretEnc).toBeNull();

    const { secret } = await enroll(victim, now);
    const later = at(now, 60);
    for (const sid of [attacker.sessionId, "no-such-session", expired]) {
      const e = await errorOf(verifyTotp(victim.id, sid, await codeAt(secret, later), later, testDb));
      expect(e).toBeInstanceOf(AuthError);
      const e2 = await errorOf(confirmEnrollment(victim.id, sid, await codeAt(secret, later), later, testDb));
      expect(e2).toBeInstanceOf(AuthError);
    }
    expect((await sessionRow(attacker.sessionId)).mfaVerified).toBe(false);
    expect((await sessionRow(expired)).mfaVerified).toBe(false);
    expect((await userRow(victim.id)).totpFailedCount).toBe(0);

    await testDb.update(user).set({ active: false }).where(eq(user.id, victim.id));
    const sid = await newSession(victim.id);
    const e = await errorOf(verifyTotp(victim.id, sid, await codeAt(secret, later), later, testDb));
    expect(e).toBeInstanceOf(AuthError);
    expect((await sessionRow(sid)).mfaVerified).toBe(false);
  });

  test("verifyTotp before enrolment is refused", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const e = await errorOf(verifyTotp(u.id, u.sessionId, "123456", T0(), testDb));
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe("totp_not_enrolled");
  });
});

describe("verifyTotp", () => {
  test("accepts a current code and marks the session verified", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { secret } = await enroll(u, now);
    const sid = await newSession(u.id);
    const later = at(now, 120);
    expect(await verifyTotp(u.id, sid, await codeAt(secret, later), later, testDb)).toEqual({ ok: true });
    expect((await sessionRow(sid)).mfaVerified).toBe(true);
  });

  test("verifyTotp accepts code from previous step (window ±1) and rejects two steps old", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { secret } = await enroll(u, now);

    const t1 = at(now, 300);
    const s1 = await newSession(u.id);
    expect(await verifyTotp(u.id, s1, await codeAt(secret, at(t1, -30)), t1, testDb)).toEqual({ ok: true });

    const t2 = at(now, 600);
    const s2 = await newSession(u.id);
    expect(await verifyTotp(u.id, s2, await codeAt(secret, at(t2, 30)), t2, testDb)).toEqual({ ok: true });

    const t3 = at(now, 900);
    const s3 = await newSession(u.id);
    expect(await verifyTotp(u.id, s3, await codeAt(secret, at(t3, -60)), t3, testDb)).toEqual({ ok: false, reason: "invalid" });
    expect(await verifyTotp(u.id, s3, await codeAt(secret, at(t3, 60)), t3, testDb)).toEqual({ ok: false, reason: "invalid" });
    expect((await sessionRow(s3)).mfaVerified).toBe(false);
  });

  test("an accepted code cannot be replayed (same step, or an older step afterwards)", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { secret } = await enroll(u, now);

    const t = at(now, 300);
    const code = await codeAt(secret, t);
    const s1 = await newSession(u.id);
    expect(await verifyTotp(u.id, s1, code, t, testDb)).toEqual({ ok: true });

    const s2 = await newSession(u.id);
    expect(await verifyTotp(u.id, s2, code, at(t, 5), testDb)).toEqual({ ok: false, reason: "invalid" });
    // The previous step's code is still inside the window but older than the accepted one.
    expect(await verifyTotp(u.id, s2, await codeAt(secret, at(t, -30)), at(t, 5), testDb)).toEqual({ ok: false, reason: "invalid" });
    expect((await sessionRow(s2)).mfaVerified).toBe(false);

    // The code used to confirm enrolment cannot be replayed either.
    const u2 = await seedUser("viewer", { mfaVerified: false });
    const { otpauthUrl } = await startEnrollment(u2.id, u2.sessionId, now, testDb);
    const secret2 = secretOf(otpauthUrl);
    const enrolCode = await codeAt(secret2, now);
    expect((await confirmEnrollment(u2.id, u2.sessionId, enrolCode, now, testDb)).ok).toBe(true);
    const s3 = await newSession(u2.id);
    expect(await verifyTotp(u2.id, s3, enrolCode, at(now, 1), testDb)).toEqual({ ok: false, reason: "invalid" });

    // The next step's fresh code is accepted.
    expect(await verifyTotp(u.id, s2, await codeAt(secret, at(t, 30)), at(t, 30), testDb)).toEqual({ ok: true });
  });

  test("backup code works once, second use is invalid", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { backupCodes } = await enroll(u, now);
    const [first, second, third] = backupCodes;

    const s1 = await newSession(u.id);
    expect(await verifyTotp(u.id, s1, first, now, testDb)).toEqual({ ok: true });
    expect((await sessionRow(s1)).mfaVerified).toBe(true);

    const s2 = await newSession(u.id);
    expect(await verifyTotp(u.id, s2, first, now, testDb)).toEqual({ ok: false, reason: "invalid" });
    expect((await sessionRow(s2)).mfaVerified).toBe(false);

    // Accepted without the dash and in any case.
    expect(await verifyTotp(u.id, s2, second.replace("-", "").toUpperCase(), now, testDb)).toEqual({ ok: true });
    const s3 = await newSession(u.id);
    expect(await verifyTotp(u.id, s3, ` ${third.toUpperCase()} `, now, testDb)).toEqual({ ok: true });

    const used = await testDb.select().from(backupCode).where(and(eq(backupCode.userId, u.id), isNull(backupCode.usedAt)));
    expect(used).toHaveLength(7);
  });

  test("another user's backup code is not accepted", async () => {
    const a = await seedUser("viewer", { mfaVerified: false });
    const b = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { backupCodes } = await enroll(a, now);
    await enroll(b, now);
    const sid = await newSession(b.id);
    expect(await verifyTotp(b.id, sid, backupCodes[0], now, testDb)).toEqual({ ok: false, reason: "invalid" });
  });

  test("backup codes are stored as HMAC-SHA256 under a key derived from TOTP_ENC_KEY, not a bare SHA-256", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const { backupCodes } = await enroll(u, T0());
    const stored = (await testDb.select().from(backupCode).where(eq(backupCode.userId, u.id))).map((r) => r.codeHash);

    const derived = createHmac("sha256", Buffer.from(process.env.TOTP_ENC_KEY!, "base64")).update("backup-code").digest();
    const expected = backupCodes.map((c) => createHmac("sha256", derived).update(`${u.id}:${c.replace("-", "")}`).digest("hex"));
    expect([...stored].sort()).toEqual([...expected].sort());
    for (const c of backupCodes) {
      // Without the server key, a leaked hash cannot be brute-forced offline from the user id alone.
      expect(stored).not.toContain(createHash("sha256").update(`${u.id}:${c.replace("-", "")}`).digest("hex"));
    }
  });

  test("5 wrong codes lock for 15 minutes; correct code during lock returns locked; after 15 minutes correct code passes", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { secret, backupCodes } = await enroll(u, now);
    const sid = await newSession(u.id);

    const t = at(now, 120);
    const wrong = await wrongCodeAt(secret, t);
    for (let i = 1; i <= 4; i++) {
      expect(await verifyTotp(u.id, sid, wrong, t, testDb)).toEqual({ ok: false, reason: "invalid" });
      expect((await userRow(u.id)).totpFailedCount).toBe(i);
    }
    const lockedUntil = at(t, 15 * 60);
    expect(await verifyTotp(u.id, sid, wrong, t, testDb)).toEqual({ ok: false, reason: "locked", lockedUntil });
    let row = await userRow(u.id);
    expect(row.totpLockedUntil?.getTime()).toBe(lockedUntil.getTime());
    expect(row.totpFailedCount).toBe(0);

    // While locked: the right TOTP code and an unused backup code are both refused without being checked.
    const during = at(t, 15 * 60 - 1);
    expect(await verifyTotp(u.id, sid, await codeAt(secret, during), during, testDb)).toEqual({ ok: false, reason: "locked", lockedUntil });
    expect(await verifyTotp(u.id, sid, backupCodes[0], during, testDb)).toEqual({ ok: false, reason: "locked", lockedUntil });
    expect(await verifyTotp(u.id, sid, wrong, during, testDb)).toEqual({ ok: false, reason: "locked", lockedUntil });
    row = await userRow(u.id);
    expect(row.totpFailedCount).toBe(0);
    expect(row.totpLockedUntil?.getTime()).toBe(lockedUntil.getTime());
    const unused = await testDb.select().from(backupCode).where(and(eq(backupCode.userId, u.id), isNull(backupCode.usedAt)));
    expect(unused).toHaveLength(10);
    expect((await sessionRow(sid)).mfaVerified).toBe(false);

    // After the lock expires the correct code passes and the lock state is cleared.
    const after = at(t, 15 * 60);
    expect(await verifyTotp(u.id, sid, await codeAt(secret, after), after, testDb)).toEqual({ ok: true });
    row = await userRow(u.id);
    expect(row.totpLockedUntil).toBeNull();
    expect(row.totpFailedCount).toBe(0);
    expect((await sessionRow(sid)).mfaVerified).toBe(true);
  });

  test("a success resets the failure count", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { secret } = await enroll(u, now);
    const t = at(now, 120);
    const wrong = await wrongCodeAt(secret, t);
    for (let i = 0; i < 4; i++) await verifyTotp(u.id, u.sessionId, wrong, t, testDb);
    expect(await verifyTotp(u.id, u.sessionId, await codeAt(secret, t), t, testDb)).toEqual({ ok: true });
    expect((await userRow(u.id)).totpFailedCount).toBe(0);
    const t2 = at(t, 60);
    expect(await verifyTotp(u.id, u.sessionId, await wrongCodeAt(secret, t2), t2, testDb)).toEqual({ ok: false, reason: "invalid" });
  });

  test("concurrent wrong attempts are all counted", async () => {
    const u = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    const { secret } = await enroll(u, now);
    const t = at(now, 120);
    const wrong = await wrongCodeAt(secret, t);
    const results = await Promise.all(Array.from({ length: 5 }, () => verifyTotp(u.id, u.sessionId, wrong, t, testDb)));
    expect(results.filter((r) => !r.ok && r.reason === "locked")).toHaveLength(1);
    expect((await userRow(u.id)).totpLockedUntil?.getTime()).toBe(at(t, 15 * 60).getTime());
  });
});

describe("reset", () => {
  test("resetTotp by editor is forbidden; by admin clears TOTP, deletes target sessions and writes audit", async () => {
    const admin = await seedUser("admin");
    const editor = await seedUser("editor");
    const target = await seedUser("viewer", { mfaVerified: false });
    const now = T0();
    await enroll(target, now);
    await testDb.update(user).set({ totpFailedCount: 3, totpLockedUntil: at(now, 600) }).where(eq(user.id, target.id));
    const otherSession = await newSession(target.id, { mfaVerified: true });

    const e = await errorOf(resetTotp(editor, target.id, testDb));
    expect(e).toBeInstanceOf(AuthError);
    expect((e as AuthError).code).toBe("forbidden");
    expect((await userRow(target.id)).totpEnabledAt).not.toBeNull();

    await resetTotp(admin, target.id, testDb);
    const row = await userRow(target.id);
    expect(row.totpSecretEnc).toBeNull();
    expect(row.totpEnabledAt).toBeNull();
    expect(row.totpLockedUntil).toBeNull();
    expect(row.totpFailedCount).toBe(0);
    expect(await testDb.select().from(backupCode).where(eq(backupCode.userId, target.id))).toHaveLength(0);
    expect(await testDb.select().from(session).where(eq(session.userId, target.id))).toHaveLength(0);
    expect(await sessionRow(otherSession)).toBeUndefined();
    // The admin's own session is untouched.
    expect(await sessionRow(admin.sessionId)).toBeDefined();

    const audits = await testDb.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      userId: admin.id, entity: "user", entityId: target.id, action: "update", before: null, after: { totpReset: true },
    });

    // The user can enrol again from a fresh first-factor session.
    const fresh = await newSession(target.id);
    const { otpauthUrl } = await startEnrollment(target.id, fresh, at(now, 60), testDb);
    expect(secretOf(otpauthUrl)).toMatch(/^[A-Z2-7]+$/);
  });

  test("resetTotp by an admin whose session is not MFA-verified is refused", async () => {
    const admin = await seedUser("admin", { mfaVerified: false });
    const target = await seedUser("viewer");
    const e = await errorOf(resetTotp(admin, target.id, testDb));
    expect((e as AuthError).code).toBe("mfa_required");
  });

  test("resetTotp of an unknown user is not_found and writes nothing", async () => {
    const admin = await seedUser("admin");
    const e = await errorOf(resetTotp(admin, "no-such-user", testDb));
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe("not_found");
    expect(await testDb.select().from(auditLog)).toHaveLength(0);
  });

  test("resetTotpByEmail (CLI recovery) has the same effect with a system audit row", async () => {
    const target = await seedUser("admin", { email: "Boss@Example.test", mfaVerified: false });
    await enroll(target, T0());
    const id = await resetTotpByEmail("  BOSS@example.TEST ", testDb);
    expect(id).toBe(target.id);
    const row = await userRow(target.id);
    expect(row.totpSecretEnc).toBeNull();
    expect(row.totpEnabledAt).toBeNull();
    expect(await testDb.select().from(backupCode).where(eq(backupCode.userId, target.id))).toHaveLength(0);
    expect(await testDb.select().from(session).where(eq(session.userId, target.id))).toHaveLength(0);
    const audits = await testDb.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      userId: null, entity: "user", entityId: target.id, action: "update", before: null, after: { totpReset: true },
    });

    const e = await errorOf(resetTotpByEmail("nobody@example.test", testDb));
    expect((e as DomainError).code).toBe("not_found");
  });
});
