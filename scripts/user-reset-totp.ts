/**
 * Server-side TOTP recovery (e.g. the last admin lost their authenticator and backup codes):
 *   npm run user:reset-totp -- --email <e>
 * Clears the secret, lock and backup codes and ends the user's sessions; they sign in and enrol again.
 * Audited with userId null (no signed-in actor).
 */
import { parseArgs } from "node:util";
import { db } from "@/db/client";
import { resetTotpByEmail } from "@/services/totp";

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" } }, strict: true });
  if (!values.email) {
    console.error("Usage: npm run user:reset-totp -- --email <e>");
    process.exit(2);
  }
  const id = await resetTotpByEmail(values.email, db);
  console.log(`TOTP reset: ${id} (${values.email.trim().toLowerCase()}); sessions ended, user must enrol again`);
}

main().then(
  () => process.exit(0),
  (err: unknown) => {
    console.error(`user:reset-totp failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
