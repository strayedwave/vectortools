import { blueNoise64 } from "./blue_noise";
import {
  type BlurSettings,
  blurKey,
  blurUniforms,
  MAX_PALETTE_COLORS,
  postUniforms,
  QUALITY_PASSES,
} from "./blur_model";

// 画像（sRGB）を、リニア光でぼかして、sRGB で出す。
// 1 パスは、ピクセルごとに N 点を集めて平均する。パスごとにサンプルの位置を（低食い違い数列で）ずらし、
// 浮動小数点のバッファへ平均していくと、パスを重ねるほど、円盤や縁が滑らかに収束する。
// - ガウス: ガウス分布に従う半径で、黄金角の螺旋に点を置く（重みは均一）
// - レンズ（チルトシフト）: 円（または多角形）の絞りの中に、黄金角の螺旋で点を置く
// - モーション / 放射 / 回転: 直線・拡大縮小・回転の軌跡の上に点を置く
// - グロー: ガウスで集めた明部を、元の画像に、スクリーン合成する
// ぼかす量には、「範囲」（帯・円）のマスクを掛けられる。
// 仕上げ（グレイン・ディザ・走査線）は、累積した結果を sRGB にするときにかける。
// 誤差拡散だけは、斜めの波面を 1 つずつ、GPU 上で順に処理する。

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  // 全画面の三角形。vUv は画像と同じ向き（左上が原点、下向きが +y）。
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

// インターリーブド・グラディエント・ノイズ（ピクセルごとの 0〜1。ブルーノイズに近い）
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

