import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { Button, IconButton, SegmentedControl, SettingRow, Switch } from "@strayedwave/tsumiki";
import { CardRow, NumberField, SelectBox } from "../components/fields";
import { EyeIcon, FolderIcon, ShapesIcon } from "../components/icons";
import { MOTION } from "../components/motion";
import { PreviewPane } from "../components/PreviewPane";
import { PresetPanel } from "../components/PresetPanel";
import { Section } from "../components/Section";
import { ActionBar, ToolShell } from "../components/ToolShell";
import { createSampleImage } from "../lib/blur_sample";
import { type BlurRenderer, createBlurRenderer } from "../lib/blur_gl";
import {
  BLADE_CHOICES,
  BLUR_DEFAULTS,
  BLUR_PRESETS,
  BLUR_MODES,
  BLUR_RANGES,
  type BlurSettings,
  canHaveNoMask,
  DITHER_TYPES,
  effectiveMaskCenter,
  effectiveMaskShape,
  hasCenter,
  MASK_SHAPES,
  maskEdges,
  normalizeBlur,
  PALETTES,
  presetSettings,
  previewSize,
} from "../lib/blur_model";
import { saveBlob } from "../lib/copyright";
import { normalizeViewport } from "../lib/workspace_storage.js";
import { createConfirm } from "../state/confirm";
import { createStatus } from "../state/status";
import { createPreviewViewport, createSvgPointerDrag } from "../state/viewport";
import { createWorkspaceSave, workspace } from "../state/workspace";

/** プレビューの長辺（ピクセル）。保存・コピーは、元の大きさで描き直す。 */
const PREVIEW_MAX_SIDE = 2560;
/** 等倍表示のときの上限（浮動小数点のバッファが大きくなりすぎないように） */
const ACTUAL_MAX_SIDE = 4096;
const PRESETS_KEY = "vector-tools-blur-presets";
const BUILTIN_PREFIX = "builtin:";
const SEPARATOR = "__saved__";
const MAX_PRESETS = 50;

interface LoadedImage {
  name: string;
  width: number;
  height: number;
  /** 元の画像が大きすぎて縮小したとき、元の大きさ */
  shrunkFrom?: { width: number; height: number };
}

interface BlurPreset {
  id: string;
  name: string;
  settings: BlurSettings;
}

const withoutExtension = (name: string) => name.replace(/\.[^.]+$/, "") || "image";
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const roundHalf = (value: number) => Math.round(value * 2) / 2;

function loadPresets(): BlurPreset[] {
  try {
    const value = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((item) => item && typeof item.id === "string" && typeof item.name === "string")
      .slice(0, MAX_PRESETS)
      .map((item) => ({ id: item.id, name: item.name.slice(0, 100), settings: normalizeBlur(item.settings) }));
  } catch {
    return [];
  }
}

