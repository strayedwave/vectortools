import { describe, expect, it } from "vitest";
import { layoutCount, layoutItems, type LayoutSettings } from "./object_layout";

const base: LayoutSettings = { layout: "stack", kind: "ring", count: 5, twist: 1.3, rows: 4, columns: 4, gap: 0.15, seed: 7 };

describe("layoutItems", () => {
  it("stack: 個数どおり、y が等間隔で、輪の大きさは従来どおり", () => {
    const items = layoutItems(base);
    expect(items).toHaveLength(5);
    const ys = items.map((item) => item.position[1]);
    const steps = ys.slice(1).map((y, i) => y - ys[i]);
    for (const step of steps) expect(step).toBeCloseTo(2.7 / 4, 6);
    expect(items[0].outer).toBeCloseTo(2.06, 6);
    expect(items[2].outer).toBeCloseTo(1.43, 6);
    expect(items.every((item) => !item.tile && item.kind === "ring")).toBe(true);
  });

  it("brick: 列 × 段で、奇数段は半分ずれて、偶数段で元に戻る", () => {
    const items = layoutItems({ ...base, layout: "brick", rows: 4, columns: 3 });
    expect(layoutCount({ ...base, layout: "brick", rows: 4, columns: 3 })).toBe(12);
    expect(items).toHaveLength(12);
    const pitch = items[1].position[0] - items[0].position[0];
    expect(items[3].position[0] - items[0].position[0]).toBeCloseTo(pitch / 2, 6); // 1 段目: 半分ずれる
    expect(items[6].position[0]).toBeCloseTo(items[0].position[0], 6); // 2 段目: 元に戻る
    expect(items[9].position[0]).toBeCloseTo(items[3].position[0], 6);
  });

  it("brick: 大きくても、画面（縦 ±3.2）に収まる", () => {
    const items = layoutItems({ ...base, layout: "brick", rows: 8, columns: 8, gap: 0 });
    for (const item of items) expect(Math.abs(item.position[1]) + item.scale).toBeLessThanOrEqual(3.2);
  });

  it("brick: 壁紙にすると、画面（縦 ±3.2）の外まで、タイルが広がる", () => {
    const items = layoutItems({ ...base, layout: "brick", rows: 12, columns: 12, fill: true });
    expect(items).toHaveLength(144);
    expect(Math.max(...items.map((item) => item.position[1]))).toBeGreaterThan(3.2);
    expect(Math.min(...items.map((item) => item.position[0]))).toBeLessThan(-5);
  });

  it("random: 種が同じなら同じ並び、違えば違う並び。重ならない", () => {
    const settings = { ...base, layout: "random" as const, count: 9, kind: "mixed" as const };
    expect(layoutItems(settings)).toEqual(layoutItems(settings));
    expect(layoutItems({ ...settings, seed: 8 })).not.toEqual(layoutItems(settings));
    const items = layoutItems(settings);
    expect(items).toHaveLength(9);
    expect(new Set(items.map((item) => item.kind)).size).toBeGreaterThan(1);
    for (const item of items) for (const value of item.position) expect(Number.isFinite(value)).toBe(true);
  });
});