// 事前乗算済みのリニアの色を、sRGB の事前乗算の色にする。階調の段差は、わずかなノイズでならす。
vec4 toDisplay(vec4 c) {
  float a = c.a;
  vec3 rgb = a > 0.0001 ? c.rgb / a : c.rgb;
  rgb = encode(rgb) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  return vec4(clamp(rgb, 0.0, 1.0) * a, a);
}
`;

const BLUR_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform vec2 uTexSize;
uniform vec2 uOutSize;
uniform int uMode;
uniform int uSamples;
uniform int uPass;
uniform int uEncode;
uniform float uRadius;
uniform float uLength;
uniform float uAngle;
uniform float uStrength;
uniform float uSweep;
uniform float uGlow;
uniform vec2 uCenter;
uniform int uBlades;
uniform float uBladeRot;
uniform float uEdge;
uniform float uHighlight;
uniform float uThreshold;
uniform float uFringe;
uniform int uMaskShape;
uniform vec2 uMaskCenter;
uniform float uMaskAngle;
uniform float uMaskInner;
uniform float uMaskOuter;
uniform int uMaskInvert;
in vec2 vUv;
out vec4 outColor;

const float GOLDEN = 2.39996323;
const float PI = 3.14159265;
${COMMON}
float luma(vec3 c) { return dot(c, LUMA); }

// ピクセル・パスごとの乱数（0〜1）
float random(uint salt) {
  uvec2 p = uvec2(gl_FragCoord.xy);
  return float(pcg(p.x ^ pcg(p.y ^ pcg(uint(uPass) * 2u + salt)))) / 4294967295.0;
}

// このピクセル・このパスの、サンプルの回転（x）と、各区間の中での位置（y）。
// 1 パス目は、粒が目立ちにくい IGN。2 パス目以降は、パスごとに独立した乱数にして、
// 重ねたときの誤差が、規則的な模様ではなく、細かい粒になるようにする。
vec2 jitter() {
  if (uPass == 0) return vec2(ign(gl_FragCoord.xy), ign(gl_FragCoord.yx + vec2(19.0, 7.0)));
  return vec2(random(0u), random(1u));
}

float baseLod() { return log2(max(1.0, uTexSize.x / uOutSize.x)); }

vec4 base(vec2 uv) { return textureLod(uTex, uv, baseLod()); }

vec4 fetch(vec2 uv, float spacing) {
  float lod = max(baseLod(), log2(max(spacing, 1.0)) - 0.75);
  return textureLod(uTex, uv, lod);
}

// 範囲（マスク）: 0 = ぼかさない、1 = そのまま。ピントが合う範囲の内側が 0。
float maskAmount(vec2 uv) {
  if (uMaskShape == 0) return 1.0;
  vec2 p = (uv - uMaskCenter) * uTexSize;
  float d;
  if (uMaskShape == 1) d = abs(dot(p, vec2(-sin(uMaskAngle), cos(uMaskAngle))));
  else d = length(p);
  d /= 0.5 * length(uTexSize);
  float m = smoothstep(uMaskInner, uMaskOuter, d);
  return uMaskInvert == 1 ? 1.0 - m : m;
}

// 絞りの縁までの距離（頂点を 1 とする）。blades < 3 なら円。
float apertureScale(float phi) {
  if (uBlades < 3) return 1.0;
  float n = float(uBlades);
  float sector = 2.0 * PI / n;
  float local = mod(phi - uBladeRot, sector);
  return cos(PI / n) / cos(local - PI / n);
}

vec4 gaussian(vec2 uv, float sigma) {
  if (sigma < 0.25) return base(uv);
  float n = float(uSamples);
  vec2 j = jitter();
  vec4 sum = vec4(0.0);
  for (int i = 0; i < uSamples; i++) {
    float t = (float(i) + j.y) / n;
    float u = 1.0 - t * 0.9985;
    float r = sigma * sqrt(-2.0 * log(u));
    float phi = float(i) * GOLDEN + j.x * 2.0 * PI;
    float spacing = sigma * sqrt(2.0 * PI / n) / sqrt(u);
    sum += fetch(uv + vec2(cos(phi), sin(phi)) * r / uTexSize, spacing);
  }
  return sum / n;
}

vec4 lens(vec2 uv, float radius, float channelScale) {
  if (radius < 0.5) return base(uv);
  float n = float(uSamples);
  float spacing = radius * sqrt(PI / n);
  vec2 j = jitter();
  vec4 sum = vec4(0.0);
  float weightSum = 0.0;
  for (int i = 0; i < uSamples; i++) {
    float t = (float(i) + j.y) / n;
    float phi = float(i) * GOLDEN + j.x * 2.0 * PI;
    vec2 offset = vec2(cos(phi), sin(phi)) * sqrt(t) * apertureScale(phi) * radius * channelScale;
    vec4 c = fetch(uv + offset / uTexSize, spacing);
    float w = mix(1.0, 2.0 * t, uEdge);
    w *= 1.0 + uHighlight * smoothstep(uThreshold, 1.0, luma(c.rgb));
    sum += c * w;
    weightSum += w;
  }
  return sum / weightSum;
}

vec4 lensWithFringe(vec2 uv, float radius) {
  if (uFringe <= 0.0) return lens(uv, radius, 1.0);
  vec4 r = lens(uv, radius, 1.0 - 0.15 * uFringe);
  vec4 g = lens(uv, radius, 1.0);
  vec4 b = lens(uv, radius, 1.0 + 0.15 * uFringe);
  return vec4(r.r, g.g, b.b, g.a);
}

vec4 motion(vec2 uv, float length) {
  if (length < 0.5) return base(uv);
  float n = float(uSamples);
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  float spacing = length / n * 1.2;
  vec2 j = jitter();
  vec4 sum = vec4(0.0);
  for (int i = 0; i < uSamples; i++) {
    float s = (float(i) + j.y) / n - 0.5;
    sum += fetch(uv + dir * s * length / uTexSize, spacing);
  }
  return sum / n;
}

// 放射（ズーム）: 中心から外へ向かう直線の上を、拡大縮小しながら集める。
vec4 zoom(vec2 uv, float strength) {
  if (strength < 0.002) return base(uv);
  float n = float(uSamples);
  vec2 d = uv - uCenter;
  float spacing = length(d * uTexSize) * strength / n * 1.5;
  vec2 j = jitter();
  vec4 sum = vec4(0.0);
  for (int i = 0; i < uSamples; i++) {
    float s = (float(i) + j.y) / n - 0.5;
    sum += fetch(uCenter + d * (1.0 - strength * s), spacing);
  }
  return sum / n;
}

// 回転: 中心のまわりの円弧の上を集める。
vec4 spin(vec2 uv, float sweep) {
  if (sweep < 0.0005) return base(uv);
  float n = float(uSamples);
  vec2 p = (uv - uCenter) * uTexSize;
  float spacing = length(p) * sweep / n * 1.5;
  vec2 j = jitter();
  vec4 sum = vec4(0.0);
  for (int i = 0; i < uSamples; i++) {
    float a = ((float(i) + j.y) / n - 0.5) * sweep;
    float cs = cos(a);
    float sn = sin(a);
    vec2 q = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
    sum += fetch(uCenter + q / uTexSize, spacing);
  }
  return sum / n;
}

// グロー: 明部（しきい値を超えた分）だけをガウスでぼかして、スクリーン合成する。
vec4 glow(vec2 uv, float sigma, float amount) {
  vec4 original = base(uv);
  if (sigma < 0.25 || amount <= 0.0) return original;
  float n = float(uSamples);
  vec2 j = jitter();
  vec3 sum = vec3(0.0);
  float range = max(1.0 - uThreshold, 0.02);
  for (int i = 0; i < uSamples; i++) {
    float t = (float(i) + j.y) / n;
    float u = 1.0 - t * 0.9985;
    float r = sigma * sqrt(-2.0 * log(u));
    float phi = float(i) * GOLDEN + j.x * 2.0 * PI;
    float spacing = sigma * sqrt(2.0 * PI / n) / sqrt(u);
    vec3 c = fetch(uv + vec2(cos(phi), sin(phi)) * r / uTexSize, spacing).rgb;
    sum += max(c - uThreshold, 0.0) / range;
  }
  vec3 g = clamp(sum / n * amount * 2.0, 0.0, 1.0);
  return vec4(1.0 - (1.0 - original.rgb) * (1.0 - g), original.a);
}

void main() {
  float m = maskAmount(vUv);
  vec4 c;
  if (uMode == 0) c = gaussian(vUv, uRadius * m);
  else if (uMode == 1) c = lensWithFringe(vUv, uRadius * m);
  else if (uMode == 2) c = motion(vUv, uLength * m);
  else if (uMode == 3) c = zoom(vUv, uStrength * m);
  else if (uMode == 4) c = spin(vUv, uSweep * m);
  else c = glow(vUv, uRadius, uGlow * m);
  outColor = uEncode == 1 ? toDisplay(c) : c;
}`;

