// 画像から代表色を取り出す（描画に依存しない部分）。
// 色は OKLab で扱う（sRGB のまま数えるより、見た目の近さに合う）。
// 1. 画素を OKLab の細かい升目（ビン）に集計する（色数を数千に減らす）
// 2. 面積と鮮やかさで重みを付け、重み付き k-means（初期値は「遠くて重い色」を順に選ぶ）で分ける
// 3. 近すぎる色は 1 色にまとめる
// 4. 各グループの色は、平均ではなく、平均にいちばん近い「画像にある色」にする（濁らない）
import { oklchColor } from "./creative_model.js";

export interface ExtractedColor {
  hex: string;
  l: number;
  c: number;
  h: number;
  /** 画像の中で、この色のグループが占める割合（0〜1） */
  share: number;
}

export interface ExtractOptions {
  /** 取り出す色の数 */
  count: number;
  /** 目立つ色の優先度（0〜100）。0 は面積だけで決める。大きいほど、小さくても鮮やかな色を拾う。 */
  vivid: number;
}

export type ExtractOrder = "share" | "lightness" | "hue";

export const EXTRACT_RANGES = {
  count: { min: 2, max: 12, step: 1 },
  vivid: { min: 0, max: 100, step: 1 },
} as const;

/** これより近い 2 色（OKLab の距離）は、1 色にまとめる。 */
const MIN_SEPARATION = 0.05;
const L_STEPS = 40;
const AB_STEP = 0.02;

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

function toOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = LINEAR[r];
  const lg = LINEAR[g];
  const lb = LINEAR[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

interface Points {
  /** 升目ごとの、平均の L・a・b と、画素の数、重み */
  lab: Float64Array;
  count: Float64Array;
  weight: Float64Array;
  size: number;
  /** 数えた画素の合計 */
  total: number;
}

/** RGBA の画素列を、OKLab の升目に集計する。透明に近い画素（alpha < 128）は数えない。 */
function collect(data: Uint8ClampedArray, vivid: number): Points {
  const stride = Math.max(1, Math.ceil(data.length / 4 / 200000));
  const bins = new Map<number, { n: number; l: number; a: number; b: number }>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4 * stride) {
    if (data[i + 3] < 128) continue;
    const [l, a, b] = toOklab(data[i], data[i + 1], data[i + 2]);
    const key = (Math.round(l * L_STEPS) * 64 + Math.round((a + 0.4) / AB_STEP)) * 64 +
      Math.round((b + 0.4) / AB_STEP);
    const bin = bins.get(key);
    if (bin) {
      bin.n++;
      bin.l += l;
      bin.a += a;
      bin.b += b;
    } else bins.set(key, { n: 1, l, a, b });
    total++;
  }
  const size = bins.size;
  const lab = new Float64Array(size * 3);
  const count = new Float64Array(size);
  const weight = new Float64Array(size);
  const v = vivid / 100;
  let index = 0;
  for (const bin of bins.values()) {
    const l = bin.l / bin.n;
    const a = bin.a / bin.n;
    const b = bin.b / bin.n;
    lab[index * 3] = l;
    lab[index * 3 + 1] = a;
    lab[index * 3 + 2] = b;
    count[index] = bin.n;
    // 面積（べき乗で、大きな面の支配を少し弱める）と、鮮やかさ（C が 0.15 で頭打ち）
    weight[index] = bin.n ** (1 - 0.35 * v) * (1 + 3 * v * Math.min(1, Math.hypot(a, b) / 0.15));
    index++;
  }
  return { lab, count, weight, size, total };
}

const dist2 = (lab: Float64Array, i: number, c: Float64Array, j: number) => {
  const dl = lab[i * 3] - c[j * 3];
  const da = lab[i * 3 + 1] - c[j * 3 + 1];
  const db = lab[i * 3 + 2] - c[j * 3 + 2];
  return dl * dl + da * da + db * db;
};

/** 重み付き k-means。各点の所属（centers の番号）と、中心を返す。 */
function kmeans(points: Points, k: number) {
  const { lab, weight, size } = points;
  const centers = new Float64Array(k * 3);
  const nearest = new Float64Array(size).fill(Infinity);
  const assign = new Int32Array(size);

  // 初期値: いちばん重い点、以降は「いまの中心から遠く、重い」点
  let first = 0;
  for (let i = 1; i < size; i++) if (weight[i] > weight[first]) first = i;
  let chosen = 0;
  const pick = (index: number) => {
    centers.set(lab.subarray(index * 3, index * 3 + 3), chosen * 3);
    for (let i = 0; i < size; i++) nearest[i] = Math.min(nearest[i], dist2(lab, i, centers, chosen));
    chosen++;
  };
  pick(first);
  while (chosen < k) {
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < size; i++) {
      const score = nearest[i] * weight[i];
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) break; // これ以上、離れた色がない
    pick(best);
  }
  const used = chosen;

  for (let iteration = 0; iteration < 12; iteration++) {
    let moved = false;
    for (let i = 0; i < size; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let j = 0; j < used; j++) {
        const d = dist2(lab, i, centers, j);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      if (assign[i] !== best) moved = true;
      assign[i] = best;
    }
    const sum = new Float64Array(used * 3);
    const mass = new Float64Array(used);
    for (let i = 0; i < size; i++) {
      const j = assign[i];
      sum[j * 3] += lab[i * 3] * weight[i];
      sum[j * 3 + 1] += lab[i * 3 + 1] * weight[i];
      sum[j * 3 + 2] += lab[i * 3 + 2] * weight[i];
      mass[j] += weight[i];
    }
    for (let j = 0; j < used; j++) {
      if (mass[j] > 0) {
        centers[j * 3] = sum[j * 3] / mass[j];
        centers[j * 3 + 1] = sum[j * 3 + 1] / mass[j];
        centers[j * 3 + 2] = sum[j * 3 + 2] / mass[j];
      }
    }
    if (!moved && iteration > 0) break;
  }
  return { centers, assign, used };
}

