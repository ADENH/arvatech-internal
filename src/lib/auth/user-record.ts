import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { roleEnum, user, type Role } from "@/db/schema";

export type NewUserRecord = { email: string; name: string; role: Role };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The only way a user row comes into existence (Better Auth itself refuses to create users).
 * Errors carry a code as their message: invalid_email | invalid_name | invalid_role | duplicate_email.
 */
export async function createUserRecord(db: DB, input: NewUserRecord): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!EMAIL_RE.test(email)) throw new Error("invalid_email");
  if (!name) throw new Error("invalid_name");
  if (!(roleEnum.enumValues as readonly string[]).includes(input.role)) throw new Error("invalid_role");

  const [existing] = await db.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, email));
  if (existing) throw new Error("duplicate_email");

  const id = randomUUID();
  // The admin vouches for the company email. Google sign-in on it still needs Google's email_verified.
  await db.insert(user).values({ id, email, name, role: input.role, emailVerified: true });
  return id;
}
