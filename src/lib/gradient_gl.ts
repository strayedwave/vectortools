import { type gradientUniforms, MAX_COLORS } from "./gradient_model";

// グラデーションを、1 回の描画（全画面 1 枚）で作る。色は OKLab で混ぜる（sRGB で混ぜるより濁らない）。
// - メッシュ: 置いた点ごとの色を、距離の逆数のべきで重み付けして混ぜる（ゆらぎで、形を崩す）
// - フロー / リニア: 向きに沿った 0〜1 の位置で、色の列を引く（フローは、ゆらぎを 2 段重ねる）
// - ラジアル / コニック: 中心からの距離 / 角度で、色の列を引く
// 最後に、グレイン（粒状）と、わずかなディザ（8bit の縞を消す）を足す。

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uSize;
uniform float uAspect;
uniform int uStyle;
uniform int uCount;
uniform vec3 uLab[${MAX_COLORS}];
uniform int uPointCount;
uniform vec4 uPoints[${MAX_COLORS}];
uniform vec2 uWarpSeed;
uniform float uWarp;
uniform float uWarpScale;
uniform float uPower;
uniform float uEase;
uniform float uAngle;
uniform vec2 uCenter;
uniform float uGrain;
uniform float uGrainSize;
uniform float uGrainColor;
out vec4 outColor;

const float TAU = 6.2831853;

// 2D シンプレックスノイズ（Ashima Arts / Ian McEwan, MIT）
vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

// 2 段（大きなうねりだけ）。細かい波まで重ねると、雲のように荒れる。
float fbm(vec2 p) {
  float sum = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 2; i++) {
    sum += amplitude * snoise(p);
    p = p * 2.03 + vec2(11.7, 5.3);
    amplitude *= 0.5;
  }
  return sum;
}

