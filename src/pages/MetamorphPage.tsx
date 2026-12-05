import { createMemo, createSignal, For, onSettled } from "solid-js";
import { Button, SettingRow, SwatchRow } from "@strayedwave/tsumiki";
import { ColorPicker } from "../components/ColorPicker";
import { CardRow, NumberField } from "../components/fields";
import { CopyIcon, DiceIcon, UndoIcon } from "../components/icons";
import { MOTION } from "../components/motion";
import { PreviewPane } from "../components/PreviewPane";
import { Section } from "../components/Section";
import { ActionBar, ToolShell } from "../components/ToolShell";
import {
  METAMORPH_COLORS,
  METAMORPH_DEFAULTS,
  METAMORPH_RANGES,
  type MetamorphSettings,
  metamorphShape,
  metamorphSvg,
  metamorphVariant,
  normalizeMetamorph,
  randomForm,
} from "../lib/metamorph_model";
import { copySvg } from "../lib/clipboard";
import { saveBlob } from "../lib/copyright";
import { randomSeed } from "../lib/gradient_model";
import { normalizeViewport } from "../lib/workspace_storage.js";
import { createConfirm } from "../state/confirm";
import { createStatus } from "../state/status";
import { createPreviewViewport } from "../state/viewport";
import { createWorkspaceSave, workspace } from "../state/workspace";

/** ドロワーに並べる案の数 */
const VARIANT_COUNT = 12;
const MAX_HISTORY = 100;
/** プレビューで、形のまわりに空ける余白（長辺に対する割合） */
const PREVIEW_MARGIN = 0.3;

/** ランダムで変わり、「戻る」で戻す値 */
type Form = Pick<MetamorphSettings, "seed" | "smooth">;

