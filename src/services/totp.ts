import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { generateSecret, verify } from "otplib";
import QRCode from "qrcode";
import { db, type DB, type Tx } from "@/db/client";
import { backupCode, session, user } from "@/db/schema";
import { AuthError, type Actor } from "@/lib/auth/actor";
import { backupCodeMac, decryptSecret, encryptSecret } from "@/lib/crypto";
import { recordAudit, withWrite } from "./audit";
import { DomainError } from "./errors";

/*
 * TOTP is the mandatory second factor for every role. Parameters are pinned here, never left to library
 * defaults: SHA-1, 6 digits, 30 s step, accept ±1 step. 5 failed attempts lock for 15 minutes.
 *
 * startEnrollment / confirmEnrollment / verifyTotp run while the session is still pending MFA, so they cannot
 * use assertRole. Their caller passes the userId and sessionId of a server-verified actor
 * (requireActor({ allowPendingMfa: true })); each re-checks, under a row lock on the user, that the session
 * belongs to that user, is unexpired and the user is active. The TOTP columns and session.mfaVerified are
 * written only here, never through Better Auth (they must not be client-settable additionalFields).
 */

const ISSUER = "Arvatech Internal";
const ALGORITHM = "sha1" as const;
const DIGITS = 6 as const;
const PERIOD_SECONDS = 30;
const WINDOW_STEPS = 1;
const SECRET_BYTES = 20;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;

const BACKUP_CODE_COUNT = 10;
const BACKUP_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567"; // lowercase RFC 4648 base32
const BACKUP_CODE_RE = /^[a-z2-7]{8}$/;
const TOTP_CODE_RE = /^\d{6}$/;

export type EnrollmentStart = { otpauthUrl: string; qrDataUrl: string };
export type ConfirmResult = { ok: true; backupCodes: string[] } | { ok: false; reason: "invalid" | "locked"; lockedUntil?: Date };
export type VerifyResult = { ok: true } | { ok: false; reason: "invalid" | "locked"; lockedUntil?: Date };
type Failure = { ok: false; reason: "invalid" | "locked"; lockedUntil?: Date };

type UserRow = typeof user.$inferSelect;

/**
 * Lock the user row (serialising concurrent attempts so none escapes the failure count) and check that
 * `sessionId` is a live session of this active user. Anything else is `unauthenticated`, before any change.
 */
async function lockBoundUser(tx: Tx, userId: string, sessionId: string, now: Date): Promise<UserRow> {
  const [u] = await tx.select().from(user).where(eq(user.id, userId)).for("update");
  const [s] = await tx
    .select({ id: session.id })
    .from(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, userId), gt(session.expiresAt, now)));
  if (!u || !u.active || !s) throw new AuthError("unauthenticated");
  return u;
}

function lockedResult(u: UserRow, now: Date): Failure | null {
  if (u.totpLockedUntil && u.totpLockedUntil.getTime() > now.getTime()) {
    return { ok: false, reason: "locked", lockedUntil: u.totpLockedUntil };
  }
  return null;
}

/** Count a failed attempt; the 5th locks for 15 minutes and resets the count. */
async function recordFailure(tx: Tx, u: UserRow, now: Date): Promise<Failure> {
  const failed = u.totpFailedCount + 1;
  if (failed >= MAX_FAILED) {
    const lockedUntil = new Date(now.getTime() + LOCK_MS);
    await tx.update(user).set({ totpFailedCount: 0, totpLockedUntil: lockedUntil }).where(eq(user.id, u.id));
    return { ok: false, reason: "locked", lockedUntil };
  }
  await tx.update(user).set({ totpFailedCount: failed }).where(eq(user.id, u.id));
  return { ok: false, reason: "invalid" };
}

/**
 * The time step a 6-digit code matches within ±1 step of `now`, or null. A step at or before the last
 * accepted one is refused, so an accepted code cannot be replayed (nor an older one used after it).
 */
async function matchTotp(secret: string, code: string, now: Date, lastStep: number | null): Promise<number | null> {
  if (!TOTP_CODE_RE.test(code)) return null;
  const result = await verify({
    secret,
    token: code,
    algorithm: ALGORITHM,
    digits: DIGITS,
    period: PERIOD_SECONDS,
    epoch: Math.floor(now.getTime() / 1000),
    epochTolerance: WINDOW_STEPS * PERIOD_SECONDS,
  });
  if (!result.valid || !("timeStep" in result)) return null;
  if (lastStep !== null && result.timeStep <= lastStep) return null;
  return result.timeStep;
}