function storePresets(presets: BlurPreset[]): boolean {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

export default function BlurPage() {
  const saved = workspace.tools.blur;
  const [settings, setSettings] = createSignal<BlurSettings>(normalizeBlur(saved));
  const [image, setImage] = createSignal<LoadedImage>();
  const [actual, setActual] = createSignal(false);
  const [comparing, setComparing] = createSignal(false);
  const [layoutTick, setLayoutTick] = createSignal(0);
  const status = createStatus();
  const { confirm, dialog } = createConfirm();

  const change = <K extends keyof BlurSettings>(key: K, value: BlurSettings[K]) =>
    setSettings((current) => normalizeBlur({ ...current, [key]: value }));

  let renderer: BlurRenderer | undefined;
  let startupError = "";
  try {
    renderer = createBlurRenderer();
  } catch (error) {
    console.error(error);
    startupError = error instanceof Error ? error.message : "WebGL2 を初期化できませんでした。";
  }
  // 状態の書き込みは、初期化が終わってから行う。
  onSettled(() => {
    if (startupError) status.show(startupError, true);
  });

  const viewport = createPreviewViewport({
    baseBounds: () => ({ x: 0, y: 0, width: image()?.width ?? 100, height: image()?.height ?? 100 }),
    resetKey: () => image()?.name,
    maxZoom: 16,
    initialState: normalizeViewport(saved?.viewport),
  });
  const saveError = createWorkspaceSave("blur", () => ({ ...settings(), viewport: viewport.state() }));

  /** プレビューの出力の大きさ。等倍表示のときは、画像の大きさそのまま（上限あり）。 */
  const previewDims = createMemo(() => {
    const current = image();
    return current ? previewSize(current.width, current.height, actual() ? ACTUAL_MAX_SIDE : PREVIEW_MAX_SIDE) : undefined;
  });

  // ------------------------------------------------------------- 描画
  // 設定が変わったら、まず 1 パスだけ描いて追従する。操作が止まったら、1 フレームに 1 パスずつ重ねて、
  // 円盤や縁が滑らかになるまで仕上げる（パスの数は「画質」で決まる）。
  let frame = 0;
  let restart = false;
  let latest: { settings: BlurSettings; dims: { width: number; height: number } } | undefined;
  const tick = () => {
    frame = 0;
    if (!latest || !renderer) return;
    let more: boolean;
    if (restart) {
      restart = false;
      renderer.start(latest.settings, latest.dims.width, latest.dims.height);
      more = true;
    } else {
      more = renderer.refine();
    }
    if (more) frame = requestAnimationFrame(tick);
  };
  createEffect(
    () => ({ settings: settings(), dims: previewDims() }),
    (current) => {
      if (!current.dims || !renderer) return;
      latest = { settings: current.settings, dims: current.dims };
      restart = true;
      if (!frame) frame = requestAnimationFrame(tick);
    },
  );
  onSettled(() => () => {
    cancelAnimationFrame(frame);
    renderer?.dispose();
  });

  // 表示の大きさが変わったら、ハンドルの大きさを測り直す。
  createEffect(
    () => image(),
    () => {
      const svg = viewport.getSvg();
      if (!svg) return;
      const observer = new ResizeObserver(() => setLayoutTick((n) => n + 1));
      observer.observe(svg);
      return () => observer.disconnect();
    },
  );

  // ------------------------------------------------------------- 画像の読み込み
  async function openImage(source: Blob, name: string) {
    if (!renderer) return;
    try {
      const bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
      let drawable: ImageBitmap | HTMLCanvasElement = bitmap;
      let { width, height } = bitmap;
      let shrunkFrom: LoadedImage["shrunkFrom"];
      const limit = renderer.maxSize;
      if (Math.max(width, height) > limit) {
        const target = previewSize(width, height, limit);
        const canvas = document.createElement("canvas");
        canvas.width = target.width;
        canvas.height = target.height;
        const context = canvas.getContext("2d")!;
        context.imageSmoothingQuality = "high";
        context.drawImage(bitmap, 0, 0, target.width, target.height);
        shrunkFrom = { width, height };
        ({ width, height } = target);
        drawable = canvas;
      }
      loadSource(drawable, name, width, height, shrunkFrom);
    } catch {
      status.show("画像を読み込めませんでした。PNG・JPEG・WebP などの画像をお使いください。", true);
    }
  }

  function loadSource(
    source: ImageBitmap | HTMLCanvasElement,
    name: string,
    width: number,
    height: number,
    shrunkFrom?: LoadedImage["shrunkFrom"],
  ) {
    renderer?.setImage(source);
    setActual(false);
    setImage({ name, width, height, shrunkFrom });
    status.show(
      shrunkFrom
        ? `${name} を、${width} × ${height} px に縮小して開きました。`
        : `${name} を開きました。`,
    );
  }

  function useSample() {
    const sample = createSampleImage();
    loadSource(sample, "sample.png", sample.width, sample.height);
  }

  let fileInput: HTMLInputElement | undefined;

  // ドラッグ＆ドロップと貼り付けでも開く。
  onSettled(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const onDragOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      const file = [...(event.dataTransfer?.files ?? [])].find((item) => item.type.startsWith("image/"));
      if (!file) return;
      event.preventDefault();
      void openImage(file, file.name);
    };
    const onPaste = (event: ClipboardEvent) => {
      if ((event.target as Element | null)?.closest?.("input, textarea")) return;
      const file = [...(event.clipboardData?.files ?? [])].find((item) => item.type.startsWith("image/"));
      if (file) void openImage(file, file.name || "clipboard.png");
    };
    addEventListener("dragover", onDragOver);
    addEventListener("drop", onDrop);
    addEventListener("paste", onPaste);
    return () => {
      removeEventListener("dragover", onDragOver);
      removeEventListener("drop", onDrop);
      removeEventListener("paste", onPaste);
    };
  });

  // ------------------------------------------------------------- 確認（元の画像・等倍）
  function compareTo(on: boolean) {
    setComparing(on);
    renderer?.setCompare(on);
  }

  /** 等倍: 画像の 1 ピクセルを、画面の 1 ピクセルに合わせる（プレビューも、画像の大きさで描き直す）。 */
  function toggleActual() {
    if (actual()) {
      setActual(false);
      viewport.reset();
      return;
    }
    setActual(true);
    // 描き直しと、レイアウトが落ち着いてから、倍率を決める。
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const svg = viewport.getSvg();
      const matrix = svg?.getScreenCTM();
      if (!matrix) return;
      const fit = matrix.a / viewport.zoom(); // 倍率 1 のときの、SVG の 1 単位 = 画面の何 px か
      viewport.setZoom(1 / devicePixelRatio / fit);
    }));
  }

  // ------------------------------------------------------------- 書き出し
  /** 元の大きさで描き直して、PNG にする（描き終えたら、すぐプレビューの大きさへ戻す）。 */
  function renderFullSize(): Promise<Blob> {
    const current = image();
    if (!renderer || !current) return Promise.reject(new Error("画像がありません。"));
    const { canvas } = renderer;
    renderer.setCompare(false);
    renderer.renderComplete(settings(), current.width, current.height);
    // toBlob は呼んだ時点の描画内容を取り込むので、直後にプレビューの大きさへ戻して構わない。
    const blob = new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    restart = true;
    if (!frame) frame = requestAnimationFrame(tick);
    return blob.then((value) => {
      if (!value) throw new Error("画像を作れませんでした。");
      return value;
    });
  }

  async function copyImage() {
    try {
      if (!navigator.clipboard?.write || !("ClipboardItem" in globalThis)) throw new Error("clipboard");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": renderFullSize() })]);
      status.show("画像をコピーしました。");
    } catch {
      status.show("画像をコピーできませんでした。保存をご利用ください。", true);
    }
  }

  async function saveImage() {
    try {
      const blob = await renderFullSize();
      saveBlob(blob, `${withoutExtension(image()!.name)}-blur.png`);
      status.show("PNG を保存しました。");
    } catch {
      status.show("画像を保存できませんでした。", true);
    }
  }

  async function reset() {
    const ok = await confirm({
      title: "リセット",
      description: "ぼかしの設定を初期状態に戻しますか？（開いている画像とプリセットは残ります）",
      confirmText: "リセット",
    });
    if (!ok) return;
    setSettings({ ...BLUR_DEFAULTS });
    status.clear();
  }

  // ------------------------------------------------------------- プリセット
  const [presets, setPresets] = createSignal<BlurPreset[]>(loadPresets());
  const [presetId, setPresetId] = createSignal<string>();
  const [presetName, setPresetName] = createSignal("");

  /** 選択肢: 標準のプリセット → 保存したプリセット */
  const presetOptions = createMemo(() => [
    ...BLUR_PRESETS.map((item) => ({ value: BUILTIN_PREFIX + item.id, label: item.name })),
    ...(presets().length
      ? [
        { value: SEPARATOR, label: "── 保存したプリセット ──", disabled: true },
        ...presets().map((item) => ({ value: item.id, label: item.name })),
      ]
      : []),
  ]);
  const isBuiltin = (id: string | undefined) => Boolean(id?.startsWith(BUILTIN_PREFIX));

  function selectPreset(id: string) {
    const builtin = id.startsWith(BUILTIN_PREFIX)
      ? BLUR_PRESETS.find((item) => BUILTIN_PREFIX + item.id === id)
      : undefined;
    const preset = builtin
      ? { name: builtin.name, settings: presetSettings(builtin) }
      : presets().find((item) => item.id === id);
    if (!preset) return;
    setPresetId(id);
    setPresetName(preset.name);
    setSettings(normalizeBlur(preset.settings));
    status.show(`プリセット「${preset.name}」を読み込みました。`);
  }

  function savePreset() {
    const name = presetName().trim();
    if (!name) {
      status.show("プリセット名を入力してください。", true);
      return;
    }
    const existing = presets().find((item) => item.name === name);
    if (!existing && presets().length >= MAX_PRESETS) {
      status.show(`プリセットは ${MAX_PRESETS} 件までです。`, true);
      return;
    }
    const entry: BlurPreset = { id: existing?.id ?? crypto.randomUUID(), name, settings: settings() };
    const next = existing ? presets().map((item) => (item.id === entry.id ? entry : item)) : [...presets(), entry];
    if (!storePresets(next)) {
      status.show("プリセットを保存できませんでした。ブラウザーの保存設定をご確認ください。", true);
      return;
    }
    setPresets(next);
    setPresetId(entry.id);
    status.show(existing ? `プリセット「${name}」を上書きしました。` : `プリセット「${name}」を保存しました。`);
  }

  async function deletePreset() {
    const preset = presets().find((item) => item.id === presetId());
    if (!preset) return;
    const ok = await confirm({
      title: "プリセットを削除",
      description: `「${preset.name}」を削除しますか？`,
      confirmText: "削除",
    });
    if (!ok) return;
    const next = presets().filter((item) => item.id !== preset.id);
    storePresets(next);
    setPresets(next);
    setPresetId(undefined);
    setPresetName("");
    status.show("プリセットを削除しました。");
  }

  // ------------------------------------------------------------- 設定欄
  // 値が変わったときだけ通知する（`settings()` の読み取りは、設定が変わるたびに通知されるため、
  // 式の中で直接使うと、スライダーなどが作り直され、ドラッグが途切れる）。
  const mode = createMemo(() => settings().mode);
  const maskShape = createMemo(() => effectiveMaskShape(settings()));
  /** ラベルは、関数でも渡せる（式の中で評価せず、表示するときに評価するため） */
  const slider = (
    key: keyof typeof BLUR_RANGES,
    label: string | (() => string),
    unit: string,
    options?: { digits?: number },
  ) => (
    <SettingRow label={typeof label === "function" ? label() : label}>
      <NumberField
        label={`${typeof label === "function" ? label() : label}（${unit}）`}
        min={BLUR_RANGES[key].min}
        max={BLUR_RANGES[key].max}
        step={BLUR_RANGES[key].step}
        value={settings()[key] as number}
        onChange={(value) => change(key, Number(value.toFixed(options?.digits ?? 2)) as never)}
      />
    </SettingRow>
  );
  const radiusPx = createMemo(() => {
    const current = image();
    return current ? Math.round(settings().radius / 100 * Math.max(current.width, current.height)) : 0;
  });
  const usesLens = () => mode() === "lens" || mode() === "focus";
  const usesCenter = () => hasCenter(mode());
  const maskChoices = createMemo(() => canHaveNoMask(mode()) ? MASK_SHAPES : MASK_SHAPES.filter((item) => item.value !== "none"));

  const controls = (
    <>
      <Section title="画像">
        <CardRow class="button-row">
          <Button animate={MOTION.add} icon={<FolderIcon />} onClick={() => fileInput?.click()}>
            画像を開く
          </Button>
          <Button animate={MOTION.add} icon={<ShapesIcon />} onClick={useSample}>
            サンプル
          </Button>
          <input
            ref={(element) => (fileInput = element)}
            type="file"
            hidden
            accept="image/*"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void openImage(file, file.name);
            }}
          />
        </CardRow>
        <Show when={image()}>
          {(current) => (
            <div class="image-info" title={current().name}>
              <span class="image-name">{current().name}</span>
              <span class="mono">{current().width} × {current().height} px</span>
            </div>
          )}
        </Show>
      </Section>

      <PresetPanel
        title="プリセット"
        selectLabel="プリセットを選択"
        nameLabel="プリセット名"
        emptyLabel="プリセットなし"
        options={presetOptions()}
        value={presetId()}
        name={presetName()}
        deleteDisabled={!presetId() || isBuiltin(presetId())}
        onSelect={selectPreset}
        onNameChange={setPresetName}
        onSave={savePreset}
        onDelete={() => void deletePreset()}
      />

      <Section title="ぼかし">
        <SettingRow label="種類">
          <SelectBox
            label="ぼかしの種類"
            value={mode()}
            options={BLUR_MODES}
            onChange={(value) => change("mode", value as BlurSettings["mode"])}
          />
        </SettingRow>
        <Show when={mode() === "gaussian" || usesLens() || mode() === "glow"}>
          {slider("radius", () => mode() === "focus" ? "最大の半径" : mode() === "glow" ? "広がり" : "半径", "画像の長辺に対する %")}
          <Show when={radiusPx() > 0}>
            <div class="image-info">
              <span>画像上の半径</span>
              <span class="mono">{radiusPx()} px</span>
            </div>
          </Show>
        </Show>
        <Show when={mode() === "motion"}>
          {slider("length", "長さ", "画像の長辺に対する %")}
          {slider("angle", "向き", "度", { digits: 0 })}
        </Show>
        <Show when={mode() === "zoom"}>{slider("strength", "強さ", "%", { digits: 0 })}</Show>
        <Show when={mode() === "spin"}>{slider("sweep", "回転量", "度", { digits: 1 })}</Show>
        <Show when={mode() === "glow"}>
          {slider("glow", "強さ", "%", { digits: 0 })}
          {slider("threshold", "光らせる明るさ", "%", { digits: 0 })}
        </Show>
        <Show when={usesCenter()}>
          {slider("centerX", "中心 X", "%", { digits: 1 })}
          {slider("centerY", "中心 Y", "%", { digits: 1 })}
        </Show>
      </Section>

      <Section title="範囲">
        <SettingRow label="形">
          <SelectBox
            label="ぼかす範囲の形"
            value={maskShape()}
            options={maskChoices()}
            onChange={(value) => change("maskShape", value as BlurSettings["maskShape"])}
          />
        </SettingRow>
        <Show when={maskShape() !== "none"}>
          {/* ズーム・回転では、ぼかしの中心と同じ点を使う */}
          <Show when={!usesCenter()}>
            {slider("maskX", "中心 X", "%", { digits: 1 })}
            {slider("maskY", "中心 Y", "%", { digits: 1 })}
          </Show>
          <Show when={maskShape() === "band"}>{slider("maskAngle", "向き", "度", { digits: 0 })}</Show>
          {slider("maskSize", "ピントが合う広さ", "%", { digits: 0 })}
          {slider("maskFeather", "ぼけ始めの幅", "%", { digits: 0 })}
          <Switch
            label="範囲の内側をぼかす（反転）"
            checked={settings().maskInvert}
            onChange={(value) => change("maskInvert", value)}
          />
        </Show>
      </Section>

      <Show when={usesLens()}>
        <Section title="絞り">
          <SettingRow label="形">
            <SelectBox
              label="絞りの形"
              value={String(settings().blades)}
              options={BLADE_CHOICES}
              onChange={(value) => change("blades", Number(value))}
            />
          </SettingRow>
          <Show when={settings().blades >= 3}>{slider("bladeRotation", "向き", "度", { digits: 0 })}</Show>
          {slider("edge", "縁の強調", "%", { digits: 0 })}
          {slider("highlight", "明部の強調", "%", { digits: 0 })}
          {slider("threshold", "強調する明るさ", "%", { digits: 0 })}
          {slider("fringe", "色収差", "%", { digits: 0 })}
        </Section>
      </Show>

      <Section title="ノイズ・ディザ">
        {slider("grain", "グレイン", "強さ %", { digits: 0 })}
        <Show when={settings().grain > 0}>
          {slider("grainSize", "粒の大きさ", "画像のピクセル", { digits: 1 })}
          {slider("grainColor", "色ノイズ", "%", { digits: 0 })}
        </Show>
        <SettingRow label="ディザ">
          <SelectBox
            label="ディザの方式"
            value={settings().ditherType}
            options={DITHER_TYPES}
            onChange={(value) => change("ditherType", value as BlurSettings["ditherType"])}
          />
        </SettingRow>
        <Show when={settings().ditherType !== "none"}>
          <Show when={settings().ditherColor !== "palette"}>{slider("levels", "階調数", "各色の段階", { digits: 0 })}</Show>
          {slider(
            "ditherSize",
            () => settings().ditherType === "halftone" ? "網点の間隔" : "ドットの大きさ",
            "画像のピクセル",
            { digits: 0 },
          )}
          <SettingRow label="色">
            <SegmentedControl
              ariaLabel="ディザの色"
              value={settings().ditherColor}
              options={[
                { value: "color", label: "カラー" },
                { value: "mono", label: "モノクロ" },
                { value: "palette", label: "パレット" },
              ]}
              onChange={(value) => change("ditherColor", value)}
            />
          </SettingRow>
          <Show when={settings().ditherColor === "palette"}>
            <SettingRow label="パレット">
              <SelectBox
                label="減色パレット"
                value={settings().palette}
                options={PALETTES}
                onChange={(value) => change("palette", value)}
              />
            </SettingRow>
          </Show>
        </Show>
        {slider("scan", "走査線", "強さ %", { digits: 0 })}
        <Show when={settings().scan > 0}>{slider("scanPeriod", "走査線の間隔", "画像のピクセル", { digits: 0 })}</Show>
      </Section>

      <Section title="詳細設定" collapsible defaultOpen={false}>
        <SettingRow label="品質">
          <SegmentedControl
            ariaLabel="画質（重ねるパスの数。多いほど滑らかで、仕上がりまでの時間が長くなります）"
            value={settings().quality}
            options={[
              { value: "standard", label: "標準" },
              { value: "high", label: "高" },
              { value: "max", label: "最高" },
            ]}
            onChange={(value) => change("quality", value)}
          />
        </SettingRow>
      </Section>
    </>
  );

  const footer = (
    <ActionBar
      copyLabel="画像をコピー"
      saveLabel="PNGを保存"
      disabled={!image()}
      onCopy={() => void copyImage()}
      onSave={() => void saveImage()}
      onReset={() => void reset()}
      status={saveError() || status.message()}
      statusError={Boolean(saveError()) || status.error()}
      message={image() ? `${image()!.width} × ${image()!.height} px` : "画像を開いてください"}
    />
  );

  // ------------------------------------------------------------- プレビュー上のハンドルと目安線
  /** SVG の 1 単位が、画面で何 px か（ハンドルや線を、ズームしても同じ見た目の大きさにするため） */
  const unit = createMemo(() => {
    image();
    layoutTick();
    viewport.zoom();
    viewport.viewBox();
    const matrix = viewport.getSvg()?.getScreenCTM();
    return matrix && matrix.a > 0 ? 1 / matrix.a : 1;
  });

  function dragPoint(setX: (percent: number) => void, setY: (percent: number) => void) {
    return createSvgPointerDrag<Record<string, never>>({
      svg: () => viewport.getSvg(),
      onStart: () => ({}),
      onMove(point) {
        const current = image();
        if (!current) return;
        setX(clamp(roundHalf(point.x / current.width * 100), 0, 100));
        setY(clamp(roundHalf(point.y / current.height * 100), 0, 100));
      },
    });
  }
  const dragCenter = dragPoint((value) => change("centerX", value), (value) => change("centerY", value));
  const dragMask = dragPoint((value) => change("maskX", value), (value) => change("maskY", value));

  /** ポインターの位置から、範囲の中心までの距離（対角線の半分を 1 とする）。円は半径、帯は中心線からの距離。 */
  function edgeDistance(point: { x: number; y: number }): number | undefined {
    const current = image();
    const s = settings();
    const shape = effectiveMaskShape(s);
    if (!current || shape === "none") return undefined;
    const [maskX, maskY] = effectiveMaskCenter(s);
    const dx = point.x - maskX / 100 * current.width;
    const dy = point.y - maskY / 100 * current.height;
    const angle = s.maskAngle * Math.PI / 180;
    const distance = shape === "circle" ? Math.hypot(dx, dy) : Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
    return distance / (Math.hypot(current.width, current.height) / 2);
  }
  /** 内側の線をドラッグ: ピントが合う広さ（外側の線も、同じ幅を保って動く） */
  const dragSize = createSvgPointerDrag<Record<string, never>>({
    svg: () => viewport.getSvg(),
    onStart: () => ({}),
    onMove(point) {
      const distance = edgeDistance(point);
      if (distance !== undefined) change("maskSize", clamp(Math.round(distance * 100), 0, BLUR_RANGES.maskSize.max));
    },
  });
  /** 外側の線（点線）をドラッグ: ぼけ始めの幅 */
  const dragFeather = createSvgPointerDrag<Record<string, never>>({
    svg: () => viewport.getSvg(),
    onStart: () => ({}),
    onMove(point) {
      const distance = edgeDistance(point);
      if (distance === undefined) return;
      const inner = settings().maskSize / 100;
      change("maskFeather", clamp(Math.round((distance - inner) / 0.6 * 100), 0, 100));
    },
  });

  const maskGuide = createMemo(() => {
    const current = image();
    const s = settings();
    const shape = effectiveMaskShape(s);
    if (!current || shape === "none") return undefined;
    const diagonal = Math.hypot(current.width, current.height);
    const { inner, outer } = maskEdges(s);
    const [maskX, maskY] = effectiveMaskCenter(s);
    const center = { x: maskX / 100 * current.width, y: maskY / 100 * current.height };
    const angle = s.maskAngle * Math.PI / 180;
    const along = { x: Math.cos(angle), y: Math.sin(angle) };
    const normal = { x: -Math.sin(angle), y: Math.cos(angle) };
    const lines = shape === "band"
      ? [[inner, false], [outer, true]].flatMap(([distance, dashed]) =>
        [-1, 1].map((sign) => {
          const base = {
            x: center.x + normal.x * sign * (distance as number) * diagonal / 2,
            y: center.y + normal.y * sign * (distance as number) * diagonal / 2,
          };
          return {
            x1: base.x - along.x * diagonal,
            y1: base.y - along.y * diagonal,
            x2: base.x + along.x * diagonal,
            y2: base.y + along.y * diagonal,
            dashed: dashed as boolean,
          };
        })
      )
      : [];
    // 帯の線をドラッグするときの、カーソル（線に垂直な向き）
    const normalAngle = ((s.maskAngle + 90) % 180 + 180) % 180;
    const cursor = normalAngle < 22.5 || normalAngle >= 157.5
      ? "ew-resize"
      : normalAngle < 67.5
      ? "nwse-resize"
      : normalAngle < 112.5
      ? "ns-resize"
      : "nesw-resize";
    return {
      shape,
      center,
      cursor,
      lines,
      innerRadius: inner * diagonal / 2,
      outerRadius: outer * diagonal / 2,
    };
  });

  const preview = (
    <PreviewPane
      viewport={viewport}
      caption={image() ? `${image()!.width} × ${image()!.height} px` : undefined}
      controls={
        <div class="control-group" role="group" aria-label="確認">
          <IconButton
            label="押している間、元の画像を表示"
            showTitle
            selected={comparing()}
            disabled={!image()}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              compareTo(true);
            }}
            onPointerUp={() => compareTo(false)}
            onPointerCancel={() => compareTo(false)}
            onLostPointerCapture={() => compareTo(false)}
          >
            <EyeIcon />
          </IconButton>
          <IconButton
            class="one-to-one"
            label="等倍で表示（画像の 1 ピクセル = 画面の 1 ピクセル）"
            showTitle
            selected={actual()}
            disabled={!image()}
            onClick={toggleActual}
          >
            1:1
          </IconButton>
        </div>
      }
      help={
        <>
          <span>画像をドラッグ＆ドロップ、または貼り付け（Ctrl＋V）</span>
          <span>円・帯の線：ドラッグで広さ・ぼけ始めの幅 / ホイール：ズーム / Alt＋ドラッグ：移動</span>
        </>
      }
    >
      <Show
        when={image()}
        fallback={
          <div class="blur-empty">
            <p>画像を、ここへドラッグ＆ドロップするか、貼り付けてください。</p>
            <p>左の「サンプル」で、すぐに試せます。</p>
          </div>
        }
      >
        {(current) => (
          <svg
            ref={viewport.setSvg}
            class="preview-svg"
            viewBox={viewport.viewBox()}
            xmlns="http://www.w3.org/2000/svg"
          >
            <foreignObject
              x={0}
              y={0}
              width={current().width}
              height={current().height}
              ref={(element: SVGForeignObjectElement) => {
                const canvas = renderer?.canvas;
                if (!canvas) return;
                canvas.className = "blur-canvas";
                element.append(canvas);
              }}
            />
            <Show when={!comparing()}>
              <Show when={maskGuide()}>
                {(guide) => (
                  <g class="blur-guides" pointer-events="none" aria-hidden="true">
                    <Show
                      when={guide().shape === "band"}
                      fallback={
                        <>
                          <circle
                            cx={guide().center.x}
                            cy={guide().center.y}
                            r={guide().innerRadius}
                            vector-effect="non-scaling-stroke"
                          />
                          <circle
                            class="dashed"
                            cx={guide().center.x}
                            cy={guide().center.y}
                            r={guide().outerRadius}
                            vector-effect="non-scaling-stroke"
                          />
                        </>
                      }
                    >
                      <For each={guide().lines} keyed={false}>
                        {(line) => (
                          <line
                            class={line().dashed ? "dashed" : undefined}
                            x1={line().x1}
                            y1={line().y1}
                            x2={line().x2}
                            y2={line().y2}
                            vector-effect="non-scaling-stroke"
                          />
                        )}
                      </For>
                    </Show>
                  </g>
                )}
              </Show>
              <Show when={maskGuide()}>
                {(guide) => (
                  <g class="blur-edges" aria-hidden="true">
                    <Show
                      when={guide().shape === "band"}
                      fallback={
                        <>
                          <circle
                            class="edge-hit"
                            cx={guide().center.x}
                            cy={guide().center.y}
                            r={guide().innerRadius}
                            vector-effect="non-scaling-stroke"
                            {...dragSize}
                          />
                          <circle
                            class="edge-hit"
                            cx={guide().center.x}
                            cy={guide().center.y}
                            r={guide().outerRadius}
                            vector-effect="non-scaling-stroke"
                            {...dragFeather}
                          />
                        </>
                      }
                    >
                      <For each={guide().lines} keyed={false}>
                        {(line) => (
                          <Show
                            when={line().dashed}
                            fallback={
                              <line
                                class="edge-hit"
                                style={{ cursor: guide().cursor }}
                                x1={line().x1}
                                y1={line().y1}
                                x2={line().x2}
                                y2={line().y2}
                                vector-effect="non-scaling-stroke"
                                {...dragSize}
                              />
                            }
                          >
                            <line
                              class="edge-hit"
                              style={{ cursor: guide().cursor }}
                              x1={line().x1}
                              y1={line().y1}
                              x2={line().x2}
                              y2={line().y2}
                              vector-effect="non-scaling-stroke"
                              {...dragFeather}
                            />
                          </Show>
                        )}
                      </For>
                    </Show>
                  </g>
                )}
              </Show>
              <Show when={!usesCenter()}>
                <Show when={maskGuide()}>
                  {(guide) => (
                    <rect
                      class="blur-handle mask-handle"
                      x={guide().center.x - 7 * unit()}
                      y={guide().center.y - 7 * unit()}
                      width={14 * unit()}
                      height={14 * unit()}
                      vector-effect="non-scaling-stroke"
                      role="slider"
                      aria-label="範囲の中心（ドラッグで移動）"
                      {...dragMask}
                    />
                  )}
                </Show>
              </Show>
              <Show when={usesCenter()}>
                <g class="blur-handle center-handle" aria-label="ぼかしの中心（ドラッグで移動）" {...dragCenter}>
                  <circle
                    cx={settings().centerX / 100 * current().width}
                    cy={settings().centerY / 100 * current().height}
                    r={10 * unit()}
                    vector-effect="non-scaling-stroke"
                  />
                  <path
                    d={`M${settings().centerX / 100 * current().width - 16 * unit()} ${
                      settings().centerY / 100 * current().height
                    }h${32 * unit()}M${settings().centerX / 100 * current().width} ${
                      settings().centerY / 100 * current().height - 16 * unit()
                    }v${32 * unit()}`}
                    vector-effect="non-scaling-stroke"
                  />
                </g>
              </Show>
            </Show>
          </svg>
        )}
      </Show>
    </PreviewPane>
  );

  return (
    <>
      {dialog()}
      <ToolShell controls={controls} footer={footer} preview={preview} />
    </>
  );
}
