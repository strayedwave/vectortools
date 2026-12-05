// Blur ツールの設定と、シェーダーに渡す値の計算（描画に依存しない部分）。

export type BlurMode = "gaussian" | "lens" | "motion" | "zoom" | "spin" | "focus" | "glow";
export type BlurQuality = "standard" | "high" | "max";
export type MaskShape = "none" | "band" | "circle";
export type DitherType = "none" | "blue" | "bayer" | "halftone" | "random" | "diffusion";
export type DitherColor = "color" | "mono" | "palette";

export const BLUR_MODES: Array<{ value: BlurMode; label: string }> = [
  { value: "gaussian", label: "ガウス" },
  { value: "lens", label: "レンズ" },
  { value: "motion", label: "モーション" },
  { value: "zoom", label: "ズーム" },
  { value: "spin", label: "回転" },
  { value: "focus", label: "チルトシフト" },
  { value: "glow", label: "グロー" },
];

export const MASK_SHAPES: Array<{ value: MaskShape; label: string }> = [
  { value: "none", label: "なし" },
  { value: "band", label: "帯" },
  { value: "circle", label: "円" },
];

export const DITHER_TYPES: Array<{ value: DitherType; label: string }> = [
  { value: "none", label: "なし" },
  { value: "blue", label: "ブルーノイズ" },
  { value: "bayer", label: "ベイヤー" },
  { value: "halftone", label: "網点" },
  { value: "diffusion", label: "誤差拡散" },
  { value: "random", label: "ランダム" },
];

/** 絞り羽根の枚数（0 は円）。 */
export const BLADE_CHOICES = [0, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => ({
  value: String(value),
  label: value === 0 ? "円" : `${value}角形`,
}));

/** 減色パレット（sRGB）。 */
/**
 * 減色パレット（sRGB）。`ramp` が true のものは、暗い色から明るい色へ順に並んだ段階的なパレット。
 * 画像の「明るさ」だけを、段階に割り当てる（色相の違う画像でも、きれいにディザできる）。
 * false のものは、RGB で最も近い色を探す。
 */
