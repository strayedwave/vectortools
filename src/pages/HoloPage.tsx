import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { Button, SettingRow, Switch } from "@strayedwave/tsumiki";
import { FolderIcon } from "../components/icons";
import { CardRow, NumberField, SelectBox } from "../components/fields";
import { PreviewPane } from "../components/PreviewPane";
import { Section } from "../components/Section";
import { StageLoading } from "../components/StageLoading";
import { ActionBar, ToolShell } from "../components/ToolShell";
import { saveBlob } from "../lib/copyright";
import { createHoloRenderer } from "../lib/holo_gl.js";
import { createConfirm } from "../state/confirm";
import { goBack } from "../state/router";
import { createStatus } from "../state/status";
import { createPreviewViewport } from "../state/viewport";

const patterns = [
  { value: "paper", label: "ホロペーパー（しわのある虹の箔）" },
  { value: "rainbow", label: "レインボー（なめらかな虹）" },
  { value: "stripe", label: "ストライプ（細い線の回折格子）" },
  { value: "glitter", label: "スパークル（きらきらの粒）" },
  { value: "star", label: "スター（放射状の筋）" },
  { value: "dots", label: "ドット（丸い粒）" },
];
const blends = [
  { value: "screen", label: "スクリーン（明るく乗せる）" },
  { value: "soft", label: "なじませ（絵柄の明るさを残す）" },
  { value: "add", label: "加算（強く光る）" },
  { value: "print", label: "箔に印刷（絵柄を、箔に刷る）" },
  { value: "foil", label: "箔だけ（絵柄なし）" },
];
const sizes = [1024, 2048, 4096].map((value) => ({ value: String(value), label: `長辺 ${value} px` }));
const defaults = {
  pattern: "paper", strength: 0.95, wrinkle: 0.6, sensitivity: 1.2, scale: 1, angle: 35, hue: 0, saturation: 0.85,
  blend: "print", gloss: 0.35, lightAngle: 0, corner: 0.04, sway: false, transparent: false,
};

/** 画像を開く前に見せる、見本の絵柄（ホロの映り方が、すぐ分かる、暗い地に、明るい図形） */
function samplePoster(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 1000;
  const context = canvas.getContext("2d")!;
  const sky = context.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#10143a");
  sky.addColorStop(1, "#3a1d52");
  context.fillStyle = sky;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const sun = context.createRadialGradient(800, 560, 20, 800, 560, 360);
  sun.addColorStop(0, "#ffd37a");
  sun.addColorStop(0.55, "#ff7a59");
  sun.addColorStop(1, "rgba(255,122,89,0)");
  context.fillStyle = sun;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#1a0f33";
  context.beginPath();
  context.moveTo(0, 760);
  for (let x = 0; x <= 1600; x += 80) context.lineTo(x, 760 - 90 * Math.abs(Math.sin(x * 0.013 + 0.6)) - 40);
  context.lineTo(1600, 1000);
  context.lineTo(0, 1000);
  context.closePath();
  context.fill();
  context.fillStyle = "rgba(255,255,255,0.95)";
  context.font = "bold 190px sans-serif";
  context.textAlign = "center";
  context.fillText("HOLO", 800, 330);
  context.font = "36px sans-serif";
  context.fillText("画像を開くと、ここが、あなたの絵柄になります", 800, 410);
  return canvas;
}

