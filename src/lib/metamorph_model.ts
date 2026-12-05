// Metamorph ツールの設定・形の生成・SVG の組み立て（描画に依存しない部分）。
// 中心の円と、そのまわりの「こぶ」の円を、なめらかにつなげて（メタボールのように）、1 本のパスにする。
// すべて「シード（乱数の種）」から決まる。同じシードと設定なら、いつでも同じ形になる。
import { createRng } from "./gradient_model";

export interface MetamorphSettings {
  seed: number;
  /** こぶの数 */
  lobes: number;
  /** でこぼこ（こぶの出っ張り、%） */
  bump: number;
  /** なめらかさ（こぶのつなぎ目の丸さ、%） */
  smooth: number;
  /** 伸び（細長さ、%） */
  stretch: number;
  /** 回転（度） */
  rotation: number;
  /** 塗りの色（#rrggbb） */
  color: string;
  /** 書き出しの長辺（px） */
  size: number;
}

export const METAMORPH_DEFAULTS: MetamorphSettings = {
  seed: 1206,
  lobes: 5,
  bump: 65,
  smooth: 45,
  stretch: 35,
  rotation: 0,
  color: "#7b73ff",
  size: 800,
};

export const METAMORPH_RANGES = {
  seed: { min: 0, max: 999999, step: 1 },
  lobes: { min: 3, max: 9, step: 1 },
  bump: { min: 0, max: 100, step: 1 },
  smooth: { min: 0, max: 100, step: 1 },
  stretch: { min: 0, max: 100, step: 1 },
  rotation: { min: 0, max: 360, step: 1 },
  size: { min: 64, max: 4096, step: 1 },
} as const satisfies Record<string, { min: number; max: number; step: number }>;

export const METAMORPH_COLORS = ["#7b73ff", "#ff5fa2", "#a812c4", "#3ee68f", "#12a8b8", "#ffd84d", "#ffffff", "#000000"];

export function normalizeMetamorph(value: unknown): MetamorphSettings {
  const source = value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
  const result: MetamorphSettings = { ...METAMORPH_DEFAULTS };
  for (const [key, range] of Object.entries(METAMORPH_RANGES)) {
    const item = source[key];
    if (typeof item === "number" && Number.isFinite(item)) {
      (result as unknown as Record<string, number>)[key] = Math.round(Math.min(range.max, Math.max(range.min, item)));
    }
  }
  if (typeof source.color === "string" && /^#[0-9a-f]{6}$/i.test(source.color)) {
    result.color = source.color.toLowerCase();
  }
  return result;
}

type Point = [number, number];
interface Circle {
  x: number;
  y: number;
  r: number;
}

/** 中心の円の半径 */
const CORE = 0.82;

/** 中心の円と、角度をほぼ等分して置くこぶの円。 */
function circlesFor(settings: MetamorphSettings, rng: () => number): Circle[] {
  const between = (low: number, high: number) => low + (high - low) * rng();
  const circles: Circle[] = [{ x: 0, y: 0, r: CORE }];
  const offset = between(0, Math.PI * 2);
  const bump = settings.bump / 100;
  for (let i = 0; i < settings.lobes; i++) {
    const angle = offset + (i + between(-0.3, 0.3)) / settings.lobes * Math.PI * 2;
    const r = between(0.46, 0.7);
    // こぶの先端の位置。中心からは離しすぎず、必ず中心の円と重ねる。
    const reach = 1 + bump * between(0.2, 1.1);
    const away = Math.min(reach - r, CORE + r * 0.5);
    circles.push({ x: Math.cos(angle) * away, y: Math.sin(angle) * away, r });
  }
  return circles;
}

/** 円どうしをなめらかにつなげた距離（負なら内側）。k が大きいほど、つなぎ目が丸くなる。 */
function distance(circles: Circle[], x: number, y: number, k: number): number {
  let sum = 0;
  for (const circle of circles) sum += Math.exp(-(Math.hypot(x - circle.x, y - circle.y) - circle.r) / k);
  return -k * Math.log(sum);
}

const RAYS = 360;
/** ならすときの、輪郭の点の数 */
const SAMPLES = 240;

/** 中心から放射状に調べた、いちばん外側の輪郭。放射状なので、線が交差することはない。 */
function outline(circles: Circle[], k: number): Point[] {
  const outer = circles.reduce((max, c) => Math.max(max, Math.hypot(c.x, c.y) + c.r), 0)
    + k * Math.log(circles.length) + 0.1;
  const step = 0.04;
  return Array.from({ length: RAYS }, (_, i) => {
    const angle = i / RAYS * Math.PI * 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let high = outer;
    let low = outer - step;
    while (low > 0 && distance(circles, cos * low, sin * low, k) > 0) {
      high = low;
      low -= step;
    }
    for (let n = 0; n < 20; n++) {
      const mid = (low + high) / 2;
      if (distance(circles, cos * mid, sin * mid, k) > 0) high = mid;
      else low = mid;
    }
    return [cos * low, sin * low];
  });
}

