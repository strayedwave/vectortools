// Gradient ツールの設定・配色の生成・レイアウトの生成（描画に依存しない部分）。
// すべて「シード（乱数の種）」から決まる。同じシードと設定なら、いつでも同じ結果になる。
import { oklchColor } from "./creative_model.js";

export type GradientStyle = "mesh" | "flow" | "linear" | "radial" | "conic";
export type Mood =
  | "random"
  | "pastel"
  | "vivid"
  | "dusk"
  | "neon"
  | "earth"
  | "muted"
  | "ocean"
  | "forest"
  | "mono";
export type Harmony = "auto" | "analogous" | "complementary" | "triad" | "split";
export type PaletteSource = "auto" | "colors";
export type AspectId = "1:1" | "4:3" | "3:2" | "16:9" | "21:9" | "3:4" | "2:3" | "9:16";

export const GRADIENT_STYLES: Array<{ value: GradientStyle; label: string }> = [
  { value: "mesh", label: "メッシュ" },
  { value: "flow", label: "フロー" },
  { value: "linear", label: "リニア" },
  { value: "radial", label: "ラジアル" },
  { value: "conic", label: "コニック" },
];

export const MOOD_OPTIONS: Array<{ value: Mood; label: string }> = [
  { value: "random", label: "おまかせ" },
  { value: "pastel", label: "パステル" },
  { value: "vivid", label: "ビビッド" },
  { value: "dusk", label: "夕焼け" },
  { value: "neon", label: "ネオン" },
  { value: "earth", label: "アース" },
  { value: "muted", label: "くすみ" },
  { value: "ocean", label: "海" },
  { value: "forest", label: "森" },
  { value: "mono", label: "同系色" },
];

export const HARMONY_OPTIONS: Array<{ value: Harmony; label: string }> = [
  { value: "auto", label: "おまかせ" },
  { value: "analogous", label: "類似色" },
  { value: "complementary", label: "補色" },
  { value: "triad", label: "トライアド" },
  { value: "split", label: "分裂補色" },
];

export const ASPECTS: Array<{ value: AspectId; label: string; width: number; height: number }> = [
  { value: "16:9", label: "16:9 横長", width: 16, height: 9 },
  { value: "21:9", label: "21:9 ワイド", width: 21, height: 9 },
  { value: "3:2", label: "3:2", width: 3, height: 2 },
  { value: "4:3", label: "4:3", width: 4, height: 3 },
  { value: "1:1", label: "1:1 正方形", width: 1, height: 1 },
  { value: "3:4", label: "3:4", width: 3, height: 4 },
  { value: "2:3", label: "2:3", width: 2, height: 3 },
  { value: "9:16", label: "9:16 縦長", width: 9, height: 16 },
];

export const LONG_SIDES = [1024, 1920, 2560, 3840, 5120, 7680];
export const MAX_COLORS = 8;
export const MAX_SEED = 999999;

export interface GradientSettings {
  style: GradientStyle;
  mood: Mood;
  harmony: Harmony;
  /** 色の元: 自動で生成 / Colors ツールのスウォッチ */
  paletteSource: PaletteSource;
  colorCount: number;
  /** 色を決めるシードと、形（配置・向き・ゆらぎ）を決めるシード */
  seedPalette: number;
  seedLayout: number;
  /** なめらかさ（%）、ゆらぎの強さ（%）、ゆらぎの細かさ（%）、回転（度） */
  smooth: number;
  warp: number;
  warpScale: number;
  rotation: number;
  /** グレイン（粒状）の強さ（%）、粒の大きさ（1920px の画像でのピクセル）、色ノイズ（%） */
  grain: number;
  grainSize: number;
  grainColor: number;
  aspect: AspectId;
  /** 長辺のピクセル数 */
  longSide: number;
}

export const GRADIENT_DEFAULTS: GradientSettings = {
  style: "mesh",
  mood: "random",
  harmony: "auto",
  paletteSource: "auto",
  colorCount: 4,
  seedPalette: 2026,
  seedLayout: 723,
  smooth: 60,
  warp: 40,
  warpScale: 40,
  rotation: 0,
  grain: 35,
  grainSize: 1.5,
  grainColor: 20,
  aspect: "16:9",
  longSide: 1920,
};