export default function HoloPage() {
  const [settings, setSettings] = createSignal({ ...defaults });
  const [renderer, setRenderer] = createSignal<Awaited<ReturnType<typeof createHoloRenderer>>>();
  const [image, setImage] = createSignal<{ name: string; width: number; height: number } | null>(null);
  const [size, setSize] = createSignal("2048");
  const [loadState, setLoadState] = createSignal<"loading" | "ready" | "failed">("loading");
  let loadCancelled = false;
  function cancelLoading() {
    loadCancelled = true;
    goBack();
  }
  const status = createStatus();
  const { confirm, dialog } = createConfirm();
  const viewport = createPreviewViewport({
    baseBounds: () => ({ x: -1, y: -1, width: 2, height: 2 }),
    initialState: { mode: "dark" },
    minZoom: 0.5,
    maxZoom: 3,
  });
  let stage!: HTMLDivElement;
  let fileInput!: HTMLInputElement;

  onSettled(() => {
    let disposed = false;
    let active: ReturnType<typeof renderer>;
    createHoloRenderer(stage, () => disposed || loadCancelled).then((instance) => {
      if (disposed || loadCancelled) instance?.dispose();
      else if (instance) {
        active = instance;
        instance.setImage(samplePoster());
        setRenderer(instance);
        setLoadState("ready");
      }
    }).catch(() => {
      if (!disposed && !loadCancelled) setLoadState("failed");
    });
    // ドラッグ＆ドロップと貼り付けでも、画像を開く
    const onDragOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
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
      disposed = true;
      removeEventListener("dragover", onDragOver);
      removeEventListener("drop", onDrop);
      removeEventListener("paste", onPaste);
      active?.dispose();
    };
  });

  createEffect(
    () => [renderer(), settings()] as const,
    ([active, current]) => { active?.update(current); },
  );
  createEffect(
    () => [renderer(), viewport.mode(), viewport.zoom()] as const,
    ([active, mode, zoom]) => { active?.setView(mode, zoom); },
  );

  async function openImage(file: Blob, name: string) {
    const active = renderer();
    if (!active) {
      status.show("3D の準備ができるまで、お待ちください。", true);
      return;
    }
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      active.setImage(bitmap);
      setImage({ name, width: bitmap.width, height: bitmap.height });
      bitmap.close();
      status.show(`${name} を、カードの絵柄にしました。`);
    } catch {
      status.show("画像を読み込めませんでした。PNG・JPEG・WebP などの画像をお使いください。", true);
    }
  }

  function change<K extends keyof typeof defaults>(key: K, value: (typeof defaults)[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  async function exportImage(copy: boolean) {
    const active = renderer();
    if (!active) return;
    try {
      const blob = active.exportPng(Number(size()), settings().transparent);
      if (copy) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      } else {
        saveBlob(await blob, `holo-${size()}px.png`);
      }
      status.show(copy ? "PNGをコピーしました。" : "PNGを保存しました。");
    } catch {
      status.show(copy ? "画像をコピーできませんでした。" : "画像を保存できませんでした。", true);
    }
  }

  async function reset() {
    if (!await confirm({ title: "リセット", description: "設定を初期状態に戻しますか？（開いた画像は、そのままです）", confirmText: "リセット" })) return;
    setSettings({ ...defaults });
    viewport.setMode("dark");
    viewport.reset();
    renderer()?.resetView();
    status.clear();
  }

  const numberRow = (
    key: "strength" | "wrinkle" | "sensitivity" | "scale" | "angle" | "hue" | "saturation" | "gloss" | "lightAngle" | "corner",
    label: string, min: number, max: number, step = 1,
  ) => (
    <SettingRow label={label}>
      <NumberField label={label} min={min} max={max} step={step} value={settings()[key]}
        onChange={(value) => change(key, value)} />
    </SettingRow>
  );

  return (
    <>
      {dialog()}
      <ToolShell
        controls={
          <>
            <Section title="画像">
              <CardRow class="button-row">
                <Button icon={<FolderIcon />} onClick={() => fileInput.click()}>画像を開く</Button>
                <input ref={fileInput} type="file" hidden accept="image/*" onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void openImage(file, file.name);
                }} />
              </CardRow>
              <Show
                when={image()}
                fallback={<div class="image-info"><span>画像を開く・ドロップ・貼り付けで、カードの絵柄にします（いまは、見本です）</span></div>}
              >
                {(current) => (
                  <div class="image-info" title={current().name}>
                    <span class="image-name">{current().name}</span>
                    <span class="mono">{current().width} × {current().height} px</span>
                  </div>
                )}
              </Show>
            </Section>
            <Section title="ホロ">
              <SettingRow label="模様">
                <SelectBox label="ホロの模様" value={settings().pattern} options={patterns}
                  onChange={(value) => change("pattern", value)} />
              </SettingRow>
              {numberRow("strength", "強さ", 0, 1.5, 0.05)}
              {numberRow("wrinkle", "しわ", 0, 1.5, 0.05)}
              {numberRow("sensitivity", "角度への敏感さ", 0.2, 3, 0.05)}
              {numberRow("scale", "模様の細かさ", 0.3, 4, 0.05)}
              {numberRow("angle", "模様の向き", -180, 180)}
              {numberRow("hue", "色相", -180, 180)}
              {numberRow("saturation", "鮮やかさ", 0, 1, 0.05)}
              <SettingRow label="乗せ方">
                <SelectBox label="ホロの乗せ方" value={settings().blend} options={blends}
                  onChange={(value) => change("blend", value)} />
              </SettingRow>
              <div class="image-info"><span>カードを、ドラッグして回すと、虹の色が、角度で移り変わります</span></div>
            </Section>
            <Section title="光">
              {numberRow("gloss", "光沢", 0, 1, 0.05)}
              {numberRow("lightAngle", "光の向き", -180, 180)}
            </Section>
            <Section title="カード">
              {numberRow("corner", "角の丸み", 0, 0.2, 0.005)}
              <Switch label="自動で揺らす" checked={settings().sway} onChange={(value) => change("sway", value)} />
              <Switch label="背景を透過（PNG）" checked={settings().transparent}
                onChange={(value) => change("transparent", value)} />
            </Section>
            <Section title="書き出し">
              <SettingRow label="大きさ">
                <SelectBox label="書き出しの大きさ" value={size()} options={sizes} onChange={setSize} />
              </SettingRow>
              <div class="image-info"><span>いま見えている、角度と色のまま、書き出します</span></div>
            </Section>
          </>
        }
        footer={
          <ActionBar onCopy={() => void exportImage(true)} onSave={() => void exportImage(false)} onReset={reset}
            copyLabel="PNGをコピー" saveLabel="PNGを保存" disabled={!renderer()}
            status={status.message()} statusError={status.error()}
            message={renderer() ? "PNG" : "3Dレンダラーを読み込み中…"} />
        }
        preview={
          <PreviewPane viewport={viewport} onResetView={() => renderer()?.resetView()}
            help={<span>ドラッグ：カードを回転 / 画像のドロップ・貼り付けで、絵柄を変更</span>}>
            <div class="object-study-stage" ref={stage} />
            <Show when={loadState() !== "ready"}>
              <StageLoading state={loadState() === "failed" ? "failed" : "loading"} onCancel={cancelLoading} />
            </Show>
          </PreviewPane>
        }
      />
    </>
  );
}
