import { expect, test } from "vitest";
import {
  ASPECTS,
  aspectRatio,
  createRng,
  designFor,
  generatePalette,
  GRADIENT_DEFAULTS,
  gradientUniforms,
  isBrownish,
  MAX_COLORS,
  MOOD_OPTIONS,
  normalizeGradient,
  outputSize,
  paletteFor,
  resolveMood,
  swatchesToColors,
  variantSettings,
} from "./gradient_model";

const settings = GRADIENT_DEFAULTS;

test("createRng is deterministic, in [0, 1), and nearby seeds give different streams", () => {
  const a = createRng(5), b = createRng(5), c = createRng(6);
  const first = Array.from({ length: 8 }, () => a());
  expect(Array.from({ length: 8 }, () => b())).toEqual(first);
  expect(Array.from({ length: 8 }, () => c())).not.toEqual(first);
  expect(first.every((v) => v >= 0 && v < 1)).toBe(true);
  // ほぼ一様（平均が 0.5 付近）
  const r = createRng(1);
  const mean = Array.from({ length: 4000 }, () => r()).reduce((s, v) => s + v, 0) / 4000;
  expect(mean).toBeGreaterThan(0.47);
  expect(mean).toBeLessThan(0.53);
});

test("normalizeGradient clamps numbers and rejects unknown choices", () => {
  expect(normalizeGradient(undefined)).toEqual(GRADIENT_DEFAULTS);
  const s = normalizeGradient({ style: "conic", mood: "neon", colorCount: 99, seedPalette: -5, grain: 500, aspect: "9:16", longSide: 3840, paletteSource: "colors" });
  expect(s.style).toBe("conic");
  expect(s.mood).toBe("neon");
  expect(s.colorCount).toBe(MAX_COLORS);
  expect(s.seedPalette).toBe(0);
  expect(s.grain).toBe(100);
  expect(s.aspect).toBe("9:16");
  expect(s.longSide).toBe(3840);
  expect(s.paletteSource).toBe("colors");
  expect(normalizeGradient({ style: "swirl", mood: "x", aspect: "5:4", longSide: 1234, paletteSource: "web" })).toEqual(GRADIENT_DEFAULTS);
});