// グレイン・量子化（階調・モノクロ・パレット）。仕上げと、誤差拡散で共有する。
const QUANTIZE = `
uniform float uGrain;
uniform float uGrainSize;
uniform float uGrainColor;
uniform float uLevels;
uniform int uColorMode;
uniform vec3 uPalette[${MAX_PALETTE_COLORS}];
uniform int uPaletteSize;
uniform int uPaletteRamp;

float rand(uvec2 cell, uint salt) {
  return float(pcg(cell.x ^ pcg(cell.y ^ pcg(salt)))) / 4294967295.0;
}

// グレイン: 中間調に強く、明部・暗部では弱く。粒ごとに、見た目が変わらない固定の乱数。
vec3 applyGrain(vec3 rgb, vec2 pos) {
  if (uGrain <= 0.0) return rgb;
  uvec2 cell = uvec2(floor(pos / uGrainSize));
  float l = clamp(dot(rgb, LUMA), 0.0, 1.0);
  float weight = mix(0.35, 1.0, 4.0 * l * (1.0 - l));
  float mono = rand(cell, 0u) + rand(cell, 1u) - 1.0;
  vec3 color = vec3(rand(cell, 2u) + rand(cell, 3u) - 1.0,
                    rand(cell, 4u) + rand(cell, 5u) - 1.0,
                    rand(cell, 6u) + rand(cell, 7u) - 1.0);
  return rgb + mix(vec3(mono), color, uGrainColor) * uGrain * weight;
}

vec3 nearestPalette(vec3 c) {
  float best = 1e9;
  vec3 result = uPalette[0];
  for (int i = 0; i < ${MAX_PALETTE_COLORS}; i++) {
    if (i >= uPaletteSize) break;
    vec3 d = c - uPalette[i];
    float e = dot(d, d);
    if (e < best) {
      best = e;
      result = uPalette[i];
    }
  }
  return result;
}

// 段階的なパレット: 明るさだけで、段階（0〜steps）を決める。
float rampIndex(vec3 rgb, float t) {
  float steps = float(max(uPaletteSize - 1, 1));
  return clamp(floor(dot(rgb, LUMA) * steps + t), 0.0, steps);
}

// しきい値 t（0〜1）で、各色（モノクロなら明るさ）を、階調またはパレットに量子化する。t = 0.5 で、ふつうの丸め。
vec3 quantize(vec3 rgb, float t) {
  rgb = clamp(rgb, 0.0, 1.0);
  if (uColorMode == 2 && uPaletteRamp == 1) return uPalette[int(rampIndex(rgb, t))];
  if (uColorMode == 2) {
    float spread = max(1.0 / float(max(uPaletteSize - 1, 1)), 0.1);
    return nearestPalette(rgb + (t - 0.5) * spread);
  }
  float steps = uLevels - 1.0;
  if (uColorMode == 1) return vec3(floor(dot(rgb, LUMA) * steps + t) / steps);
  return floor(rgb * steps + t) / steps;
}
`;

