import { expect, test } from "vitest";
import {
  apertureScale,
  BLUR_DEFAULTS,
  BLUR_RANGES,
  blurUniforms,
  BLUR_PRESETS,
  blurKey,
  canHaveNoMask,
  effectiveMaskCenter,
  effectiveMaskShape,
  hasCenter,
  MAX_PALETTE_COLORS,
  maskEdges,
  normalizeBlur,
  PALETTES,
  postUniforms,
  presetSettings,
  previewSize,
  QUALITY_PASSES,
  SAMPLES_PER_PASS,
} from "./blur_model";

test("normalizeBlur clamps to range, rejects unknown choices, and falls back to defaults", () => {
  expect(normalizeBlur(undefined)).toEqual(BLUR_DEFAULTS);
  expect(normalizeBlur("x")).toEqual(BLUR_DEFAULTS);
  const result = normalizeBlur({
    mode: "lens",
    radius: 999,
    length: -5,
    angle: Number.NaN,
    blades: 6,
    quality: "max",
    threshold: 100,
  });
  expect(result.mode).toBe("lens");
  expect(result.radius).toBe(BLUR_RANGES.radius.max);
  expect(result.length).toBe(BLUR_RANGES.length.min);
  expect(result.angle).toBe(BLUR_DEFAULTS.angle);
  expect(result.blades).toBe(6);
  expect(result.quality).toBe("max");
  expect(result.threshold).toBe(BLUR_RANGES.threshold.max);
  // 選択肢にないもの
  const bad = normalizeBlur({ mode: "radial", blades: 2, quality: "ultra" });
  expect(bad.mode).toBe(BLUR_DEFAULTS.mode);
  expect(bad.blades).toBe(0);
  expect(bad.quality).toBe(BLUR_DEFAULTS.quality);
});

test("apertureScale: circle is 1; a polygon reaches 1 at the vertices and cos(π/n) at the edges", () => {
  expect(apertureScale(1.234, 0, 0)).toBe(1);
  expect(apertureScale(1.234, 2, 0)).toBe(1);
  for (const n of [3, 4, 6, 8]) {
    const sector = (2 * Math.PI) / n;
    expect(apertureScale(0, n, 0)).toBeCloseTo(1, 10); // 頂点
    expect(apertureScale(sector / 2, n, 0)).toBeCloseTo(Math.cos(Math.PI / n), 10); // 辺の中央
    expect(apertureScale(3 * sector, n, 0)).toBeCloseTo(1, 10); // 周期
  }
  // 向きを回すと、頂点の位置も回る
  expect(apertureScale(0.5, 6, 0.5)).toBeCloseTo(1, 10);
  // 負の角度でも 1 を超えない
  expect(apertureScale(-2.7, 5, 0.3)).toBeLessThanOrEqual(1 + 1e-12);
});

test("blurUniforms converts percentages to texture pixels (gaussian radius is 2σ)", () => {
  const gaussian = blurUniforms({ ...BLUR_DEFAULTS, mode: "gaussian", radius: 2 }, 400, 300);
  expect(gaussian.radius).toBeCloseTo(4, 10); // 長辺 400 の 2% = 8px → σ = 4
  const lens = blurUniforms({ ...BLUR_DEFAULTS, mode: "lens", radius: 2 }, 400, 300);
  expect(lens.radius).toBeCloseTo(8, 10);
  const motion = blurUniforms({ ...BLUR_DEFAULTS, mode: "motion", length: 5, angle: 90 }, 400, 300);
  expect(motion.length).toBeCloseTo(20, 10);
  expect(motion.angle).toBeCloseTo(Math.PI / 2, 10);
  expect(blurUniforms({ ...BLUR_DEFAULTS, quality: "high" }, 10, 10).samples).toBe(SAMPLES_PER_PASS);
  expect(QUALITY_PASSES.standard).toBeLessThan(QUALITY_PASSES.high);
  expect(QUALITY_PASSES.high).toBeLessThan(QUALITY_PASSES.max);
  // しきい値は、リニア光の値にして渡す（sRGB の 80% ≒ リニア 0.6）
  expect(blurUniforms({ ...BLUR_DEFAULTS, threshold: 80 }, 10, 10).threshold).toBeCloseTo(0.604, 3);
});

test("blurKey ignores noise/dither and unused fields, but follows what changes the blur", () => {
  const base = { ...BLUR_DEFAULTS, mode: "lens" as const };
  const key = blurKey(base, 1000, 800);
  expect(blurKey({ ...base, grain: 80, ditherType: "bayer", levels: 3, ditherSize: 4 }, 1000, 800)).toBe(key);
  expect(blurKey({ ...base, length: 12, angle: 90 }, 1000, 800)).toBe(key); // 移動の項目は、レンズには効かない
  expect(blurKey({ ...base, bladeRotation: 45 }, 1000, 800)).toBe(key); // 円のときは、向きが効かない
  expect(blurKey({ ...base, radius: 3 }, 1000, 800)).not.toBe(key);
  expect(blurKey({ ...base, blades: 6, bladeRotation: 45 }, 1000, 800))
    .not.toBe(blurKey({ ...base, blades: 6 }, 1000, 800));
  expect(blurKey({ ...base, quality: "max" }, 1000, 800)).not.toBe(key);
  expect(blurKey({ ...base, mode: "gaussian" }, 1000, 800)).not.toBe(key);
});

