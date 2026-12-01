import { describe, expect, test } from "vitest";
import { lockMessage } from "@/lib/lock-message";
import { safeNext } from "@/lib/safe-next";

describe("safeNext", () => {
  test("keeps same-origin relative paths", () => {
    expect(safeNext("/transaksi?bulan=2026-11")).toBe("/transaksi?bulan=2026-11");
    expect(safeNext("/")).toBe("/");
  });
  test("rejects anything that could leave the origin", () => {
    for (const bad of ["//evil.test", "https://evil.test", "/" + String.fromCharCode(92) + "evil.test", "evil", "", "/a\nb", undefined, null, 5]) {
      expect(safeNext(bad), String(bad)).toBe("/");
    }
  });
});

describe("lockMessage", () => {
  test("formats the lock end in Asia/Jakarta", () => {
    expect(lockMessage(new Date("2026-12-01T08:05:00Z"))).toBe("Terlalu banyak percobaan. Coba lagi setelah 15:05 WIB.");
    expect(lockMessage(new Date("2026-12-01T17:30:00Z"))).toBe("Terlalu banyak percobaan. Coba lagi setelah 00:30 WIB.");
  });
});
