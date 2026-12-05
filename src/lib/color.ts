export interface Hsv {
  /** 色相（度, 0–360） */
  h: number;
  /** 彩度（0–1） */
  s: number;
  /** 明度（0–1） */
  v: number;
}

export const HEX_PATTERN = /^#?[0-9a-f]{6}$/i;

export function normalizeHex(value: string): string {
  const hex = value.trim().toLowerCase();
  return hex.startsWith("#") ? hex : `#${hex}`;
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = normalizeHex(hex).slice(1).match(/.{2}/g)!.map((v) => parseInt(v, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const hue = ((h % 360) + 360) % 360;
  const chroma = v * s;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = v - chroma;
  const [r, g, b] = hue < 60
    ? [chroma, x, 0]
    : hue < 120
    ? [x, chroma, 0]
    : hue < 180
    ? [0, chroma, x]
    : hue < 240
    ? [0, x, chroma]
    : hue < 300
    ? [x, 0, chroma]
    : [chroma, 0, x];
  return "#" + [r, g, b]
    .map((channel) => Math.round((channel + m) * 255).toString(16).padStart(2, "0"))
    .join("");
}