test("postUniforms scales sizes from image pixels to output pixels and normalizes the choices", () => {
  const settings = { ...BLUR_DEFAULTS, grain: 100, grainSize: 4, ditherType: "bayer" as const, ditherSize: 6, ditherColor: "mono" as const };
  const half = postUniforms(settings, 500, 1000); // プレビューは半分の大きさ
  expect(half.grain).toBeCloseTo(0.35, 10);
  expect(half.grainSize).toBeCloseTo(2, 10);
  expect(half.ditherSize).toBe(3);
  expect(half.dither).toBe(1);
  expect(half.colorMode).toBe(1);
  const full = postUniforms(settings, 1000, 1000);
  expect(full.grainSize).toBeCloseTo(4, 10);
  expect(full.ditherSize).toBe(6);
  // 極端に縮小しても、ドットは 1px 未満にならない
  expect(postUniforms(settings, 10, 1000).ditherSize).toBe(1);
  expect(postUniforms({ ...BLUR_DEFAULTS }, 1000, 1000).dither).toBe(0);
  // 保存値の検証
  const bad = normalizeBlur({ ditherType: "floyd", ditherColor: "sepia", levels: 99.4, ditherSize: 0 });
  expect(bad.ditherType).toBe("none");
  expect(bad.ditherColor).toBe("color");
  expect(bad.levels).toBe(16);
  expect(bad.ditherSize).toBe(1);
});

test("new modes, masks, palettes and scanlines are normalized and converted", () => {
  const s = normalizeBlur({
    mode: "focus", maskShape: "circle", maskInvert: true, maskSize: 500, palette: "pico8", ditherColor: "palette",
    ditherType: "diffusion", scan: 50, scanPeriod: 3.6, glow: 999, strength: -3,
  });
  expect(s.mode).toBe("focus");
  expect(s.maskShape).toBe("circle");
  expect(s.maskInvert).toBe(true);
  expect(s.maskSize).toBe(BLUR_RANGES.maskSize.max);
  expect(s.palette).toBe("pico8");
  expect(s.ditherColor).toBe("palette");
  expect(s.ditherType).toBe("diffusion");
  expect(s.scanPeriod).toBe(4);
  expect(s.glow).toBe(BLUR_RANGES.glow.max);
  expect(s.strength).toBe(0);
  expect(normalizeBlur({ maskShape: "ellipse", palette: "nope", ditherColor: "sepia", maskInvert: "yes" })).toEqual(
    BLUR_DEFAULTS,
  );
  // チルトシフトは、範囲が「なし」でも、帯として扱う
  expect(effectiveMaskShape({ mode: "focus", maskShape: "none" })).toBe("band");
  expect(effectiveMaskShape({ mode: "lens", maskShape: "none" })).toBe("none");
  expect(canHaveNoMask("focus")).toBe(false);
  expect(blurUniforms({ ...BLUR_DEFAULTS, mode: "focus" }, 100, 100).mode).toBe(blurUniforms({ ...BLUR_DEFAULTS, mode: "lens" }, 100, 100).mode);
  expect(blurUniforms({ ...BLUR_DEFAULTS, mode: "focus" }, 100, 100).maskShape).toBe(1);
  // 範囲の端: 内側 = 広さ、外側 = 広さ + ぼけ始めの幅（0.6 倍）
  expect(maskEdges({ maskSize: 20, maskFeather: 50 })).toEqual({ inner: 0.2, outer: 0.2 + 0.3 });
  expect(maskEdges({ maskSize: 20, maskFeather: 0 }).outer).toBeCloseTo(0.22, 10);
  // パレットは 16 色ぶんの配列で渡す（足りないぶんは 0）
  const post = postUniforms({ ...BLUR_DEFAULTS, ditherColor: "palette", palette: "gameboy" }, 100, 100);
  expect(post.palette.length).toBe(MAX_PALETTE_COLORS * 3);
  expect(post.paletteSize).toBe(4);
  expect(post.paletteRamp).toBe(1);
  expect(postUniforms({ ...BLUR_DEFAULTS, ditherColor: "palette", palette: "cga" }, 100, 100).paletteRamp).toBe(0);
  // 段階的なパレットは、暗い色から明るい色へ並んでいる
  const luma = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const palette of PALETTES.filter((p) => p.ramp)) {
    const lumas = palette.colors.map(luma);
    expect(lumas).toEqual([...lumas].sort((a, b) => a - b));
  }
  expect(post.palette.slice(0, 3)).toEqual([15 / 255, 56 / 255, 15 / 255]);
  expect(post.palette.slice(12)).toEqual(new Array(MAX_PALETTE_COLORS * 3 - 12).fill(0));
  expect(postUniforms({ ...BLUR_DEFAULTS, scan: 50, scanPeriod: 4 }, 500, 1000).scanPeriod).toBe(2);
  expect(PALETTES.every((p) => p.colors.length >= 2 && p.colors.length <= MAX_PALETTE_COLORS)).toBe(true);
});

