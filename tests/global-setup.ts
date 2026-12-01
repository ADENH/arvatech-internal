import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Applies migrations once against the test database before any test file runs.
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return; // DB-less runs (e.g. smoke tests) still work; DB tests will fail loudly.
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  } finally {
    await sql.end();
  }
}
