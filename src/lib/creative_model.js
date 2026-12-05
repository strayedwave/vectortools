// Pure palette operations shared by previews, exports and tests.
export function hexToOklch(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((v) => {
    const channel = parseInt(v, 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = channels;
  const ll = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const ss = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const l = 0.2104542553 * ll + 0.793617785 * mm - 0.0040720468 * ss;
  const a = 1.9779984951 * ll - 2.428592205 * mm + 0.4505937099 * ss;
  const bb = 0.0259040371 * ll + 0.7827717662 * mm - 0.808675766 * ss;
  const c = Math.hypot(a, bb);
  return {
    l: Math.max(0, Math.min(1, l)),
    c: c < 1e-7 ? 0 : c,
    h: c < 1e-7 ? 0 : ((Math.atan2(bb, a) * 180 / Math.PI) + 360) % 360,
  };
}

function linearRgb(l, c, hue) {
  const radians = hue * Math.PI / 180;
  const a = c * Math.cos(radians), b = c * Math.sin(radians);
  const ll = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const ss = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss,
    -1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss,
    -0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss,
  ];
}

export function oklchColor(l, c, hue) {
  let chroma = c;
  let rgb = linearRgb(l, chroma, hue);
  const inGamut = (values) => values.every((v) => v >= -1e-7 && v <= 1 + 1e-7);
  if (!inGamut(rgb)) {
    let low = 0, high = c;
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (inGamut(linearRgb(l, mid, hue))) low = mid;
      else high = mid;
    }
    chroma = low;
    rgb = linearRgb(l, chroma, hue);
  }
  const channels = rgb.map((v) => {
    v = Math.max(0, Math.min(1, v));
    return Math.round(
      (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255,
    );
  });
  return {
    hex: "#" + channels.map((v) => v.toString(16).padStart(2, "0")).join(""),
    rgb: channels,
    l,
    c: chroma,
    h: ((hue % 360) + 360) % 360,
    mapped: chroma < c - 0.00001,
  };
}

/** その明度・色相で、sRGB に収まる最大の彩度（OKLCH C）。 */
export function maxChroma(l, hue) {
  return oklchColor(l, 0.4, hue).c;
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * 基準色（l, c, hue）から、関係に応じた関連色を作る。入力（l, c, hue）は書き換えない。
 * - 通常は、基準と同じ C のまま、色相（または明度）だけを動かす。
 * - `relative: true` では、基準色が「最大彩度の何割か」を求め、ほかの色にも同じ割合を適用する
 *   （色相ごとに最大彩度が違っても、鮮やかさの割合がそろう）。
 * - `limit`（0〜1）は、どの色も「その明度・色相の最大彩度のこの割合まで」に抑える（基準色も含む）。
 *   sRGB の端のネオンな色を避けるための、出力だけにかける上限。1（既定）なら何も抑えない。
 * - `spread`（既定1）は、関連色どうしの間隔の倍率。同系色は色相の刻み（30°）、分裂補色は補色からの
 *   開き（30°）、単色とフェードは明度の刻みに効く。補色・トライアド・テトラードは、形が決まっているので効かない。
 * - `relation === "custom"` では、`options.custom`（{dh: 色相の差°, dl: 明度の差, dc: 彩度の割合%} の
 *   配列、最大8）を使う。
 * - 基準にあたる色には `base: true` が付く。
 * - `fade`（ナチュラルフェード）: 基準を中央に、左へ暗く・右へ明るく。彩度は中間調で最大、
 *   両端で小さく。色相も、明るい側は黄、暗い側は青紫へわずかに寄せる。
 */
export function relatedPalette(l, c, hue, relation, options = {}) {
  const limit = options.limit ?? 1;
  const spread = clamp(options.spread ?? 1, 0.1, 4);
  const share = options.relative
    ? Math.min(1, c / Math.max(1e-6, maxChroma(l, hue)))
    : undefined;
  const make = (lightness, h, scale = 1) => {
    const max = maxChroma(lightness, h);
    const raw = share === undefined ? c * scale : share * max * scale;
    return oklchColor(lightness, Math.min(raw, limit * max), h);
  };
  const makeBase = () => ({
    ...oklchColor(l, Math.min(c, limit * maxChroma(l, hue)), hue),
    base: true,
  });
  if (relation === "custom") {
    const rows = Array.isArray(options.custom) ? options.custom.slice(0, 8) : [];
    return [
      makeBase(),
      ...rows.map(({ dh = 0, dl = 0, dc = 100 }) =>
        make(clamp(l + dl, 0.05, 0.99), hue + dh, Math.max(0, dc) / 100)
      ),
    ];
  }

  if (relation === "fade") {
    const bell = (x) => Math.sin(Math.PI * clamp(x, 0.03, 0.97));
    // 明るさの刻みは、基準の上下に残っている余白に収まるよう縮める（上限・下限で同じ色が重ならないように）。
    const up = 0.97 - l;
    const down = l - 0.12;
    const base = [
      -Math.min(0.28, down * 0.9),
      -Math.min(0.14, down * 0.5),
      0,
      Math.min(0.12, up * 0.5),
      Math.min(0.22, up * 0.9),
    ];
    // 間隔の倍率は、各側で、いちばん遠い色が余白を超えない範囲までにする（同じ比率で縮めるので、色は重ならない）。
    const factor = (side, room) => {
      const farthest = Math.max(...side.map(Math.abs), 1e-6);
      return Math.min(spread, (room * 0.95) / farthest);
    };
    const lowFactor = factor([base[0], base[1]], down);
    const highFactor = factor([base[3], base[4]], up);
    const steps = base.map((step) => step * (step < 0 ? lowFactor : highFactor));
    return steps.map((step) => {
      const lightness = clamp(l + step, 0.12, 0.97);
      if (step === 0) return makeBase();
      const target = step > 0 ? 90 : 270;
      const toward = ((target - hue + 540) % 360) - 180;
      const drift = Math.min(1, Math.abs(step) / 0.45) * 0.2;
      const scale = Math.min(1.15, bell(lightness) / bell(l));
      return make(lightness, hue + toward * drift, scale);
    });
  }

  const offsets = {
    analogous: [-60, -30, 0, 30, 60].map((v) => v * spread),
    complementary: [0, 180],
    triad: [0, 120, 240],
    split: [0, 180 - 30 * spread, 180 + 30 * spread],
    tetrad: [0, 90, 180, 270],
    mono: [0, 0, 0, 0, 0],
  }[relation] ?? [0];
  return offsets.map((offset, i) => {
    const isBase = relation === "mono" ? i === 2 : offset === 0;
    if (isBase) return makeBase();
    return make(
      relation === "mono"
        ? Math.max(0.1, Math.min(0.95, l + (i - 2) * 0.12 * spread))
        : l,
      hue + offset,
    );
  });
}
export function paletteGpl(colors) {
  return "GIMP Palette\nName: VectorTools\nColumns: 5\n#\n" +
    colors.map(({ rgb, hex }) => `${rgb.join(" ")}\t${hex}`).join("\n") + "\n";
}

export function paletteAse(colors) {
  const blocks = colors.map(({ hex, rgb }) => {
    const name = hex + "\0";
    const length = 2 + name.length * 2 + 4 + 12 + 2;
    const block = new Uint8Array(6 + length);
    const view = new DataView(block.buffer);
    view.setUint16(0, 1); // Color entry block, big endian.
    view.setUint32(2, length);
    view.setUint16(6, name.length);
    for (let i = 0; i < name.length; i++) {
      view.setUint16(8 + i * 2, name.charCodeAt(i));
    }
    const offset = 8 + name.length * 2;
    block.set([82, 71, 66, 32], offset); // "RGB "
    rgb.forEach((v, i) => view.setFloat32(offset + 4 + i * 4, v / 255));
    view.setUint16(offset + 16, 0); // Global color.
    return block;
  });
  const bytes = new Uint8Array(
    12 + blocks.reduce((sum, b) => sum + b.length, 0),
  );
  bytes.set([65, 83, 69, 70]); // ASEF
  const header = new DataView(bytes.buffer);
  header.setUint16(4, 1);
  header.setUint16(6, 0);
  header.setUint32(8, colors.length);
  let offset = 12;
  for (const block of blocks) {
    bytes.set(block, offset);
    offset += block.length;
  }
  return bytes;
}