export const GRADIENT_RANGES = {
  colorCount: { min: 2, max: MAX_COLORS, step: 1 },
  seedPalette: { min: 0, max: MAX_SEED, step: 1 },
  seedLayout: { min: 0, max: MAX_SEED, step: 1 },
  smooth: { min: 0, max: 100, step: 1 },
  warp: { min: 0, max: 100, step: 1 },
  warpScale: { min: 0, max: 100, step: 1 },
  rotation: { min: 0, max: 360, step: 1 },
  grain: { min: 0, max: 100, step: 1 },
  grainSize: { min: 0.5, max: 4, step: 0.1 },
  grainColor: { min: 0, max: 100, step: 1 },
} as const satisfies Record<string, { min: number; max: number; step: number }>;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const oneOf = <T extends string>(list: Array<{ value: T }>, value: unknown): value is T =>
  list.some((item) => item.value === value);

export function normalizeGradient(value: unknown): GradientSettings {
  const source = value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
  const result: GradientSettings = { ...GRADIENT_DEFAULTS };
  for (const [key, range] of Object.entries(GRADIENT_RANGES)) {
    const item = source[key];
    if (typeof item === "number" && Number.isFinite(item)) {
      (result as unknown as Record<string, number>)[key] = clamp(item, range.min, range.max);
    }
  }
  if (oneOf(GRADIENT_STYLES, source.style)) result.style = source.style;
  if (oneOf(MOOD_OPTIONS, source.mood)) result.mood = source.mood;
  if (oneOf(HARMONY_OPTIONS, source.harmony)) result.harmony = source.harmony;
  if (oneOf(ASPECTS, source.aspect)) result.aspect = source.aspect;
  if (source.paletteSource === "auto" || source.paletteSource === "colors") result.paletteSource = source.paletteSource;
  if (typeof source.longSide === "number" && LONG_SIDES.includes(source.longSide)) result.longSide = source.longSide;
  result.colorCount = Math.round(result.colorCount);
  result.seedPalette = Math.round(result.seedPalette);
  result.seedLayout = Math.round(result.seedLayout);
  return result;
}

// ---------------------------------------------------------------- 乱数

/** 決まった乱数（mulberry32）。0 以上 1 未満。近いシードでも、似た列にならないよう、数回読み捨てる。 */
export function createRng(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) ^ 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 4; i++) next();
  return next;
}

const between = (rng: () => number, low: number, high: number) => low + (high - low) * rng();
const pick = <T>(rng: () => number, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];
function shuffled<T>(rng: () => number, list: readonly T[]): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** 新しいシード（ランダムボタン用）。 */
export const randomSeed = () => Math.floor(Math.random() * (MAX_SEED + 1));

// ---------------------------------------------------------------- 配色

interface MoodDefinition {
  /** OKLCH の明度・彩度の範囲 */
  l: [number, number];
  c: [number, number];
  /** 色相の帯（なければ、配色の調和から決める） */
  hues?: Array<[number, number]>;
  /** 明るい色・暗い色を 1 つずつ差し込む（締まり・抜けを作る） */
  anchors?: Array<"light" | "dark">;
}

const MOODS: Record<Exclude<Mood, "random">, MoodDefinition> = {
  pastel: { l: [0.8, 0.95], c: [0.035, 0.09], anchors: ["light"] },
  vivid: { l: [0.55, 0.82], c: [0.15, 0.26] },
  dusk: { l: [0.4, 0.86], c: [0.07, 0.17], hues: [[20, 60], [320, 350], [270, 300]], anchors: ["dark"] },
  neon: { l: [0.45, 0.82], c: [0.17, 0.3], hues: [[180, 215], [300, 345], [255, 285]], anchors: ["dark"] },
  earth: { l: [0.38, 0.82], c: [0.03, 0.09], hues: [[35, 110]] },
  muted: { l: [0.5, 0.86], c: [0.025, 0.07] },
  ocean: { l: [0.3, 0.88], c: [0.05, 0.15], hues: [[190, 265]], anchors: ["dark"] },
  forest: { l: [0.28, 0.84], c: [0.04, 0.12], hues: [[115, 175]], anchors: ["dark"] },
  mono: { l: [0.25, 0.95], c: [0.03, 0.12] },
};
const MOOD_NAMES = Object.keys(MOODS) as Array<Exclude<Mood, "random">>;

