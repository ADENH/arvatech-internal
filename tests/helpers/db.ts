import { and, eq, getTableName, is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { DB } from "@/db/client";
import * as schema from "@/db/schema";
import { category, client, project, termin, type CategoryKind } from "@/db/schema";
import { INTERNAL_CLIENT_NAME, seedDefaults } from "@/db/seed-defaults";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL is not set (run tests inside the dev container)");

const testSql = postgres(url, { max: 5, onnotice: () => {} });
// Same schema generic as the app client, so it is usable wherever a DB is expected.
export const testDb = drizzle(testSql, { schema }) as unknown as DB;

const tables = (Object.values(schema) as unknown[])
  .filter((v): v is PgTable => is(v, PgTable))
  .map((t) => `"${getTableConfig(t).schema ?? "public"}"."${getTableName(t)}"`);

/** Truncate every table (one statement), then restore defaults. */
export async function resetDb(): Promise<void> {
  await testDb.execute(sql.raw(`TRUNCATE ${tables.join(", ")} RESTART IDENTITY CASCADE`));
  await seedDefaults(testDb);
}

export async function seedProject(over: Partial<typeof project.$inferInsert> = {}) {
  let clientId = over.clientId;
  if (!clientId) {
    const [c] = await testDb.select().from(client).where(eq(client.name, INTERNAL_CLIENT_NAME));
    clientId = c.id;
  }
  const [row] = await testDb
    .insert(project)
    .values({ name: "Proyek Uji", jenis: "proyek", status: "berjalan", paymentScheme: "termin", contractValue: 10_000_000, ...over, clientId })
    .returning();
  return row;
}

export async function seedTermin(projectId: string, over: Partial<typeof termin.$inferInsert> = {}) {
  const [row] = await testDb
    .insert(termin)
    .values({ seq: 1, label: "Termin 1", amount: 5_000_000, dueDate: "2026-02-01", ...over, projectId })
    .returning();
  return row;
}

export async function categoryId(kind: CategoryKind, name: string): Promise<string> {
  const [row] = await testDb.select().from(category).where(and(eq(category.kind, kind), eq(category.name, name)));
  if (!row) throw new Error(`category not found: ${kind}/${name}`);
  return row.id;
}
