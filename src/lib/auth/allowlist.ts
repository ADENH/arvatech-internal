import { and, eq, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { account, user } from "@/db/schema";

const normalize = (email: string) => email.trim().toLowerCase();

/** Ids of active users whose company email, or whose linked Google account's email, is `email`. */
async function allowedUserIds(db: DB, email: string): Promise<string[]> {
  const e = normalize(email);
  if (!e) return [];
  const byCompanyEmail = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.active, true), eq(sql`lower(${user.email})`, e)));
  const byGoogleEmail = db
    .select({ id: user.id })
    .from(account)
    .innerJoin(user, eq(user.id, account.userId))
    .where(and(eq(user.active, true), eq(account.providerId, "google"), eq(sql`lower(${account.email})`, e)));
  const rows = await byCompanyEmail.union(byGoogleEmail);
  return rows.map((r) => r.id);
}

/** True iff an active user has this company email, or has linked a Google account with this email. */
export async function isAllowedEmail(db: DB, email: string): Promise<boolean> {
  return (await allowedUserIds(db, email)).length > 0;
}

/** Same rule as `isAllowedEmail`, but the match must belong to this particular user. */
export async function isAllowedEmailForUser(db: DB, userId: string, email: string): Promise<boolean> {
  return (await allowedUserIds(db, email)).includes(userId);
}

/** The active user whose company email (the only magic-link destination) is `email`, if any. */
export async function findActiveUserByCompanyEmail(db: DB, email: string): Promise<{ id: string; email: string } | null> {
  const e = normalize(email);
  if (!e) return null;
  const [row] = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(and(eq(user.active, true), eq(sql`lower(${user.email})`, e)));
  return row ?? null;
}

/** True iff this user exists and is active. */
export async function isActiveUser(db: DB, userId: string): Promise<boolean> {
  const [row] = await db.select({ active: user.active }).from(user).where(eq(user.id, userId));
  return row?.active === true;
}
