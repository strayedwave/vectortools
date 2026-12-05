/**
 * Holo: 画像を、ホロ PP（ホログラムの虹色フィルム）を貼ったカードのように、3D で表示して、PNG で書き出す。
 * 虹の色は、見る角度と、光の向きで変わる（回折格子の、ハーフベクトルに応じた色の移り変わり）。
 */
export async function createHoloRenderer(stage, cancelled) {
  const THREE = await import('three');
  if (cancelled()) return;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  stage.append(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  const backgroundColor = new THREE.Color('#edede9');
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
  const card = new THREE.Group();
  scene.add(card);

  const uniforms = {
    map: { value: null },
    cardSize: { value: new THREE.Vector2(3, 2) },
    corner: { value: 0.04 },
    lightDir: { value: new THREE.Vector3(0.35, 0.55, 0.75) },
    pattern: { value: 0 },
    strength: { value: 0.8 },
    sensitivity: { value: 1.2 },
    patternScale: { value: 1 },
    patternDirection: { value: new THREE.Vector2(1, 0) },
    saturation: { value: 0.85 },
    hueShift: { value: 0 },
    gloss: { value: 0.35 },
    blendMode: { value: 0 },
    wrinkle: { value: 0.6 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    transparent: true,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vT;
      varying vec3 vB;
      varying vec3 vN;
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPos = world.xyz;
        vT = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
        vB = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
        vN = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      uniform vec2 cardSize;
      uniform float corner;
      uniform vec3 lightDir;
      uniform int pattern;
      uniform float strength;
      uniform float sensitivity;
      uniform float patternScale;
      uniform vec2 patternDirection;
      uniform float saturation;
      uniform float hueShift;
      uniform float gloss;
      uniform int blendMode;
      uniform float wrinkle;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vT;
      varying vec3 vB;
      varying vec3 vN;

      vec3 spectrum(float t) {
        return 0.5 + 0.5 * cos(6.2831853 * (t + hueShift + vec3(0.0, 0.3333, 0.6667)));
      }
      float hash12(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); // 勾配も、なめらかにつながる補間（帯が、折れ曲がらない）
        return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
                   mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float sum = 0.0, amp = 0.5;
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
        for (int i = 0; i < 5; i++) { sum += amp * vnoise(p); p = turn * p * 2.03 + 17.0; amp *= 0.5; }
        return sum;
      }
      float fbm3(vec2 p) {
        float sum = 0.0, amp = 0.62;
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
        for (int i = 0; i < 3; i++) { sum += amp * vnoise(p); p = turn * p * 1.9 + 11.0; amp *= 0.3; }
        return sum;
      }
      // しわの細かい粒（くしゃっとした面の、細かい傾き）
      vec2 wrinkleGrad(vec2 p) {
        vec2 q = p * 170.0;
        float e = 0.4;
        float gx = fbm(q + vec2(e, 0.0)) - fbm(q - vec2(e, 0.0));
        float gy = fbm(q + vec2(0.0, e)) - fbm(q - vec2(0.0, e));
        return vec2(gx, gy) * 0.55;
      }
      // 大きなうねり（箔の、ゆるやかな曲がり）。一方向に引き伸ばして、虹の帯が、同じ向きに流れるようにする
      vec2 flowGrad(vec2 p, vec2 dir) {
        vec2 across = vec2(-dir.y, dir.x);
        vec2 q = vec2(dot(p, dir) * 0.075, dot(p, across) * 0.72) * patternScale;
        float e = 0.06;
        float gx = fbm3(q + vec2(e, 0.0)) - fbm3(q - vec2(e, 0.0));
        float gy = fbm3(q + vec2(0.0, e)) - fbm3(q - vec2(0.0, e));
        vec2 g = vec2(gx, gy) / (2.0 * e);
        return (dir * g.x * 0.075 + across * g.y * 0.72) * patternScale;
      }      vec2 hash22(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.xx + q.yz) * q.zy);
      }

      void main() {
        vec2 p = (vUv - 0.5) * cardSize;
        // 角の丸いカード（透明な背景に書き出すために、形は、アルファで切り抜く）
        float radius = corner * min(cardSize.x, cardSize.y);
        vec2 q = abs(p) - 0.5 * cardSize + radius;
        float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
        float edge = max(fwidth(sd), 1e-4);
        float alpha = 1.0 - smoothstep(-edge, edge, sd);
        if (alpha <= 0.002) discard;

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 L = normalize(lightDir);
        vec3 H = normalize(L + V);
        // 回折の色を決める、ハーフベクトル（カードの面の中の向き）
        vec2 Ht = vec2(dot(H, normalize(vT)), dot(H, normalize(vB))) * (gl_FrontFacing ? 1.0 : -1.0);
        vec2 wr = wrinkleGrad(p) * wrinkle;
        Ht += wr * 0.02;
        vec3 Nw = normalize(N - (normalize(vT) * wr.x + normalize(vB) * wr.y) * 0.6);
        vec2 dir = normalize(patternDirection);
        vec2 across = vec2(-dir.y, dir.x);
        float shift = dot(Ht, dir) * sensitivity * 5.0;

        vec3 color = vec3(0.0);
        float mask = 1.0;
        if (pattern == 0) {
          // レインボー: 面の位置と、角度で、虹の帯が流れる
          color = spectrum(shift + dot(p, across) * patternScale * 0.45);
        } else if (pattern == 1) {
          // ストライプ: 細い線の回折格子
          float s = dot(p, across) * patternScale * 16.0;
          float line = 1.0 - smoothstep(0.18, 0.5, abs(fract(s) - 0.5));
          color = spectrum(shift + s * 0.03);
          mask = 0.3 + 0.9 * line;
        } else if (pattern == 2) {
          // スパークル: 粒ごとに、向きが違い、動かすと、光る粒が変わる
          vec2 cell = floor(p * patternScale * 70.0);
          vec2 h = hash22(cell);
          vec3 grain = normalize(vec3((h - 0.5) * 1.4, 1.0));
          vec3 Hn = normalize(vec3(Ht, max(dot(H, N), 0.0001)));
          float spark = pow(max(dot(grain, Hn), 0.0), 90.0);
          color = spectrum(h.x * 3.0 + shift * 0.5);
          mask = 0.04 + spark * 6.0;
        } else if (pattern == 3) {
          // スター: 中心から放射状の、光の筋
          vec2 pc = p / max(cardSize.x, cardSize.y);
          float angle = atan(pc.y, pc.x);
          float rad = length(pc);
          color = spectrum(rad * patternScale * 2.2 + sin(angle * 6.0) * 0.12 + shift * 0.8);
          mask = 0.55 + 0.45 * cos(angle * 12.0 + shift * 3.0);
        } else if (pattern == 5) {
          // ホロペーパー: 箔の、ゆるやかなうねりの傾きで、回折の色が決まる。
          // 傾きが急な所には、鋭い虹の線、緩やかな所には、淡い色の広い面ができる。細かい粒は、境目を、ざらつかせる。
          vec2 lg = flowGrad(p, dir) * (1.45 + wrinkle * 0.9);
          float steep = length(lg);
          float phase = shift * 0.6 + dot(lg, dir) * 1.15 + dot(lg, across) * 0.45 + dot(p, across) * 0.05
            + dot(wr, dir) * 0.06;
          vec3 first = spectrum(phase);
          vec3 second = spectrum(phase * 1.85 + 0.27);
          vec3 diffraction = mix(first, second, 0.28);
          float sat = smoothstep(0.08, 1.1, steep);
          vec3 silver = vec3(0.84, 0.88, 0.93);
          color = mix(silver, diffraction, 0.5 + 0.5 * sat);
        } else {          // ドット: 丸い粒の、ホロ
          vec2 cell = p * patternScale * 14.0;
          vec2 local = fract(cell) - 0.5;
          vec2 h = hash22(floor(cell));
          float dotMask = 1.0 - smoothstep(0.26, 0.4, length(local));
          color = spectrum(shift + h.x * 0.35);
          mask = 0.18 + 0.82 * dotMask;
        }
        float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
        color = mix(vec3(luma), color, saturation);
        vec3 base = texture2D(map, vUv).rgb;
        float baseLuma = dot(base, vec3(0.2126, 0.7152, 0.0722));
        // 絵柄の明るい所ほど、虹が強く映る（暗い所は、絵が見える。本物のホロ PP は、光沢が強い面に、虹が出る）
        float reflectivity = 0.55 + 0.45 * smoothstep(0.05, 0.75, baseLuma);
        vec3 holo = color * mask * strength * reflectivity;
        vec3 result;
        if (blendMode == 0) {
          // スクリーン: 暗い所も、光って、虹が乗る
          result = 1.0 - (1.0 - base) * (1.0 - clamp(holo, 0.0, 1.0));
        } else if (blendMode == 1) {
          // なじませ: 絵柄の明るさを残して、色味を、虹にする
          result = base * mix(vec3(1.0), color * 2.0 * mask, clamp(strength * 0.55, 0.0, 1.0)) + holo * 0.12;
        } else if (blendMode == 2) {
          // 加算: 強く光る
          result = base + holo;
        } else if (blendMode == 3) {
          // 箔に印刷: 箔の上に、絵柄を刷ったように、絵柄の明るさで、箔の光が見える
          result = color * mix(vec3(1.0), base * 1.25, clamp(strength, 0.0, 1.0));
        } else {
          // 箔だけ
          result = color;
        }
        // しわの陰影と、白い光沢（しわの面ごとに、光る）
        float grain = clamp(dot(Nw, L), 0.0, 1.0);
        result *= (blendMode >= 3 ? 0.78 : 0.9) + (blendMode >= 3 ? 0.46 : 0.2) * grain;
        result += vec3(gloss * pow(max(dot(Nw, H), 0.0), 48.0));
        // 裏面は、白い紙
        if (!gl_FrontFacing) result = vec3(0.93);
        gl_FragColor = vec4(result, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  let mesh;
  let aspect = 1.5;
  let texture;

  function buildCard() {
    mesh?.geometry.dispose();
    if (mesh) card.remove(mesh);
    const long = 3.2;
    const width = aspect >= 1 ? long : long * aspect;
    const height = aspect >= 1 ? long / aspect : long;
    uniforms.cardSize.value.set(width, height);
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    card.add(mesh);
    fit();
  }

  /** 画像（キャンバスか、ImageBitmap）を、カードの絵柄にする。大きすぎる画像は、GPU の上限に合わせて縮める。 */
  function setImage(source) {
    const limit = Math.min(4096, renderer.capabilities.maxTextureSize);
    const scale = Math.min(1, limit / Math.max(source.width, source.height));
    const surface = document.createElement('canvas');
    surface.width = Math.max(1, Math.round(source.width * scale));
    surface.height = Math.max(1, Math.round(source.height * scale));
    const context = surface.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, surface.width, surface.height);
    texture?.dispose();
    texture = new THREE.CanvasTexture(surface);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    uniforms.map.value = texture;
    aspect = surface.width / surface.height;
    buildCard();
    needsRender = true;
  }

  let exporting = false;
  let needsRender = true;
  let settings;
  let zoom = 1;

  function fit() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height);
    applyCamera(width / height);
    needsRender = true;
  }
  /** カードが、画面に収まる距離に、カメラを置く（傾けても、はみ出さないように、余裕を持たせる） */
  function applyCamera(viewAspect) {
    camera.aspect = viewAspect;
    const half = uniforms.cardSize.value;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const reachY = (half.y / 2) * 1.28, reachX = (half.x / 2) * 1.28;
    camera.position.set(0, 0, Math.max(reachY / tan, reachX / (tan * viewAspect)) / zoom);
    camera.near = 0.1;
    camera.far = 100;
    camera.updateProjectionMatrix();
  }
  const resize = new ResizeObserver(() => { if (!exporting) fit(); });
  resize.observe(stage);

  // ---- 操作: ドラッグで回転
  const home = [0.2, -0.38, 0];
  card.rotation.set(...home);
  const rotationAxis = new THREE.Vector3();
  const deltaRotation = new THREE.Quaternion();
  let pointer = null;
  canvas.addEventListener('pointerdown', event => {
    if (exporting || pointer !== null || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    const distance = Math.hypot(dx, dy);
    if (!distance) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    rotationAxis.set(dy / distance, dx / distance, 0);
    deltaRotation.setFromAxisAngle(rotationAxis, distance * 0.006);
    card.quaternion.premultiply(deltaRotation).normalize();
    needsRender = true;
  });
  const release = event => { if (pointer?.id === event.pointerId) pointer = null; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('lostpointercapture', release);

  // 自動で揺らす: 基本の向きに、ゆっくりした揺れを足す
  let sway = 0;
  const swayRotation = new THREE.Quaternion();
  const swayEuler = new THREE.Euler();
  let swayApplied = new THREE.Quaternion();

  function applySway(time) {
    // 前回の揺れを戻して、新しい揺れを掛ける
    card.quaternion.premultiply(swayApplied.clone().invert());
    swayEuler.set(Math.sin(time * 0.0008) * 0.22, Math.sin(time * 0.0011 + 1.2) * 0.4, 0);
    swayRotation.setFromEuler(swayEuler);
    swayApplied = swayRotation.clone();
    card.quaternion.premultiply(swayApplied);
  }

  function render() {
    renderer.render(scene, camera);
  }

  // 何も変わっていないときは、描き直さない（プレビューを軽く保つ）
  renderer.setAnimationLoop(time => {
    if (exporting) return;
    if (settings?.sway) {
      applySway(time);
      sway = 1;
      needsRender = true;
    } else if (sway) {
      card.quaternion.premultiply(swayApplied.clone().invert());
      swayApplied = new THREE.Quaternion();
      sway = 0;
      needsRender = true;
    }
    if (needsRender && material.uniforms.map.value) {
      needsRender = false;
      render();
    }
  });

  const patterns = { rainbow: 0, stripe: 1, glitter: 2, star: 3, dots: 4, paper: 5 };
  const blends = { screen: 0, soft: 1, add: 2, print: 3, foil: 4 };

  function exportPng(longSide, transparent) {
    exporting = true;
    const previousSize = renderer.getSize(new THREE.Vector2());
    const previousRatio = renderer.getPixelRatio();
    const previousBackground = scene.background;
    try {
      const viewAspect = previousSize.x / previousSize.y;
      const width = viewAspect >= 1 ? longSide : Math.max(1, Math.round(longSide * viewAspect));
      const height = viewAspect >= 1 ? Math.max(1, Math.round(longSide / viewAspect)) : longSide;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      applyCamera(width / height);
      scene.background = transparent ? null : backgroundColor;
      render();
      return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG')), 'image/png');
      });
    } finally {
      renderer.setPixelRatio(previousRatio);
      renderer.setSize(previousSize.x, previousSize.y);
      scene.background = previousBackground;
      exporting = false;
      applyCamera(previousSize.x / previousSize.y);
      needsRender = true;
    }
  }

  return {
    setImage,
    update(next) {
      settings = next;
      uniforms.pattern.value = patterns[next.pattern] ?? 0;
      uniforms.strength.value = next.strength;
      uniforms.sensitivity.value = next.sensitivity;
      uniforms.patternScale.value = next.scale;
      const angle = THREE.MathUtils.degToRad(next.angle);
      uniforms.patternDirection.value.set(Math.cos(angle), Math.sin(angle));
      uniforms.saturation.value = next.saturation;
      uniforms.hueShift.value = next.hue / 360;
      uniforms.gloss.value = next.gloss;
      uniforms.blendMode.value = blends[next.blend] ?? 0;
      uniforms.corner.value = next.corner;
      uniforms.wrinkle.value = next.wrinkle;
      const light = THREE.MathUtils.degToRad(next.lightAngle);
      uniforms.lightDir.value.set(Math.sin(light) * 0.7, 0.45, 0.75 + Math.cos(light) * 0.2).normalize();
      scene.background = next.transparent ? null : backgroundColor;
      needsRender = true;
    },
    setView(mode, nextZoom) {
      backgroundColor.set(mode === 'dark' ? '#242425' : '#edede9');
      zoom = nextZoom;
      if (!exporting) applyCamera(stage.clientWidth / Math.max(1, stage.clientHeight));
      needsRender = true;
    },
    resetView() {
      card.quaternion.setFromEuler(new THREE.Euler(...home));
      swayApplied = new THREE.Quaternion();
      needsRender = true;
    },
    exportPng,
    dispose() {
      renderer.setAnimationLoop(null);
      resize.disconnect();
      texture?.dispose();
      mesh?.geometry.dispose();
      material.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