/** 調和ごとの、基準の色相からの差（度）。足りないぶんは、順に繰り返して、少しずらす。 */
const HARMONY_OFFSETS: Record<Exclude<Harmony, "auto">, number[]> = {
  analogous: [0, 28, -28, 56, -56, 84, -84, 112],
  complementary: [0, 180, 24, 204, -24, 156, 48, 228],
  triad: [0, 120, 240, 20, 140, 260, -20, 100],
  split: [0, 150, 210, 30, 180, 330, -30, 120],
};

export interface DesignColor {
  hex: string;
  l: number;
  c: number;
  h: number;
}

const toColor = (l: number, c: number, h: number): DesignColor => {
  const color = oklchColor(l, c, ((h % 360) + 360) % 360);
  return { hex: color.hex, l: color.l, c: color.c, h: color.h };
};

/**
 * 茶色（橙〜黄の色相で、低〜中の彩度・明度）に見える色か。
 * 暖色は、暗い・くすんでいると、鮮やかな橙・黄ではなく、茶色・黄土色・カーキに見える。
 */
export const isBrownish = (color: DesignColor): boolean =>
  color.h >= 25 && color.h < 112 && color.l >= 0.25 && color.l < 0.8 && color.c < 0.12 && color.c >= 0.02;

/**
 * 茶色に見える暖色を、別の色にする。
 * - 明るめ（L ≥ 0.66）で、雰囲気が鮮やかさを許すなら、彩度を上げて、橙・琥珀にする。
 * - それ以外は、色相を、紫寄りの赤（梅・バラ色）へ寄せる。明度は、そのまま。
 */
function avoidBrown(color: DesignColor, mood: MoodDefinition, rng: () => number): DesignColor {
  if (!isBrownish(color)) return color;
  if (color.l >= 0.66 && mood.c[1] >= 0.12) return toColor(color.l, between(rng, 0.125, 0.15), color.h);
  return toColor(color.l, Math.max(color.c, Math.min(0.09, mood.c[1])), 340 + between(rng, -8, 8));
}

/** OKLab の 2 色の距離 */
function labDistance(a: DesignColor, b: DesignColor): number {
  const ax = a.c * Math.cos(a.h * Math.PI / 180), ay = a.c * Math.sin(a.h * Math.PI / 180);
  const bx = b.c * Math.cos(b.h * Math.PI / 180), by = b.c * Math.sin(b.h * Math.PI / 180);
  return Math.hypot(a.l - b.l, ax - bx, ay - by);
}

/** この雰囲気（おまかせなら、シードから選ぶ）。 */
/** おまかせのとき、見栄えのよい雰囲気を選びやすくする重み（くすんだ色は控えめ。アースは、選んだときだけ）。 */
const MOOD_WEIGHTS: Record<Exclude<Mood, "random">, number> = {
  pastel: 3,
  vivid: 3,
  dusk: 3,
  neon: 2,
  ocean: 3,
  forest: 2,
  mono: 2,
  earth: 0,
  muted: 1,
};
export function resolveMood(seed: number, mood: Mood): Exclude<Mood, "random"> {
  if (mood !== "random") return mood;
  return pick(createRng(seed ^ 0x51ed), MOOD_NAMES.flatMap((name) => Array(MOOD_WEIGHTS[name]).fill(name)));
}

/**
 * 調和のとれた配色を作る。
 * 明度を範囲いっぱいに散らし（のっぺりしない）、彩度は明度の両端で控えめにし（濁らない）、
 * 色どうしが近すぎるときは、振り直す。
 */
