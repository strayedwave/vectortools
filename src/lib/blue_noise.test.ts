import { expect, test } from "vitest";
import { generateBlueNoise } from "./blue_noise";

/** size × size の値を、b × b のブロックに分けて、ブロック平均の標準偏差を返す（0〜1 の値）。 */
function blockMeanDeviation(values: Uint8Array, size: number, b: number): number {
  const means: number[] = [];
  for (let by = 0; by < size; by += b) {
    for (let bx = 0; bx < size; bx += b) {
      let sum = 0;
      for (let y = 0; y < b; y++) for (let x = 0; x < b; x++) sum += values[(by + y) * size + bx + x] / 255;
      means.push(sum / (b * b));
    }
  }
  const mean = means.reduce((a, c) => a + c, 0) / means.length;
  return Math.sqrt(means.reduce((a, c) => a + (c - mean) ** 2, 0) / means.length);
}

test("blue noise: values spread evenly over 0..255 and are reproducible", () => {
  const noise = generateBlueNoise(32, 7);
  expect(noise.length).toBe(32 * 32);
  // 1024 画素 → 256 段階: どの値も、ちょうど 4 画素ずつ（順位を均等に割り当てているため）
  const histogram = new Array(256).fill(0);
  for (const value of noise) histogram[value]++;
  expect(Math.min(...histogram)).toBe(4);
  expect(Math.max(...histogram)).toBe(4);
  expect(generateBlueNoise(32, 7)).toEqual(noise);
  expect(generateBlueNoise(32, 8)).not.toEqual(noise);
});

test("blue noise has far less low-frequency energy than white noise", () => {
  const size = 64;
  const blue = generateBlueNoise(size, 1);
  // 同じ値の分布を、無作為に並べ替えたもの（ホワイトノイズ）と比べる
  const white = Uint8Array.from(blue);
  let state = 12345;
  const random = () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = white.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [white[i], white[j]] = [white[j], white[i]];
  }
  // ブロックの平均が、どこでもほぼ同じ（= 大きな濃淡のむらがない）。大きなブロックほど、強く抑えられる。
  for (const [block, ratio] of [[4, 0.55], [8, 0.34]] as const) {
    const blueDeviation = blockMeanDeviation(blue, size, block);
    const whiteDeviation = blockMeanDeviation(white, size, block);
    expect(blueDeviation).toBeLessThan(whiteDeviation * ratio);
  }
});

test("blue noise tiles seamlessly (no seam at the wrap-around)", () => {
  const size = 64;
  const noise = generateBlueNoise(size, 1);
  // 端をまたぐ隣どうしの差が、内側の隣どうしの差と、同じくらい（極端に小さくも大きくもない）
  const diff = (a: number, b: number) => Math.abs(noise[a] - noise[b]);
  let inner = 0, seam = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size - 1; x++) inner += diff(y * size + x, y * size + x + 1);
    seam += diff(y * size + size - 1, y * size);
  }
  const innerMean = inner / (size * (size - 1));
  const seamMean = seam / size;
  expect(seamMean).toBeGreaterThan(innerMean * 0.7);
  expect(seamMean).toBeLessThan(innerMean * 1.3);
});
