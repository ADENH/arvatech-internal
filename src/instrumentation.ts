import { assertProductionEnv } from "@/lib/env";

/**
 * Runs once at server start. In production the app refuses to boot with incomplete configuration:
 * Next.js only logs a failed instrumentation hook and keeps the process alive, so exit explicitly
 * (the container then stops instead of serving errors).
 */
export function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    try {
      assertProductionEnv();
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  }
}
