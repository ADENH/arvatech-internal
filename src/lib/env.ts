/**
 * Env vars the app cannot run without in production. BETTER_AUTH_URL is read implicitly by Better Auth
 * (public base URL behind the proxy). SMTP_USER/SMTP_PASS stay optional (relay without auth is valid).
 */
export const REQUIRED_PRODUCTION_ENV = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "TOTP_ENC_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_FROM",
] as const;

/** Throw (listing every missing name) when a required var is unset or blank. Names only, never values. */
export function assertProductionEnv(env: Record<string, string | undefined> = process.env): void {
  const missing = REQUIRED_PRODUCTION_ENV.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
}
