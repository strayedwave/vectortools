import { expect, test } from "vitest";
import {
  METAMORPH_DEFAULTS,
  METAMORPH_RANGES,
  metamorphShape,
  metamorphSvg,
  metamorphVariant,
  normalizeMetamorph,
} from "./metamorph_model";
import { createRng } from "./gradient_model";

test("invalid saved values fall back to defaults or are clamped", () => {
  expect(normalizeMetamorph(null)).toEqual(METAMORPH_DEFAULTS);
  expect(normalizeMetamorph({ lobes: NaN, color: "red", size: "100" })).toEqual(METAMORPH_DEFAULTS);
  const result = normalizeMetamorph({ lobes: 99, bump: -1, size: 100.6, color: "#ABCDEF" });
  expect(result).toMatchObject({ lobes: 9, bump: 0, size: 101, color: "#abcdef" });
});

test("random settings produce a finite closed path that fits the output size", () => {
  const rng = createRng(20261206);
  const pick = (key: keyof typeof METAMORPH_RANGES) => {
    const { min, max } = METAMORPH_RANGES[key];
    const roll = rng();
    return roll < 0.2 ? min : roll < 0.4 ? max : Math.round(min + rng() * (max - min));
  };
  for (let n = 0; n < 200; n++) {
    const settings = normalizeMetamorph(
      Object.fromEntries(Object.keys(METAMORPH_RANGES).map((key) => [key, pick(key as keyof typeof METAMORPH_RANGES)])),
    );
    const shape = metamorphShape(settings);
    const label = JSON.stringify(settings);
    expect(shape.segments.length, label).toBe(16 + settings.lobes * 2);
    expect(Math.max(shape.width, shape.height), label).toBe(settings.size);
    expect(shape.path, label).toMatch(/^M[-\d. ]+(C[-\d. ]+)+Z$/);
    shape.segments.forEach((segment, i) => {
      // 前の区間の終点から、続けて描く（閉じている）
      expect(segment[3], label).toEqual(shape.segments[(i + 1) % shape.segments.length][0]);
      const [x, y] = segment[0];
      expect(x >= -0.5 && x <= shape.width + 0.5 && y >= -0.5 && y <= shape.height + 0.5, label).toBe(true);
    });
  }
});

test("curvature is continuous where the segments join", () => {
  // 区間の端の曲率（接線と 2 階微分から）
  const curvature = (from: number[], near: number[], far: number[]) => {
    const d1 = [0, 1].map((i) => 3 * (near[i] - from[i]));
    const d2 = [0, 1].map((i) => 6 * (far[i] - 2 * near[i] + from[i]));
    return (d1[0] * d2[1] - d1[1] * d2[0]) / Math.hypot(...d1) ** 3;
  };
  for (let seed = 0; seed < 100; seed++) {
    const settings = { ...METAMORPH_DEFAULTS, seed, smooth: seed, stretch: seed };
    const { segments } = metamorphShape(settings);
    segments.forEach(([, , c, d], i) => {
      const [a, b, e] = segments[(i + 1) % segments.length];
      // 終点側は、向きを逆にして求めるので、符号が反転する。長辺を 1 とした値で比べる。
      const jump = Math.abs(-curvature(d, c, segments[i][1]) - curvature(a, b, e)) * settings.size;
      expect(jump, `seed ${seed}, segment ${i}`).toBeLessThan(0.5);
    });
  }
});

test("the same seed gives the same shape, and variants differ", () => {
  expect(metamorphShape(METAMORPH_DEFAULTS).path).toBe(metamorphShape({ ...METAMORPH_DEFAULTS }).path);
  const variant = metamorphVariant(METAMORPH_DEFAULTS, 1, 0);
  expect(variant).toEqual(metamorphVariant(METAMORPH_DEFAULTS, 1, 0));
  expect(metamorphShape(variant).path).not.toBe(metamorphShape(METAMORPH_DEFAULTS).path);
});

test("the SVG is a single flat-filled path", () => {
  const svg = metamorphSvg(metamorphShape(METAMORPH_DEFAULTS), "#ff0000");
  expect(svg.match(/<path /g)).toHaveLength(1);
  expect(svg).toContain('fill="#ff0000"');
});
