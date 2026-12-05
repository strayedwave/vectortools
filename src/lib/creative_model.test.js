import { test } from "vitest";
import {
  hexToOklch,
  oklchColor,
  paletteAse,
  paletteGpl,
  maxChroma,
  relatedPalette,
} from "./creative_model.js";
function assert(condition, message = "Assertion failed") {
  if (!condition) throw new Error(message);
}
test("picker RGB colors round trip through persisted OKLCH and palette exports", () => {
  for (
    const hex of [
      "#000000",
      "#ffffff",
      "#ff0000",
      "#00ff00",
      "#0000ff",
      "#a4c28e",
      "#808080",
    ]
  ) {
    const color = hexToOklch(hex);
    assert(oklchColor(color.l, color.c, color.h).hex === hex, hex);
  }
});
test("OKLCH hue relationships retain lightness and map chroma into sRGB", () => {
  assert(oklchColor(0, 0, 0).hex === "#000000");
  assert(oklchColor(1, 0, 0).hex === "#ffffff");
  const triad = relatedPalette(0.7, 0.14, 280, "triad");
  assert(triad.map((v) => v.h).join() === "280,40,160");
  assert(triad.every((v) => v.l === 0.7 && v.c <= 0.14));
  for (let h = 0; h < 360; h += 10) {
    const v = oklchColor(0.7, 0.4, h);
    assert(v.mapped && v.rgb.every((n) => n >= 0 && n <= 255));
  }
});
test("ASE block sizes, UTF-16 names and RGB payload can be decoded", () => {
  const palette = relatedPalette(0.7, 0.14, 280, "complementary");
  const bytes = paletteAse(palette);
  const view = new DataView(bytes.buffer);
  assert(new TextDecoder().decode(bytes.slice(0, 4)) === "ASEF");
  assert(view.getUint32(8) === 2);
  let offset = 12;
  for (const color of palette) {
    assert(view.getUint16(offset) === 1);
    const size = view.getUint32(offset + 2);
    const length = view.getUint16(offset + 6);
    let name = "";
    for (let i = 0; i < length - 1; i++) {
      name += String.fromCharCode(view.getUint16(offset + 8 + i * 2));
    }
    assert(name === color.hex);
    const rgb = offset + 8 + length * 2;
    assert(new TextDecoder().decode(bytes.slice(rgb, rgb + 4)) === "RGB ");
    color.rgb.forEach((n, i) =>
      assert(Math.abs(view.getFloat32(rgb + 4 + i * 4) - n / 255) < 1e-6)
    );
    offset += 6 + size;
  }
  assert(offset === bytes.length);
  assert(paletteGpl(palette).startsWith("GIMP Palette\n"));
});

test("relative chroma keeps the same share of each hue's maximum chroma", () => {
  const l = 0.85, hue = 136;
  const c = maxChroma(l, hue) * 0.6;
  const palette = relatedPalette(l, c, hue, "split", { relative: true });
  for (const color of palette) {
    const share = color.c / maxChroma(l, color.h);
    assert(Math.abs(share - 0.6) < 0.02, `${color.hex} share ${share}`);
    assert(Math.abs(color.l - l) < 1e-9);
    assert(!color.mapped, `${color.hex} should not need gamut mapping`);
  }
  // 基準色そのものは、通常の計算と同じ
  assert(palette[0].hex === oklchColor(l, c, hue).hex);
});

test("absolute mode is unchanged by the options argument", () => {
  const a = relatedPalette(0.7, 0.14, 280, "triad").map((v) => v.hex).join();
  const b = relatedPalette(0.7, 0.14, 280, "triad", { relative: false }).map((v) => v.hex).join();
  assert(a === b);
});

test("natural fade runs dark to light around the base, with a bell-shaped chroma", () => {
  const base = oklchColor(0.7, 0.14, 280);
  const fade = relatedPalette(0.7, 0.14, 280, "fade");
  assert(fade.length === 5);
  assert(fade[2].hex === base.hex, "center is the base");
  for (let i = 1; i < fade.length; i++) assert(fade[i].l > fade[i - 1].l, "lightness ascends");
  // 彩度は中間調で最大: ハイライト側へ進むほど下がり、影側は基準の1.15倍までに収まる
  assert(fade[4].c < fade[3].c && fade[3].c < fade[2].c, "highlights lose chroma");
  assert(fade[0].c <= fade[2].c * 1.15 + 1e-6 && fade[1].c <= fade[2].c * 1.15 + 1e-6);
  assert(fade.every((v) => v.rgb.every((n) => n >= 0 && n <= 255)));
  // 明るい側は黄（90°）へ、暗い側は青紫（270°）へ寄る
  const toward = (h, t) => Math.abs(((h - t + 540) % 360) - 180);
  assert(toward(fade[4].h, 90) < toward(280, 90));
  assert(toward(fade[0].h, 270) <= toward(280, 270));
});
test("natural fade keeps five distinct steps even when the base is very light or dark", () => {
  for (const l of [0.2, 0.5, 0.85, 0.95]) {
    const fade = relatedPalette(l, 0.1, 136, "fade");
    assert(new Set(fade.map((v) => v.hex)).size === 5, `L ${l}: colors must be distinct`);
    for (let i = 1; i < fade.length; i++) assert(fade[i].l > fade[i - 1].l, `L ${l}: ascending`);
    assert(fade[2].l === l, "center keeps the base lightness");
  }
});

