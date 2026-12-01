import { describe, expect, test } from "vitest";
import { parseTahun } from "./tahun";

describe("parseTahun", () => {
  test("valid year", () => expect(parseTahun("2025", 2026)).toBe(2025));
  test("array uses first", () => expect(parseTahun(["2024", "2025"], 2026)).toBe(2024));
  test.each(["0099", "0000", "abc", "2101", "1999", "", "20250"])("%s -> current", (v) =>
    expect(parseTahun(v, 2026)).toBe(2026),
  );
  test("undefined -> current", () => expect(parseTahun(undefined, 2026)).toBe(2026));
});
