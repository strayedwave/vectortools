import { expect, test } from "vitest";
import { hexToHsv, hsvToHex, normalizeHex } from "./color";

test("hex colors round trip through HSV", () => {
  for (
    const hex of ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#a4c28e", "#808080", "#e43d30"]
  ) {
    expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  }
});

test("primary hues map to the expected angles", () => {
  expect(hexToHsv("#ff0000").h).toBe(0);
  expect(hexToHsv("#00ff00").h).toBe(120);
  expect(hexToHsv("#0000ff").h).toBe(240);
  expect(hexToHsv("#808080")).toMatchObject({ s: 0 });
});

test("normalizeHex adds the hash and lowercases", () => {
  expect(normalizeHex("A4C28E")).toBe("#a4c28e");
  expect(normalizeHex(" #A4C28E ")).toBe("#a4c28e");
});
