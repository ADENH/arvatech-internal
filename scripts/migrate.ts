/**
 * Apply pending drizzle migrations using only runtime dependencies (no drizzle-kit), so the production
 * image can run it with plain node: `node dist/migrate.js`. Bundled to dist/ by `npm run build:scripts`.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: process.env.MIGRATIONS_DIR ?? "drizzle" });
    console.log("migrations applied");
  } finally {
    await sql.end();
  }
}

main().then(
  () => process.exit(0),
  (err: unknown) => {
    console.error(`migrate failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
