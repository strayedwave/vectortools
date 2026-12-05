import { expect, test } from "vitest";
import { extractPalette, sortColors } from "./palette_extract";

/** 色と画素数の並びから、RGBA の画素列を作る。 */
function pixels(parts: Array<{ rgb: [number, number, number]; count: number; alpha?: number }>) {
  const total = parts.reduce((sum, part) => sum + part.count, 0);
  const data = new Uint8ClampedArray(total * 4);
  let offset = 0;
  for (const part of parts) {
    for (let i = 0; i < part.count; i++) {
      data.set([...part.rgb, part.alpha ?? 255], offset);
      offset += 4;
    }
  }
  return data;
}
const channels = (hex: string) => hex.slice(1).match(/.{2}/g)!.map((v) => parseInt(v, 16));
const close = (a: string, b: string, tolerance = 2) =>
  channels(a).every((v, i) => Math.abs(v - channels(b)[i]) <= tolerance);

test("単色の面は、その色のまま、面積の割合も正しく取り出す", () => {
  const colors = extractPalette(
    pixels([
      { rgb: [230, 60, 50], count: 6000 },
      { rgb: [40, 90, 200], count: 3000 },
      { rgb: [245, 230, 120], count: 1000 },
    ]),
    { count: 3, vivid: 0 },
  );
  expect(colors).toHaveLength(3);
  const [first, second, third] = sortColors(colors, "share");
  expect(close(first.hex, "#e63c32")).toBe(true);
  expect(close(second.hex, "#285ac8")).toBe(true);
  expect(close(third.hex, "#f5e678")).toBe(true);
  expect(first.share).toBeCloseTo(0.6, 2);
  expect(second.share).toBeCloseTo(0.3, 2);
  expect(third.share).toBeCloseTo(0.1, 2);
});

test("色数を増やしても、画像にない色は作らない（似た色は 1 色にまとまる）", () => {
  const colors = extractPalette(
    pixels([{ rgb: [200, 80, 80], count: 5000 }, { rgb: [201, 81, 80], count: 5000 }]),
    { count: 8, vivid: 0 },
  );
  expect(colors).toHaveLength(1);
  expect(colors[0].share).toBeCloseTo(1, 5);
});

test("透明な画素は、数えない", () => {
  const colors = extractPalette(
    pixels([
      { rgb: [255, 0, 0], count: 4000, alpha: 0 },
      { rgb: [20, 160, 90], count: 1000 },
    ]),
    { count: 4, vivid: 0 },
  );
  expect(colors).toHaveLength(1);
  expect(close(colors[0].hex, "#14a05a")).toBe(true);
  expect(extractPalette(pixels([{ rgb: [1, 2, 3], count: 100, alpha: 0 }]), { count: 3, vivid: 0 })).toEqual([]);
});

test("「目立つ色の優先」を上げると、面積が小さくても鮮やかな色を拾う", () => {
  // 灰色の面が 99.2%、鮮やかな赤い点が 0.8%（色数は 2）
  const data = pixels([
    { rgb: [120, 120, 124], count: 9900 },
    { rgb: [130, 130, 134], count: 9900 },
    { rgb: [105, 108, 110], count: 9900 },
    { rgb: [235, 40, 60], count: 240 },
  ]);
  const hasRed = (colors: ReturnType<typeof extractPalette>) => colors.some((color) => color.c > 0.15);
  // 面積だけで決めると、灰色の濃淡を分けるほうが優先され、小さな赤は落ちる
  expect(hasRed(extractPalette(data, { count: 2, vivid: 0 }))).toBe(false);
  // 目立つ色を優先すれば、同じ色数でも赤を拾う
  expect(hasRed(extractPalette(data, { count: 2, vivid: 100 }))).toBe(true);
  expect(hasRed(extractPalette(data, { count: 3, vivid: 100 }))).toBe(true);
});

test("同じ入力は、いつも同じ結果になる", () => {
  const data = new Uint8ClampedArray(4 * 4000);
  let seed = 7;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = seed & 255;
    data[i + 1] = (seed >>> 8) & 255;
    data[i + 2] = (seed >>> 16) & 255;
    data[i + 3] = 255;
  }
  const a = extractPalette(data, { count: 6, vivid: 30 });
  const b = extractPalette(data, { count: 6, vivid: 30 });
  expect(a).toEqual(b);
  expect(a).toHaveLength(6);
  expect(a.reduce((sum, color) => sum + color.share, 0)).toBeLessThanOrEqual(1.0000001);
  // 取り出した色どうしは、近すぎない
  for (let i = 0; i < a.length; i++) {
    for (let j = i + 1; j < a.length; j++) {
      const dl = a[i].l - a[j].l;
      const da = a[i].c * Math.cos((a[i].h * Math.PI) / 180) - a[j].c * Math.cos((a[j].h * Math.PI) / 180);
      const db = a[i].c * Math.sin((a[i].h * Math.PI) / 180) - a[j].c * Math.sin((a[j].h * Math.PI) / 180);
      expect(Math.hypot(dl, da, db)).toBeGreaterThan(0.04);
    }
  }
});

test("並び順: 割合・明るさ・色相", () => {
  const colors = extractPalette(
    pixels([
      { rgb: [240, 240, 240], count: 2000 },
      { rgb: [20, 20, 20], count: 5000 },
      { rgb: [220, 40, 40], count: 1000 },
      { rgb: [40, 60, 220], count: 3000 },
    ]),
    { count: 4, vivid: 0 },
  );
  expect(colors).toHaveLength(4);
  const byShare = sortColors(colors, "share").map((color) => color.share);
  expect(byShare).toEqual([...byShare].sort((a, b) => b - a));
  const byLightness = sortColors(colors, "lightness").map((color) => color.l);
  expect(byLightness).toEqual([...byLightness].sort((a, b) => b - a));
  const byHue = sortColors(colors, "hue");
  // 灰色（白・黒）は最後に、明るい順
  expect(byHue.slice(2).map((color) => color.c < 0.03)).toEqual([true, true]);
  expect(byHue[2].l).toBeGreaterThan(byHue[3].l);
});
