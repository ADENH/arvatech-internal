import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // DB tests truncate shared tables, so test files must not run concurrently.
    fileParallelism: false,
    env: {
      // App code (`@/db/client`, the Better Auth instance) must hit the test database, never dev data.
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      BETTER_AUTH_SECRET: "test-secret-0123456789-0123456789-0123456789",
      BETTER_AUTH_URL: "http://localhost:3000",
      GOOGLE_CLIENT_ID: "test-google-client-id",
      GOOGLE_CLIENT_SECRET: "test-google-client-secret",
      // Fixed 32-byte test key (base64) for TOTP secret encryption; never used outside tests.
      TOTP_ENC_KEY: "dGVzdC10b3RwLWVuYy1rZXktMDEyMzQ1Njc4OWFiY2Q=",
    },
  },
});