/** 閉じた折れ線を、長さで等分した `count` 点にする（貼り付けた先で編集しやすい点の数にする）。 */
function resample(points: Point[], count: number): Point[] {
  const lengths = points.map((p, i) => {
    const q = points[(i + 1) % points.length];
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  });
  const spacing = lengths.reduce((sum, length) => sum + length, 0) / count;
  const result: Point[] = [];
  let walked = 0;
  for (let i = 0; i < points.length && result.length < count; i++) {
    const p = points[i], q = points[(i + 1) % points.length];
    while (result.length < count && result.length * spacing <= walked + lengths[i]) {
      const t = lengths[i] ? (result.length * spacing - walked) / lengths[i] : 0;
      result.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
    walked += lengths[i];
  }
  return result;
}

/** [始点, 制御点1, 制御点2, 終点] */
export type Segment = [Point, Point, Point, Point];

/**
 * 閉じた折れ線を、ガウス分布の重みで、周りの点と平均する（`sigma` は点の数）。
 * こぶのつなぎ目の小さな波打ちや、角をならす。
 */
function soften(points: Point[], sigma: number): Point[] {
  const radius = Math.ceil(sigma * 3);
  const weights = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const n = points.length;
  return points.map((_, i) => {
    let x = 0, y = 0;
    weights.forEach((weight, j) => {
      const [px, py] = points[(i + j - radius + n) % n];
      x += px * weight;
      y += py * weight;
    });
    return [x / total, y / total];
  });
}

/**
 * 点を通る閉じた曲線（周期 3 次スプラインを 3 次ベジェにしたもの）。
 * 点の前後で、接線だけでなく曲率もつながる。
 */
function curves(points: Point[]): Segment[] {
  const n = points.length;
  const at = <T>(list: T[], i: number) => list[(i + n) % n];
  // 各点の接線 D は D[i-1] + 4 D[i] + D[i+1] = 3 (P[i+1] - P[i-1]) の解。繰り返すと、すぐに収束する。
  const tangents = points.map((): Point => [0, 0]);
  for (let pass = 0; pass < 32; pass++) {
    for (let i = 0; i < n; i++) {
      for (const axis of [0, 1]) {
        tangents[i][axis] = (3 * (at(points, i + 1)[axis] - at(points, i - 1)[axis])
          - at(tangents, i - 1)[axis] - at(tangents, i + 1)[axis]) / 4;
      }
    }
  }
  return points.map((p, i) => {
    const q = at(points, i + 1), d = tangents[i], e = at(tangents, i + 1);
    return [p, [p[0] + d[0] / 3, p[1] + d[1] / 3], [q[0] - e[0] / 3, q[1] - e[1] / 3], q];
  });
}

function bounds(segments: Segment[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [a, b, c, d] of segments) {
    for (let i = 0; i < 32; i++) {
      const t = i / 32, u = 1 - t;
      const x = u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0];
      const y = u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1];
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, minY, width: maxX - minX, height: maxY - minY };
}

export interface MetamorphShape {
  /** 形にぴったりの大きさ（px、長辺が `size`） */
  width: number;
  height: number;
  path: string;
  segments: Segment[];
}

export function metamorphShape(settings: MetamorphSettings): MetamorphShape {
  const rng = createRng(settings.seed);
  const circles = circlesFor(settings, rng);
  const k = 0.02 + settings.smooth / 100 * 0.2;
  // 伸び: 横に引き伸ばして、シードで決まる向きに回す。
  const stretch = 1 + settings.stretch / 100 * 0.6;
  const angle = rng() * Math.PI + settings.rotation * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  // ならす幅（輪郭の長さに対する割合）。なめらかさに合わせて広げる。
  const softness = 0.018 + settings.smooth / 100 * 0.01;
  const contour = soften(resample(outline(circles, k), SAMPLES), SAMPLES * softness);
  const anchors = resample(contour, 16 + settings.lobes * 2)
    .map(([x, y]): Point => [x * stretch * cos - y * sin, x * stretch * sin + y * cos]);
  const raw = curves(anchors);
  const box = bounds(raw);
  const scale = settings.size / Math.max(box.width, box.height);
  const place = ([x, y]: Point): Point => [(x - box.minX) * scale, (y - box.minY) * scale];
  const segments = raw.map((segment) => segment.map(place) as Segment);
  const text = ([x, y]: Point) => `${Number(x.toFixed(2))} ${Number(y.toFixed(2))}`;
  return {
    width: Math.max(1, Math.round(box.width * scale)),
    height: Math.max(1, Math.round(box.height * scale)),
    path: `M${text(segments[0][0])}${segments.map(([, b, c, d]) => `C${text(b)} ${text(c)} ${text(d)}`).join("")}Z`,
    segments,
  };
}

export function metamorphSvg(shape: MetamorphShape, color: string): string {
  const { width, height, path } = shape;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<path fill="${color}" d="${path}"/></svg>`;
}

/** ランダムに決める値。なめらかさも振って、くびれのある形と、丸い形が混ざるようにする。 */
export function randomForm(rng: () => number = Math.random): Pick<MetamorphSettings, "seed" | "smooth"> {
  const pick = ({ min, max }: { min: number; max: number }) => min + Math.floor(rng() * (max - min + 1));
  return { seed: pick(METAMORPH_RANGES.seed), smooth: pick(METAMORPH_RANGES.smooth) };
}

/** 別案: シードとなめらかさを変えたもの（`batch` を変えると、別の組になる）。ほかの設定は、そのまま。 */
export function metamorphVariant(settings: MetamorphSettings, batch: number, index: number): MetamorphSettings {
  const rng = createRng(batch * 1009 + index * 9176 + 3);
  return { ...settings, ...randomForm(rng) };
}
