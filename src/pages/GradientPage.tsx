import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { Button, SegmentedControl, SettingRow, SwatchRow } from "@strayedwave/tsumiki";
import { CardRow, NumberField, SelectBox } from "../components/fields";
import { DiceIcon, UndoIcon } from "../components/icons";
import { MOTION } from "../components/motion";
import { PreviewPane } from "../components/PreviewPane";
import { PresetPanel } from "../components/PresetPanel";
import { Section } from "../components/Section";
import { ActionBar, ToolShell } from "../components/ToolShell";
import { createGradientRenderer, type GradientRenderer } from "../lib/gradient_gl";
import {
  ASPECTS,
  aspectRatio,
  designFor,
  GRADIENT_DEFAULTS,
  GRADIENT_RANGES,
  GRADIENT_STYLES,
  type GradientSettings,
  gradientUniforms,
  HARMONY_OPTIONS,
  LONG_SIDES,
  MOOD_OPTIONS,
  normalizeGradient,
  outputSize,
  paletteFor,
  randomSeed,
  swatchesToColors,
  variantSettings,
} from "../lib/gradient_model";
import { saveBlob } from "../lib/copyright";
import { normalizeViewport } from "../lib/workspace_storage.js";
import { createConfirm } from "../state/confirm";
import { createStatus } from "../state/status";
import { createPreviewViewport } from "../state/viewport";
import { createWorkspaceSave, workspace } from "../state/workspace";

/** プレビューの長辺（ピクセル）。保存・コピーは、設定した大きさで描き直す。 */
const PREVIEW_MAX_SIDE = 2048;
/** ドロワーに並べる案の数と、1 枚の長辺 */
const VARIANT_COUNT = 12;
const THUMB_SIDE = 360;
const PRESETS_KEY = "vector-tools-gradient-presets";
const MAX_PRESETS = 50;
const MAX_HISTORY = 100;

interface GradientPreset {
  id: string;
  name: string;
  settings: GradientSettings;
}

function loadPresets(): GradientPreset[] {
  try {
    const value = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((item) => item && typeof item.id === "string" && typeof item.name === "string")
      .slice(0, MAX_PRESETS)
      .map((item) => ({ id: item.id, name: item.name.slice(0, 100), settings: normalizeGradient(item.settings) }));
  } catch {
    return [];
  }
}