test("generatePalette: reproducible, valid, and varied", () => {
  const options = { mood: "random" as const, harmony: "auto" as const, count: 5 };
  const a = generatePalette(42, options);
  expect(generatePalette(42, options)).toEqual(a);
  expect(a).toHaveLength(5);
  expect(a.every((color) => /^#[0-9a-f]{6}$/.test(color.hex))).toBe(true);
  // 1 万近くのシードを試す必要はない。200 個で、ほぼ全部が違う配色になる
  const seen = new Set<string>();
  for (let seed = 0; seed < 200; seed++) seen.add(generatePalette(seed, options).map((c) => c.hex).join());
  expect(seen.size).toBeGreaterThan(195);
});

test("generatePalette keeps each mood inside its lightness / chroma / hue character", () => {
  const ranges: Record<string, { l: [number, number]; c: number }> = {
    pastel: { l: [0.78, 0.99], c: 0.1 },
    vivid: { l: [0.5, 0.85], c: 0.3 },
    muted: { l: [0.45, 0.9], c: 0.08 },
    earth: { l: [0.3, 0.85], c: 0.1 },
  };
  for (const [mood, range] of Object.entries(ranges)) {
    for (let seed = 0; seed < 60; seed++) {
      const colors = generatePalette(seed, { mood: mood as never, harmony: "auto", count: 4 });
      for (const color of colors) {
        expect(color.l, `${mood} #${seed} l`).toBeGreaterThanOrEqual(range.l[0]);
        expect(color.l, `${mood} #${seed} l`).toBeLessThanOrEqual(range.l[1]);
        expect(color.c, `${mood} #${seed} c`).toBeLessThanOrEqual(range.c);
      }
    }
  }
  // 色相の帯: 海は青系、森は緑系、アースは黄〜橙系（暗い・明るいアンカーの色も、同じ色相）
  const bands: Record<string, [number, number]> = { ocean: [180, 275], forest: [105, 185], earth: [25, 120] };
  for (const [mood, [low, high]] of Object.entries(bands)) {
    for (let seed = 0; seed < 40; seed++) {
      for (const color of generatePalette(seed, { mood: mood as never, harmony: "auto", count: 4 })) {
        expect(color.h, `${mood} #${seed}`).toBeGreaterThanOrEqual(low);
        expect(color.h, `${mood} #${seed}`).toBeLessThanOrEqual(high);
      }
    }
  }
});

test("generatePalette spreads lightness and keeps colors apart (no muddy near-duplicates)", () => {
  let tooClose = 0, flat = 0;
  for (let seed = 0; seed < 150; seed++) {
    const colors = generatePalette(seed, { mood: "random", harmony: "auto", count: 4 });
    const lightness = colors.map((c) => c.l);
    // パステルは、明度の範囲そのものが狭い（0.80〜0.95）ので、対象から外す
    if (resolveMood(seed, "random") !== "pastel" && Math.max(...lightness) - Math.min(...lightness) < 0.18) flat++;
    for (let i = 0; i < colors.length; i++) {
      for (let j = i + 1; j < colors.length; j++) {
        const [ai, aj] = [colors[i], colors[j]];
        const dx = ai.c * Math.cos(ai.h * Math.PI / 180) - aj.c * Math.cos(aj.h * Math.PI / 180);
        const dy = ai.c * Math.sin(ai.h * Math.PI / 180) - aj.c * Math.sin(aj.h * Math.PI / 180);
        if (Math.hypot(ai.l - aj.l, dx, dy) < 0.04) tooClose++;
      }
    }
  }
  expect(tooClose).toBeLessThanOrEqual(3);
  expect(flat).toBeLessThanOrEqual(4);
});

test("random palettes rarely contain brown (except on purpose, in the earth mood)", () => {
  let colors = 0, browns = 0;
  for (let seed = 0; seed < 400; seed++) {
    for (const count of [3, 5, 7]) {
      for (const color of generatePalette(seed, { mood: "random", harmony: "auto", count })) {
        colors++;
        if (isBrownish(color)) browns++;
      }
    }
  }
  expect(browns / colors).toBeLessThan(0.01);
  // どの雰囲気を選んでも（アースを除く）、茶色は 2% 未満
  for (const mood of MOOD_OPTIONS.map((m) => m.value).filter((v) => v !== "earth" && v !== "random")) {
    let total = 0, brown = 0;
    for (let seed = 0; seed < 150; seed++) {
      for (const color of generatePalette(seed, { mood, harmony: "auto", count: 5 })) {
        total++;
        if (isBrownish(color)) brown++;
      }
    }
    expect(brown / total, mood).toBeLessThan(0.02);
  }
  // アースは、おまかせでは出ない。選べば、茶色寄りの色になる
  const resolved = new Set(Array.from({ length: 300 }, (_, seed) => resolveMood(seed, "random")));
  expect(resolved.has("earth")).toBe(false);
  expect(generatePalette(3, { mood: "earth", harmony: "auto", count: 5 }).some(isBrownish)).toBe(true);
});

test("moods and harmonies actually change the result; 'random' resolves to a concrete mood", () => {
  const base = generatePalette(7, { mood: "pastel", harmony: "auto", count: 4 });
  expect(generatePalette(7, { mood: "neon", harmony: "auto", count: 4 })).not.toEqual(base);
  expect(generatePalette(7, { mood: "pastel", harmony: "triad", count: 4 })).not.toEqual(generatePalette(7, { mood: "pastel", harmony: "complementary", count: 4 }));
  const resolved = new Set(Array.from({ length: 80 }, (_, seed) => resolveMood(seed, "random")));
  expect(resolved.size).toBeGreaterThanOrEqual(6);
  expect(resolved.has("random" as never)).toBe(false);
  expect(MOOD_OPTIONS.length).toBe(10);
  // 色数の範囲
  expect(generatePalette(1, { mood: "vivid", harmony: "auto", count: 99 })).toHaveLength(MAX_COLORS);
  expect(generatePalette(1, { mood: "vivid", harmony: "auto", count: 0 })).toHaveLength(2);
});

test("designFor is reproducible; mesh points are spread out; ramp styles use every color once", () => {
  const mesh = { ...settings, style: "mesh" as const, colorCount: 5 };
  const a = designFor(mesh);
  expect(designFor(mesh)).toEqual(a);
  expect(designFor({ ...mesh, seedLayout: mesh.seedLayout + 1 })).not.toEqual(a);
  // 色（パレット）は、形のシードを変えても変わらない（色だけ・形だけを振り直せる）
  expect(new Set(designFor({ ...mesh, seedLayout: 99 }).colors.map((c) => c.hex))).toEqual(new Set(a.colors.map((c) => c.hex)));
  expect(a.points.length).toBeGreaterThanOrEqual(5);
  expect(a.points.length).toBeLessThanOrEqual(MAX_COLORS);
  expect(new Set(a.points.slice(0, 5).map((p) => p.color)).size).toBe(5);
  for (let seed = 0; seed < 50; seed++) {
    const d = designFor({ ...mesh, seedLayout: seed });
    for (const p of d.points) {
      expect(p.x).toBeGreaterThanOrEqual(-0.12);
      expect(p.x).toBeLessThanOrEqual(1.12);
      expect(p.y).toBeGreaterThanOrEqual(-0.12);
      expect(p.y).toBeLessThanOrEqual(1.12);
      expect(p.weight).toBeGreaterThan(0);
    }
    // 点が、ほぼ重ならない（少なくとも 0.1 は離れる）
    const ratio = aspectRatio(mesh.aspect);
    let nearest = Infinity;
    for (let i = 0; i < d.points.length; i++) for (let j = i + 1; j < d.points.length; j++) {
      nearest = Math.min(nearest, Math.hypot((d.points[i].x - d.points[j].x) * ratio, d.points[i].y - d.points[j].y));
    }
    expect(nearest).toBeGreaterThan(0.1);
  }
  const linear = designFor({ ...settings, style: "linear", colorCount: 5 });
  expect(linear.points).toEqual([]);
  expect(new Set(linear.colors.map((c) => c.hex))).toEqual(new Set(paletteFor({ ...settings, colorCount: 5 }).map((c) => c.hex)));
  // 回転は、向きに足される
  const turned = designFor({ ...settings, style: "linear", rotation: 90 });
  expect(((turned.angle - designFor({ ...settings, style: "linear" }).angle) % 360 + 360) % 360).toBeCloseTo(90, 6);
});

test("conic and radial centers are sometimes placed off-canvas (to hide the singular point)", () => {
  let conicOutside = 0, radialOutside = 0;
  for (let seed = 0; seed < 200; seed++) {
    const conic = designFor({ ...settings, style: "conic", seedLayout: seed }).center;
    const radial = designFor({ ...settings, style: "radial", seedLayout: seed }).center;
    const outside = ([x, y]: [number, number]) => x < 0 || x > 1 || y < 0 || y > 1;
    if (outside(conic)) conicOutside++;
    if (outside(radial)) radialOutside++;
    for (const [x, y] of [conic, radial]) {
      expect(x).toBeGreaterThanOrEqual(-0.51);
      expect(x).toBeLessThanOrEqual(1.51);
      expect(y).toBeGreaterThanOrEqual(-0.51);
      expect(y).toBeLessThanOrEqual(1.51);
    }
  }
  expect(conicOutside / 200).toBeGreaterThan(0.55);
  expect(conicOutside / 200).toBeLessThan(0.85);
  expect(radialOutside / 200).toBeGreaterThan(0.2);
  expect(radialOutside / 200).toBeLessThan(0.5);
  // ほかの種類は、画面の中
  const mesh = designFor({ ...settings, style: "linear" }).center;
  expect(mesh[0]).toBeGreaterThanOrEqual(0.25);
  expect(mesh[0]).toBeLessThanOrEqual(0.75);
});

test("Colors swatches are used when asked, and ignored when there are fewer than two", () => {
  const swatches = swatchesToColors([{ l: 0.7, c: 0.14, h: 280 }, { l: 0.5, c: 0.1, h: 30 }, { l: Number.NaN, c: 0, h: 0 }]);
  expect(swatches).toHaveLength(2);
  expect(paletteFor({ ...settings, paletteSource: "colors" }, swatches)).toEqual(swatches);
  expect(paletteFor({ ...settings, paletteSource: "auto" }, swatches)).not.toEqual(swatches);
  expect(swatchesToColors([{ l: 0.7, c: 0.14, h: 280 }])).toBeUndefined();
  expect(paletteFor({ ...settings, paletteSource: "colors" }, undefined)).toHaveLength(settings.colorCount);
});

test("outputSize keeps the aspect ratio with the long side fixed", () => {
  expect(outputSize("16:9", 1920)).toEqual({ width: 1920, height: 1080 });
  expect(outputSize("9:16", 1920)).toEqual({ width: 1080, height: 1920 });
  expect(outputSize("1:1", 1024)).toEqual({ width: 1024, height: 1024 });
  for (const aspect of ASPECTS) {
    const size = outputSize(aspect.value, 3840);
    expect(Math.max(size.width, size.height)).toBe(3840);
    expect(size.width / size.height).toBeCloseTo(aspect.width / aspect.height, 2);
  }
});

test("variantSettings keeps the knobs and changes only the seeds", () => {
  const tuned = { ...settings, style: "flow" as const, mood: "dusk" as const, grain: 77, warp: 12 };
  const v = variantSettings(tuned, 3, 0);
  expect({ ...v, seedPalette: 0, seedLayout: 0 }).toEqual({ ...tuned, seedPalette: 0, seedLayout: 0 });
  expect(variantSettings(tuned, 3, 0)).toEqual(v);
  const seeds = new Set(Array.from({ length: 12 }, (_, i) => variantSettings(tuned, 3, i).seedPalette));
  expect(seeds.size).toBe(12);
  expect(variantSettings(tuned, 4, 0).seedPalette).not.toBe(v.seedPalette);
});

test("gradientUniforms packs colors in OKLab and scales sizes with the output", () => {
  const design = designFor({ ...settings, style: "mesh", colorCount: 4 });
  const u = gradientUniforms(settings, design, 1920, 1080);
  expect(u.labs).toHaveLength(MAX_COLORS * 3);
  expect(u.points).toHaveLength(MAX_COLORS * 4);
  expect(u.count).toBe(design.colors.length);
  expect(u.pointCount).toBe(design.points.length);
  const first = design.colors[0];
  expect(u.labs[0]).toBeCloseTo(first.l, 10);
  expect(Math.hypot(u.labs[1], u.labs[2])).toBeCloseTo(first.c, 10);
  expect(u.aspect).toBeCloseTo(16 / 9, 10);
  // なめらかさが高いほど、べきが小さい（なめらかに混ざる）
  expect(gradientUniforms({ ...settings, smooth: 100 }, design, 100, 100).power)
    .toBeLessThan(gradientUniforms({ ...settings, smooth: 0 }, design, 100, 100).power);
  // 粒の大きさは、出力の大きさに比例（見た目の細かさが、解像度によらない）
  expect(gradientUniforms({ ...settings, grainSize: 2 }, design, 3840, 2160).grainSize)
    .toBeCloseTo(2 * gradientUniforms({ ...settings, grainSize: 1 }, design, 3840, 2160).grainSize, 10);
  expect(gradientUniforms(settings, design, 3840, 2160).grainSize).toBeCloseTo(2 * gradientUniforms(settings, design, 1920, 1080).grainSize, 10);
});