export const PALETTES: Array<{ value: string; label: string; colors: string[]; ramp: boolean }> = [
  { value: "gameboy", label: "レトロゲーム風（緑）", colors: ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"], ramp: true },
  { value: "pocket", label: "レトロゲーム風（白黒）", colors: ["#000000", "#555555", "#aaaaaa", "#ffffff"], ramp: true },
  { value: "bw", label: "白黒", colors: ["#000000", "#ffffff"], ramp: true },
  { value: "sepia", label: "セピア", colors: ["#1b1008", "#6b4a2b", "#c19a6b", "#f3e5c8"], ramp: true },
  { value: "cga", label: "CGA", colors: ["#000000", "#55ffff", "#ff55ff", "#ffffff"], ramp: false },
  {
    value: "pico8",
    label: "PICO-8",
    ramp: false,
    colors: [
      "#000000", "#1d2b53", "#7e2553", "#008751", "#ab5236", "#5f574f", "#c2c3c7", "#fff1e8",
      "#ff004d", "#ffa300", "#ffec27", "#00e436", "#29adff", "#83769c", "#ff77a8", "#ffccaa",
    ],
  },
];
export const MAX_PALETTE_COLORS = 16;

/** 1 パスで集めるサンプル数。 */
export const SAMPLES_PER_PASS = 64;
/** 重ねるパスの数（画質）。多いほど、円盤や縁が滑らかになる。 */
export const QUALITY_PASSES: Record<BlurQuality, number> = {
  standard: 12,
  high: 32,
  max: 96,
};

export interface BlurSettings {
  mode: BlurMode;
  /** ぼかしの半径（画像の長辺に対する %）。ガウス・レンズ・チルトシフト・グロー */
  radius: number;
  /** モーションぼかしの長さ（長辺に対する %） */
  length: number;
  /** モーションの向き（度） */
  angle: number;
  /** 放射ぼかしの強さ（%）、回転ぼかしの回転量（度）、グローの強さ（%） */
  strength: number;
  sweep: number;
  glow: number;
  /** 放射・回転の中心（画像に対する %） */
  centerX: number;
  centerY: number;
  /** 絞り羽根の枚数（0 = 円）と向き（度） */
  blades: number;
  bladeRotation: number;
  /** 縁を強める（%）。0 は均一、大きいほど輪の縁が目立つ（玉ボケ） */
  edge: number;
  /** 明るい部分の強調（%）と、強調を始める明るさ（%）。グローでは、グローにする明るさ */
  highlight: number;
  threshold: number;
  /** 色収差（%）。赤・青でぼけの大きさを変える */
  fringe: number;
  /** 範囲: ぼかす場所を、帯や円で決める。ピントが合う範囲（中心の位置・向き・広さ・ぼけ始めの幅）と、反転 */
  maskShape: MaskShape;
  maskX: number;
  maskY: number;
  maskAngle: number;
  maskSize: number;
  maskFeather: number;
  maskInvert: boolean;
  /** グレイン（フィルムの粒状）の強さ（%）、粒の大きさ（画像のピクセル）、色ノイズの割合（%。0 はモノクロ） */
  grain: number;
  grainSize: number;
  grainColor: number;
  /** ディザ: 方式、各色の階調数、ドットの大きさ（画像のピクセル）、色の扱い、減色パレット */
  ditherType: DitherType;
  levels: number;
  ditherSize: number;
  ditherColor: DitherColor;
  palette: string;
  /** 走査線: 暗くする強さ（%）と、線の間隔（画像のピクセル） */
  scan: number;
  scanPeriod: number;
  quality: BlurQuality;
}

export const BLUR_DEFAULTS: BlurSettings = {
  mode: "gaussian",
  radius: 1.5,
  length: 4,
  angle: 0,
  strength: 20,
  sweep: 10,
  glow: 80,
  centerX: 50,
  centerY: 50,
  blades: 0,
  bladeRotation: 0,
  edge: 0,
  highlight: 40,
  threshold: 80,
  fringe: 0,
  maskShape: "none",
  maskX: 50,
  maskY: 50,
  maskAngle: 0,
  maskSize: 20,
  maskFeather: 50,
  maskInvert: false,
  grain: 0,
  grainSize: 1,
  grainColor: 0,
  ditherType: "none",
  levels: 4,
  ditherSize: 1,
  ditherColor: "color",
  palette: "gameboy",
  scan: 0,
  scanPeriod: 4,
  quality: "standard",
};

/** 各項目の範囲（スライダーと、保存値の検証で共有する）。 */
export const BLUR_RANGES = {
  radius: { min: 0, max: 10, step: 0.05 },
  length: { min: 0, max: 20, step: 0.1 },
  angle: { min: 0, max: 180, step: 1 },
  strength: { min: 0, max: 100, step: 1 },
  sweep: { min: 0, max: 90, step: 0.5 },
  glow: { min: 0, max: 300, step: 1 },
  centerX: { min: 0, max: 100, step: 0.5 },
  centerY: { min: 0, max: 100, step: 0.5 },
  bladeRotation: { min: 0, max: 360, step: 1 },
  edge: { min: 0, max: 100, step: 1 },
  highlight: { min: 0, max: 100, step: 1 },
  threshold: { min: 0, max: 98, step: 1 },
  fringe: { min: 0, max: 100, step: 1 },
  maskX: { min: 0, max: 100, step: 0.5 },
  maskY: { min: 0, max: 100, step: 0.5 },
  maskAngle: { min: 0, max: 180, step: 1 },
  maskSize: { min: 0, max: 90, step: 1 },
  maskFeather: { min: 0, max: 100, step: 1 },
  grain: { min: 0, max: 100, step: 1 },
  grainSize: { min: 0.5, max: 8, step: 0.1 },
  grainColor: { min: 0, max: 100, step: 1 },
  levels: { min: 2, max: 16, step: 1 },
  ditherSize: { min: 1, max: 16, step: 1 },
  scan: { min: 0, max: 100, step: 1 },
  scanPeriod: { min: 2, max: 16, step: 1 },
} as const satisfies Record<string, { min: number; max: number; step: number }>;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const oneOf = <T extends string>(list: Array<{ value: T }>, value: unknown): value is T =>
  list.some((item) => item.value === value);

/** 保存値などの未検証の入力を、範囲内の設定にそろえる。 */
export function normalizeBlur(value: unknown): BlurSettings {
  const source = value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
  const result: BlurSettings = { ...BLUR_DEFAULTS };
  for (const [key, range] of Object.entries(BLUR_RANGES)) {
    const item = source[key];
    if (typeof item === "number" && Number.isFinite(item)) {
      (result as unknown as Record<string, number>)[key] = clamp(item, range.min, range.max);
    }
  }
  if (oneOf(BLUR_MODES, source.mode)) result.mode = source.mode;
  if (oneOf(MASK_SHAPES, source.maskShape)) result.maskShape = source.maskShape;
  if (oneOf(DITHER_TYPES, source.ditherType)) result.ditherType = source.ditherType;
  if (oneOf(PALETTES, source.palette)) result.palette = source.palette;
  if (source.ditherColor === "color" || source.ditherColor === "mono" || source.ditherColor === "palette") {
    result.ditherColor = source.ditherColor;
  }
  if (source.quality === "standard" || source.quality === "high" || source.quality === "max") {
    result.quality = source.quality;
  }
  if (typeof source.maskInvert === "boolean") result.maskInvert = source.maskInvert;
  result.levels = Math.round(result.levels);
  result.ditherSize = Math.round(result.ditherSize);
  result.scanPeriod = Math.round(result.scanPeriod);
  if (typeof source.blades === "number" && BLADE_CHOICES.some((c) => Number(c.value) === source.blades)) {
    result.blades = source.blades;
  }
  return result;
}

const MODE_INDEX: Record<BlurMode, number> = {
  gaussian: 0,
  lens: 1,
  motion: 2,
  zoom: 3,
  spin: 4,
  focus: 1, // チルトシフトは、レンズぼかしを、範囲で出し分けたもの
  glow: 5,
};
const MASK_INDEX: Record<MaskShape, number> = { none: 0, band: 1, circle: 2 };

/** この種類で、範囲（マスク）の「なし」を選べるか。チルトシフトは、範囲がなければ成り立たない。 */
export const canHaveNoMask = (mode: BlurMode) => mode !== "focus";

/** ぼかしの中心（ズーム・回転）を持つ種類。 */
export const hasCenter = (mode: BlurMode) => mode === "zoom" || mode === "spin";

/**
 * 範囲の中心（画像に対する %）。ズーム・回転では、ぼかしの中心と同じ点にする
 * （中心を動かすと、ピントが合う円・帯も一緒に動く）。
 */
export function effectiveMaskCenter(
  settings: Pick<BlurSettings, "mode" | "centerX" | "centerY" | "maskX" | "maskY">,
): [number, number] {
  return hasCenter(settings.mode) ? [settings.centerX, settings.centerY] : [settings.maskX, settings.maskY];
}

/** 実際に使う範囲の形（チルトシフトで「なし」のときは、帯）。 */
export const effectiveMaskShape = (settings: Pick<BlurSettings, "mode" | "maskShape">): MaskShape =>
  settings.mode === "focus" && settings.maskShape === "none" ? "band" : settings.maskShape;

/** ピントが合う範囲の端（対角線の半分に対する割合）。内側はぼかさず、外側は全部ぼかし、間でなだらかに変わる。 */
export function maskEdges(settings: Pick<BlurSettings, "maskSize" | "maskFeather">) {
  const inner = settings.maskSize / 100;
  return { inner, outer: inner + Math.max((settings.maskFeather / 100) * 0.6, 0.02) };
}

/**
 * 絞り（多角形）の縁までの距離を、頂点までの距離を 1 として返す。
 * `blades` が 3 未満なら円（常に 1）。シェーダーの `apertureScale` と同じ式。
 */
export function apertureScale(phi: number, blades: number, rotation: number): number {
  if (blades < 3) return 1;
  const sector = (2 * Math.PI) / blades;
  const local = (((phi - rotation) % sector) + sector) % sector;
  return Math.cos(Math.PI / blades) / Math.cos(local - Math.PI / blades);
}

const toLinear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const DEG = Math.PI / 180;

/** シェーダーの uniform に渡す値（長さはテクスチャのピクセル単位）。 */
export function blurUniforms(settings: BlurSettings, textureWidth: number, textureHeight: number) {
  const longSide = Math.max(textureWidth, textureHeight);
  const radius = settings.radius / 100 * longSide;
  const edges = maskEdges(settings);
  return {
    mode: MODE_INDEX[settings.mode],
    samples: SAMPLES_PER_PASS,
    /** ガウスとグローは標準偏差（半径の半分）。レンズは円の半径そのまま */
    radius: settings.mode === "gaussian" || settings.mode === "glow" ? radius / 2 : radius,
    length: settings.length / 100 * longSide,
    angle: settings.angle * DEG,
    strength: settings.strength / 100,
    sweep: settings.sweep * DEG,
    glow: settings.glow / 100,
    center: [settings.centerX / 100, settings.centerY / 100] as [number, number],
    blades: settings.blades,
    bladeRotation: settings.bladeRotation * DEG,
    edge: settings.edge / 100,
    highlight: settings.highlight / 100 * 15,
    threshold: toLinear(Math.min(0.98, settings.threshold / 100)),
    fringe: settings.fringe / 100,
    maskShape: MASK_INDEX[effectiveMaskShape(settings)],
    maskCenter: effectiveMaskCenter(settings).map((value) => value / 100) as [number, number],
    maskAngle: settings.maskAngle * DEG,
    maskInner: edges.inner,
    maskOuter: edges.outer,
    maskInvert: settings.maskInvert ? 1 : 0,
  };
}

/**
 * ぼかしの計算結果を決める項目だけの鍵。ノイズ・ディザだけが変わったときは、鍵が変わらない
 * （累積したぼかしを捨てずに、仕上げだけをやり直せる）。使われない項目の変更でも、変わらない。
 */
export function blurKey(settings: BlurSettings, textureWidth: number, textureHeight: number): string {
  const v = blurUniforms(settings, textureWidth, textureHeight);
  const lens = [v.radius, v.blades, settings.blades >= 3 ? v.bladeRotation : 0, v.edge, v.highlight, v.threshold, v.fringe];
  const byMode: Record<BlurMode, unknown[]> = {
    gaussian: [v.radius],
    lens,
    motion: [v.length, v.angle],
    zoom: [v.strength, v.center],
    spin: [v.sweep, v.center],
    focus: lens,
    glow: [v.radius, v.glow, v.threshold],
  };
  const mask = v.maskShape === 0
    ? [0]
    : [v.maskShape, v.maskCenter, v.maskShape === 1 ? v.maskAngle : 0, v.maskInner, v.maskOuter, v.maskInvert];
  return JSON.stringify([settings.mode, settings.quality, ...byMode[settings.mode], mask]);
}

const DITHER_INDEX: Record<DitherType, number> = { none: 0, bayer: 1, blue: 2, random: 3, halftone: 4, diffusion: 5 };
const COLOR_INDEX: Record<DitherColor, number> = { color: 0, mono: 1, palette: 2 };

const hexToRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/**
 * ノイズ・ディザ・走査線の uniform。長さは、出力（canvas）のピクセル単位。
 * プレビューは縮小して描くので、画像のピクセルでの大きさを、出力の縮尺に合わせる。
 */
export function postUniforms(settings: BlurSettings, outputWidth: number, imageWidth: number) {
  const scale = outputWidth / imageWidth;
  const palette = PALETTES.find((item) => item.value === settings.palette) ?? PALETTES[0];
  const colors = palette.colors.slice(0, MAX_PALETTE_COLORS).flatMap(hexToRgb);
  return {
    /** 加える揺れの振幅（0〜1）。強さ 100% で ±0.35 */
    grain: settings.grain / 100 * 0.35,
    grainSize: Math.max(0.5, settings.grainSize * scale),
    grainColor: settings.grainColor / 100,
    dither: DITHER_INDEX[settings.ditherType],
    levels: settings.levels,
    ditherSize: Math.max(1, Math.round(settings.ditherSize * scale)),
    colorMode: COLOR_INDEX[settings.ditherColor],
    palette: colors.concat(new Array(MAX_PALETTE_COLORS * 3 - colors.length).fill(0)),
    paletteSize: palette.colors.length,
    paletteRamp: palette.ramp ? 1 : 0,
    /** 走査線: 暗くする強さ（0〜1）と、線の間隔（出力のピクセル） */
    scan: settings.scan / 100,
    scanPeriod: Math.max(2, settings.scanPeriod * scale),
  };
}

/**
 * 標準のプリセット。`settings` に書かなかった項目は、初期値になる（`presetSettings`）。
 * 長さ・半径は画像の長辺に対する % なので、画像の大きさによらず、同じ見た目になる。
 */
export const BLUR_PRESETS: Array<{ id: string; name: string; settings: Partial<BlurSettings> }> = [
  { id: "soft", name: "やわらかいぼかし", settings: { mode: "gaussian", radius: 2 } },
  {
    id: "night-bokeh",
    name: "夜景の玉ボケ",
    settings: { mode: "lens", radius: 1.8, edge: 35, highlight: 60, threshold: 75, fringe: 10, quality: "high" },
  },
  {
    id: "hex-bokeh",
    name: "六角形のボケ",
    settings: { mode: "lens", radius: 1.8, blades: 6, bladeRotation: 15, edge: 25, highlight: 50, threshold: 78 },
  },
  { id: "pan", name: "流し撮り", settings: { mode: "motion", length: 8, angle: 0 } },
  {
    id: "speed",
    name: "スピード感",
    settings: {
      mode: "zoom", strength: 35, maskShape: "circle", maskSize: 14, maskFeather: 70, quality: "high",
    },
  },
  {
    id: "swirl",
    name: "渦",
    settings: { mode: "spin", sweep: 22, maskShape: "circle", maskSize: 10, maskFeather: 80, quality: "high" },
  },
  {
    id: "miniature",
    name: "ミニチュア",
    settings: {
      mode: "focus", radius: 2.6, maskShape: "band", maskSize: 12, maskFeather: 65, highlight: 30, quality: "high",
    },
  },
  {
    id: "dreamy",
    name: "夢のようなグロー",
    settings: { mode: "glow", radius: 2.6, glow: 130, threshold: 62, quality: "high" },
  },
  {
    id: "film",
    name: "フィルムの粒状",
    settings: { mode: "gaussian", radius: 0.2, grain: 45, grainSize: 1.2, grainColor: 25 },
  },
  {
    id: "crt",
    name: "ブラウン管",
    settings: { mode: "gaussian", radius: 0.3, fringe: 0, scan: 45, scanPeriod: 3, grain: 18, grainSize: 1 },
  },
  {
    id: "gameboy",
    name: "レトロゲーム風",
    settings: {
      mode: "gaussian", radius: 0.3, ditherType: "diffusion", ditherColor: "palette", palette: "gameboy",
      ditherSize: 2,
    },
  },
  {
    id: "newspaper",
    name: "新聞の網点",
    settings: { mode: "gaussian", radius: 0.3, ditherType: "halftone", ditherColor: "mono", levels: 2, ditherSize: 7 },
  },
  {
    id: "one-bit",
    name: "1ビット",
    settings: { mode: "gaussian", radius: 0.2, ditherType: "blue", ditherColor: "mono", levels: 2, ditherSize: 1 },
  },
];

/** プリセットの設定を、初期値の上に重ねて、完全な設定にする。 */
export function presetSettings(preset: { settings: Partial<BlurSettings> }): BlurSettings {
  return normalizeBlur({ ...BLUR_DEFAULTS, ...preset.settings });
}

/** プレビュー用の、出力の大きさ（長辺をこの値までに収める）。 */
export function previewSize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
