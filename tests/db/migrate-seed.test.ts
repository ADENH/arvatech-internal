import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { DB } from "@/db/client";
import { migrateAndSeed } from "@/db/migrate";
import * as schema from "@/db/schema";
import { category, client, setting } from "@/db/schema";
import { INTERNAL_CLIENT_NAME, seedDefaults } from "@/db/seed-defaults";
import { resetDb, testDb } from "../helpers/db";

const baseUrl = process.env.TEST_DATABASE_URL!;

/**
 * The production entry point (`node dist/migrate.js`) must leave a brand-new database usable: the default
 * categories, the internal client and the settings row. Runs against its own throwaway database, never seeded
 * by resetDb, so nothing here is hidden by the test helpers.
 */
describe("migrateAndSeed on an empty database", () => {
  const dbName = `arvatech_fresh_${randomBytes(4).toString("hex")}`;
  const freshUrl = (() => {
    const u = new URL(baseUrl);
    u.pathname = `/${dbName}`;
    return u.toString();
  })();
  const admin = postgres(baseUrl, { max: 1, onnotice: () => {} });
  let fresh: ReturnType<typeof postgres>;
  let freshDb: DB;

  beforeAll(async () => {
    await admin.unsafe(`CREATE DATABASE "${dbName}"`);
    fresh = postgres(freshUrl, { max: 1, onnotice: () => {} });
    freshDb = drizzle(fresh, { schema }) as unknown as DB;
  });

  afterAll(async () => {
    await fresh?.end();
    await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin.end();
  });

  test("creates the schema, 10 default categories, the internal client and the settings row; idempotent", async () => {
    for (let run = 0; run < 2; run++) {
      await migrateAndSeed(freshUrl, "./drizzle");

      const cats = await freshDb.select().from(category);
      expect(cats).toHaveLength(10);
      expect(cats.filter((c) => c.kind === "keluar")).toHaveLength(7);
      expect(cats.filter((c) => c.kind === "masuk")).toHaveLength(3);

      const clients = await freshDb.select().from(client);
      expect(clients).toHaveLength(1);
      expect(clients[0]).toMatchObject({ name: INTERNAL_CLIENT_NAME, isInternal: true });

      const settings = await freshDb.select().from(setting);
      expect(settings).toHaveLength(1);
      expect(settings[0]).toMatchObject({ id: 1, dataLengkapSejak: "2026-01-01", importLocked: false, saldoAwal: null });
    }
  });
});

describe("seedDefaults", () => {
  beforeEach(resetDb);

  test("forces isInternal=true on an existing client with the internal name", async () => {
    await testDb.update(client).set({ isInternal: false }).where(eq(client.name, INTERNAL_CLIENT_NAME));
    await seedDefaults(testDb);
    const [row] = await testDb.select().from(client).where(eq(client.name, INTERNAL_CLIENT_NAME));
    expect(row.isInternal).toBe(true);
  });
});
