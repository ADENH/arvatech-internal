import { describe, expect, test } from "vitest";
import { redirect } from "next/navigation";
import { AuthError } from "@/lib/auth/actor";
import { toActionError } from "@/lib/action-result";
import { callAction, NETWORK_ERROR } from "@/lib/call-action";

describe("toActionError", () => {
  test("an expired or missing session (unauthenticated, MFA pending) asks the user to sign in again", () => {
    for (const code of ["unauthenticated", "mfa_required"] as const) {
      expect(toActionError(new AuthError(code))).toEqual({ ok: false, error: "Sesi Anda berakhir, silakan masuk lagi." });
    }
    expect(toActionError(new AuthError("forbidden"))).toEqual({ ok: false, error: "Anda tidak punya izin untuk tindakan ini." });
  });
});

describe("callAction (client-side wrapper)", () => {
  test("passes the action result through", async () => {
    expect(await callAction(async () => ({ ok: true as const, n: 1 }))).toEqual({ ok: true, n: 1 });
  });

  test("a transport failure becomes an Indonesian error result instead of throwing", async () => {
    const res = await callAction(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(res).toEqual({ ok: false, error: NETWORK_ERROR });
    expect(NETWORK_ERROR).toBe("Terjadi kesalahan jaringan. Coba lagi.");
  });

  test("a Next redirect from the action is rethrown so navigation still happens", async () => {
    await expect(callAction(async () => redirect("/project"))).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
  });
});