export function generatePalette(
  seed: number,
  options: { mood: Mood; harmony: Harmony; count: number },
): DesignColor[] {
  const count = clamp(Math.round(options.count), 2, MAX_COLORS);
  const moodName = resolveMood(seed, options.mood);
  const mood = MOODS[moodName];
  let best: DesignColor[] = [];
  let bestSeparation = -1;
  // 色どうしが近すぎる配色は、シードから決まる別の候補に差し替える（結果は、いつも同じ）
  for (let attempt = 0; attempt < 12; attempt++) {
    const rng = createRng(seed * 31 + attempt * 7919);
    const harmony = options.harmony === "auto"
      ? pick(rng, ["analogous", "complementary", "complementary", "triad", "split", "split"] as const)
      : options.harmony;
    const baseHue = between(rng, 0, 360);
    const offsets = HARMONY_OFFSETS[harmony];
    const lightnesses = shuffled(rng, Array.from({ length: count }, (_, i) =>
      mood.l[0] + (mood.l[1] - mood.l[0]) * ((i + rng() * 0.8 + 0.1) / count)));
    const colors: DesignColor[] = lightnesses.map((l, i) => {
      let hue: number;
      if (mood.hues) {
        // 雰囲気の色相の帯から、色ごとに選ぶ（最初は、帯を順に使って、バラエティを出す）
        const band = mood.hues[(i + Math.floor(rng() * mood.hues.length)) % mood.hues.length];
        hue = between(rng, band[0], band[1]);
      } else if (moodName === "mono") {
        hue = baseHue + between(rng, -8, 8);
      } else {
        hue = baseHue + offsets[i % offsets.length] + between(rng, -10, 10);
      }
      // 明度の両端ほど、彩度を抑える
      const edge = clamp(1.25 - Math.abs(l - 0.65) * 1.7, 0.4, 1);
      return toColor(l, between(rng, mood.c[0], mood.c[1]) * edge, hue);
    });
    // 茶色・黄土色を避ける（アース以外）。
    if (moodName !== "earth") {
      for (let i = 0; i < colors.length; i++) colors[i] = avoidBrown(colors[i], mood, rng);
    }
    // 暗い色・明るい色を差し込む（いちばん近い明度の色と入れ替える）
    for (const anchor of mood.anchors ?? []) {
      if (count < 3) break;
      const index = colors.reduce(
        (found, color, i) => (anchor === "dark" ? color.l < colors[found].l : color.l > colors[found].l) ? i : found,
        0,
      );
      const hue = colors[index].h;
      // 暗い色は、暖色なら、紺〜紫へ寄せる（茶色・オリーブ色の暗がりを避ける）。灰色にならない程度に、色味を持たせる。
      const darkHue = hue >= 20 && hue <= 115 ? 275 + between(rng, -15, 15) : hue;
      colors[index] = anchor === "dark"
        ? toColor(between(rng, 0.18, 0.3), between(rng, 0.04, 0.085), darkHue)
        : toColor(between(rng, 0.94, 0.98), between(rng, 0.008, 0.025), hue);
    }
    let separation = Infinity;
    for (let i = 0; i < colors.length; i++) {
      for (let j = i + 1; j < colors.length; j++) separation = Math.min(separation, labDistance(colors[i], colors[j]));
    }
    if (separation > bestSeparation) {
      best = colors;
      bestSeparation = separation;
    }
    if (separation >= 0.07) break;
  }
  return best;
}

// ---------------------------------------------------------------- レイアウト

export interface MeshPoint {
  /** 画像に対する位置（0〜1、y は下向き。少し外にはみ出すことがある） */
  x: number;
  y: number;
  weight: number;
  /** `colors` の番号 */
  color: number;
}

export interface GradientDesign {
  /** 使う順に並べた色（リニア・ラジアル・コニック・フローは、この順に色が並ぶ） */
  colors: DesignColor[];
  points: MeshPoint[];
  warpSeed: [number, number];
  /** ぼかしの向き（度）。シードから決まる向きに、回転を足したもの */
  angle: number;
  center: [number, number];
}

export const aspectRatio = (aspect: AspectId): number => {
  const found = ASPECTS.find((item) => item.value === aspect) ?? ASPECTS[0];
  return found.width / found.height;
};

/** 出力の大きさ（長辺を `longSide` にする）。 */
export function outputSize(aspect: AspectId, longSide: number): { width: number; height: number } {
  const ratio = aspectRatio(aspect);
  return ratio >= 1
    ? { width: longSide, height: Math.max(1, Math.round(longSide / ratio)) }
    : { width: Math.max(1, Math.round(longSide * ratio)), height: longSide };
}