const PRESENT_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uAcc;
uniform sampler2D uBlue;
uniform sampler2D uDiffused;
uniform sampler2D uOrig;
uniform vec2 uOrigSize;
uniform int uCompare;
uniform int uDither;
uniform float uDitherSize;
uniform float uScan;
uniform float uScanPeriod;
out vec4 outColor;
${COMMON}
${QUANTIZE}

// 8x8 のベイヤー行列（0〜1）。隣り合う画素ほど、しきい値が大きく離れる。
float bayer8(uvec2 p) {
  float v = 0.0;
  for (int k = 0; k < 3; k++) {
    uint bx = (p.x >> uint(k)) & 1u;
    uint by = (p.y >> uint(k)) & 1u;
    float m = float((bx * 2u) ^ (by * 3u));
    v += m * (k == 0 ? 16.0 : (k == 1 ? 4.0 : 1.0));
  }
  return (v + 0.5) / 64.0;
}

// 網点: 45° に傾けた格子の、中心ほど大きいしきい値。暗い部分ほど、黒い点が大きくなる。
float halftone(vec2 pos, float period) {
  vec2 p = pos / period;
  float c = 0.70710678;
  vec2 q = vec2(c * p.x - c * p.y, c * p.x + c * p.y);
  return 0.5 + 0.25 * (cos(6.2831853 * q.x) + cos(6.2831853 * q.y));
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  ivec2 size = textureSize(uAcc, 0);
  // 粒・ドットの格子は、画像の左上を起点にする（gl_FragCoord は左下が原点）。
  vec2 pos = vec2(frag.x, float(size.y) - frag.y);

  if (uCompare == 1) {
    // 比較表示: 元の画像（効果なし）
    float lod = log2(max(1.0, uOrigSize.x / float(size.x)));
    outColor = toDisplay(textureLod(uOrig, pos / vec2(size), lod));
    return;
  }

  vec4 c = texelFetch(uAcc, clamp(ivec2(frag), ivec2(0), size - 1), 0);
  float a = c.a;
  vec3 rgb = a > 0.0001 ? c.rgb / a : c.rgb;
  rgb = applyGrain(encode(rgb), pos);

  // ドットの大きさが効くのは、しきい値のパターンだけ。画像は、元の解像度のまま読む。
  vec2 cellD = floor(pos / uDitherSize);
  if (uDither == 5) {
    ivec2 grid = textureSize(uDiffused, 0);
    rgb = texelFetch(uDiffused, ivec2(int(cellD.x), grid.y - 1 - int(cellD.y)), 0).rgb;
  } else if (uDither > 0) {
    uvec2 cell = uvec2(cellD);
    float t;
    if (uDither == 1) t = bayer8(cell);
    else if (uDither == 2) t = texelFetch(uBlue, ivec2(cell % 64u), 0).r; // 64×64 のブルーノイズをタイルする
    else if (uDither == 4) t = halftone(pos, max(uDitherSize, 3.0));
    else t = rand(cell, 9u);
    rgb = quantize(rgb, t);
  } else {
    // 8bit の段差をならす、ごくわずかなノイズ
    rgb += (hash(frag) - 0.5) / 255.0;
  }

  // 走査線: 一定の間隔で、横線状に暗くする。
  if (uScan > 0.0) {
    float f = fract(pos.y / uScanPeriod);
    rgb *= 1.0 - uScan * (0.5 + 0.5 * cos(6.2831853 * f));
  }
  outColor = vec4(clamp(rgb, 0.0, 1.0) * a, a);
}`;

// 誤差拡散（フロイド–スタインバーグ）。(x, y) の誤差は、右・左下・下・右下へ配る。
// t = x + 2y が同じ画素は、互いに依存しないので、t の小さい順に、波面ごとに、まとめて並列に処理する。
// 画素 (x, y) が受け取る誤差は、波面 t-1（左と右上）、t-2（上）、t-3（左上）にあるので、
// 直近 4 つの波面を、別々のテクスチャに書いて、順に使い回す。
const DIFFUSE_VERTEX = `#version 300 es
uniform int uT;
uniform int uYMin;
uniform ivec2 uSize;
flat out ivec2 vCell;
void main() {
  int y = uYMin + gl_VertexID;
  int x = uT - 2 * y;
  vCell = ivec2(x, y);
  float row = float(uSize.y - 1 - y);
  gl_Position = vec4((float(x) + 0.5) / float(uSize.x) * 2.0 - 1.0, (row + 0.5) / float(uSize.y) * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

const DIFFUSE_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uAcc;
uniform sampler2D uErr1;
uniform sampler2D uErr2;
uniform sampler2D uErr3;
uniform ivec2 uSize;
uniform float uBlock;
flat in ivec2 vCell;
layout(location = 0) out vec4 outErr;
layout(location = 1) out vec4 outColor;
${COMMON}
${QUANTIZE}

vec3 errorAt(sampler2D s, int x, int y) {
  if (x < 0 || x >= uSize.x || y < 0 || y >= uSize.y) return vec3(0.0);
  return texelFetch(s, ivec2(x, uSize.y - 1 - y), 0).rgb;
}

void main() {
  int x = vCell.x;
  int y = vCell.y;
  ivec2 accSize = textureSize(uAcc, 0);
  // このセル（uBlock 四方）の色: 累積した結果を、4×4 点で平均する。
  vec4 sum = vec4(0.0);
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      vec2 p = (vec2(float(x), float(y)) + (vec2(float(i), float(j)) + 0.5) / 4.0) * uBlock;
      ivec2 q = clamp(ivec2(int(p.x), accSize.y - 1 - int(p.y)), ivec2(0), accSize - 1);
      sum += texelFetch(uAcc, q, 0);
    }
  }
  vec4 c = sum / 16.0;
  vec3 rgb = c.a > 0.0001 ? c.rgb / c.a : c.rgb;
  rgb = applyGrain(encode(rgb), (vec2(float(x), float(y)) + 0.5) * uBlock);
  vec3 carried = 7.0 / 16.0 * errorAt(uErr1, x - 1, y)
               + 3.0 / 16.0 * errorAt(uErr1, x + 1, y - 1)
               + 5.0 / 16.0 * errorAt(uErr2, x, y - 1)
               + 1.0 / 16.0 * errorAt(uErr3, x - 1, y - 1);
  vec3 wanted = rgb + carried;
  vec3 q;
  vec3 err;
  if (uColorMode == 2 && uPaletteRamp == 1) {
    // 段階的なパレット: 明るさの誤差だけを配る（色相の違いは、誤差にしない）。
    float index = rampIndex(clamp(wanted, 0.0, 1.0), 0.5);
    q = uPalette[int(index)];
    err = vec3(clamp(dot(wanted, LUMA), 0.0, 1.0) - index / float(max(uPaletteSize - 1, 1)));
  } else {
    q = quantize(wanted, 0.5);
    err = wanted - q;
  }
  outErr = vec4(clamp(err, -1.0, 1.0), 1.0);
  outColor = vec4(q, c.a);
}`;

type Source = ImageBitmap | HTMLCanvasElement;

export interface BlurRenderer {
  readonly canvas: HTMLCanvasElement;
  /** 読み込める画像の一辺の最大（ピクセル） */
  readonly maxSize: number;
  setImage(source: Source): void;
  /** 出力の大きさを決めて、1 パス目を描く（以前の累積は捨てる）。 */
  start(settings: BlurSettings, width: number, height: number): void;
  /** パスを 1 つ足して描き直す。まだ続きがあれば true（目標のパス数に達していれば、何もせず false）。 */
  refine(): boolean;
  /** すべてのパスを描き切る（書き出し用）。 */
  renderComplete(settings: BlurSettings, width: number, height: number): void;
  /** 元の画像（効果なし）を表示している間だけ true にする。 */
  setCompare(on: boolean): void;
  dispose(): void;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`シェーダーをコンパイルできませんでした: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`シェーダーをリンクできませんでした: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

/** WebGL2 が使えなければ例外を投げる。 */
export function createBlurRenderer(): BlurRenderer {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  });
  if (!context) throw new Error("このブラウザーでは WebGL2 を使えません。");
  // 関数宣言の中でも null でないと分かるよう、型を付けた定数に入れる。
  const gl: WebGL2RenderingContext = context;

  const blurProgram = link(gl, VERTEX, BLUR_FRAGMENT);
  const presentProgram = link(gl, VERTEX, PRESENT_FRAGMENT);
  const diffuseProgram = link(gl, DIFFUSE_VERTEX, DIFFUSE_FRAGMENT);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const locate = (program: WebGLProgram, names: string[]) =>
    Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<
      string,
      WebGLUniformLocation | null
    >;
  const blurU = locate(blurProgram, [
    "uTex", "uTexSize", "uOutSize", "uMode", "uSamples", "uPass", "uEncode", "uRadius", "uLength", "uAngle",
    "uStrength", "uSweep", "uGlow", "uCenter", "uBlades", "uBladeRot", "uEdge", "uHighlight", "uThreshold",
    "uFringe", "uMaskShape", "uMaskCenter", "uMaskAngle", "uMaskInner", "uMaskOuter", "uMaskInvert",
  ]);
  const quantizeNames = [
    "uGrain", "uGrainSize", "uGrainColor", "uLevels", "uColorMode", "uPalette", "uPaletteSize", "uPaletteRamp",
  ];
  const presentU = locate(presentProgram, [
    ...quantizeNames, "uAcc", "uBlue", "uDiffused", "uOrig", "uOrigSize", "uCompare", "uDither",
    "uDitherSize", "uScan", "uScanPeriod",
  ]);
  const diffuseU = locate(diffuseProgram, [
    ...quantizeNames, "uAcc", "uErr1", "uErr2", "uErr3", "uSize", "uBlock", "uT", "uYMin",
  ]);

  // 浮動小数点の描画先が使えれば、パスを平均していく。使えなければ、1 パスだけを直接 canvas へ描く。
  const floatTarget = Boolean(gl.getExtension("EXT_color_buffer_float"));
  const floatBlend = Boolean(gl.getExtension("EXT_float_blend"));

  const makeTexture = (unit: number, filter: number) => {
    const target = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return target;
  };

  // ディザ用のブルーノイズ（64×64、8bit。上下左右にタイルして使う）
  const blueTexture = makeTexture(2, gl.NEAREST);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 64, 64, 0, gl.RED, gl.UNSIGNED_BYTE, blueNoise64());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

  // 誤差拡散の結果（ダミーの 1×1 を置いておき、使うときに作り直す）
  const diffusedTexture = makeTexture(4, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

  let texture: WebGLTexture | null = null;
  let imageSize = { width: 1, height: 1 };
  let accumulation: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null =
    null;
  let current: { settings: BlurSettings; width: number; height: number } | undefined;
  let pass = 0;
  let totalPasses = 1;
  let imageVersion = 0;
  let accumulatedKey = "";
  let compare = false;

  function ensureAccumulation(width: number, height: number): boolean {
    if (!floatTarget) return false;
    if (accumulation?.width === width && accumulation.height === height) return true;
    if (accumulation) {
      gl.deleteTexture(accumulation.texture);
      gl.deleteFramebuffer(accumulation.framebuffer);
      accumulation = null;
    }
    const target = makeTexture(1, gl.NEAREST);
    if (floatBlend) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) {
      gl.deleteTexture(target);
      gl.deleteFramebuffer(framebuffer);
      return false;
    }
    accumulation = { texture: target, framebuffer, width, height };
    return true;
  }

  function drawPass(index: number, encode: boolean) {
    if (!current) return;
    const { settings, width, height } = current;
    const values = blurUniforms(settings, imageSize.width, imageSize.height);
    gl.useProgram(blurProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(blurU.uTex, 0);
    gl.uniform2f(blurU.uTexSize, imageSize.width, imageSize.height);
    gl.uniform2f(blurU.uOutSize, width, height);
    gl.uniform1i(blurU.uMode, values.mode);
    gl.uniform1i(blurU.uSamples, encode ? Math.max(values.samples, 128) : values.samples);
    gl.uniform1i(blurU.uPass, index);
    gl.uniform1i(blurU.uEncode, encode ? 1 : 0);
    gl.uniform1f(blurU.uRadius, values.radius);
    gl.uniform1f(blurU.uLength, values.length);
    gl.uniform1f(blurU.uAngle, values.angle);
    gl.uniform1f(blurU.uStrength, values.strength);
    gl.uniform1f(blurU.uSweep, values.sweep);
    gl.uniform1f(blurU.uGlow, values.glow);
    gl.uniform2f(blurU.uCenter, values.center[0], values.center[1]);
    gl.uniform1i(blurU.uBlades, values.blades);
    gl.uniform1f(blurU.uBladeRot, values.bladeRotation);
    gl.uniform1f(blurU.uEdge, values.edge);
    gl.uniform1f(blurU.uHighlight, values.highlight);
    gl.uniform1f(blurU.uThreshold, values.threshold);
    gl.uniform1f(blurU.uFringe, values.fringe);
    gl.uniform1i(blurU.uMaskShape, values.maskShape);
    gl.uniform2f(blurU.uMaskCenter, values.maskCenter[0], values.maskCenter[1]);
    gl.uniform1f(blurU.uMaskAngle, values.maskAngle);
    gl.uniform1f(blurU.uMaskInner, values.maskInner);
    gl.uniform1f(blurU.uMaskOuter, values.maskOuter);
    gl.uniform1i(blurU.uMaskInvert, values.maskInvert);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function setQuantizeUniforms(u: typeof presentU, post: ReturnType<typeof postUniforms>) {
    gl.uniform1f(u.uGrain, post.grain);
    gl.uniform1f(u.uGrainSize, post.grainSize);
    gl.uniform1f(u.uGrainColor, post.grainColor);
    gl.uniform1f(u.uLevels, post.levels);
    gl.uniform1i(u.uColorMode, post.colorMode);
    gl.uniform3fv(u.uPalette, new Float32Array(post.palette));
    gl.uniform1i(u.uPaletteSize, post.paletteSize);
    gl.uniform1i(u.uPaletteRamp, post.paletteRamp);
  }

  // ---- 誤差拡散 ----
  const errorTextures: WebGLTexture[] = [];
  const diffuseFramebuffers: WebGLFramebuffer[] = [];
  let diffusion: { width: number; height: number } | null = null;
  /** 最後に誤差拡散を計算したときの、累積のパス数と、効果の設定 */
  let diffusedFor = { pass: -1, key: "" };

  function ensureDiffusion(width: number, height: number): boolean {
    if (!floatTarget) return false;
    if (diffusion?.width === width && diffusion.height === height) return true;
    for (const t of errorTextures) gl.deleteTexture(t);
    for (const f of diffuseFramebuffers) gl.deleteFramebuffer(f);
    errorTextures.length = 0;
    diffuseFramebuffers.length = 0;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, diffusedTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (let i = 0; i < 4; i++) {
      const errors = makeTexture(5 + (i % 3), gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      const framebuffer = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, errors, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, diffusedTexture, 0);
      const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      errorTextures.push(errors);
      diffuseFramebuffers.push(framebuffer);
      if (!complete) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        diffusion = null;
        return false;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    diffusion = { width, height };
    return true;
  }

  function runDiffusion(post: ReturnType<typeof postUniforms>) {
    if (!accumulation || !current) return;
    const block = post.ditherSize;
    const width = Math.ceil(current.width / block);
    const height = Math.ceil(current.height / block);
    if (!ensureDiffusion(width, height)) return;
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, width, height);
    // 前回の誤差と結果を消す。
    for (const framebuffer of diffuseFramebuffers) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    }
    gl.useProgram(diffuseProgram);
    setQuantizeUniforms(diffuseU, post);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, accumulation.texture);
    gl.uniform1i(diffuseU.uAcc, 1);
    gl.uniform2i(diffuseU.uSize, width, height);
    gl.uniform1f(diffuseU.uBlock, block);
    gl.uniform1i(diffuseU.uErr1, 5);
    gl.uniform1i(diffuseU.uErr2, 6);
    gl.uniform1i(diffuseU.uErr3, 7);
    const last = width - 1 + 2 * (height - 1);
    for (let t = 0; t <= last; t++) {
      const yMin = Math.max(0, Math.ceil((t - (width - 1)) / 2));
      const yMax = Math.min(height - 1, Math.floor(t / 2));
      if (yMax < yMin) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, diffuseFramebuffers[t & 3]);
      // 直近 3 つの波面（t-1, t-2, t-3）の誤差を、順に、ユニット 5, 6, 7 へ。
      for (let k = 1; k <= 3; k++) {
        gl.activeTexture(gl.TEXTURE4 + k);
        gl.bindTexture(gl.TEXTURE_2D, errorTextures[(((t - k) % 4) + 4) % 4]);
      }
      gl.uniform1i(diffuseU.uT, t);
      gl.uniform1i(diffuseU.uYMin, yMin);
      gl.drawArrays(gl.POINTS, 0, yMax - yMin + 1);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** 累積したパスの平均を、仕上げ（グレイン・ディザ・走査線）をかけて、sRGB で canvas へ出す。 */
  function present() {
    if (!accumulation || !current) return;
    const post = postUniforms(current.settings, current.width, imageSize.width);
    if (post.dither === 5 && !compare) {
      const key = JSON.stringify([post, current.width, current.height]);
      const final = pass >= totalPasses;
      // 途中のパスでは、計算し直さない（最初の 1 回と、最後のパスの後に計算する）
      if (diffusedFor.key !== key || (final && diffusedFor.pass !== pass)) {
        runDiffusion(post);
        diffusedFor = { pass, key };
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.BLEND);
    gl.useProgram(presentProgram);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, accumulation.texture);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, blueTexture);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, diffusedTexture);
    gl.uniform1i(presentU.uAcc, 1);
    gl.uniform1i(presentU.uBlue, 2);
    gl.uniform1i(presentU.uOrig, 3);
    gl.uniform1i(presentU.uDiffused, 4);
    gl.uniform2f(presentU.uOrigSize, imageSize.width, imageSize.height);
    gl.uniform1i(presentU.uCompare, compare ? 1 : 0);
    setQuantizeUniforms(presentU, post);
    gl.uniform1i(presentU.uDither, post.dither);
    gl.uniform1f(presentU.uDitherSize, post.ditherSize);
    gl.uniform1f(presentU.uScan, post.scan);
    gl.uniform1f(presentU.uScanPeriod, post.scanPeriod);
    gl.viewport(0, 0, current.width, current.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function accumulate(index: number) {
    if (!accumulation) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, accumulation.framebuffer);
    // 新しいパスを 1/(index+1) の重みで混ぜる（index 0 は置き換え）→ 全パスの平均になる。
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 1 / (index + 1));
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    drawPass(index, false);
    gl.disable(gl.BLEND);
  }

  function start(settings: BlurSettings, width: number, height: number) {
    if (!texture) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const key = `${imageVersion}|${width}x${height}|${blurKey(settings, imageSize.width, imageSize.height)}`;
    if (current && accumulation && key === accumulatedKey) {
      // ぼかしに関わる設定が同じ（ノイズ・ディザだけの変更など）: 累積を捨てずに、仕上げだけやり直す。
      current = { settings, width, height };
      present();
      return;
    }
    current = { settings, width, height };
    pass = 0;
    diffusedFor = { pass: -1, key: "" }; // 累積をやり直すので、誤差拡散の結果も無効にする
    if (ensureAccumulation(width, height)) {
      accumulatedKey = key;
      totalPasses = QUALITY_PASSES[settings.quality];
      accumulate(0);
      pass = 1;
      present();
    } else {
      // 浮動小数点の描画先がない環境: 1 パスを、サンプル数を増やして直接描く。
      totalPasses = 1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.BLEND);
      drawPass(0, true);
      pass = 1;
    }
  }

  return {
    canvas,
    maxSize: Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, 8192),
    setImage(source) {
      if (texture) gl.deleteTexture(texture);
      texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      // sRGB のまま保存し、読むときにリニアへ戻す（ミップマップもリニアで平均される）。
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      // 端は折り返して読む（引き伸ばしより自然）。
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      imageSize = { width: source.width, height: source.height };
      imageVersion++;
      diffusedFor = { pass: -1, key: "" };
      current = undefined;
    },
    start,
    refine() {
      if (!current || !accumulation || pass >= totalPasses) return false;
      accumulate(pass);
      pass++;
      present();
      return pass < totalPasses;
    },
    renderComplete(settings, width, height) {
      start(settings, width, height);
      while (current && accumulation && pass < totalPasses) {
        accumulate(pass);
        pass++;
      }
      present();
    },
    setCompare(on) {
      compare = on;
      present();
    },
    dispose() {
      if (texture) gl.deleteTexture(texture);
      gl.deleteTexture(blueTexture);
      gl.deleteTexture(diffusedTexture);
      for (const t of errorTextures) gl.deleteTexture(t);
      for (const f of diffuseFramebuffers) gl.deleteFramebuffer(f);
      if (accumulation) {
        gl.deleteTexture(accumulation.texture);
        gl.deleteFramebuffer(accumulation.framebuffer);
      }
      gl.deleteProgram(blurProgram);
      gl.deleteProgram(presentProgram);
      gl.deleteProgram(diffuseProgram);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