test("a chroma limit caps every color, including the base, without changing the inputs", () => {
  const l = 0.92, hue = 127;
  const edge = maxChroma(l, hue);
  for (const relative of [true, false]) {
    const free = relatedPalette(l, edge, hue, "tetrad", { relative });
    const limited = relatedPalette(l, edge, hue, "tetrad", { relative, limit: 0.8 });
    for (let i = 0; i < limited.length; i++) {
      assert(limited[i].c / maxChroma(l, limited[i].h) <= 0.8 + 0.02, `${limited[i].hex}`);
      assert(limited[i].c <= free[i].c + 1e-9);
    }
    // 上限を外せば、元の色に戻る（非破壊）
    assert(relatedPalette(l, edge, hue, "tetrad", { relative, limit: 1 }).map((v) => v.hex).join() === free.map((v) => v.hex).join());
  }
});

test("the base color is flagged, and exact when no limit applies", () => {
  for (const relation of ["analogous", "complementary", "triad", "split", "tetrad", "mono", "fade"]) {
    const palette = relatedPalette(0.7, 0.14, 280, relation, { relative: true });
    const bases = palette.filter((v) => v.base);
    assert(bases.length === 1, `${relation}: exactly one base`);
    assert(bases[0].hex === oklchColor(0.7, 0.14, 280).hex, `${relation}: base is exact`);
  }
});
test("spread widens analogous, split and mono; fixed shapes ignore it", () => {
  const hues = (relation, spread) => relatedPalette(0.7, 0.1, 100, relation, { spread }).map((v) => Math.round(v.h));
  assert(hues("analogous", 1).join() === "40,70,100,130,160");
  assert(hues("analogous", 2).join() === "340,40,100,160,220");
  assert(hues("split", 1).join() === "100,250,310");
  assert(hues("split", 0.5).join() === "100,265,295");
  assert(hues("triad", 3).join() === hues("triad", 1).join());
  const lightness = (spread) => relatedPalette(0.6, 0.05, 100, "mono", { spread }).map((v) => +v.l.toFixed(2));
  assert(lightness(1).join() === "0.36,0.48,0.6,0.72,0.84");
  assert(lightness(2).join() === "0.12,0.36,0.6,0.84,0.95" || lightness(2)[0] < lightness(1)[0]);
});

test("fade keeps five distinct steps at any spread", () => {
  for (const spread of [0.25, 1, 2, 3, 4]) {
    for (const l of [0.2, 0.55, 0.9]) {
      const fade = relatedPalette(l, 0.08, 40, "fade", { spread });
      assert(new Set(fade.map((v) => v.hex)).size === 5, `spread ${spread} L ${l}`);
      for (let i = 1; i < fade.length; i++) assert(fade[i].l > fade[i - 1].l);
    }
  }
});

test("custom rules place colors relative to the base, and respect the limit", () => {
  const rows = [{ dh: 30, dl: 0, dc: 100 }, { dh: -90, dl: 0.1, dc: 50 }];
  const palette = relatedPalette(0.7, 0.14, 200, "custom", { custom: rows });
  assert(palette.length === 3 && palette[0].base && palette[0].hex === oklchColor(0.7, 0.14, 200).hex);
  assert(Math.round(palette[1].h) === 230 && Math.abs(palette[1].l - 0.7) < 1e-9);
  assert(Math.round(palette[2].h) === 110 && Math.abs(palette[2].l - 0.8) < 1e-9);
  assert(Math.abs(palette[2].c - Math.min(0.07, maxChroma(0.8, 110))) < 0.002);
  assert(relatedPalette(0.7, 0.14, 200, "custom", { custom: Array.from({ length: 20 }, () => ({})) }).length === 9, "at most 8 rules");
  assert(relatedPalette(0.7, 0.14, 200, "custom", {}).length === 1, "no rules -> base only");
  const limited = relatedPalette(0.9, 0.2, 127, "custom", { custom: [{ dh: 0, dl: 0, dc: 100 }], limit: 0.5 });
  for (const v of limited) assert(v.c <= maxChroma(0.9, v.h) * 0.5 + 1e-9);
});