/** 色の並べ方: 明るさ順 / 色相順 / ばらばら。シードから選ぶ。 */
function orderColors(rng: () => number, colors: DesignColor[]): DesignColor[] {
  const roll = rng();
  if (roll < 0.55) {
    const sorted = [...colors].sort((a, b) => a.l - b.l);
    return rng() < 0.5 ? sorted.reverse() : sorted;
  }
  if (roll < 0.8) {
    const sorted = [...colors].sort((a, b) => a.h - b.h);
    const start = Math.floor(rng() * sorted.length);
    return [...sorted.slice(start), ...sorted.slice(0, start)];
  }
  return shuffled(rng, colors);
}

/** メッシュの点を、重ならないように置く（候補をいくつか試して、いちばん離れたものを選ぶ）。 */
function placePoints(rng: () => number, count: number, aspect: number): Array<{ x: number; y: number }> {
  const spacing = 0.55 * Math.sqrt(aspect / count);
  const placed: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < count; i++) {
    let best = { x: 0.5, y: 0.5 };
    let bestDistance = -1;
    for (let attempt = 0; attempt < 40; attempt++) {
      const candidate = { x: between(rng, -0.12, 1.12), y: between(rng, -0.12, 1.12) };
      const nearest = placed.reduce(
        (min, other) => Math.min(min, Math.hypot((candidate.x - other.x) * aspect, candidate.y - other.y)),
        Infinity,
      );
      if (nearest > bestDistance) {
        best = candidate;
        bestDistance = nearest;
      }
      if (nearest >= spacing) break;
    }
    placed.push(best);
  }
  return placed;
}

/** Colors ツールのスウォッチ（OKLCH）から、使う色を作る。2 色に満たなければ undefined。 */
export function swatchesToColors(swatches: Array<{ l: number; c: number; h: number }>): DesignColor[] | undefined {
  const colors = swatches
    .filter((item) => Number.isFinite(item.l) && Number.isFinite(item.c) && Number.isFinite(item.h))
    .slice(0, MAX_COLORS)
    .map((item) => toColor(item.l, item.c, item.h));
  return colors.length >= 2 ? colors : undefined;
}

/** この設定の配色（Colors のスウォッチを使うときは、それ。使えなければ、自動）。 */
export function paletteFor(settings: GradientSettings, swatches?: DesignColor[]): DesignColor[] {
  if (settings.paletteSource === "colors" && swatches) return swatches;
  return generatePalette(settings.seedPalette, {
    mood: settings.mood,
    harmony: settings.harmony,
    count: settings.colorCount,
  });
}

/**
 * ラジアル・コニックの中心。コニックの中心は、色が 1 点に集まる特異点なので、ときどき画面の外へ置いて隠す。
 * ラジアルも、ときどき外に置くと、片側から広がる大きな光になる。
 */
function pickCenter(rng: () => number, style: GradientStyle): [number, number] {
  if (style === "conic" || style === "radial") {
    const outside = rng() < (style === "conic" ? 0.7 : 0.35);
    if (outside) {
      // 画面の外のどこか（4 辺のいずれかの外側）
      const side = Math.floor(rng() * 4);
      const along = between(rng, -0.1, 1.1);
      const away = between(rng, style === "conic" ? 0.12 : 0.08, style === "conic" ? 0.5 : 0.35);
      return side === 0 ? [along, -away] : side === 1 ? [along, 1 + away] : side === 2 ? [-away, along] : [1 + away, along];
    }
    return [between(rng, 0.25, 0.75), between(rng, 0.25, 0.75)];
  }
  return [between(rng, 0.25, 0.75), between(rng, 0.25, 0.75)];
}

