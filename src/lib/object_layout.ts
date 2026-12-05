/**
 * Abstract のレイアウト（物体の並べ方）。描画（three.js）には依存しない、純粋な計算。
 * - stack : 線に沿って、等間隔に並べる（ねじれた帯）
 * - brick : 1 段ごとに半分ずらして敷き詰める（レンガ）
 * - random: 重ならないように、ランダムに散らす
 */
export type FrameKind = "ring" | "triangle" | "square" | "cube" | "tetra";
export type LayoutId = "stack" | "brick" | "random";

export type LayoutSettings = {
  layout: LayoutId;
  kind: FrameKind | "mixed";
  count: number;
  twist: number;
  rows: number;
  columns: number;
  gap: number;
  seed: number;
  /** レンガ: 画面からはみ出すくらいに広げる（壁紙） */
  fill?: boolean;
};

export type LayoutItem = {
  kind: FrameKind;
  /** 敷き詰め・散らし用の、細い枠かどうか（帯の輪は、false） */
  tile: boolean;
  /** 枠の大きさ（輪の外半径）。tile のときは 1 に固定で、scale で大きさを変える */
  outer: number;
  position: [number, number, number];
  /** オイラー角（x, y, z） */
  rotation: [number, number, number];
  scale: number;
};

const mixedOrder: FrameKind[] = ["ring", "triangle", "square", "cube", "tetra"];

export function layoutCount(s: Pick<LayoutSettings, "layout" | "count" | "rows" | "columns">): number {
  if (s.layout === "brick") return Math.max(1, Math.round(s.rows)) * Math.max(1, Math.round(s.columns));
  return Math.max(0, Math.ceil(s.count));
}

function kindAt(kind: LayoutSettings["kind"], index: number): FrameKind {
  return kind === "mixed" ? mixedOrder[index % mixedOrder.length] : kind;
}

/** 種から決まる乱数（mulberry32）。同じ種なら、いつも同じ並びになる。 */
export function seededRandom(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function layoutItems(s: LayoutSettings): LayoutItem[] {
  if (s.layout === "brick") return brickItems(s);
  if (s.layout === "random") return randomItems(s);
  return stackItems(s);
}

function stackItems(s: LayoutSettings): LayoutItem[] {
  const count = layoutCount(s);
  return Array.from({ length: count }, (_, i) => {
    const t = count > 1 ? i / (count - 1) : 0.5;
    return {
      kind: kindAt(s.kind, i),
      tile: false,
      outer: 1.43 + 0.63 * Math.abs(2 * t - 1),
      position: [0, (t - 0.5) * 2.7, 0],
      rotation: [Math.PI / 2 + 0.53 * Math.sin(t * s.twist * Math.PI), 0.43 * Math.cos(t * s.twist * Math.PI), 0],
      scale: 1,
    };
  });
}

/** 正面を向けると、暗い背景ばかりを映すので、少し傾けて、波のように変化をつける（反射が、1 枚ずつ違う） */
function tilt(row: number, column: number): [number, number, number] {
  return [0.5 + 0.22 * Math.sin(column * 0.9 + row * 0.5), -0.42 + 0.22 * Math.cos(row * 0.8 - column * 0.4), 0];
}

function brickItems(s: LayoutSettings): LayoutItem[] {
  const rows = Math.max(1, Math.round(s.rows));
  const columns = Math.max(1, Math.round(s.columns));
  const spacing = 1 + Math.max(0, s.gap);
  // 輪・三角形・四面体は、半分ずらすと、詰めて並ぶ（円が接する）。四角形と立方体は、同じ間隔
  const rowFactor = s.kind === "square" || s.kind === "cube" ? 1 : 0.866;
  // 画面に収まる大きさ（画面は、縦が ±3.2）。タイルの直径が 2k
  const shifted = rows > 1 ? 0.5 : 0;
  const [targetWidth, targetHeight] = s.fill ? [14, 10] : [6, 4.8];
  const fitWidth = targetWidth / ((columns - 1 + shifted) * 2 * spacing + 2);
  const fitHeight = targetHeight / ((rows - 1) * 2 * spacing * rowFactor + 2);
  const k = Math.min(1.3, fitWidth, fitHeight);
  const pitchX = 2 * k * spacing;
  const pitchY = pitchX * rowFactor;
  const width = (columns - 1 + shifted) * pitchX;
  const height = (rows - 1) * pitchY;
  const items: LayoutItem[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      // 1 段ごとに、半分ずれて、また元に戻る
      const x = column * pitchX + (row % 2 ? 0.5 * pitchX : 0) - width / 2;
      const y = height / 2 - row * pitchY;
      items.push({ kind: kindAt(s.kind, row * columns + column), tile: true, outer: 1, position: [x, y, 0], rotation: tilt(row, column), scale: k });
    }
  }
  return items;
}

function randomItems(s: LayoutSettings): LayoutItem[] {
  const count = layoutCount(s);
  const random = seededRandom(s.seed);
  const placed: LayoutItem[] = [];
  for (let i = 0; i < count; i++) {
    const scale = 0.5 + 0.5 * random();
    let best: LayoutItem | undefined;
    let bestClearance = -Infinity;
    // 何度か試して、いちばん他から離れた位置を選ぶ（重なりにくくなる）
    for (let attempt = 0; attempt < 40; attempt++) {
      const position: [number, number, number] = [(random() * 2 - 1) * 2.9, (random() * 2 - 1) * 2.1, (random() * 2 - 1) * 1.6];
      let clearance = Infinity;
      for (const other of placed) {
        const distance = Math.hypot(position[0] - other.position[0], position[1] - other.position[1], position[2] - other.position[2]);
        clearance = Math.min(clearance, distance - 1.1 * (scale + other.scale));
      }
      if (clearance > bestClearance) {
        bestClearance = clearance;
        best = {
          kind: kindAt(s.kind === "mixed" ? mixedOrder[Math.floor(random() * mixedOrder.length)] : s.kind, 0),
          tile: true, outer: 1, position,
          rotation: [(random() - 0.5) * Math.PI, (random() - 0.5) * Math.PI, (random() - 0.5) * Math.PI],
          scale,
        };
      }
    }
    placed.push(best!);
  }
  return placed;
}