function hashBackupCode(userId: string, normalized: string): string {
  // Codes carry only 40 random bits, so the hash is keyed (HMAC under a TOTP_ENC_KEY subkey): a leaked
  // database alone is not enough to brute-force them. The user id binds each hash to its owner.
  return backupCodeMac(`${userId}:${normalized}`);
}

function generateBackupCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < BACKUP_CODE_COUNT) {
    // 256 is a multiple of 32, so `byte & 31` is uniform over the alphabet.
    const chars = [...randomBytes(8)].map((b) => BACKUP_ALPHABET[b & 31]).join("");
    codes.add(`${chars.slice(0, 4)}-${chars.slice(4)}`);
  }
  return [...codes];
}

/** Consume an unused backup code of this user (constant-time hash comparison). True if one was used. */
async function consumeBackupCode(tx: Tx, userId: string, normalized: string, now: Date): Promise<boolean> {
  if (!BACKUP_CODE_RE.test(normalized)) return false;
  const candidate = Buffer.from(hashBackupCode(userId, normalized), "hex");
  const unused = await tx
    .select({ id: backupCode.id, codeHash: backupCode.codeHash })
    .from(backupCode)
    .where(and(eq(backupCode.userId, userId), isNull(backupCode.usedAt)));
  let matchId: string | null = null;
  for (const row of unused) {
    const stored = Buffer.from(row.codeHash, "hex");
    if (stored.length === candidate.length && timingSafeEqual(stored, candidate)) matchId = row.id;
  }
  if (!matchId) return false;
  const used = await tx
    .update(backupCode)
    .set({ usedAt: now })
    .where(and(eq(backupCode.id, matchId), isNull(backupCode.usedAt)))
    .returning({ id: backupCode.id });
  return used.length === 1;
}

async function markSessionVerified(tx: Tx, userId: string, sessionId: string): Promise<void> {
  await tx.update(session).set({ mfaVerified: true }).where(and(eq(session.id, sessionId), eq(session.userId, userId)));
}

function otpauthUrl(label: string, secret: string): string {
  const params = [
    `secret=${secret}`,
    `issuer=${encodeURIComponent(ISSUER)}`,
    `algorithm=${ALGORITHM.toUpperCase()}`,
    `digits=${DIGITS}`,
    `period=${PERIOD_SECONDS}`,
  ];
  return `otpauth://totp/${encodeURIComponent(ISSUER)}:${encodeURIComponent(label)}?${params.join("&")}`;
}

/**
 * Generate a new secret (stored encrypted; TOTP stays disabled until confirmEnrollment). Refused once TOTP
 * is enabled: re-enrolment needs an admin reset, so a first-factor session alone cannot replace the secret.
 * The failure count and lock are kept, so restarting enrolment does not reset the lockout.
 */
export async function startEnrollment(
  userId: string,
  sessionId: string,
  now: Date = new Date(),
  database: DB = db,
): Promise<EnrollmentStart> {
  const { email, secret } = await database.transaction(async (tx) => {
    const u = await lockBoundUser(tx, userId, sessionId, now);
    if (u.totpEnabledAt) throw new DomainError("totp_already_enabled");
    const secret = generateSecret({ length: SECRET_BYTES });
    await tx.update(user).set({ totpSecretEnc: encryptSecret(secret), totpLastStep: null }).where(eq(user.id, u.id));
    return { email: u.email, secret };
  });
  const url = otpauthUrl(email, secret);
  const qrDataUrl = await QRCode.toDataURL(url, { type: "image/png", errorCorrectionLevel: "M" });
  return { otpauthUrl: url, qrDataUrl };
}

/**
 * Confirm the pending secret with a TOTP code (backup codes do not apply). On success: TOTP enabled, this
 * session MFA-verified, backup codes replaced by 10 new ones, returned once in plain text. Failures count
 * toward the same lockout as verifyTotp.
 */