export function designFor(settings: GradientSettings, swatches?: DesignColor[]): GradientDesign {
  const palette = paletteFor(settings, swatches);
  const rng = createRng(settings.seedLayout * 17 + 5);
  const ratio = aspectRatio(settings.aspect);
  const angle = (rng() * 360 + settings.rotation) % 360;
  const center = pickCenter(rng, settings.style);
  const warpSeed: [number, number] = [between(rng, 0, 100), between(rng, 0, 100)];

  if (settings.style === "mesh") {
    // メッシュ: 色ごとに 1 点以上。余りの点は、ランダムな色を、小さめの重みで足す。
    const colors = shuffled(rng, palette);
    const extra = rng() < 0.5 ? 0 : 1 + Math.floor(rng() * 2);
    const total = Math.min(MAX_COLORS, colors.length + extra);
    const positions = placePoints(rng, total, ratio);
    const points: MeshPoint[] = positions.map((position, i) => ({
      ...position,
      weight: i < colors.length ? between(rng, 0.8, 1.5) : between(rng, 0.4, 0.9),
      color: i < colors.length ? i : Math.floor(rng() * colors.length),
    }));
    return { colors, points, warpSeed, angle, center };
  }
  return { colors: orderColors(rng, palette), points: [], warpSeed, angle, center };
}

/** 別案: 現在の設定のまま、シードだけ変えたもの（`batch` を変えると、別の組になる）。 */
export function variantSettings(settings: GradientSettings, batch: number, index: number): GradientSettings {
  const rng = createRng(batch * 1009 + index * 9176 + 3);
  return {
    ...settings,
    seedPalette: Math.floor(rng() * (MAX_SEED + 1)),
    seedLayout: Math.floor(rng() * (MAX_SEED + 1)),
  };
}

// ---------------------------------------------------------------- シェーダーに渡す値

const STYLE_INDEX: Record<GradientStyle, number> = { mesh: 0, flow: 1, linear: 2, radial: 3, conic: 4 };
const WARP_FACTOR: Record<GradientStyle, number> = { mesh: 0.5, flow: 1, linear: 1, radial: 0.3, conic: 0.5 };

/** シェーダーの uniform（OKLab の色は、a = c·cos h、b = c·sin h）。 */
export function gradientUniforms(settings: GradientSettings, design: GradientDesign, width: number, height: number) {
  const labs = new Array<number>(MAX_COLORS * 3).fill(0);
  design.colors.slice(0, MAX_COLORS).forEach((color, i) => {
    const radians = color.h * Math.PI / 180;
    labs[i * 3] = color.l;
    labs[i * 3 + 1] = color.c * Math.cos(radians);
    labs[i * 3 + 2] = color.c * Math.sin(radians);
  });
  const points = new Array<number>(MAX_COLORS * 4).fill(0);
  design.points.slice(0, MAX_COLORS).forEach((point, i) => {
    points[i * 4] = point.x;
    points[i * 4 + 1] = point.y;
    points[i * 4 + 2] = point.weight;
    points[i * 4 + 3] = point.color;
  });
  const longSide = Math.max(width, height);
  return {
    style: STYLE_INDEX[settings.style],
    aspect: width / height,
    count: Math.min(MAX_COLORS, design.colors.length),
    labs,
    pointCount: Math.min(MAX_COLORS, design.points.length),
    points,
    warpSeed: design.warpSeed,
    /** ゆらぎの大きさ（高さを 1 とした長さ）。フローは、重ねて掛けるので、強めに見える */
    // メッシュ・コニックは控えめに、ラジアルはさらに控えめに（強いと、中心付近が星形に荒れる）
    warp: settings.warp / 100 * 0.45 * WARP_FACTOR[settings.style],
    /** ゆらぎの細かさ（高さあたりの波の数） */
    warpScale: 0.6 + settings.warpScale / 100 * 3.4,
    /** メッシュ: 距離の逆数のべき（小さいほど、なめらかに混ざる） */
    power: 4.2 - settings.smooth / 100 * 3.0,
    /** 線形に並べる色の、なめらかさ（0 = 直線的、1 = 色の切れ目をならす） */
    ease: settings.smooth / 100,
    angle: design.angle * Math.PI / 180,
    center: design.center,
    grain: settings.grain / 100 * 0.3,
    /** 粒の大きさ（出力のピクセル）。1920px の画像での大きさを、出力の大きさに合わせる */
    grainSize: Math.max(1, settings.grainSize * longSide / 1920),
    grainColor: settings.grainColor / 100,
  };
}
