import { describe, expect, it } from "vitest";
import { assertProductionEnv, REQUIRED_PRODUCTION_ENV } from "@/lib/env";

const full = Object.fromEntries(REQUIRED_PRODUCTION_ENV.map((k) => [k, "x"]));

describe("assertProductionEnv", () => {
  it("passes when every required var is set", () => {
    expect(() => assertProductionEnv(full)).not.toThrow();
  });

  it("lists every missing or blank var by name", () => {
    const env = { ...full, BETTER_AUTH_SECRET: undefined, TOTP_ENC_KEY: "  ", SMTP_PORT: "" };
    expect(() => assertProductionEnv(env)).toThrow(/BETTER_AUTH_SECRET, TOTP_ENC_KEY, SMTP_PORT/);
  });

  it("does not leak values in the message", () => {
    const env = { ...full, DATABASE_URL: undefined, GOOGLE_CLIENT_SECRET: "super-secret-value" };
    expect(() => assertProductionEnv(env)).toThrow(/DATABASE_URL/);
    expect(() => assertProductionEnv(env)).not.toThrow(/super-secret-value/);
  });
});
