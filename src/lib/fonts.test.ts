import { expect, test } from "vitest";
import {
  familyOptions,
  familyWeights,
  findDefaultFont,
  findFont,
  FALLBACK_FONT_ID,
  listFonts,
  registerBundledFonts,
  styleLabel,
} from "./fonts";

registerBundledFonts();

test("bundled variable fonts list their weights from thin to black", () => {
  const weights = familyWeights(listFonts(), "Noto Sans JP").map(styleLabel);
  expect(weights).toEqual([
    "Thin",
    "ExtraLight",
    "Light",
    "Regular",
    "Medium",
    "SemiBold",
    "Bold",
    "ExtraBold",
    "Black",
  ]);
  expect(familyWeights(listFonts(), "Libre Caslon Condensed").map(styleLabel)).toEqual([
    "Regular",
    "Medium",
    "SemiBold",
    "Bold",
  ]);
});

test("the default font falls back to the bundled Noto Sans JP Regular", () => {
  expect(findDefaultFont(listFonts())?.id).toBe(FALLBACK_FONT_ID);
});

test("fonts can be found by id or by name, ignoring case and spaces", () => {
  expect(findFont(listFonts(), "bundled:Geist:Bold")?.styleName).toBe("Bold");
  expect(findFont(listFonts(), "noto sans jp")?.familyName).toBe("Noto Sans JP");
  expect(findFont(listFonts(), "missing font")).toBeUndefined();
});

test("family search matches loosely and lists each family once", () => {
  const values = familyOptions(listFonts(), "NOTO sans").map((option) => option.value);
  expect(values).toEqual(["Noto Sans JP"]);
  expect(familyOptions(listFonts(), "").map((option) => option.value)).toEqual([
    "Geist",
    "Libre Caslon Condensed",
    "Noto Sans JP",
  ]);
});