function storePresets(presets: GradientPreset[]): boolean {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

/** Colors ツールのスウォッチ（保存済みの作業状態から）。 */
function loadColorsSwatches() {
  try {
    const raw = (workspace.tools.colors as { swatches?: unknown } | undefined)?.swatches;
    const list = typeof raw === "string" ? JSON.parse(raw) : [];
    return Array.isArray(list) ? swatchesToColors(list) : undefined;
  } catch {
    return undefined;
  }
}

/** 長辺が `maxSide` に収まるように縮める（拡大はしない）。 */
function fitSize(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export default function GradientPage() {
  const saved = workspace.tools.gradient;
  // 初めて開いたときは、ランダムなデザインから始める（保存済みなら、そのまま）。
  const initial = normalizeGradient(saved);
  const [settings, setSettings] = createSignal<GradientSettings>(
    saved ? initial : { ...initial, seedPalette: randomSeed(), seedLayout: randomSeed() },
  );
  const [batch, setBatch] = createSignal(randomSeed());
  const [history, setHistory] = createSignal<Array<{ seedPalette: number; seedLayout: number }>>([]);
  const status = createStatus();
  const { confirm, dialog } = createConfirm();
  const colorsSwatches = loadColorsSwatches();

  const change = <K extends keyof GradientSettings>(key: K, value: GradientSettings[K]) =>
    setSettings((current) => normalizeGradient({ ...current, [key]: value }));

  let renderer: GradientRenderer | undefined;
  let thumbRenderer: GradientRenderer | undefined;
  let startupError = "";
  try {
    renderer = createGradientRenderer();
    thumbRenderer = createGradientRenderer();
  } catch (error) {
    console.error(error);
    startupError = error instanceof Error ? error.message : "WebGL2 を初期化できませんでした。";
  }
  // 状態の書き込みは、初期化が終わってから行う。
  onSettled(() => {
    if (startupError) status.show(startupError, true);
  });

  const out = createMemo(() => outputSize(settings().aspect, settings().longSide));
  const previewDims = createMemo(() => fitSize(out().width, out().height, PREVIEW_MAX_SIDE));
  const useColors = () => settings().paletteSource === "colors" && Boolean(colorsSwatches);
  const design = createMemo(() => designFor(settings(), colorsSwatches));
  const palette = createMemo(() => paletteFor(settings(), colorsSwatches));

  const viewport = createPreviewViewport({
    baseBounds: () => ({ x: 0, y: 0, width: out().width, height: out().height }),
    initialState: normalizeViewport(saved?.viewport),
  });
  const saveError = createWorkspaceSave("gradient", () => ({ ...settings(), viewport: viewport.state() }));

  // ------------------------------------------------------------- 描画（プレビュー）
  let frame = 0;
  createEffect(
    () => ({ s: settings(), d: design(), dims: previewDims() }),
    (current) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        renderer?.render(
          gradientUniforms(current.s, current.d, current.dims.width, current.dims.height),
          current.dims.width,
          current.dims.height,
        );
      });
    },
  );

  // ------------------------------------------------------------- 案（ドロワーの一覧）
  const thumbCanvases: Array<HTMLCanvasElement | undefined> = [];
  let thumbFrame = 0;
  createEffect(
    () => ({ s: settings(), b: batch() }),
    (current) => {
      cancelAnimationFrame(thumbFrame);
      thumbFrame = requestAnimationFrame(() => {
        if (!thumbRenderer) return;
        const ratio = aspectRatio(current.s.aspect);
        const size = fitSize(
          ratio >= 1 ? THUMB_SIDE : Math.round(THUMB_SIDE * ratio),
          ratio >= 1 ? Math.round(THUMB_SIDE / ratio) : THUMB_SIDE,
          THUMB_SIDE,
        );
        for (let i = 0; i < VARIANT_COUNT; i++) {
          const target = thumbCanvases[i];
          if (!target) continue;
          const variant = variantSettings(current.s, current.b, i);
          thumbRenderer.render(
            gradientUniforms(variant, designFor(variant, colorsSwatches), size.width, size.height),
            size.width,
            size.height,
          );
          if (target.width !== size.width || target.height !== size.height) {
            target.width = size.width;
            target.height = size.height;
          }
          target.getContext("2d")?.drawImage(thumbRenderer.canvas, 0, 0);
        }
      });
    },
  );
  onSettled(() => () => {
    cancelAnimationFrame(frame);
    cancelAnimationFrame(thumbFrame);
    renderer?.dispose();
    thumbRenderer?.dispose();
  });

  // ------------------------------------------------------------- ランダム
  /** 変える前のシードを、履歴に積む（「戻る」で戻れる）。 */
  const remember = () => {
    const { seedPalette, seedLayout } = settings();
    setHistory((list) => [...list, { seedPalette, seedLayout }].slice(-MAX_HISTORY));
  };
  function reroll(what: "all" | "palette" | "layout") {
    remember();
    setSettings((current) => ({
      ...current,
      seedPalette: what === "layout" ? current.seedPalette : randomSeed(),
      seedLayout: what === "palette" ? current.seedLayout : randomSeed(),
    }));
  }
  function undo() {
    const list = history();
    const last = list[list.length - 1];
    if (!last) return;
    setHistory(list.slice(0, -1));
    setSettings((current) => ({ ...current, ...last }));
  }
  function chooseVariant(index: number) {
    const variant = variantSettings(settings(), batch(), index);
    remember();
    setSettings((current) => ({ ...current, seedPalette: variant.seedPalette, seedLayout: variant.seedLayout }));
  }

  // スペースキーで、ランダム（入力欄・ボタンの上では、本来の動作を優先する）
  onSettled(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as Element | null;
      if (target?.closest?.("input, select, textarea, button, [contenteditable], [role='slider']")) return;
      event.preventDefault();
      reroll("all");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // ------------------------------------------------------------- 書き出し
  const fileName = () =>
    `gradient-${settings().style}-${settings().seedPalette}-${settings().seedLayout}.png`;

  /** 設定した大きさで描き直して、PNG にする（描き終えたら、プレビューの大きさへ戻す）。 */
  function renderFullSize(): Promise<Blob> {
    if (!renderer) return Promise.reject(new Error("WebGL2 を使えません。"));
    const { width, height } = out();
    const current = settings();
    renderer.render(gradientUniforms(current, design(), width, height), width, height);
    // toBlob は呼んだ時点の描画内容を取り込むので、直後にプレビューの大きさへ戻して構わない。
    const blob = new Promise<Blob | null>((resolve) => renderer!.canvas.toBlob(resolve, "image/png"));
    const dims = previewDims();
    renderer.render(gradientUniforms(current, design(), dims.width, dims.height), dims.width, dims.height);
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
      saveBlob(await renderFullSize(), fileName());
      status.show(`PNG を保存しました（${out().width} × ${out().height} px）。`);
    } catch {
      status.show("画像を保存できませんでした。", true);
    }
  }

  async function copyHex(hex: string) {
    try {
      await navigator.clipboard.writeText(hex.toUpperCase());
      status.show(`${hex.toUpperCase()} をコピーしました。`);
    } catch {
      status.show("コピーできませんでした。", true);
    }
  }
  async function copyPalette() {
    try {
      await navigator.clipboard.writeText(palette().map((color) => color.hex.toUpperCase()).join("\n"));
      status.show(`${palette().length}色のカラーコードをコピーしました。`);
    } catch {
      status.show("コピーできませんでした。", true);
    }
  }

  async function reset() {
    const ok = await confirm({
      title: "リセット",
      description: "デザインの設定を初期状態に戻しますか？（お気に入りは残ります）",
      confirmText: "リセット",
    });
    if (!ok) return;
    setSettings({ ...GRADIENT_DEFAULTS, seedPalette: randomSeed(), seedLayout: randomSeed() });
    setHistory([]);
    status.clear();
  }

  // ------------------------------------------------------------- お気に入り
  const [presets, setPresets] = createSignal<GradientPreset[]>(loadPresets());
  const [presetId, setPresetId] = createSignal<string>();
  const [presetName, setPresetName] = createSignal("");

  function selectPreset(id: string) {
    const preset = presets().find((item) => item.id === id);
    if (!preset) return;
    remember();
    setPresetId(id);
    setPresetName(preset.name);
    setSettings(normalizeGradient(preset.settings));
    status.show(`お気に入り「${preset.name}」を読み込みました。`);
  }

  function savePreset() {
    const name = presetName().trim();
    if (!name) {
      status.show("名前を入力してください。", true);
      return;
    }
    const existing = presets().find((item) => item.name === name);
    if (!existing && presets().length >= MAX_PRESETS) {
      status.show(`お気に入りは ${MAX_PRESETS} 件までです。`, true);
      return;
    }
    const entry: GradientPreset = { id: existing?.id ?? crypto.randomUUID(), name, settings: settings() };
    const next = existing ? presets().map((item) => (item.id === entry.id ? entry : item)) : [...presets(), entry];
    if (!storePresets(next)) {
      status.show("お気に入りを保存できませんでした。ブラウザーの保存設定をご確認ください。", true);
      return;
    }
    setPresets(next);
    setPresetId(entry.id);
    status.show(existing ? `お気に入り「${name}」を上書きしました。` : `お気に入り「${name}」を保存しました。`);
  }

  async function deletePreset() {
    const preset = presets().find((item) => item.id === presetId());
    if (!preset) return;
    const ok = await confirm({
      title: "お気に入りを削除",
      description: `「${preset.name}」を削除しますか？`,
      confirmText: "削除",
    });
    if (!ok) return;
    const next = presets().filter((item) => item.id !== preset.id);
    storePresets(next);
    setPresets(next);
    setPresetId(undefined);
    setPresetName("");
    status.show("お気に入りを削除しました。");
  }

  // ------------------------------------------------------------- 設定欄
  const style = createMemo(() => settings().style);
  const slider = (key: keyof typeof GRADIENT_RANGES, label: string, unit: string, digits = 0) => (
    <SettingRow label={label}>
      <NumberField
        label={`${label}（${unit}）`}
        min={GRADIENT_RANGES[key].min}
        max={GRADIENT_RANGES[key].max}
        step={GRADIENT_RANGES[key].step}
        value={settings()[key] as number}
        onChange={(value) => change(key, Number(value.toFixed(digits)) as never)}
      />
    </SettingRow>
  );

  const controls = (
    <>
      <Section title="生成">
        <CardRow class="button-row">
          <Button animate={MOTION.regenerate} icon={<DiceIcon />} onClick={() => reroll("all")}>
            ランダムに作る
          </Button>
        </CardRow>
        <CardRow class="button-row three">
          <Button animate={MOTION.regenerate} onClick={() => reroll("palette")}>色だけ</Button>
          <Button animate={MOTION.regenerate} onClick={() => reroll("layout")}>形だけ</Button>
          <Button animate={MOTION.reset} icon={<UndoIcon />} disabled={history().length === 0} onClick={undo}>
            戻る
          </Button>
        </CardRow>
        <div class="image-info">
          <span>スペースキーでも、ランダムに作れます</span>
        </div>
      </Section>

      <Section title="デザイン">
        <SettingRow label="種類">
          <SelectBox
            label="グラデーションの種類"
            value={style()}
            options={GRADIENT_STYLES}
            onChange={(value) => change("style", value as GradientSettings["style"])}
          />
        </SettingRow>
        <Show when={colorsSwatches}>
          <SettingRow label="色の元">
            <SegmentedControl
              ariaLabel="色の元"
              value={settings().paletteSource}
              options={[
                { value: "auto", label: "自動" },
                { value: "colors", label: "Colors" },
              ]}
              onChange={(value) => change("paletteSource", value)}
            />
          </SettingRow>
        </Show>
        <Show
          when={!useColors()}
          fallback={
            <div class="image-info">
              <span>Colors のスウォッチ {colorsSwatches?.length} 色を使っています</span>
            </div>
          }
        >
          <SettingRow label="雰囲気">
            <SelectBox
              label="色の雰囲気"
              value={settings().mood}
              options={MOOD_OPTIONS}
              onChange={(value) => change("mood", value as GradientSettings["mood"])}
            />
          </SettingRow>
          <SettingRow label="配色">
            <SelectBox
              label="配色の調和"
              value={settings().harmony}
              options={HARMONY_OPTIONS}
              onChange={(value) => change("harmony", value as GradientSettings["harmony"])}
            />
          </SettingRow>
          {slider("colorCount", "色数", "色")}
        </Show>
        <SwatchRow
          items={palette()}
          slots={palette().length}
          itemProps={(color) => ({ label: `${color.hex.toUpperCase()} をコピー`, style: { background: color.hex } })}
          onSelect={(color) => void copyHex(color.hex)}
        />
        <CardRow class="button-row">
          <Button animate={MOTION.copy} onClick={() => void copyPalette()}>カラーコードをコピー</Button>
        </CardRow>
      </Section>

      <Section title="形">
        {slider("smooth", "なめらかさ", "%")}
        {slider("warp", "ゆらぎ", "%")}
        {slider("warpScale", "ゆらぎの細かさ", "%")}
        <Show when={style() !== "mesh" && style() !== "radial"}>{slider("rotation", "回転", "度")}</Show>
      </Section>

      <Section title="質感">
        {slider("grain", "グレイン", "強さ %")}
        <Show when={settings().grain > 0}>
          {slider("grainSize", "粒の大きさ", "1920px の画像でのピクセル", 1)}
          {slider("grainColor", "色ノイズ", "%")}
        </Show>
      </Section>

      <Section title="出力">
        <SettingRow label="比率">
          <SelectBox
            label="画像の比率"
            value={settings().aspect}
            options={ASPECTS}
            onChange={(value) => change("aspect", value as GradientSettings["aspect"])}
          />
        </SettingRow>
        <SettingRow label="長辺">
          <SelectBox
            label="長辺のピクセル数"
            value={String(settings().longSide)}
            options={LONG_SIDES.map((value) => ({ value: String(value), label: `${value} px` }))}
            onChange={(value) => change("longSide", Number(value))}
          />
        </SettingRow>
        <div class="image-info">
          <span>出力</span>
          <span class="mono">{out().width} × {out().height} px</span>
        </div>
      </Section>

      <PresetPanel
        title="お気に入り"
        selectLabel="お気に入りを選択"
        nameLabel="お気に入りの名前"
        emptyLabel="お気に入りなし"
        options={presets().map((item) => ({ value: item.id, label: item.name }))}
        value={presetId()}
        name={presetName()}
        deleteDisabled={!presetId()}
        onSelect={selectPreset}
        onNameChange={setPresetName}
        onSave={savePreset}
        onDelete={() => void deletePreset()}
      />

      <Section title="詳細設定" collapsible defaultOpen={false}>
        <SettingRow label="色のシード">
          <NumberField
            label="色のシード"
            step={1}
            value={settings().seedPalette}
            onChange={(value) => change("seedPalette", Math.round(value))}
          />
        </SettingRow>
        <SettingRow label="形のシード">
          <NumberField
            label="形のシード"
            step={1}
            value={settings().seedLayout}
            onChange={(value) => change("seedLayout", Math.round(value))}
          />
        </SettingRow>
      </Section>
    </>
  );

  const footer = (
    <ActionBar
      copyLabel="画像をコピー"
      saveLabel="PNGを保存"
      onCopy={() => void copyImage()}
      onSave={() => void saveImage()}
      onReset={() => void reset()}
      status={saveError() || status.message()}
      statusError={Boolean(saveError()) || status.error()}
      message={`${out().width} × ${out().height} px · シード ${settings().seedPalette}-${settings().seedLayout}`}
    />
  );

  const preview = (
    <PreviewPane
      viewport={viewport}
      caption={`${out().width} × ${out().height} px`}
      help={
        <>
          <span>スペースキー：ランダムに作る / 下の案をクリック：その案にする</span>
          <span>ホイール：ズーム / Alt＋ドラッグ：移動</span>
        </>
      }
    >
      <svg ref={viewport.setSvg} class="preview-svg" viewBox={viewport.viewBox()} xmlns="http://www.w3.org/2000/svg">
        <foreignObject
          x={0}
          y={0}
          width={out().width}
          height={out().height}
          ref={(element: SVGForeignObjectElement) => {
            const canvas = renderer?.canvas;
            if (!canvas) return;
            canvas.className = "blur-canvas";
            element.append(canvas);
          }}
        />
      </svg>
    </PreviewPane>
  );

  const dock = (
    <div class="dock">
      <div class="dock-body" role="region" aria-label="案">
        <div class="dock-info">
          <div class="dock-inner dock-header">
            <span>案（{VARIANT_COUNT}）</span>
            <Button animate={MOTION.regenerate} icon={<DiceIcon />} onClick={() => setBatch(randomSeed())}>
              別の案を出す
            </Button>
          </div>
        </div>
        <div class="dock-inner">
          <ul class="variants">
            <For each={Array.from({ length: VARIANT_COUNT }, (_, i) => i)}>
              {(index) => (
                <li>
                  <button
                    type="button"
                    class="variant"
                    aria-label={`案${index + 1}にする`}
                    title="この案にする"
                    onClick={() => chooseVariant(index)}
                  >
                    <canvas ref={(element) => (thumbCanvases[index] = element)} />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {dialog()}
      <ToolShell controls={controls} footer={footer} preview={<div class="preview-column">{preview}{dock}</div>} />
    </>
  );
}
