import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { DB } from "./client";
import * as schema from "./schema";
import { seedDefaults } from "./seed-defaults";

/**
 * Apply pending drizzle migrations, then the idempotent defaults (categories, internal client, settings row),
 * so a brand-new database is usable without running anything else. Uses only runtime dependencies (no
 * drizzle-kit), so the production image runs it with plain node via `scripts/migrate.ts`.
 */
export async function migrateAndSeed(url: string, migrationsFolder = "drizzle"): Promise<void> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const database = drizzle(sql, { schema });
    await migrate(database, { migrationsFolder });
    await seedDefaults(database as unknown as DB);
  } finally {
    await sql.end();
  }
}
