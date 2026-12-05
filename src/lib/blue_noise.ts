/**
 * ブルーノイズの閾値テクスチャ（ボイド・アンド・クラスター法）。
 * 戻り値は size × size の 0〜255 の値で、全体が 0〜255 に均等に分布し、近い画素どうしの値が離れる
 * （低い周波数の濃淡が少ない）。上下左右がつながる（タイルして使える）。
 * 同じ引数なら、同じ結果になる。
 */
export function generateBlueNoise(size = 64, seed = 1): Uint8Array {
  const count = size * size;
  const sigma = 1.9;
  const radius = Math.ceil(sigma * 3);

  // ガウス関数の重み（環状に回り込む）
  const kernel: Array<{ dx: number; dy: number; weight: number }> = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      kernel.push({ dx, dy, weight: Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma)) });
    }
  }

  // 決まった乱数（mulberry32）
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const pattern = new Uint8Array(count);
  const energy = new Float32Array(count);
  const splat = (index: number, sign: 1 | -1) => {
    const x = index % size;
    const y = (index - x) / size;
    for (const { dx, dy, weight } of kernel) {
      const j = ((y + dy + size) % size) * size + ((x + dx + size) % size);
      energy[j] += sign * weight;
    }
  };
  const set = (index: number, value: 0 | 1) => {
    if (pattern[index] === value) return;
    pattern[index] = value;
    splat(index, value === 1 ? 1 : -1);
  };

  /** 条件に合う画素のうち、エネルギーが最大（または最小）のもの。同点は乱数で選ぶ。 */
  const pick = (onesOnly: boolean, largest: boolean): number => {
    let best = -1;
    let bestValue = 0;
    let ties = 0;
    for (let i = 0; i < count; i++) {
      if ((pattern[i] === 1) !== onesOnly) continue;
      const value = energy[i];
      if (best < 0 || (largest ? value > bestValue + 1e-9 : value < bestValue - 1e-9)) {
        best = i;
        bestValue = value;
        ties = 1;
      } else if (Math.abs(value - bestValue) <= 1e-9 && random() * ++ties < 1) {
        best = i;
      }
    }
    return best;
  };
  const tightestCluster = () => pick(true, true);
  const largestVoid = () => pick(false, false);

  // 1. 初期パターン: 約 1 割をランダムに置き、塊と隙間が入れ替わらなくなるまでならす。
  const initialOnes = Math.max(1, Math.round(count * 0.1));
  for (let placed = 0; placed < initialOnes;) {
    const index = Math.floor(random() * count);
    if (pattern[index] === 0) {
      set(index, 1);
      placed++;
    }
  }
  for (let guard = 0; guard < count * 4; guard++) {
    const cluster = tightestCluster();
    set(cluster, 0);
    const hole = largestVoid();
    set(hole, 1);
    if (hole === cluster) break;
  }

  const ranks = new Uint32Array(count);
  const stable = pattern.slice();

  // 2. 初期パターンの 1 を、いちばん塊になっているところから 1 つずつ外して、順位を後ろから付ける。
  for (let rank = initialOnes - 1; rank >= 0; rank--) {
    const cluster = tightestCluster();
    ranks[cluster] = rank;
    set(cluster, 0);
  }

  // 3. 初期パターンへ戻し、いちばん広い隙間へ 1 つずつ足して、順位を前から付ける（全画素が埋まるまで）。
  for (let i = 0; i < count; i++) set(i, stable[i] as 0 | 1);
  for (let rank = initialOnes; rank < count; rank++) {
    const hole = largestVoid();
    ranks[hole] = rank;
    set(hole, 1);
  }

  const result = new Uint8Array(count);
  for (let i = 0; i < count; i++) result[i] = Math.floor(((ranks[i] + 0.5) / count) * 256);
  return result;
}

let cached: Uint8Array | undefined;
/** 64×64 のブルーノイズ（初回に作って、使い回す）。 */
export function blueNoise64(): Uint8Array {
  return cached ??= generateBlueNoise(64, 20260723);
}
