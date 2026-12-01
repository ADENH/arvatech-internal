import { describe, expect, it } from "vitest";
import { parseSaldoAwalInput } from "./settings";

describe("parseSaldoAwalInput", () => {
  it.each([
    ["", null],
    ["   ", null],
    ["250.000", 250000],
    ["Rp 1.000.000", 1000000],
    ["-500.000", -500000],
    ["0", 0],
    ["0x10", "invalid"],
    ["abc", "invalid"],
    ["12,5", "invalid"],
    ["1.000.000", 1000000],
  ])("%j -> %j", (raw, want) => {
    expect(parseSaldoAwalInput(raw)).toBe(want);
  });
});
