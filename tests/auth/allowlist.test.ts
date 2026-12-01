import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { account, user } from "@/db/schema";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import { createUserRecord } from "@/lib/auth/user-record";
import { seedUser } from "../helpers/actors";
import { resetDb, testDb } from "../helpers/db";

async function linkGoogle(userId: string, email: string) {
  await testDb.insert(account).values({ id: randomUUID(), accountId: `sub-${randomUUID()}`, providerId: "google", userId, email });
}

describe("isAllowedEmail", () => {
  beforeEach(resetDb);

  test("registered active user (any case) → true; unknown → false; inactive → false", async () => {
    await seedUser("editor", { email: "budi@arvatech.test" });
    await seedUser("viewer", { email: "siti@arvatech.test", active: false });

    expect(await isAllowedEmail(testDb, "budi@arvatech.test")).toBe(true);
    expect(await isAllowedEmail(testDb, "  Budi@ARVATECH.test ")).toBe(true);
    expect(await isAllowedEmail(testDb, "orang@lain.test")).toBe(false);
    expect(await isAllowedEmail(testDb, "siti@arvatech.test")).toBe(false);
  });

  test("linked Google email of active user → true", async () => {
    const a = await seedUser("viewer", { email: "andi@arvatech.test" });
    await linkGoogle(a.id, "andi.pribadi@gmail.test");
    const b = await seedUser("viewer", { email: "dewi@arvatech.test", active: false });
    await linkGoogle(b.id, "dewi.pribadi@gmail.test");

    expect(await isAllowedEmail(testDb, "Andi.Pribadi@gmail.test")).toBe(true);
    expect(await isAllowedEmail(testDb, "dewi.pribadi@gmail.test")).toBe(false);
  });
});

describe("createUserRecord", () => {
  beforeEach(resetDb);

  test("normalises email, stores role, starts active with no TOTP", async () => {
    const id = await createUserRecord(testDb, { email: "  Ade@Arvatech.TEST ", name: " Ade ", role: "admin" });
    const [row] = await testDb.select().from(user).where(eq(user.id, id));
    expect(row).toMatchObject({ email: "ade@arvatech.test", name: "Ade", role: "admin", active: true, totpEnabledAt: null });
  });

  test("refuses a duplicate email (case-insensitive)", async () => {
    await createUserRecord(testDb, { email: "ade@arvatech.test", name: "Ade", role: "admin" });
    await expect(createUserRecord(testDb, { email: "ADE@arvatech.test", name: "Ade 2", role: "viewer" })).rejects.toThrow(
      "duplicate_email",
    );
  });

  test("refuses an invalid role, email or empty name", async () => {
    await expect(createUserRecord(testDb, { email: "x@arvatech.test", name: "X", role: "owner" as never })).rejects.toThrow(
      "invalid_role",
    );
    await expect(createUserRecord(testDb, { email: "bukan-email", name: "X", role: "viewer" })).rejects.toThrow("invalid_email");
    await expect(createUserRecord(testDb, { email: "x@arvatech.test", name: "  ", role: "viewer" })).rejects.toThrow("invalid_name");
    expect(await testDb.select().from(user)).toHaveLength(0);
  });
});