/** SVG を、同じ大きさの透過 PNG にする。 */
function rasterize(svg: string, width: number, height: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("画像を作れませんでした。"))), "image/png");
    };
    image.onerror = () => reject(new Error("画像を作れませんでした。"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export default function MetamorphPage() {
  const saved = workspace.tools.metamorph;
  // 初めて開いたときは、ランダムな形から始める（保存済みなら、そのまま）。
  const [settings, setSettings] = createSignal<MetamorphSettings>(
    saved ? normalizeMetamorph(saved) : { ...METAMORPH_DEFAULTS, ...randomForm() },
  );
  const [batch, setBatch] = createSignal(randomSeed());
  const [history, setHistory] = createSignal<Form[]>([]);
  const status = createStatus();
  const { confirm, dialog } = createConfirm();

  const change = <K extends keyof MetamorphSettings>(key: K, value: MetamorphSettings[K]) =>
    setSettings((current) => normalizeMetamorph({ ...current, [key]: value }));

  const shape = createMemo(() => metamorphShape(settings()));
  const svg = createMemo(() => metamorphSvg(shape(), settings().color));
  const variants = createMemo(() =>
    Array.from({ length: VARIANT_COUNT }, (_, index) => {
      const variant = metamorphVariant(settings(), batch(), index);
      return { form: { seed: variant.seed, smooth: variant.smooth }, shape: metamorphShape(variant) };
    })
  );

  const viewport = createPreviewViewport({
    // 形の縦横比が変わっても大きさが跳ねないように、長辺を基準にした正方形を枠にする。
    baseBounds: () => {
      const { width, height } = shape();
      const side = settings().size * (1 + PREVIEW_MARGIN * 2);
      return { x: (width - side) / 2, y: (height - side) / 2, width: side, height: side };
    },
    initialState: normalizeViewport(saved?.viewport),
  });
  const saveError = createWorkspaceSave("metamorph", () => ({ ...settings(), viewport: viewport.state() }));

  // ------------------------------------------------------------- ランダム
  /** シードとなめらかさを変える。変える前の値は、履歴に積む（「戻る」で戻れる）。 */
  function useForm(form: Form) {
    const { seed, smooth } = settings();
    setHistory((list) => [...list, { seed, smooth }].slice(-MAX_HISTORY));
    setSettings((current) => ({ ...current, ...form }));
  }
  const reroll = () => useForm(randomForm());
  function undo() {
    const list = history();
    const last = list[list.length - 1];
    if (!last) return;
    setHistory(list.slice(0, -1));
    setSettings((current) => ({ ...current, ...last }));
  }

  // スペースキーで、ランダム（入力欄・ボタンの上では、本来の動作を優先する）
  onSettled(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as Element | null;
      if (target?.closest?.("input, select, textarea, button, [contenteditable], [role='slider']")) return;
      event.preventDefault();
      reroll();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // ------------------------------------------------------------- 書き出し
  async function copyShape() {
    try {
      await copySvg(svg());
      status.show("SVGをコピーしました。");
    } catch {
      status.show("SVGをコピーできませんでした。SVG保存をご利用ください。", true);
    }
  }
  async function copyImage() {
    try {
      if (!navigator.clipboard?.write || !("ClipboardItem" in globalThis)) throw new Error("clipboard");
      const { width, height } = shape();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": rasterize(svg(), width, height) })]);
      status.show("画像（透過PNG）をコピーしました。");
    } catch {
      status.show("画像をコピーできませんでした。SVG保存をご利用ください。", true);
    }
  }
  async function reset() {
    const ok = await confirm({
      title: "リセット",
      description: "形と色の設定を初期状態に戻しますか？",
      confirmText: "リセット",
    });
    if (!ok) return;
    setSettings({ ...METAMORPH_DEFAULTS });
    setHistory([]);
    status.clear();
  }

  // ------------------------------------------------------------- 設定欄
  const slider = (key: keyof typeof METAMORPH_RANGES, label: string, unit: string) => (
    <SettingRow label={label}>
      <NumberField
        label={`${label}（${unit}）`}
        min={METAMORPH_RANGES[key].min}
        max={METAMORPH_RANGES[key].max}
        step={METAMORPH_RANGES[key].step}
        value={settings()[key]}
        onChange={(value) => change(key, value)}
      />
    </SettingRow>
  );

  const controls = (
    <>
      <Section title="生成">
        <CardRow class="button-row">
          <Button animate={MOTION.regenerate} icon={<DiceIcon />} onClick={reroll}>ランダムに作る</Button>
          <Button animate={MOTION.reset} icon={<UndoIcon />} disabled={history().length === 0} onClick={undo}>
            戻る
          </Button>
        </CardRow>
        <div class="image-info">
          <span>スペースキーでも、ランダムに作れます</span>
        </div>
      </Section>

      <Section title="形">
        {slider("lobes", "こぶの数", "個")}
        {slider("bump", "でこぼこ", "%")}
        {slider("smooth", "なめらかさ", "%")}
        {slider("stretch", "伸び", "%")}
        {slider("rotation", "回転", "度")}
        <SettingRow label="シード">
          <NumberField
            label="シード"
            step={1}
            value={settings().seed}
            onChange={(value) => change("seed", value)}
          />
        </SettingRow>
      </Section>

      <Section title="色">
        <div class="palette-row">
          <div class="palette-color">
            <ColorPicker value={settings().color} label="塗りの色" onChange={(hex) => change("color", hex)} />
            <span class="mono">{settings().color}</span>
          </div>
        </div>
        <SwatchRow
          items={METAMORPH_COLORS}
          columns={8}
          itemProps={(color) => ({
            label: `塗りの色 ${color}`,
            selected: settings().color === color,
            style: { background: color },
          })}
          onSelect={(color) => change("color", color)}
        />
      </Section>

      <Section title="出力">
        {slider("size", "長辺", "px")}
        <div class="image-info">
          <span>出力</span>
          <span class="mono">{shape().width} × {shape().height} px</span>
        </div>
        <CardRow class="button-row">
          <Button animate={MOTION.copy} icon={<CopyIcon />} onClick={() => void copyShape()}>SVGをコピー</Button>
          <Button animate={MOTION.copy} icon={<CopyIcon />} onClick={() => void copyImage()}>PNGをコピー</Button>
        </CardRow>
      </Section>
    </>
  );

  const footer = (
    <ActionBar
      onCopy={() => void copyShape()}
      onSave={() => {
        saveBlob(new Blob([svg()], { type: "image/svg+xml" }), `metamorph-${settings().seed}.svg`);
        status.show("SVGを保存しました。");
      }}
      onReset={() => void reset()}
      status={saveError() || status.message()}
      statusError={Boolean(saveError()) || status.error()}
      message={`${shape().width} × ${shape().height} px · シード ${settings().seed}`}
    />
  );

  const preview = (
    <PreviewPane
      viewport={viewport}
      caption={`${shape().width} × ${shape().height} px`}
      help={
        <>
          <span>スペースキー：ランダムに作る / 下の案をクリック：その案にする</span>
          <span>ホイール：ズーム / Alt＋ドラッグ：移動</span>
        </>
      }
    >
      <svg ref={viewport.setSvg} class="preview-svg" viewBox={viewport.viewBox()} xmlns="http://www.w3.org/2000/svg">
        <path d={shape().path} fill={settings().color} />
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
                    class="variant metamorph-variant"
                    aria-label={`案${index + 1}にする`}
                    title="この案にする"
                    onClick={() => useForm(variants()[index].form)}
                  >
                    <svg
                      viewBox={`0 0 ${variants()[index].shape.width} ${variants()[index].shape.height}`}
                      aria-hidden="true"
                    >
                      <path d={variants()[index].shape.path} fill={settings().color} />
                    </svg>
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
      <ToolShell
        controls={controls}
        footer={footer}
        preview={
          <div class="preview-column" data-preview-mode={viewport.mode()}>
            {preview}
            {dock}
          </div>
        }
      />
    </>
  );
}