vec3 oklabToLinear(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rand(uvec2 cell, uint salt) {
  return float(pcg(cell.x ^ pcg(cell.y ^ pcg(salt)))) / 4294967295.0;
}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

// 色の列を、位置 t（0〜1）で引く。cyclic なら、最後の色から最初の色へ戻る（コニック用）。
vec3 ramp(float t, bool cyclic) {
  float n = float(uCount);
  float position = cyclic ? fract(t) * n : clamp(t, 0.0, 1.0) * (n - 1.0);
  int i = int(floor(position));
  float f = fract(position);
  f = mix(f, f * f * (3.0 - 2.0 * f), uEase);
  int j = cyclic ? (i + 1) % uCount : min(i + 1, uCount - 1);
  i = min(i, uCount - 1);
  return mix(uLab[i], uLab[j], f);
}

// ramp と同じ位置での、色の鮮やかさ（OKLab の a, b の長さ）の補間
float rampChroma(float t, bool cyclic) {
  float n = float(uCount);
  float position = cyclic ? fract(t) * n : clamp(t, 0.0, 1.0) * (n - 1.0);
  int i = int(floor(position));
  float f = fract(position);
  f = mix(f, f * f * (3.0 - 2.0 * f), uEase);
  int j = cyclic ? (i + 1) % uCount : min(i + 1, uCount - 1);
  i = min(i, uCount - 1);
  return mix(length(uLab[i].yz), length(uLab[j].yz), f);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = vec2(frag.x, uSize.y - frag.y) / uSize;
  vec2 p = vec2(uv.x * uAspect, uv.y);

  // ゆらぎ: 位置を、ノイズでずらす（フローは、細かい波を重ねて、液体のように）
  vec2 q = p;
  q += uWarp * vec2(fbm(q * uWarpScale + uWarpSeed), fbm(q * uWarpScale + uWarpSeed.yx + 17.3));
  if (uStyle == 1) {
    q += 0.5 * uWarp * vec2(snoise(q * uWarpScale * 1.7 + uWarpSeed.yx), snoise(q * uWarpScale * 1.7 + uWarpSeed + 31.1));
  }

  vec3 lab;
  float chroma = 0.0; // 混ぜる前の色の鮮やかさ（重み付き平均）
  if (uStyle == 0) {
    vec3 sum = vec3(0.0);
    float weights = 0.0;
    float chromaSum = 0.0;
    for (int i = 0; i < ${MAX_COLORS}; i++) {
      if (i >= uPointCount) break;
      vec2 point = vec2(uPoints[i].x * uAspect, uPoints[i].y);
      vec2 d = q - point;
      float w = uPoints[i].z / pow(dot(d, d) + 0.003, uPower * 0.5);
      vec3 color = uLab[int(uPoints[i].w)];
      sum += color * w;
      chromaSum += length(color.yz) * w;
      weights += w;
    }
    lab = sum / max(weights, 1e-6);
    chroma = chromaSum / max(weights, 1e-6);
  } else {
    vec2 centered = q - vec2(uAspect * 0.5, 0.5);
    float t;
    if (uStyle == 1 || uStyle == 2) {
      vec2 direction = vec2(cos(uAngle), sin(uAngle));
      float extent = abs(direction.x) * uAspect + abs(direction.y);
      t = dot(centered, direction) / extent + 0.5;
    } else if (uStyle == 3) {
      vec2 c = vec2(uCenter.x * uAspect, uCenter.y);
      float far = max(max(length(c), length(c - vec2(uAspect, 0.0))), max(length(c - vec2(0.0, 1.0)), length(c - vec2(uAspect, 1.0))));
      t = length(q - c) / far;
    } else {
      vec2 c = vec2(uCenter.x * uAspect, uCenter.y);
      t = fract((atan(q.y - c.y, q.x - c.x) + uAngle) / TAU);
    }
    lab = ramp(t, uStyle == 4);
    chroma = rampChroma(t, uStyle == 4);
  }
  // 補色どうしなどを混ぜると、中間が灰色に濁る。混ぜた色の鮮やかさを、混ぜる前の色の平均に近づける。
  float mixed = length(lab.yz);
  if (mixed > 1e-4 && chroma > mixed) lab.yz *= mix(1.0, min(chroma / mixed, 2.5), 0.75);

  vec3 rgb = encode(oklabToLinear(lab));

  // グレイン: 粒ごとの固定の乱数（中間調に強く、白・黒では弱く）
  if (uGrain > 0.0) {
    uvec2 cell = uvec2(floor(vec2(frag.x, uSize.y - frag.y) / uGrainSize));
    float l = clamp(dot(rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    float weight = mix(0.35, 1.0, 4.0 * l * (1.0 - l));
    float mono = rand(cell, 0u) + rand(cell, 1u) - 1.0;
    vec3 color = vec3(rand(cell, 2u) + rand(cell, 3u) - 1.0, rand(cell, 4u) + rand(cell, 5u) - 1.0, rand(cell, 6u) + rand(cell, 7u) - 1.0);
    rgb += mix(vec3(mono), color, uGrainColor) * uGrain * weight;
  }
  // 8bit の縞（バンディング）を消す、ごくわずかなノイズ
  rgb += (hash(frag) + hash(frag + 1.7) - 1.0) / 255.0;
  outColor = vec4(clamp(rgb, 0.0, 1.0), 1.0);
}`;

export interface GradientRenderer {
  readonly canvas: HTMLCanvasElement;
  /** 指定の大きさで、1 枚描く（canvas の大きさも、これに合わせる）。 */
  render(values: ReturnType<typeof gradientUniforms>, width: number, height: number): void;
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

/** WebGL2 が使えなければ例外を投げる。 */
export function createGradientRenderer(): GradientRenderer {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  });
  if (!context) throw new Error("このブラウザーでは WebGL2 を使えません。");
  const gl: WebGL2RenderingContext = context;

  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`シェーダーをリンクできませんでした: ${gl.getProgramInfoLog(program)}`);
  }
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());

  const u = Object.fromEntries(
    [
      "uSize", "uAspect", "uStyle", "uCount", "uLab", "uPointCount", "uPoints", "uWarpSeed", "uWarp", "uWarpScale",
      "uPower", "uEase", "uAngle", "uCenter", "uGrain", "uGrainSize", "uGrainColor",
    ].map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Record<string, WebGLUniformLocation | null>;

  return {
    canvas,
    render(values, width, height) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.uniform2f(u.uSize, width, height);
      gl.uniform1f(u.uAspect, values.aspect);
      gl.uniform1i(u.uStyle, values.style);
      gl.uniform1i(u.uCount, values.count);
      gl.uniform3fv(u.uLab, new Float32Array(values.labs));
      gl.uniform1i(u.uPointCount, values.pointCount);
      gl.uniform4fv(u.uPoints, new Float32Array(values.points));
      gl.uniform2f(u.uWarpSeed, values.warpSeed[0], values.warpSeed[1]);
      gl.uniform1f(u.uWarp, values.warp);
      gl.uniform1f(u.uWarpScale, values.warpScale);
      gl.uniform1f(u.uPower, values.power);
      gl.uniform1f(u.uEase, values.ease);
      gl.uniform1f(u.uAngle, values.angle);
      gl.uniform2f(u.uCenter, values.center[0], values.center[1]);
      gl.uniform1f(u.uGrain, values.grain);
      gl.uniform1f(u.uGrainSize, values.grainSize);
      gl.uniform1f(u.uGrainColor, values.grainColor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
