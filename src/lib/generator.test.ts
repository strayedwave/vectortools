import { readFileSync } from "node:fs";
import * as fontkit from "fontkit";
import { beforeAll, expect, test } from "vitest";
import {
  copyrightYearFromReleaseDate,
  createCopyrightSvg,
  createDiscCircularPreviewSvg,
  defaultInput,
  glyphInkCenters,
  type LoadedFont,
} from "./generator";

let regular: LoadedFont;
let bold: LoadedFont;

beforeAll(() => {
  const data = readFileSync(new URL("../../public/fonts/NotoSansJP.ttf", import.meta.url));
  const base = fontkit.create(new Uint8Array(data)) as fontkit.Font;
  regular = base.getVariation("Regular");
  bold = base.getVariation("Bold");
});

test("the back inlay SVG is generated from a font passed in by the caller", () => {
  const svg = createCopyrightSvg(defaultInput, regular);
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toMatch(/viewBox="[\d. -]+"/);
  expect(svg).toContain("<path");
  expect(svg).not.toMatch(/<(script|text|image)\b/);
});

test("the disc SVG is square and uses the same font", () => {
  const svg = createDiscCircularPreviewSvg(defaultInput, regular);
  const [, , width, height] = svg.match(/viewBox="([\d. -]+)"/)![1].split(" ").map(Number);
  expect(width).toBe(height);
  expect(svg).toContain("<path");
});

test("a different weight changes the glyph outlines", () => {
  expect(createCopyrightSvg(defaultInput, bold)).not.toBe(createCopyrightSvg(defaultInput, regular));
});

test("output color and text changes are reflected", () => {
  const black = createCopyrightSvg({ ...defaultInput, color: "black" }, regular);
  expect(black).toContain("#111111");
  expect(black).not.toContain("#ffffff");
  const renamed = createCopyrightSvg({ ...defaultInput, labelName: "Another Label" }, regular);
  expect(renamed).not.toBe(createCopyrightSvg(defaultInput, regular));
});

test("glyph centers come from the outline: L leans to the lower left, Y to the top", () => {
  const glyph = (text: string) => glyphInkCenters(regular.layout(text).glyphs[0])!;
  const l = glyph("L");
  expect(l.centroid.x).toBeLessThan(l.box.x);
  expect(l.centroid.y).toBeLessThan(l.box.y);
  const y = glyph("Y");
  expect(y.centroid.y).toBeGreaterThan(y.box.y);
  const c = glyph("C");
  expect(c.centroid.x).toBeLessThan(c.box.x); // 開口部が右にあるぶん、重心は左
  expect(glyphInkCenters(regular.layout(" ").glyphs[0])).toBeUndefined();
});

test("the box center matches the glyph bounding box (the origin is not counted as a point)", () => {
  for (const ch of ["C", "L", "Y", "O"]) {
    const glyph = regular.layout(ch).glyphs[0];
    const { box } = glyphInkCenters(glyph)!;
    const bbox = (glyph.path as unknown as { bbox: { minX: number; minY: number; maxX: number; maxY: number } }).bbox;
    // 曲線の途中の点は数えないので、制御点を含む bbox とは少しだけ違う（フォント単位で数ユニット以内）。
    expect(Math.abs(box.x - (bbox.minX + bbox.maxX) / 2)).toBeLessThan(6);
    expect(Math.abs(box.y - (bbox.minY + bbox.maxY) / 2)).toBeLessThan(6);
  }
});

test("the rental-prohibition cross is one non-overlapping polygon (no hole at the center under evenodd)", () => {
  const svg = createCopyrightSvg({ ...defaultInput, rentalProhibited: true }, regular);
  // 12 頂点の閉じた多角形（M + L×11 + Z）が、1 つだけある。重なる棒 2 本（M L L L Z ×2）ではない。
  const crosses = svg.match(/d="M[-\d. ]+(?:L[-\d. ]+){11}Z" fill="[^"]+" fill-rule="evenodd"/g) ?? [];
  expect(crosses.length).toBe(1);
});

test("the copyright year is taken from the release date", () => {
  expect(copyrightYearFromReleaseDate("2026.7.28")).toBe("2026");
  expect(copyrightYearFromReleaseDate("")).toBe(String(new Date().getFullYear()));
});