interface Group {
  center: [number, number, number];
  members: number[];
  count: number;
  mass: number;
}

/** k-means の結果をグループにし、近すぎるグループをまとめる。 */
function groupsOf(points: Points, k: number): Group[] {
  const { centers, assign, used } = kmeans(points, k);
  let groups: Group[] = Array.from({ length: used }, (_, j) => ({
    center: [centers[j * 3], centers[j * 3 + 1], centers[j * 3 + 2]],
    members: [],
    count: 0,
    mass: 0,
  }));
  for (let i = 0; i < points.size; i++) {
    const group = groups[assign[i]];
    group.members.push(i);
    group.count += points.count[i];
    group.mass += points.weight[i];
  }
  groups = groups.filter((group) => group.members.length > 0);

  for (;;) {
    let pair: [number, number] | undefined;
    let closest = MIN_SEPARATION;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const d = Math.hypot(
          groups[i].center[0] - groups[j].center[0],
          groups[i].center[1] - groups[j].center[1],
          groups[i].center[2] - groups[j].center[2],
        );
        if (d < closest) {
          closest = d;
          pair = [i, j];
        }
      }
    }
    if (!pair) break;
    const [a, b] = pair;
    const keep = groups[a].mass >= groups[b].mass ? groups[a] : groups[b];
    const drop = keep === groups[a] ? groups[b] : groups[a];
    const mass = keep.mass + drop.mass;
    keep.center = [0, 1, 2].map((axis) =>
      (keep.center[axis] * keep.mass + drop.center[axis] * drop.mass) / mass
    ) as [number, number, number];
    keep.members.push(...drop.members);
    keep.count += drop.count;
    keep.mass = mass;
    groups = groups.filter((group) => group !== drop);
  }
  return groups;
}

/** 画素（RGBA）から、代表色を取り出す。色数は、画像が単調なら、指定より少なくなる。 */
export function extractPalette(data: Uint8ClampedArray, options: ExtractOptions): ExtractedColor[] {
  const count = Math.round(Math.min(EXTRACT_RANGES.count.max, Math.max(1, options.count)));
  const points = collect(data, Math.min(100, Math.max(0, options.vivid)));
  if (points.size === 0) return [];

  let groups: Group[] = [];
  // 近い色をまとめて数が足りなくなったら、分ける数を増やして、やり直す。
  for (let k = count; k <= count + 6; k++) {
    groups = groupsOf(points, Math.min(k, points.size));
    if (groups.length >= count || k >= points.size) break;
  }
  groups.sort((a, b) => b.mass - a.mass);
  groups = groups.slice(0, count);

  const colors = groups.map((group): ExtractedColor => {
    // 平均にいちばん近い、画像にある色
    let best = group.members[0];
    let bestD = Infinity;
    for (const index of group.members) {
      const dl = points.lab[index * 3] - group.center[0];
      const da = points.lab[index * 3 + 1] - group.center[1];
      const db = points.lab[index * 3 + 2] - group.center[2];
      const d = dl * dl + da * da + db * db;
      if (d < bestD) {
        bestD = d;
        best = index;
      }
    }
    const l = points.lab[best * 3];
    const a = points.lab[best * 3 + 1];
    const b = points.lab[best * 3 + 2];
    const c = Math.hypot(a, b);
    const h = c < 1e-7 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    const color = oklchColor(Math.min(1, Math.max(0, l)), c, h);
    return { hex: color.hex, l: color.l, c: color.c, h: color.h, share: group.count / points.total };
  });
  return colors;
}

export function sortColors(colors: ExtractedColor[], order: ExtractOrder): ExtractedColor[] {
  const list = [...colors];
  if (order === "lightness") return list.sort((a, b) => b.l - a.l);
  // 色相順: 灰色（C が小さい色）は、最後に明るい順で並べる
  if (order === "hue") {
    const chromatic = list.filter((color) => color.c >= 0.03).sort((a, b) => a.h - b.h);
    const gray = list.filter((color) => color.c < 0.03).sort((a, b) => b.l - a.l);
    return [...chromatic, ...gray];
  }
  return list.sort((a, b) => b.share - a.share);
}

/** 画像の長辺が `maxSide` に収まるように、読み取る大きさを決める（拡大はしない）。 */
export function sampleSize(width: number, height: number, maxSide = 192): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