test("zoom and spin share one center with the mask; other modes use their own mask center", () => {
  const s = { ...BLUR_DEFAULTS, centerX: 20, centerY: 70, maskX: 80, maskY: 10, maskShape: "circle" as const };
  expect(effectiveMaskCenter({ ...s, mode: "zoom" })).toEqual([20, 70]);
  expect(effectiveMaskCenter({ ...s, mode: "spin" })).toEqual([20, 70]);
  expect(effectiveMaskCenter({ ...s, mode: "lens" })).toEqual([80, 10]);
  expect(blurUniforms({ ...s, mode: "zoom" }, 100, 100).maskCenter).toEqual([0.2, 0.7]);
  expect(blurUniforms({ ...s, mode: "focus" }, 100, 100).maskCenter).toEqual([0.8, 0.1]);
  // 中心を動かすと、ズームでは描き直す。別の範囲の中心は、ズームでは効かない
  const zoom = { ...s, mode: "zoom" as const };
  expect(blurKey({ ...zoom, centerX: 30 }, 100, 100)).not.toBe(blurKey(zoom, 100, 100));
  expect(blurKey({ ...zoom, maskX: 5, maskY: 95 }, 100, 100)).toBe(blurKey(zoom, 100, 100));
  expect(hasCenter("zoom")).toBe(true);
  expect(hasCenter("lens")).toBe(false);
});

test("blurKey follows the new modes and masks only where they matter", () => {
  const zoomBase = { ...BLUR_DEFAULTS, mode: "zoom" as const };
  const key = blurKey(zoomBase, 1000, 800);
  expect(blurKey({ ...zoomBase, radius: 9, sweep: 80, glow: 5 }, 1000, 800)).toBe(key); // 放射には効かない項目
  expect(blurKey({ ...zoomBase, centerX: 20 }, 1000, 800)).not.toBe(key);
  expect(blurKey({ ...zoomBase, strength: 50 }, 1000, 800)).not.toBe(key);
  // 範囲「なし」のとき、範囲の細かい項目は効かない。帯では、向きが効く。円では、向きが効かない。
  expect(blurKey({ ...zoomBase, maskX: 10, maskAngle: 40, maskSize: 70 }, 1000, 800)).toBe(key);
  const band = { ...zoomBase, maskShape: "band" as const };
  expect(blurKey(band, 1000, 800)).not.toBe(key);
  expect(blurKey({ ...band, maskAngle: 40 }, 1000, 800)).not.toBe(blurKey(band, 1000, 800));
  const circle = { ...zoomBase, maskShape: "circle" as const };
  expect(blurKey({ ...circle, maskAngle: 40 }, 1000, 800)).toBe(blurKey(circle, 1000, 800));
  expect(blurKey({ ...circle, maskInvert: true }, 1000, 800)).not.toBe(blurKey(circle, 1000, 800));
  // 仕上げ（走査線・パレット・誤差拡散）は、鍵に影響しない
  expect(blurKey({ ...circle, scan: 70, ditherType: "diffusion", palette: "cga", ditherColor: "palette" }, 1000, 800))
    .toBe(blurKey(circle, 1000, 800));
});

test("built-in presets are valid, distinct, and fully defined on top of the defaults", () => {
  const ids = BLUR_PRESETS.map((preset) => preset.id);
  const names = BLUR_PRESETS.map((preset) => preset.name);
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(names).size).toBe(names.length);
  expect(BLUR_PRESETS.length).toBeGreaterThanOrEqual(8);
  const seen = new Set<string>();
  for (const preset of BLUR_PRESETS) {
    const resolved = presetSettings(preset);
    // 範囲外の値や、存在しない項目を書いていない（正規化しても、書いた値が変わらない）
    for (const [key, value] of Object.entries(preset.settings)) {
      expect((resolved as unknown as Record<string, unknown>)[key], `${preset.id}.${key}`).toBe(value);
    }
    // 初期値と違い、ほかのプリセットとも違う
    expect(resolved, preset.id).not.toEqual(BLUR_DEFAULTS);
    seen.add(JSON.stringify(resolved));
    // 保存・読み込みで、変わらない
    expect(normalizeBlur(JSON.parse(JSON.stringify(resolved)))).toEqual(resolved);
  }
  expect(seen.size).toBe(BLUR_PRESETS.length);
  // チルトシフトは、範囲が成り立っている
  const miniature = presetSettings(BLUR_PRESETS.find((p) => p.id === "miniature")!);
  expect(effectiveMaskShape(miniature)).toBe("band");
});

test("previewSize keeps the aspect ratio and never enlarges", () => {
  expect(previewSize(5000, 2500, 2500)).toEqual({ width: 2500, height: 1250 });
  expect(previewSize(800, 600, 2500)).toEqual({ width: 800, height: 600 });
  expect(previewSize(1, 4000, 2000)).toEqual({ width: 1, height: 2000 });
});
