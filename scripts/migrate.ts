/**
 * Apply pending drizzle migrations and the idempotent defaults (categories, internal client, settings row)
 * using only runtime dependencies (no drizzle-kit), so the production image can run it with plain node:
 * `node dist/migrate.js`. Bundled to dist/ by `npm run build:scripts`.
 */
import { migrateAndSeed } from "@/db/migrate";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  await migrateAndSeed(url, process.env.MIGRATIONS_DIR ?? "drizzle");
  console.log("migrations and defaults applied");
}

main().then(
  () => process.exit(0),
  (err: unknown) => {
    console.error(`migrate failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
