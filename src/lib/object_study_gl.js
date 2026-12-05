import { layoutItems } from './object_layout';

export async function createObjectStudyRenderer(stage, cancelled, selectPart) {
  const THREE = await import('three');
  if (cancelled()) return;
  let settings;
  let parts;
  let shapes = [];
  let shapeSignature = '';
  // alpha: 背景を透過して書き出せるように、アルファのあるキャンバスにする（透過しないときは、アルファ 1 で描く）。
  // antialias は不要: 物体は、MSAA 付きの描画先に描き、キャンバスには、全面を覆う 1 枚を描くだけ
  // （キャンバス自体を MSAA にすると、メモリを 4 倍使う）。
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  stage.append(renderer.domElement);

  const scene = new THREE.Scene();
  const backgroundColor = new THREE.Color('#edede9');
  scene.background = backgroundColor;
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x242426);
  for (const [x, y, z, width, height, intensity] of [
    [-4, 3, 3, 3.2, 7, 4.5], [4, 1, 1, 0.65, 6, 5.5], [0, 5, -2, 8, 3, 3.5],
    [0, -4, 2, 6, 3, 0.85], [1, 2, -5, 7, 0.85, 4],
    [0, 0, 6, 9, 7, 0.36], [-3, -2, -4, 6, 6, 0.42],
  ]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
      new THREE.ShaderMaterial({
        uniforms: { intensity: { value: intensity } },
        vertexShader: `
          varying vec2 panelUv;
          void main() {
            panelUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float intensity;
          varying vec2 panelUv;
          void main() {
            vec2 edge = min(panelUv, 1.0 - panelUv);
            float falloff = smoothstep(0.0, 0.16, edge.x)
              * smoothstep(0.0, 0.16, edge.y);
            gl_FragColor = vec4(vec3(mix(0.018, intensity, falloff)), 1.0);
          }
        `,
      }));
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    studio.add(panel);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studioReflection = pmrem.fromScene(studio, 0.035);
  scene.environment = studioReflection.texture;
  studio.traverse(panel => {
    panel.geometry?.dispose();
    panel.material?.dispose();
  });

  // 背景のグラデーション: 世界座標に置いた大きな板（高画質レンダリングのタイル分割でも、継ぎ目が出ない）。
  // ガラスの屈折にも映る。階調の縞は、細かいノイズで消す。
  const bgUniforms = {
    bgA: { value: new THREE.Color('#232a6e') }, bgB: { value: new THREE.Color('#f2a0c0') },
    bgDirection: { value: new THREE.Vector2(0, -1) },
  };
  const bgPlane = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.ShaderMaterial({
    uniforms: bgUniforms,
    vertexShader: `
      varying vec2 bgPosition;
      void main() {
        bgPosition = (modelMatrix * vec4(position, 1.0)).xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 bgA;
      uniform vec3 bgB;
      uniform vec2 bgDirection;
      varying vec2 bgPosition;
      void main() {
        float t = clamp(dot(bgPosition, bgDirection) / 8.0 + 0.5, 0.0, 1.0);
        t = t * t * (3.0 - 2.0 * t);
        float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        gl_FragColor = vec4(mix(bgA, bgB, t) + noise * 0.004, 1.0);
      }
    `,
    toneMapped: false,
  }));
  bgPlane.position.z = -16;
  bgPlane.visible = false;
  bgPlane.frustumCulled = false;
  scene.add(bgPlane);
  const camera = new THREE.OrthographicCamera();
  camera.position.z = 12;
  const object = new THREE.Group();
  const home = [0.26, -0.46, -0.12];
  object.rotation.set(...home);
  scene.add(object);
  const metal = new THREE.MeshPhysicalMaterial({
    metalness: 1, clearcoat: 0.22, clearcoatRoughness: 0.13,
  });
  // クロム: 色のない、鏡のような金属（スタジオの白い板と黒い板が、そのまま映る）
  const chrome = new THREE.MeshPhysicalMaterial({ metalness: 1, roughness: 0.02, color: 0xffffff });
  // アイリデセント: シャボン玉や CD のように、見る角度で色が移る薄膜
  const iridescent = new THREE.MeshPhysicalMaterial({
    metalness: 0.9, roughness: 0.12, color: 0xffffff, clearcoat: 0.3, clearcoatRoughness: 0.05,
    iridescence: 1, iridescenceIOR: 1.3, iridescenceThicknessRange: [180, 800], envMapIntensity: 1.4,
  });
  // CD やホログラムのように、強く反射する所だけに、虹の帯が出る（それ以外は、無彩色のまま）。
  // 色は、反射の向きで、細かく変わる（光が、角度ごとに、波長に分かれる）。
  iridescent.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      {
        vec3 filmView = normalize(vViewPosition);
        vec3 filmReflect = reflect(-filmView, normal);
        float filmPhase = dot(filmReflect, normalize(vec3(-0.55, 0.65, 0.7))) * 2.6
          + dot(filmReflect, normalize(vec3(0.8, 0.4, 0.45))) * 1.7
          + dot(normal, vec3(0.5, 0.4, 0.2)) * 0.8;
        vec3 film = 0.5 + 0.5 * cos(6.2831853 * (filmPhase + vec3(0.0, 0.33, 0.67)));
        float shine = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        float onHighlight = smoothstep(0.22, 1.1, shine);
        outgoingLight = mix(outgoingLight, outgoingLight * film * 1.7, onHighlight * 0.92);
      }
      #include <opaque_fragment>`);
  };  const prismSpectrum = { value: 0 };
  const glassReflectionBoost = { value: 0 };
  const glass = new THREE.MeshPhysicalMaterial();
  const glassContrast = { value: 0 };
  glass.onBeforeCompile = shader => {
    shader.uniforms.prismSpectrum = prismSpectrum;
    shader.uniforms.glassReflectionBoost = glassReflectionBoost;
    shader.uniforms.glassContrast = glassContrast;
    shader.vertexShader = 'attribute float solidFlag;\nattribute float bevelT;\nvarying float vSolid;\nvarying float vBevelT;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSolid = solidFlag;\n  vBevelT = bevelT;');
    shader.fragmentShader = 'varying float vSolid;\nvarying float vBevelT;\n' + shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // 立体のガラスは、面がわずかにうねる（反射と屈折が、面の中で、ゆるやかに変わる）
      normal = normalize(normal + vSolid * 0.07 * vec3(
        sin(vViewPosition.y * 1.7 + vViewPosition.x * 0.8),
        sin(vViewPosition.x * 1.3 - vViewPosition.y * 0.7), 0.0));`);
    shader.fragmentShader = 'uniform float prismSpectrum;\nuniform float glassReflectionBoost;\nuniform float glassContrast;\n'
      + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      // 正面から見た面は、反射を弱めて、透けて見せる（斜めの所ほど、強く映る）。白く濁って、プラスチックに見えるのを防ぐ
      outgoingLight += reflectedLight.indirectSpecular * glassReflectionBoost
        * mix(mix(0.2, 0.7, vSolid), 1.0, pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 1.5));
      if (prismSpectrum > 0.0) {
        vec3 viewRay = normalize(vViewPosition);
        vec3 reflected = reflect(-viewRay, normal);
        float grazing = pow(1.0 - clamp(dot(viewRay, normal), 0.0, 1.0), 2.0);
        vec3 key = normalize(vec3(-0.55, 0.65, 0.7));
        vec3 strip = normalize(vec3(0.8, 0.4, 0.45));
        vec3 split = vec3(-0.042, 0.0, 0.052) * prismSpectrum;
        vec3 keyAngle = vec3(dot(reflected, key)) + split;
        vec3 stripAngle = vec3(dot(reflected, strip)) - split;
        vec3 keyBand = smoothstep(vec3(0.51), vec3(0.62), keyAngle)
          * (1.0 - smoothstep(vec3(0.70), vec3(0.82), keyAngle));
        vec3 rimBand = smoothstep(vec3(0.23), vec3(0.35), stripAngle)
          * (1.0 - smoothstep(vec3(0.46), vec3(0.59), stripAngle));
        outgoingLight += min(prismSpectrum, 2.0) * grazing
          * (0.4 * keyBand + 0.55 * rimBand);
      }
      if (glassContrast > 0.0) {
        // 縁に、白と黒の、はっきりした反射（白い板と、黒い板が映る）。向きが変わると、帯が動く。
        vec3 viewRay = normalize(vViewPosition);
        vec3 reflected = reflect(-viewRay, normal);
        // 縁: 面が、視線に対して斜めの所と、法線が急に変わる所（面取り・角）
        float grazing = smoothstep(0.08, 0.55, 1.0 - clamp(dot(viewRay, normal), 0.0, 1.0));
        float curvature = smoothstep(0.015, 0.1, length(fwidth(normal)));
        float edge = max(grazing * 0.3, curvature);
        float whiteA = dot(reflected, normalize(vec3(-0.55, 0.65, 0.7)));
        float whiteB = dot(reflected, normalize(vec3(0.85, 0.3, 0.45)));
        float blackA = dot(reflected, normalize(vec3(0.15, -0.85, 0.5)));
        float blackB = dot(reflected, normalize(vec3(-0.9, -0.2, 0.4)));
        float white = max(smoothstep(0.66, 0.69, whiteA),
          smoothstep(0.08, 0.11, whiteB) * (1.0 - smoothstep(0.36, 0.39, whiteB)));
        float black = max(smoothstep(0.12, 0.15, blackA) * (1.0 - smoothstep(0.66, 0.69, blackA)),
          smoothstep(0.30, 0.33, blackB));
        float strength = edge * glassContrast;
        float black01 = clamp(black * strength * (1.0 - white), 0.0, 1.0) * 0.85;
        float white01 = clamp(white * strength, 0.0, 1.0);
        outgoingLight = mix(outgoingLight, vec3(0.0), black01);
        outgoingLight = mix(outgoingLight, vec3(1.8), white01);
        // 輪郭の縁は、真っ黒（斜めに入った光が、全反射して抜けない）。明るい背景でも、細い黒い縁がつく
        float rim = smoothstep(0.55, 0.93, 1.0 - clamp(dot(viewRay, normal), 0.0, 1.0)) * clamp(glassContrast * 1.6, 0.0, 1.0);
        // 角の丸み（面取りなど、急に曲がる所）も、黒く沈める。白いハイライトの帯は、その上に残る
        float roundness = length(fwidth(normal)) / max(length(fwidth(vViewPosition)), 1e-5);
        float roundMask = smoothstep(0.8, 3.5, roundness) * clamp(glassContrast * 1.6, 0.0, 1.0);
        // 立体は、丸みの真ん中がいちばん黒く、面に向かって、なだらかにぼける
        float softDark = smoothstep(0.05, 0.95, vBevelT) * clamp(glassContrast * 1.6, 0.0, 1.0);
        float cornerDark = mix(roundMask, softDark, step(0.5, vSolid));
        float dark = max(rim, cornerDark);
        outgoingLight = mix(outgoingLight, vec3(0.012), dark * (1.0 - white01));
        diffuseColor.a = max(diffuseColor.a, max(max(black01, white01), dark));
      }
      #include <opaque_fragment>
    `);
  };
  // 黒ガラス: 光をよく吸う、黒い透明なガラス。白い反射だけが、くっきり映る（ガラスと同じ描き方）
  const blackGlass = new THREE.MeshPhysicalMaterial();
  blackGlass.onBeforeCompile = shader => {
    glass.onBeforeCompile(shader);
    // 虹色の帯は入れず、白い反射だけを強く映す
    shader.uniforms.prismSpectrum = { value: 0 };
    shader.uniforms.glassReflectionBoost = { value: 1.8 };
  };
  // セラミック: つるつるの陶器。柔らかい拡散光と、くっきりした光沢（クリアコート）
  const ceramic = new THREE.MeshPhysicalMaterial({
    metalness: 0, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1, envMapIntensity: 2.4,
  });
  // アクリル: ガラスの表面を粗くした、すりガラス調（光がぼんやり拡散して、奥が柔らかく透ける）
  const acrylic = new THREE.MeshPhysicalMaterial();
  acrylic.onBeforeCompile = shader => {
    glass.onBeforeCompile(shader);
    // 虹色の帯は入れない
    shader.uniforms.prismSpectrum = { value: 0 };
    // 奥のぼかしを、滑らかにする: three.js の標準は、縮小画像（ミップ）の補間なので、ブロック状のまだらになる。
    // 少しぼかした縮小画像から、渦巻き状に多数の点を取って平均する（点の向きは、画素ごとに回して、縞を消す）。
    shader.fragmentShader = shader.fragmentShader.replace('#include <transmission_pars_fragment>',
      THREE.ShaderChunk.transmission_pars_fragment.replace(
        /vec4 getTransmissionSample\([\s\S]*?\n\s*\}\n/,
        `vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
          float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
          float radius = exp2( lod ) * 1.1 / transmissionSamplerSize.x;
          float aspect = transmissionSamplerSize.x / transmissionSamplerSize.y;
          float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
          vec4 sum = vec4( 0.0 );
          for ( int i = 0; i < 40; i ++ ) {
            float angle = float( i ) * 2.399963 + turn;
            float distance = sqrt( ( float( i ) + 0.5 ) / 40.0 ) * radius;
            vec2 uv = fragCoord + vec2( cos( angle ), sin( angle * 1.0 ) * aspect ) * distance;
            sum += textureLod( transmissionSamplerMap, uv, max( lod - 1.6, 0.0 ) );
          }
          return sum / 40.0;
        }
        `));
  };  // ダイクロイックガラス: 透けて見える色と、反射する色が、見る角度で入れ替わる（正面は色 A、斜めは色 B）
  const dichroicA = { value: new THREE.Color(0xff2f9e) };
  const dichroicB = { value: new THREE.Color(0x20d8c8) };
  const dichroic = new THREE.MeshPhysicalMaterial();
  dichroic.onBeforeCompile = shader => {
    glass.onBeforeCompile(shader);
    shader.uniforms.prismSpectrum = { value: 0 };
    shader.uniforms.dichroicA = dichroicA;
    shader.uniforms.dichroicB = dichroicB;
    shader.fragmentShader = 'uniform vec3 dichroicA;\nuniform vec3 dichroicB;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
      {
        vec3 dView = normalize(vViewPosition);
        float dTilt = 1.0 - clamp(dot(dView, normal), 0.0, 1.0);
        vec3 dTint = mix(dichroicA, dichroicB, smoothstep(0.08, 0.7, dTilt));
        // 透けた光は、その色に。反射する光は、補色になる
        outgoingLight = outgoingLight * mix(vec3(1.0), dTint * 1.3, 0.92)
          + reflectedLight.indirectSpecular * (vec3(1.0) - dTint) * 0.9;
      }
      #include <opaque_fragment>`);
  };
  const materialsByName = { metal, prism: glass, chrome, iridescent, blackglass: blackGlass, ceramic, acrylic, dichroic };
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, samples: Math.min(4, renderer.capabilities.maxSamples),
  });
  const selectionMask = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  const maskBackground = new THREE.Color(0);
  const maskMaterials = [new THREE.MeshBasicMaterial({ color: 0, toneMapped: false })];
  // 被写界深度のための、奥行き（カメラからの距離）の画像。物体がない所は、アルファが 0。
  const depthTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  const depthMaterial = new THREE.ShaderMaterial({
    vertexShader: `
      varying float viewDepth;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        viewDepth = -viewPosition.z;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      varying float viewDepth;
      void main() { gl_FragColor = vec4(viewDepth, 0.0, 0.0, 1.0); }
    `,
  });
  // 被写界深度のぼかし（プレビューと、高画質レンダリングで、共通）。
  // seed は、高画質レンダリングで、描き重ねるたびに、サンプルの向きを変えるための値。
  const focusBlurShader = `
    uniform sampler2D image;
    uniform sampler2D depthMap;
    uniform vec2 resolution;
    uniform float focusDepth;
    uniform float blurPx;
    uniform float blurTaps;
    uniform float seed;
    varying vec2 screenUv;

    // ぼけの大きさ（0〜1）。ピントの奥行きから 2.5 離れると最大。物体のない所は、無限に遠いものとして扱う。
    float blurAt(vec2 uv) {
      vec4 d = textureLod(depthMap, uv, 0.0);
      float depth = d.a > 0.5 ? d.r : 1000.0;
      return clamp(abs(depth - focusDepth) / 2.5, 0.0, 1.0);
    }

    // 円盤状に集めてぼかす。集める点のぼけが、ここまで届く場合だけ使う（ピントが合った物体の縁が、背景に滲まない）。
    // 色は、アルファを掛けた状態（背景を透過するときも、平均が正しくなる）。
    vec4 focusBlur() {
      vec4 center = textureLod(image, screenUv, 0.0);
      float radius = blurAt(screenUv) * blurPx;
      if (radius < 0.5) return center;
      float turn = fract(sin(dot(gl_FragCoord.xy + seed * vec2(37.0, 17.0), vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
      vec4 sum = center;
      float total = 1.0;
      for (int i = 0; i < 64; i++) {
        if (float(i) >= blurTaps) break;
        float angle = float(i) * 2.399963 + turn;
        float distance = sqrt((float(i) + 0.5) / blurTaps) * radius;
        vec2 uv = screenUv + vec2(cos(angle), sin(angle)) * distance / resolution;
        float reach = clamp(blurAt(uv) * blurPx - distance + 1.0, 0.0, 1.0);
        vec4 c = textureLod(image, uv, 0.0);
        // 明るい点は、にじんで大きな玉になる
        float weight = reach * (1.0 + max(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) - 1.0, 0.0));
        sum += c * weight;
        total += weight;
      }
      return sum / total;
    }
  `;
  const post = new THREE.Scene();
  const postCamera = new THREE.Camera();
  const lensPass = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: { value: target.texture },
      selectionMask: { value: selectionMask.texture },
      depthMap: { value: depthTarget.texture },
      resolution: { value: new THREE.Vector2(1, 1) },
      focusDepth: { value: 12 },
      blurPx: { value: 0 },
      blurTaps: { value: 40 },
      seed: { value: 0 },
      outlineStep: { value: new THREE.Vector2() },
      showSelection: { value: false },
      stepSize: { value: new THREE.Vector2() },
      glow: { value: 0.27 },
      glowTaps: { value: 12 },
    },
    vertexShader: `
      varying vec2 screenUv;
      void main() {
        screenUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D selectionMask;
      uniform vec2 outlineStep;
      uniform bool showSelection;
      uniform vec2 stepSize;
      uniform float glow;
      uniform float glowTaps;
      ${focusBlurShader}

      void main() {
        // 光のにじみ。プレビューは 12 点。書き出しでは、点を増やして、乱数で回して、筋が出ないようにする。
        vec3 spread = vec3(0.0);
        float turn = glowTaps > 12.5
          ? fract(sin(dot(gl_FragCoord.xy, vec2(26.651, 61.373))) * 24634.6345) * 6.2831853
          : 0.0;
        for (int i = 0; i < 128; i++) {
          if (float(i) >= glowTaps) break;
          float angle = float(i) * 2.399963 + turn;
          float radius = sqrt((float(i) + 0.5) / glowTaps);
          vec2 offset = vec2(cos(angle), sin(angle)) * stepSize * radius;
          vec3 sampleColor = textureLod(image, screenUv + offset, 0.0).rgb;
          spread += max(sampleColor - 1.0, 0.0);
        }
        vec4 base = focusBlur();
        vec3 light = glow * spread / glowTaps;
        // 光のにじみは、透明な所にも広がる（そこは、半透明の光になる）。明るさ（輝度）の分だけ不透明にして、色は飽和させない
        float alpha = clamp(base.a + dot(light, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
        // トーンマップは、アルファを掛ける前の色にかけて、あとからアルファを掛ける
        gl_FragColor = vec4((base.rgb + light) / max(alpha, 0.0001), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
        if (showSelection) {
          float id = texture2D(selectionMask, screenUv).r;
          vec2 x = vec2(outlineStep.x, 0.0);
          vec2 y = vec2(0.0, outlineStep.y);
          float edge = max(
            max(abs(id - texture2D(selectionMask, screenUv + x).r),
                abs(id - texture2D(selectionMask, screenUv - x).r)),
            max(abs(id - texture2D(selectionMask, screenUv + y).r),
                abs(id - texture2D(selectionMask, screenUv - y).r))
          );
          gl_FragColor = mix(gl_FragColor, vec4(0.32, 0.55, 1.0, 1.0), step(0.002, edge));
        }
      }
    `,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lensPass);
  screen.frustumCulled = false;
  post.add(screen);

  // ---------------------------------------------------------------- 透過（ガラスなど、背景が透ける素材）
  // 背景を「なし」で描くと、three.js は、屈折の向こうに、半透明の白を置いてしまう（白い背景を前提にした見た目になる）。
  // そこで、背景を黒と白で、2 回描いて、その差から、透け具合（アルファ）と、物体自身の色を求める。
  //   黒の上の絵 = 物体の色 A（アルファを掛けた色）、白の上の絵 = A + 透過率 T
  //   → アルファ = 1 − T、色 = A。どんな背景に重ねても、物体の色と、透けた背景が、正しく混ざる。
  const matteBlack = new THREE.Color(0x000000);
  const matteWhite = new THREE.Color(0xffffff);
  const matteScene = new THREE.Scene();
  const matteMaterial = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { onBlack: { value: null }, onWhite: { value: null } },
    vertexShader: `
      varying vec2 screenUv;
      void main() {
        screenUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D onBlack;
      uniform sampler2D onWhite;
      varying vec2 screenUv;
      void main() {
        vec3 a = texture2D(onBlack, screenUv).rgb;
        vec3 w = texture2D(onWhite, screenUv).rgb;
        float transmittance = clamp(dot(w - a, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
        gl_FragColor = vec4(a, 1.0 - transmittance);
      }
    `,
  });
  const matteQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matteMaterial);
  matteQuad.frustumCulled = false;
  matteScene.add(matteQuad);
  let matteBuffers;
  function matteTargets(samples) {
    if (matteBuffers && matteBuffers.samples !== samples) disposeMatte();
    matteBuffers ??= {
      samples,
      black: new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples }),
      white: new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples }),
    };
    matteBuffers.black.setSize(canvas.width, canvas.height);
    matteBuffers.white.setSize(canvas.width, canvas.height);
    return matteBuffers;
  }
  function disposeMatte() {
    matteBuffers?.black.dispose();
    matteBuffers?.white.dispose();
    matteBuffers = undefined;
  }
  /** 背景を透過して、屈折する素材（ガラスなど）があるときだけ、黒白 2 回の描画にする。 */
  function usesMatte() {
    return Boolean(settings?.transparent) && object.children.some(mesh => mesh.material.transmission > 0);
  }
  /** 物体を、destination に描く（透過で、ガラスがあるときは、黒白の差から、アルファを求める）。 */
  function renderScene(destination, samples) {
    if (!usesMatte()) {
      renderer.setRenderTarget(destination);
      renderer.render(scene, camera);
      return;
    }
    const buffers = matteTargets(samples);
    const background = scene.background;
    try {
      for (const [buffer, color] of [[buffers.black, matteBlack], [buffers.white, matteWhite]]) {
        scene.background = color;
        renderer.setRenderTarget(buffer);
        renderer.render(scene, camera);
      }
    } finally {
      scene.background = background;
    }
    matteMaterial.uniforms.onBlack.value = buffers.black.texture;
    matteMaterial.uniforms.onWhite.value = buffers.white.texture;
    renderer.setRenderTarget(destination);
    renderer.render(matteScene, postCamera);
  }


  function add(geometry, material = metal, partId = String(object.children.length)) {
    const override = parts[partId];
    material = materialsByName[override?.material] ?? (
      material === metal && materialsByName[settings.material] ? materialsByName[settings.material] : material
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.partId = partId;
    object.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- 形（枠・立体）と、角の処理
  // 角の処理: 'round'（ラウンド）/ 'chamfer'（面取り）/ 'step'（段）。大きさは edgeSize（枠の厚みに対する、角の大きさ）。
  let edgeStyle = 'round';
  let edgeSize = 0.035;

  /** 三角形を作る入れ物。三角形の向きは、法線（外向き）に合わせて、自動で直す。 */
  function createMesher() {
    const positions = [];
    const normals = [];
    const index = [];
    const flat = new THREE.Vector3();
    const edgeA = new THREE.Vector3();
    const edgeB = new THREE.Vector3();
    const at = (array, i) => new THREE.Vector3(array[i * 3], array[i * 3 + 1], array[i * 3 + 2]);
    return {
      vertex(position, normal) {
        positions.push(position.x, position.y, position.z);
        const unit = normal.clone().normalize();
        normals.push(unit.x, unit.y, unit.z);
        return positions.length / 3 - 1;
      },
      triangle(a, b, c) {
        edgeA.copy(at(positions, b)).sub(at(positions, a));
        edgeB.copy(at(positions, c)).sub(at(positions, a));
        flat.crossVectors(edgeA, edgeB);
        const outward = at(normals, a).add(at(normals, b)).add(at(normals, c));
        if (flat.dot(outward) < 0) index.push(a, c, b);
        else index.push(a, b, c);
      },
      geometry(solid = false) {
        const geometry = new THREE.BufferGeometry();
        // 立体の印（ガラスの面の揺らぎを、立体だけに掛けるため）
        if (solid) geometry.setAttribute('solidFlag', new THREE.Float32BufferAttribute(new Array(positions.length / 3).fill(1), 1));
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geometry.setIndex(index);
        return geometry;
      },
    };
  }

  // ---- 枠の断面（2 次元: u は輪郭から外向き、h は高さ）。法線も一緒に持つ。
  // 断面は、「つながった点の列」（piece）の並び。piece の間は、つながない（角の処理で、法線が急に変わる所）。
  const piece = (points, normals) => ({ points, normals });

  /** 断面の角 1 つ。h 方向の面（法線 (0, sh)）から、u 方向の面（法線 (su, 0)）へ向かう点の列。 */
  function cornerPieces(cu, ch, su, sh, b, edge, steps = 12) {
    if (edge === 'chamfer') {
      const n = [su * Math.SQRT1_2, sh * Math.SQRT1_2];
      return [piece([[cu - su * b, ch], [cu, ch - sh * b]], [n, n])];
    }
    if (edge === 'step') {
      const h = [0, sh];
      const u = [su, 0];
      return [
        piece([[cu - su * b, ch], [cu - su * b, ch - sh * b / 2]], [u, u]),
        piece([[cu - su * b, ch - sh * b / 2], [cu - su * b / 2, ch - sh * b / 2]], [h, h]),
        piece([[cu - su * b / 2, ch - sh * b / 2], [cu - su * b / 2, ch - sh * b]], [u, u]),
        piece([[cu - su * b / 2, ch - sh * b], [cu, ch - sh * b]], [h, h]),
      ];
    }
    const points = [];
    const normals = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps * Math.PI / 2;
      const dir = [su * Math.sin(t), sh * Math.cos(t)];
      points.push([cu - su * b + b * dir[0], ch - sh * b + b * dir[1]]);
      normals.push(dir);
    }
    return [piece(points, normals)];
  }

  const reversed = pieces => pieces.map(p => piece([...p.points].reverse(), [...p.normals].reverse())).reverse();

  /** 枠の断面（輪郭から、内側へ width）。上面 → 外壁 → 下面 → 内壁の順に、ぐるりと 1 周。 */
  function framePieces(inner, outer, depth, b, edge) {
    const half = depth / 2;
    return [
      piece([[inner + b, half], [outer - b, half]], [[0, 1], [0, 1]]),
      ...cornerPieces(outer, half, 1, 1, b, edge),
      piece([[outer, half - b], [outer, -half + b]], [[1, 0], [1, 0]]),
      ...reversed(cornerPieces(outer, -half, 1, -1, b, edge)),
      piece([[outer - b, -half], [inner + b, -half]], [[0, -1], [0, -1]]),
      ...cornerPieces(inner, -half, -1, -1, b, edge),
      piece([[inner, -half + b], [inner, half - b]], [[-1, 0], [-1, 0]]),
      ...reversed(cornerPieces(inner, half, -1, 1, b, edge)),
    ];
  }

  /** 輪郭（path）に沿って、断面（pieces）を 1 周させる。path の各点は [x, y, 外向きの法線 x, y]。 */
  function sweep(path, pieces) {
    const mesher = createMesher();
    for (const { points, normals } of pieces) {
      const rows = path.map(([x, y, nx, ny]) => points.map(([u, h], j) => mesher.vertex(
        new THREE.Vector3(x + nx * u, y + ny * u, h), new THREE.Vector3(nx * normals[j][0], ny * normals[j][0], normals[j][1]))));
      for (let i = 0; i < path.length; i++) {
        const next = (i + 1) % path.length;
        for (let j = 0; j < points.length - 1; j++) {
          mesher.triangle(rows[i][j], rows[next][j], rows[next][j + 1]);
          mesher.triangle(rows[i][j], rows[next][j + 1], rows[i][j + 1]);
        }
      }
    }
    return mesher.geometry();
  }

  /** 角の丸い断面（内壁から、上面、外壁、下面の順）。半径 inner〜outer、高さ ±depth/2。 */
  function frameProfile(outer, inner, depth) {
    const halfDepth = depth / 2;
    const bevel = Math.min(edgeSize, halfDepth * 0.95, (outer - inner) / 4);
    const profile = [];
    // Trace the rounded cross section from the inner wall to the underside.
    for (const [radius, height, startAngle] of [
      [inner + bevel, halfDepth - bevel, Math.PI],
      [outer - bevel, halfDepth - bevel, Math.PI / 2],
      [outer - bevel, -halfDepth + bevel, 0],
      [inner + bevel, -halfDepth + bevel, -Math.PI / 2],
    ]) {
      for (let step = 0; step <= 12; step++) {
        const angle = startAngle - step * Math.PI / 24;
        profile.push(new THREE.Vector2(radius + bevel * Math.cos(angle),
          height + bevel * Math.sin(angle)));
      }
    }
    // The inner wall is vertical on both sides of the profile seam.
    profile.unshift(new THREE.Vector2(inner, 0));
    profile.push(profile[0].clone());
    return profile;
  }

  function roundFrame(outer, inner, depth) {
    if (edgeStyle === 'round') {
      return new THREE.LatheGeometry(frameProfile(outer, inner, depth).reverse(), 256).rotateX(Math.PI / 2);
    }
    const b = Math.min(edgeSize, depth / 2 * 0.95, (outer - inner) / 4);
    const path = Array.from({ length: 256 }, (_, i) => {
      const angle = i / 256 * Math.PI * 2;
      return [0, 0, Math.cos(angle), Math.sin(angle)];
    });
    return sweep(path, framePieces(inner, outer, depth, b, edgeStyle));
  }

  // 角の丸い多角形の輪郭（反時計回り）。各点は [x, y, 外向きの法線 x, y]
  function polygonPath(sides, apothem, cornerRadius, arcSteps = 24) {
    const step = Math.PI / sides;
    const firstAngle = sides === 4 ? Math.PI / 4 : Math.PI / 2;
    const centerDistance = (apothem - cornerRadius) / Math.cos(step);
    const path = [];
    for (let corner = 0; corner < sides; corner++) {
      const angle = firstAngle + corner * 2 * step;
      const cx = Math.cos(angle) * centerDistance;
      const cy = Math.sin(angle) * centerDistance;
      for (let s = 0; s <= arcSteps; s++) {
        const phi = angle - step + s * 2 * step / arcSteps;
        path.push([cx + Math.cos(phi) * cornerRadius, cy + Math.sin(phi) * cornerRadius, Math.cos(phi), Math.sin(phi)]);
      }
    }
    return path;
  }

  /**
   * 角の丸い多角形の枠（三角形・四角形）。輪と同じ断面を、輪郭に沿って回す。
   * XY 平面に置く（手前を向く）。apothem は、中心から辺までの距離。
   */
  function polygonFrame(sides, apothem, cornerRadius, width, depth) {
    const b = Math.min(edgeSize, depth / 2 * 0.95, width / 4);
    return sweep(polygonPath(sides, apothem, cornerRadius), framePieces(-width, 0, depth, b, edgeStyle));
  }

  // ---- 立体（凸な多面体: 立方体・正四面体）。どの頂点にも、3 つの面が集まる形。
  const solve3 = (n1, n2, n3, r1, r2, r3) => new THREE.Vector3(r1, r2, r3).applyMatrix3(
    new THREE.Matrix3().set(n1.x, n1.y, n1.z, n2.x, n2.y, n2.z, n3.x, n3.y, n3.z).invert());

  /**
   * planes: [{ n（外向きの単位法線）, d }]（面: n・p = d）。corners: 頂点の位置。
   * 辺と頂点の角を、bevel の大きさで処理する（ラウンド / 面取り / 段）。
   */
  function solidMesh(planes, corners, bevel, edge) {
    const mesher = createMesher();
    const steps = 6;
    const onVertex = corners.map(p => planes.map((plane, i) => Math.abs(plane.n.dot(p) - plane.d) < 1e-4 ? i : -1).filter(i => i >= 0));
    const at = (v, f, g, h, rf, rg, rh) => corners[v].clone().add(solve3(planes[f].n, planes[g].n, planes[h].n, rf, rg, rh));
    // 面の角（その面の上で、隣り合う 2 面から bevel だけ離れた点）
    const faceCorner = (v, f) => {
      const [g, h] = onVertex[v].filter(i => i !== f);
      return at(v, f, g, h, 0, -bevel, -bevel);
    };
    const normalOf = (...faces) => faces.reduce((sum, f) => sum.add(planes[f].n), new THREE.Vector3()).normalize();

    // 面
    planes.forEach((plane, f) => {
      const members = corners.map((_, v) => v).filter(v => onVertex[v].includes(f));
      const center = members.reduce((sum, v) => sum.add(faceCorner(v, f)), new THREE.Vector3()).divideScalar(members.length);
      const axisX = new THREE.Vector3().subVectors(faceCorner(members[0], f), center).normalize();
      const axisY = new THREE.Vector3().crossVectors(plane.n, axisX);
      const ordered = members.map(v => {
        const offset = faceCorner(v, f).sub(center);
        return { v, angle: Math.atan2(offset.dot(axisY), offset.dot(axisX)) };
      }).sort((a, b) => a.angle - b.angle);
      const ids = ordered.map(({ v }) => mesher.vertex(faceCorner(v, f), plane.n));
      for (let i = 1; i < ids.length - 1; i++) mesher.triangle(ids[0], ids[i], ids[i + 1]);
    });

    // 辺（共有する面が 2 つの頂点の組）
    const edges = [];
    for (let i = 0; i < corners.length; i++) for (let j = i + 1; j < corners.length; j++) {
      const shared = onVertex[i].filter(f => onVertex[j].includes(f));
      if (shared.length === 2) edges.push({ i, j, k: shared[0], l: shared[1] });
    }
    const roundRadius = (f, g) => bevel / (1 - planes[f].n.dot(planes[g].n));
    const roundCenter = v => {
      const [a, b, c] = onVertex[v];
      const radius = roundRadius(a, b);
      return corners[v].clone().add(solve3(planes[a].n, planes[b].n, planes[c].n, -radius, -radius, -radius));
    };
    // 辺の断面: 端の頂点ごとの位置と、点ごとの法線（piece の並び）
    const edgeProfile = ({ k, l }, v) => {
      const nk = planes[k].n;
      const nl = planes[l].n;
      const third = onVertex[v].find(f => f !== k && f !== l);
      const place = (a, b) => at(v, k, l, third, a, b, -bevel);
      if (edge === 'chamfer') {
        const n = normalOf(k, l);
        return [{ points: [place(0, -bevel), place(-bevel, 0)], normals: [n, n] }];
      }
      if (edge === 'step') {
        return [
          { points: [place(0, -bevel), place(-bevel / 2, -bevel)], normals: [nl, nl] },
          { points: [place(-bevel / 2, -bevel), place(-bevel / 2, -bevel / 2)], normals: [nk, nk] },
          { points: [place(-bevel / 2, -bevel / 2), place(-bevel, -bevel / 2)], normals: [nl, nl] },
          { points: [place(-bevel, -bevel / 2), place(-bevel, 0)], normals: [nk, nk] },
        ];
      }
      const radius = roundRadius(k, l);
      const center = roundCenter(v);
      const normals = Array.from({ length: steps + 1 }, (_, m) => nk.clone().lerp(nl, m / steps).normalize());
      return [{ points: normals.map(n => center.clone().addScaledVector(n, radius)), normals }];
    };
    for (const item of edges) {
      const endA = edgeProfile(item, item.i);
      const endB = edgeProfile(item, item.j);
      endA.forEach((a, p) => {
        const b = endB[p];
        const ids = a.points.map((point, m) => [mesher.vertex(point, a.normals[m]), mesher.vertex(b.points[m], a.normals[m])]);
        for (let m = 0; m < ids.length - 1; m++) {
          mesher.triangle(ids[m][0], ids[m + 1][0], ids[m + 1][1]);
          mesher.triangle(ids[m][0], ids[m + 1][1], ids[m][1]);
        }
      });
    }

    // 頂点の角
    corners.forEach((_, v) => {
      const [a, b, c] = onVertex[v];
      if (edge === 'round') {
        const radius = roundRadius(a, b);
        const center = roundCenter(v);
        const grid = [];
        for (let i = 0; i <= steps; i++) {
          grid.push([]);
          for (let j = 0; j <= steps - i; j++) {
            const dir = new THREE.Vector3().addScaledVector(planes[a].n, steps - i - j)
              .addScaledVector(planes[b].n, i).addScaledVector(planes[c].n, j).normalize();
            grid[i].push(mesher.vertex(center.clone().addScaledVector(dir, radius), dir));
          }
        }
        for (let i = 0; i < steps; i++) for (let j = 0; j < steps - i; j++) {
          mesher.triangle(grid[i][j], grid[i + 1][j], grid[i][j + 1]);
          if (j < steps - i - 1) mesher.triangle(grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
        }
        return;
      }
      // 面取り・段: 3 つの辺の断面の端を、ぐるりとつないだ穴を、扇状に埋める
      const normal = normalOf(a, b, c);
      const ring = [];
      for (const item of edges.filter(({ i, j }) => i === v || j === v)) {
        for (const { points } of edgeProfile(item, v)) ring.push(...points);
      }
      const unique = ring.filter((p, i) => ring.findIndex(q => q.distanceTo(p) < 1e-5) === i);
      const center = unique.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(unique.length);
      const axisX = new THREE.Vector3().subVectors(unique[0], center).normalize();
      const axisY = new THREE.Vector3().crossVectors(normal, axisX);
      const sorted = unique.map(p => ({ p, angle: Math.atan2(p.clone().sub(center).dot(axisY), p.clone().sub(center).dot(axisX)) }))
        .sort((x, y) => x.angle - y.angle).map(({ p }) => mesher.vertex(p, normal));
      const hub = mesher.vertex(center, normal);
      for (let i = 0; i < sorted.length; i++) mesher.triangle(hub, sorted[i], sorted[(i + 1) % sorted.length]);
    });
    const geometry = mesher.geometry(true);
    // 丸みの進み具合（0: 平らな面、1: 辺の真ん中）。黒をなだらかにぼかすために使う
    const adjacent = edges[0];
    const reach = Math.acos(planes[adjacent.k].n.dot(planes[adjacent.l].n)) / 2;
    const normals = geometry.attributes.normal;
    const progress = new Float32Array(normals.count);
    const unit = new THREE.Vector3();
    for (let v = 0; v < normals.count; v++) {
      unit.fromBufferAttribute(normals, v);
      const nearest = Math.max(...planes.map(plane => plane.n.dot(unit)));
      progress[v] = Math.min(1, Math.acos(Math.min(1, nearest)) / reach);
    }
    geometry.setAttribute('bevelT', new THREE.BufferAttribute(progress, 1));
    return geometry;
  }

  function cubeGeometry(half) {
    const planes = [];
    for (const axis of ['x', 'y', 'z']) for (const sign of [1, -1]) {
      planes.push({ n: new THREE.Vector3()[`set${axis.toUpperCase()}`](sign), d: half });
    }
    const corners = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push(new THREE.Vector3(x, y, z).multiplyScalar(half));
    return solidMesh(planes, corners, Math.min(edgeSize * 3.5, half * 0.3), edgeStyle);
  }

  /** 正四面体（どの面も、正三角形）。頂点の 1 つが、真上を向く。scale は、外接球の半径に比例 */
  function tetraGeometry(scale) {
    const up = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 1, 1).normalize(), new THREE.Vector3(0, 1, 0));
    const corners = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(p => new THREE.Vector3(...p).multiplyScalar(scale).applyQuaternion(up));
    // 面 i は、頂点 i の向かい側
    const planes = corners.map(p => ({ n: p.clone().normalize().negate(), d: scale / Math.sqrt(3) }));
    return solidMesh(planes, corners, Math.min(edgeSize * 3, scale * 0.22), edgeStyle);
  }

  /**
   * 種類ごとの形。style: 'band'（帯の並び。outer が大きさ）/ 'tile'（敷き詰め・散らし用。大きさは 1 で、拡大縮小で変える）/
   * 'extra'（追加した図形）
   */
  function frameGeometry(kind, outer, style) {
    if (style === 'tile') {
      if (kind === 'ring') return roundFrame(1, 0.76, 0.11);
      if (kind === 'triangle') return polygonFrame(3, 0.72, 0.32, 0.24, 0.11);
      if (kind === 'square') return polygonFrame(4, 0.9, 0.34, 0.24, 0.11);
      if (kind === 'cube') return cubeGeometry(0.7);
      return tetraGeometry(0.72);
    }
    if (style === 'extra') {
      if (kind === 'triangle') return polygonFrame(3, 1.0, 0.5, 0.32, 0.15);
      if (kind === 'square') return polygonFrame(4, 1.15, 0.5, 0.32, 0.15);
      if (kind === 'cube') return cubeGeometry(0.85);
      return tetraGeometry(0.85);
    }
    if (kind === 'ring') return roundFrame(outer, outer - 0.32, 0.15);
    if (kind === 'triangle') return polygonFrame(3, outer * 0.72, 0.45, 0.32, 0.15);
    if (kind === 'square') return polygonFrame(4, outer * 0.9, 0.5, 0.32, 0.15);
    if (kind === 'cube') return cubeGeometry(outer * 0.28);
    return tetraGeometry(outer * 0.33);
  }

  const partRotations = new Map();
  const selectedParts = new Set();

  function rebuild() {
    for (const mesh of object.children) mesh.geometry.dispose();
    object.clear();
    edgeStyle = settings.edge;
    edgeSize = settings.edgeSize;
    // 同じ形は、ジオメトリを共有する
    const shared = new Map();
    const geometryOf = (kind, outer, style) => {
      const key = `${kind}|${outer}|${style}`;
      if (!shared.has(key)) shared.set(key, frameGeometry(kind, outer, style));
      return shared.get(key);
    };
    layoutItems(settings).forEach((item, index) => {
      const mesh = add(geometryOf(item.kind, item.outer, item.tile ? 'tile' : 'band'), metal, String(index));
      mesh.userData.item = item;
      mesh.rotation.set(...item.rotation);
    });
    for (const shape of shapes) {
      const mesh = add(geometryOf(shape.kind, 0, 'extra'), metal, shape.id);
      mesh.userData.shapeId = shape.id;
      // 正面を向けると、暗い背景ばかりを映すので、少し傾けておく
      mesh.rotation.set(0.5, -0.45, 0);
    }
    for (const mesh of object.children) {
      const rotation = partRotations.get(mesh.userData.partId);
      if (rotation) mesh.quaternion.premultiply(rotation);
    }
    applyTransforms();
  }

  // 大きさと位置は、形を作り直さずに反映する
  function applyTransforms() {
    for (const mesh of object.children) {
      const shape = shapes.find(item => item.id === mesh.userData.shapeId);
      if (shape) {
        mesh.scale.setScalar(shape.size);
        mesh.position.set(shape.x, shape.y, shape.z);
      } else {
        const item = mesh.userData.item;
        mesh.scale.setScalar(item.scale * settings.size);
        mesh.position.set(...item.position).multiplyScalar(settings.size);
      }
    }
  }

  function updateMaterial() {
    const dispersion = settings.dispersion;
    const transmission = settings.transparency / 100;
    const roughness = settings.rough;
    const tint = new THREE.Color(settings.color);
    const clear = new THREE.Color(settings.glassColor);
    const white = new THREE.Color(0xffffff);
    metal.color.copy(tint);
    metal.roughness = roughness;
    glass.color.copy(clear).lerp(white, 0.9);
    glass.roughness = roughness * 0.3;
    glass.transmission = transmission;
    glass.transparent = transmission > 0;
    glass.opacity = 1 - 0.1 * transmission;
    glass.depthWrite = transmission === 0;
    glass.side = THREE.DoubleSide; // 裏の面も描く（ガラスの内側の反射が見える）
    glass.specularIntensity = 1;
    glassReflectionBoost.value = 1.0;
    glass.ior = 1.52;
    glass.thickness = 1.4;
    glass.attenuationColor.copy(clear).lerp(white, 0.62);
    glass.attenuationDistance = 0.9;
    glass.dispersion = dispersion * 1.7;
    prismSpectrum.value = dispersion;
    glassContrast.value = settings.contrast;
    chrome.color.set(0xffffff).lerp(tint, 0.06);
    iridescent.color.set(0xf2f3f6).lerp(tint, 0.08);
    blackGlass.color.set(0x0b0b0d);
    blackGlass.roughness = 0.03;
    blackGlass.transmission = transmission;
    blackGlass.transparent = transmission > 0;
    blackGlass.opacity = 1;
    blackGlass.depthWrite = transmission === 0;
    blackGlass.side = THREE.DoubleSide;
    blackGlass.specularIntensity = 1;
    blackGlass.ior = 1.55;
    blackGlass.thickness = 1.4;
    blackGlass.attenuationColor.set(0x14161a);
    blackGlass.attenuationDistance = 0.12;
    ceramic.color.copy(tint).lerp(white, 0.9);
    acrylic.color.copy(clear).lerp(white, 0.9);
    acrylic.roughness = Math.max(0.3, roughness * 2);
    acrylic.transmission = transmission;
    acrylic.transparent = transmission > 0;
    acrylic.opacity = 1 - 0.1 * transmission;
    acrylic.depthWrite = transmission === 0;
    acrylic.side = THREE.DoubleSide;
    acrylic.specularIntensity = 1;
    acrylic.ior = 1.52;
    acrylic.thickness = 1.4;
    acrylic.attenuationColor.copy(clear).lerp(white, 0.62);
    acrylic.attenuationDistance = 0.9;
    dichroic.color.set(0xffffff);
    dichroic.roughness = roughness * 0.3;
    dichroic.transmission = transmission;
    dichroic.transparent = transmission > 0;
    dichroic.opacity = 1 - 0.1 * transmission;
    dichroic.depthWrite = transmission === 0;
    dichroic.side = THREE.DoubleSide;
    dichroic.specularIntensity = 1;
    dichroic.ior = 1.52;
    dichroic.thickness = 1.4;
    dichroic.attenuationColor.set(0xffffff);
    dichroic.attenuationDistance = 4;
    dichroicA.value.set(settings.dichroicA);
    dichroicB.value.set(settings.dichroicB);
  }

  let imageReflection;
  let reflectionRequest = 0;

  async function loadReflection(file) {
    const request = ++reflectionRequest;
    const url = URL.createObjectURL(file);
    let texture;
    try {
      texture = await new THREE.TextureLoader().loadAsync(url);
      if (request !== reflectionRequest) return;
      texture.colorSpace = THREE.SRGBColorSpace;
      const nextReflection = pmrem.fromEquirectangular(texture);
      imageReflection?.dispose();
      imageReflection = nextReflection;
      scene.environment = nextReflection.texture;
    } finally {
      texture?.dispose();
      URL.revokeObjectURL(url);
    }
  }

  function resetReflection() {
    reflectionRequest++;
    scene.environment = studioReflection.texture;
    imageReflection?.dispose();
    imageReflection = undefined;
  }

  const canvas = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const cursor = new THREE.Vector2();
  const rotationAxis = new THREE.Vector3();
  const parentInverse = new THREE.Quaternion();
  const deltaRotation = new THREE.Quaternion();
  let pointer = null;
  let needsRender = true;
  canvas.addEventListener('pointerdown', event => {
    if (exporting || pointer !== null || event.button !== 0) return;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    cursor.set((event.clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (event.clientY - bounds.top) / bounds.height * 2);
    camera.updateMatrixWorld();
    object.updateMatrixWorld(true);
    raycaster.setFromCamera(cursor, camera);
    const hit = raycaster.intersectObjects(object.children, false)[0];
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY,
      partId: hit?.object.userData.partId, dragging: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    const distance = Math.hypot(dx, dy);
    if (!distance || (!pointer.dragging && distance < 4)) return;
    if (!pointer.dragging && pointer.partId !== undefined && !selectedParts.has(pointer.partId)) {
      selectPart(pointer.partId, false);
    }
    pointer.dragging = true;
    needsRender = true;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    rotationAxis.set(dy / distance, dx / distance, 0);
    if (pointer.partId === undefined) {
      deltaRotation.setFromAxisAngle(rotationAxis, distance * 0.008);
      object.quaternion.premultiply(deltaRotation).normalize();
      return;
    }
    const mesh = object.children.find(child => child.userData.partId === pointer.partId);
    if (!mesh) return;
    parentInverse.copy(object.quaternion).invert();
    rotationAxis.applyQuaternion(parentInverse);
    deltaRotation.setFromAxisAngle(rotationAxis, distance * 0.008);
    mesh.quaternion.premultiply(deltaRotation);
    let rotation = partRotations.get(pointer.partId);
    if (!rotation) {
      rotation = new THREE.Quaternion();
      partRotations.set(pointer.partId, rotation);
    }
    rotation.premultiply(deltaRotation).normalize();
  });
  canvas.addEventListener('pointerup', event => {
    if (pointer?.id !== event.pointerId) return;
    if (!pointer.dragging) selectPart(pointer.partId ?? '', event.shiftKey);
    pointer = null;
    needsRender = true;
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (pointer?.id === event.pointerId) pointer = null;
  });

  // 高画質レンダリングの間は、画面の大きさに合わせた処理や、設定の反映を止めて、終わってからまとめて行う。
  let exporting = false;
  let deferred = [];
  const whenIdle = action => { if (exporting) deferred.push(action); else action(); };

  function fit() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    const extent = 3.2 / Math.min(aspect, 1);
    Object.assign(camera, { left: -extent * aspect, right: extent * aspect,
      top: extent, bottom: -extent, near: 0.1, far: 40 });
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    target.setSize(canvas.width, canvas.height);
    selectionMask.setSize(canvas.width, canvas.height);
    depthTarget.setSize(canvas.width, canvas.height);
    lensPass.uniforms.resolution.value.set(canvas.width, canvas.height);
    const pixelRatio = renderer.getPixelRatio();
    lensPass.uniforms.outlineStep.value.set(pixelRatio / canvas.width, pixelRatio / canvas.height);
    const radius = 0.016 * Math.min(canvas.width, canvas.height);
    lensPass.uniforms.stepSize.value.set(radius / canvas.width, radius / canvas.height);
    needsRender = true;
  }
  const resize = new ResizeObserver(() => { if (!exporting) fit(); });
  resize.observe(stage);

  function applyBackground() {
    const gradient = settings?.bg === 'gradient' && !settings.transparent;
    scene.background = settings?.transparent || gradient ? null : backgroundColor;
    bgPlane.visible = gradient;
    if (gradient) {
      const angle = THREE.MathUtils.degToRad(settings.bgAngle);
      bgUniforms.bgA.value.set(settings.bgA);
      bgUniforms.bgB.value.set(settings.bgB);
      bgUniforms.bgDirection.value.set(Math.sin(angle), -Math.cos(angle));
    }
  }

  function renderSelectionMask() {
    const background = scene.background;
    const materials = object.children.map(mesh => mesh.material);
    scene.background = maskBackground;
    const planeShown = bgPlane.visible;
    bgPlane.visible = false;
    try {
      object.children.forEach((mesh, index) => {
        // 31 色を使い回す（パーツが多いときも、枠の色が溢れない）
        const id = selectedParts.has(mesh.userData.partId) ? index % 31 + 1 : 0;
        maskMaterials[id] ??= new THREE.MeshBasicMaterial({
          color: new THREE.Color().setScalar(id / 32), toneMapped: false,
        });
        mesh.material = maskMaterials[id];
      });
      renderer.setRenderTarget(selectionMask);
      renderer.render(scene, camera);
    } finally {
      scene.background = background;
      bgPlane.visible = planeShown;
      object.children.forEach((mesh, index) => { mesh.material = materials[index]; });
    }
  }

  function renderDepth() {
    const background = scene.background;
    const materials = object.children.map(mesh => mesh.material);
    const clearColor = renderer.getClearColor(new THREE.Color());
    const clearAlpha = renderer.getClearAlpha();
    scene.background = null;
    const planeShown = bgPlane.visible;
    bgPlane.visible = false;
    renderer.setClearColor(0x000000, 0);
    try {
      for (const mesh of object.children) mesh.material = depthMaterial;
      renderer.setRenderTarget(depthTarget);
      renderer.render(scene, camera);
    } finally {
      scene.background = background;
      bgPlane.visible = planeShown;
      renderer.setClearColor(clearColor, clearAlpha);
      object.children.forEach((mesh, index) => { mesh.material = materials[index]; });
    }
  }

  function render(showSelection = true) {
    // 被写界深度（プレビュー用に、画面上で近似する）: ぼけの最大の半径（画面の短辺の 3.5% × 強さ。拡大すると、ぼけも大きくなる）
    const blurPx = settings.dof / 100 * 0.035 * Math.min(canvas.width, canvas.height) * camera.zoom;
    lensPass.uniforms.blurPx.value = blurPx;
    if (blurPx >= 0.5) renderDepth();
    renderScene(target, target.samples);
    const drawSelection = showSelection && selectedParts.size > 0;
    if (drawSelection) renderSelectionMask();
    lensPass.uniforms.showSelection.value = drawSelection;
    renderer.setRenderTarget(null);
    renderer.render(post, postCamera);
  }
  function exportPng() {
    render(false);
    needsRender = true; // 選択の枠を、次の描画で戻す
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG')), 'image/png');
    });
  }

  // ---------------------------------------------------------------- 高画質レンダリング（書き出し用）
  // 画素を少しずつずらして N 回描き、HDR のまま平均する（画面の 1 回描画より、はるかに滑らかな縁になる）。
  // 被写界深度は、プレビューと同じぼかしを、描き重ねるたびにサンプルの向きを変えて平均する
  // （ぼけの粒状感が消えて、明るい点は、滑らかな円盤状の玉ボケになる）。
  // 大きな画像は、タイルに分けて描く（GPU のメモリに収まる大きさで、いくらでも大きくできる）。
  //
  // 負荷（PC の重さ）を抑える工夫:
  // - 描き重ねるので、MSAA は使わない（描画先が、4 倍のメモリを使わなくて済む）
  // - タイルは小さく（負荷「低」は 1024px）。作業用のバッファは、タイルの大きさだけ
  // - 何も写らないタイル（背景だけ）は、1 回しか描かない
  // - 短い区切りで描き、GPU の完了を待って（フェンス）、描いた時間に応じた休みを入れる
  const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
  // 負荷: タイルの大きさ（px）、1 回の区切りの目標（ms）、GPU を使う割合（残りは休む）
  const LOADS = {
    low: { tile: 1024, sliceMs: 16, duty: 0.4 },
    normal: { tile: 1536, sliceMs: 28, duty: 0.7 },
    fast: { tile: 2048, sliceMs: 50, duty: 0.95 },
  };
  let exportDone = Promise.resolve();
  let accumulation;

  function createAccumulation() {
    const make = type => new THREE.WebGLRenderTarget(1, 1, {
      type, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
    });
    // 平均を足し込む先だけは、桁落ちを避けるため、32 ビット（使えなければ 16 ビット）
    const sumType = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
    // 1 回分の絵（MSAA なし。深度は、物体を描くために必要）
    const source = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
    const vertexShader = `
      varying vec2 screenUv;
      void main() {
        screenUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;
    const quadOf = material => {
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      quad.frustumCulled = false;
      const quadScene = new THREE.Scene();
      quadScene.add(quad);
      return { quad, scene: quadScene };
    };
    const material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { previous: { value: null }, current: { value: null }, weight: { value: 1 } },
      vertexShader,
      fragmentShader: `
        uniform sampler2D previous;
        uniform sampler2D current;
        uniform float weight;
        varying vec2 screenUv;
        void main() {
          gl_FragColor = mix(texture2D(previous, screenUv), texture2D(current, screenUv), weight);
        }
      `,
    });
    // 被写界深度: 描き重ねるたびに、サンプルの向きを変えてぼかして（プレビューと同じ方式）、平均する
    const blurMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        image: { value: source.texture },
        depthMap: { value: depthTarget.texture },
        resolution: { value: new THREE.Vector2(1, 1) },
        focusDepth: { value: 12 },
        blurPx: { value: 0 },
        blurTaps: { value: 40 },
        seed: { value: 0 },
      },
      vertexShader,
      fragmentShader: `${focusBlurShader}
        void main() { gl_FragColor = focusBlur(); }
      `,
    });
    return {
      a: make(sumType), b: make(sumType), blurred: make(THREE.HalfFloatType), source,
      material, blurMaterial, sum: quadOf(material), blur: quadOf(blurMaterial),
    };
  }

  /** GPU が、ここまでの命令を終えるまで待つ（フェンス。gl.finish() は、完了を待たないことがある）。 */
  async function gpuIdle(gl) {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    while (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) await sleep(1);
    gl.deleteSync(sync);
  }

  async function exportHighQuality({
    longSide, passes, load = 'low', onProgress = (_done, _total) => {}, cancelled = () => false,
  }) {
    if (exporting || !settings) throw new Error('busy');
    const stageWidth = stage.clientWidth;
    const stageHeight = stage.clientHeight;
    if (!stageWidth || !stageHeight) throw new Error('size');
    const mode = LOADS[load] ?? LOADS.low;
    const aspect = stageWidth / stageHeight;
    const width = aspect >= 1 ? longSide : Math.max(1, Math.round(longSide * aspect));
    const height = aspect >= 1 ? Math.max(1, Math.round(longSide / aspect)) : longSide;
    const tileSize = mode.tile;
    // 光のにじみとぼけが、タイルの境目をまたぐ分の余白（描いたあとで、切り落とす）
    const blur = settings.dof / 100 * 0.035 * Math.min(width, height) * camera.zoom;
    // 透過（ガラス）は、屈折で、タイルの外の景色を引き込む。その分の余白も取る（足りないと、タイルの境目に段差が出る）。
    camera.updateMatrixWorld();
    object.updateMatrixWorld(true);
    const pixelsPerUnit = height / ((camera.top - camera.bottom) / camera.zoom);
    let refraction = 0;
    for (const mesh of object.children) {
      const material = mesh.material;
      if (!(material.transmission > 0)) continue;
      const scale = Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z);
      refraction = Math.max(refraction, material.thickness * scale * pixelsPerUnit * 1.1);
      if (material === acrylic) {
        // すりガラス調のぼかしの半径（描く画像の幅に対する、粗さの累乗）
        refraction = Math.max(refraction, Math.min(1, material.roughness) ** 0 * Math.pow(Math.min(tileSize, width), Math.min(1, material.roughness)) * 1.2);
      }
    }
    const margin = Math.ceil(Math.max(0.016 * Math.min(width, height), blur, Math.min(refraction, 0.6 * tileSize))) + 2;
    const columns = Math.ceil(width / tileSize);
    const rows = Math.ceil(height / tileSize);
    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    // 出力は、CPU 側のキャンバスにする（GPU のメモリを、画像 1 枚ぶん使わなくて済む）
    const context = output.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('canvas');

    // 物体が写る範囲（出力の画素）。ここに触れないタイルは、背景だけなので、1 回しか描かない。
    camera.updateMatrixWorld();
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const shown = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const point = new THREE.Vector3(x, y, z).project(camera);
      const px = (point.x * 0.5 + 0.5) * width;
      const py = (1 - (point.y * 0.5 + 0.5)) * height;
      shown.left = Math.min(shown.left, px - margin);
      shown.right = Math.max(shown.right, px + margin);
      shown.top = Math.min(shown.top, py - margin);
      shown.bottom = Math.max(shown.bottom, py + margin);
    }
    // 描く大きさは、どのタイルでも同じ（端のタイルは、はみ出して描いて、あとで切り落とす）。バッファは、1 回だけ確保する。
    const renderWidth = Math.min(tileSize, width) + 2 * margin;
    const renderHeight = Math.min(tileSize, height) + 2 * margin;
    const tiles = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const x = column * tileSize;
        const y = row * tileSize;
        const tileWidth = Math.min(tileSize, width - x);
        const tileHeight = Math.min(tileSize, height - y);
        const hit = x < shown.right && x + tileWidth > shown.left && y < shown.bottom && y + tileHeight > shown.top;
        tiles.push({ x, y, tileWidth, tileHeight, count: hit ? passes : 1 });
      }
    }
    const total = tiles.reduce((sum, tile) => sum + tile.count, 0);

    // 描いている間も、画面には、書き出し前の絵を残す
    render(false);
    stage.style.background = `url(${canvas.toDataURL()}) center / 100% 100% no-repeat`;
    const pixelRatio = renderer.getPixelRatio();
    const gl = renderer.getContext();
    let release;
    exportDone = new Promise(resolve => { release = resolve; });
    exporting = true;
    accumulation = createAccumulation();
    let done = 0;
    try {
      canvas.style.visibility = 'hidden';
      renderer.setPixelRatio(1);
      const focus = camera.position.z + settings.focus;
      const radius = 0.016 * Math.min(width, height);
      // 描き重ねるので、1 回あたりのぼかしの点数は少なくてよい（合計で 1500 点ほど）
      const blurTaps = Math.min(40, Math.max(8, Math.round(1500 / passes)));

      let slicePasses = 0;
      let sliceTarget = 1;
      let sliceStart = performance.now();
      const pace = async () => {
        if (++slicePasses < sliceTarget) return;
        await gpuIdle(gl);
        const took = performance.now() - sliceStart;
        sliceTarget = took < mode.sliceMs * 0.6 ? sliceTarget + 1
          : took > mode.sliceMs * 1.4 ? Math.max(1, sliceTarget - 1) : sliceTarget;
        onProgress(done, total);
        await sleep(Math.max(4, took * (1 / mode.duty - 1)));
        if (cancelled()) throw new Error('cancelled');
        slicePasses = 0;
        sliceStart = performance.now();
      };

      renderer.setSize(renderWidth, renderHeight, false);
      for (const buffer of [accumulation.a, accumulation.b, accumulation.blurred, accumulation.source, depthTarget]) {
        buffer.setSize(canvas.width, canvas.height);
      }
      const blurUniforms = accumulation.blurMaterial.uniforms;
      blurUniforms.resolution.value.set(canvas.width, canvas.height);
      blurUniforms.blurPx.value = blur;
      blurUniforms.focusDepth.value = focus;
      blurUniforms.blurTaps.value = blurTaps;
      lensPass.uniforms.resolution.value.set(canvas.width, canvas.height);
      lensPass.uniforms.stepSize.value.set(radius / canvas.width, radius / canvas.height);

      for (const { x, y, tileWidth, tileHeight, count } of tiles) {
        camera.setViewOffset(width, height, x - margin, y - margin, renderWidth, renderHeight);
        const base = camera.projectionMatrix.clone();
        let read = accumulation.a;
        let write = accumulation.b;
        for (let pass = 0; pass < count; pass++) {
          camera.projectionMatrix.copy(base);
          const e = camera.projectionMatrix.elements;
          // 画素の中の位置のずれ（R2 列）
          e[12] += 2 * (((0.5 + pass * 0.7548776662466927) % 1) - 0.5) / renderWidth;
          e[13] += 2 * (((0.5 + pass * 0.5698402909980532) % 1) - 0.5) / renderHeight;
          const blurred = blur >= 0.5;
          if (blurred) renderDepth();
          renderScene(accumulation.source, 0);
          if (blurred) {
            blurUniforms.seed.value = pass + 1;
            renderer.setRenderTarget(accumulation.blurred);
            renderer.render(accumulation.blur.scene, postCamera);
          }
          accumulation.material.uniforms.previous.value = read.texture;
          accumulation.material.uniforms.current.value = (blurred ? accumulation.blurred : accumulation.source).texture;
          accumulation.material.uniforms.weight.value = 1 / (pass + 1);
          renderer.setRenderTarget(write);
          renderer.render(accumulation.sum.scene, postCamera);
          [read, write] = [write, read];
          done++;
          await pace();
        }
        // 平均した絵に、にじみ・トーンマップをかけて、キャンバスへ。余白を切り落として、出力へ写す
        lensPass.uniforms.image.value = read.texture;
        lensPass.uniforms.glowTaps.value = 96;
        lensPass.uniforms.blurPx.value = 0;
        lensPass.uniforms.showSelection.value = false;
        renderer.setRenderTarget(null);
        renderer.render(post, postCamera);
        context.drawImage(canvas, margin, margin, tileWidth, tileHeight, x, y, tileWidth, tileHeight);
      }
    } finally {
      camera.clearViewOffset();
      lensPass.uniforms.image.value = target.texture;
      lensPass.uniforms.glowTaps.value = 12;
      for (const buffer of [accumulation.a, accumulation.b, accumulation.blurred, accumulation.source]) buffer.dispose();
      for (const material of [accumulation.material, accumulation.blurMaterial]) material.dispose();
      accumulation.sum.quad.geometry.dispose();
      accumulation.blur.quad.geometry.dispose();
      accumulation = undefined;
      disposeMatte();
      renderer.setPixelRatio(pixelRatio);
      canvas.style.visibility = '';
      stage.style.background = '';
      exporting = false;
      release();
      fit();
      const queued = deferred;
      deferred = [];
      for (const action of queued) action();
      needsRender = true;
    }
    onProgress(total, total);
    const blob = await new Promise(resolve => output.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG');
    return blob;
  }

  // 何も変わっていないときは、描き直さない（プレビューを軽く保つ）。
  let lastTime = performance.now();
  renderer.setAnimationLoop(time => {
    if (exporting) {
      lastTime = time;
      return;
    }
    if (settings?.spin && pointer === null) {
      object.rotation.y += Math.min(time - lastTime, 50) * 0.00027;
      needsRender = true;
    }
    lastTime = time;
    if (settings && needsRender) {
      needsRender = false;
      render();
    }
  });

  return {
    update(next, nextParts, nextShapes = []) {
      whenIdle(() => {
        // 図形は、種類と数が変わったときだけ作り直す（大きさと位置は、そのまま反映）
        const signature = nextShapes.map(shape => shape.id + shape.kind).join();
        const rebuildNeeded = !settings || parts !== nextParts || signature !== shapeSignature ||
          ['count', 'twist', 'material', 'layout', 'kind', 'rows', 'columns', 'gap', 'seed', 'edge', 'edgeSize']
            .some(key => settings[key] !== next[key]);
        settings = next;
        parts = nextParts;
        shapes = nextShapes;
        shapeSignature = signature;
        updateMaterial();
        if (rebuildNeeded) rebuild();
        else applyTransforms();
        scene.environmentRotation.y = THREE.MathUtils.degToRad(settings.lighting);
        lensPass.uniforms.glow.value = settings.glow;
        // ピント位置は、物体の中心を 0 として、奥へ行くほど大きい（カメラは物体の中心から 12 離れている）
        lensPass.uniforms.focusDepth.value = camera.position.z + settings.focus;
        applyBackground();
        needsRender = true;
      });
    },
    setView(mode, zoom) {
      whenIdle(() => {
        backgroundColor.set(mode === 'dark' ? '#242425' : '#edede9');
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
        needsRender = true;
      });
    },
    setSelection(ids) {
      selectedParts.clear();
      for (const id of ids) selectedParts.add(id);
      needsRender = true;
    },
    resetView() {
      whenIdle(() => {
        object.rotation.set(...home);
        needsRender = true;
      });
    },
    resetRotation() {
      whenIdle(() => {
        object.rotation.set(...home);
        partRotations.clear();
        if (settings) rebuild();
        needsRender = true;
      });
    },
    async loadReflection(file) {
      await exportDone;
      await loadReflection(file);
      needsRender = true;
    },
    resetReflection() {
      whenIdle(() => {
        resetReflection();
        needsRender = true;
      });
    },
    exportPng,
    exportHighQuality,
    dispose() {
      exporting = false;
      renderer.setAnimationLoop(null);
      resize.disconnect();
      resetReflection();
      studioReflection.dispose();
      pmrem.dispose();
      target.dispose();
      disposeMatte();
      matteMaterial.dispose();
      matteQuad.geometry.dispose();
      lensPass.dispose();
      selectionMask.dispose();
      depthTarget.dispose();
      depthMaterial.dispose();
      for (const material of maskMaterials) material?.dispose();
      screen.geometry.dispose();
      for (const mesh of object.children) mesh.geometry.dispose();
      for (const material of [metal, glass, chrome, iridescent, blackGlass, ceramic, acrylic, dichroic]) material.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