export async function confirmEnrollment(
  userId: string,
  sessionId: string,
  code: string,
  now: Date = new Date(),
  database: DB = db,
): Promise<ConfirmResult> {
  return database.transaction(async (tx): Promise<ConfirmResult> => {
    const u = await lockBoundUser(tx, userId, sessionId, now);
    if (u.totpEnabledAt) throw new DomainError("totp_already_enabled");
    if (!u.totpSecretEnc) throw new DomainError("totp_not_started");
    const locked = lockedResult(u, now);
    if (locked) return locked;

    const step = await matchTotp(decryptSecret(u.totpSecretEnc), code.replace(/\s/g, ""), now, u.totpLastStep);
    if (step === null) return recordFailure(tx, u, now);

    await tx
      .update(user)
      .set({ totpEnabledAt: now, totpFailedCount: 0, totpLockedUntil: null, totpLastStep: step })
      .where(eq(user.id, u.id));
    await markSessionVerified(tx, userId, sessionId);
    const codes = generateBackupCodes();
    await tx.delete(backupCode).where(eq(backupCode.userId, u.id));
    await tx.insert(backupCode).values(
      codes.map((c) => ({ userId: u.id, codeHash: hashBackupCode(u.id, c.replace("-", "")) })),
    );
    return { ok: true, backupCodes: codes };
  });
}

/**
 * Second-factor check for a pending session: a TOTP code (±1 step, no replay) or an unused backup code
 * (consumed). While locked every attempt returns `locked` before any code is looked at.
 */
export async function verifyTotp(
  userId: string,
  sessionId: string,
  code: string,
  now: Date = new Date(),
  database: DB = db,
): Promise<VerifyResult> {
  return database.transaction(async (tx): Promise<VerifyResult> => {
    const u = await lockBoundUser(tx, userId, sessionId, now);
    if (!u.totpEnabledAt || !u.totpSecretEnc) throw new DomainError("totp_not_enrolled");
    const locked = lockedResult(u, now);
    if (locked) return locked;

    const normalized = code.replace(/\s/g, "");
    let ok = false;
    const step = await matchTotp(decryptSecret(u.totpSecretEnc), normalized, now, u.totpLastStep);
    if (step !== null) {
      await tx
        .update(user)
        .set({ totpFailedCount: 0, totpLockedUntil: null, totpLastStep: step })
        .where(eq(user.id, u.id));
      ok = true;
    } else if (await consumeBackupCode(tx, u.id, normalized.toLowerCase().replace(/-/g, ""), now)) {
      await tx.update(user).set({ totpFailedCount: 0, totpLockedUntil: null }).where(eq(user.id, u.id));
      ok = true;
    }
    if (!ok) return recordFailure(tx, u, now);
    await markSessionVerified(tx, userId, sessionId);
    return { ok: true };
  });
}

/** Clear all TOTP state of a user and end their sessions (they sign in and enrol again). */
async function clearTotp(tx: Tx, targetUserId: string): Promise<void> {
  const updated = await tx
    .update(user)
    .set({ totpSecretEnc: null, totpEnabledAt: null, totpFailedCount: 0, totpLockedUntil: null, totpLastStep: null })
    .where(eq(user.id, targetUserId))
    .returning({ id: user.id });
  if (updated.length === 0) throw new DomainError("not_found");
  await tx.delete(backupCode).where(eq(backupCode.userId, targetUserId));
  await tx.delete(session).where(eq(session.userId, targetUserId));
}

const RESET_AUDIT = { entity: "user", action: "update", before: null, after: { totpReset: true } } as const;

/** Admin reset of another user's (or one's own) TOTP. */
export async function resetTotp(actor: Actor, targetUserId: string, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "admin",
    async (tx, audit) => {
      await clearTotp(tx, targetUserId);
      await audit({ ...RESET_AUDIT, entityId: targetUserId });
    },
    database,
  );
}

/** Server-side recovery (CLI `user:reset-totp`), e.g. for the last admin. Audited with userId null. */
export async function resetTotpByEmail(email: string, database: DB = db): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const [found] = await database.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, normalized));
  if (!found) throw new DomainError("not_found");
  await database.transaction(async (tx) => {
    await clearTotp(tx, found.id);
    await recordAudit(tx, { ...RESET_AUDIT, userId: null, entityId: found.id });
  });
  return found.id;
}
