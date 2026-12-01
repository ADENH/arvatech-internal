/**
 * Register a user (the only way anyone gets access; Better Auth never creates users).
 *   npm run user:add -- --email <e> --name <n> --role <viewer|editor|admin>
 */
import { parseArgs } from "node:util";
import { db } from "@/db/client";
import type { Role } from "@/db/schema";
import { createUserRecord } from "@/lib/auth/user-record";

async function main() {
  const { values } = parseArgs({
    options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string" } },
    strict: true,
  });
  if (!values.email || !values.name || !values.role) {
    console.error("Usage: npm run user:add -- --email <e> --name <n> --role <viewer|editor|admin>");
    process.exit(2);
  }
  const id = await createUserRecord(db, { email: values.email, name: values.name, role: values.role as Role });
  console.log(`User created: ${id} (${values.email.trim().toLowerCase()}, ${values.role})`);
}

main().then(
  () => process.exit(0),
  (err: unknown) => {
    console.error(`user:add failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
