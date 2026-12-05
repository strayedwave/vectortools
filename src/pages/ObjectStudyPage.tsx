import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { Button, SettingRow, Switch } from "@strayedwave/tsumiki";
import { ColorPicker } from "../components/ColorPicker";
import { CardRow, NumberField, SelectBox } from "../components/fields";
import { PreviewPane } from "../components/PreviewPane";
import { Section } from "../components/Section";
import { StageLoading } from "../components/StageLoading";
import { ActionBar, ToolShell } from "../components/ToolShell";
import { saveBlob } from "../lib/copyright";
import { layoutCount, type FrameKind, type LayoutId } from "../lib/object_layout";
import { createObjectStudyRenderer } from "../lib/object_study_gl.js";
import { createConfirm } from "../state/confirm";
import { goBack } from "../state/router";
import { createStatus } from "../state/status";
import { createPreviewViewport } from "../state/viewport";

const materials = [
  { value: "metal", label: "金属" },
  { value: "prism", label: "ガラス（プリズム）" },
  { value: "blackglass", label: "黒ガラス" },
  { value: "chrome", label: "クロム（鏡面）" },
  { value: "iridescent", label: "アイリデセント（虹色の薄膜）" },
  { value: "ceramic", label: "セラミック" },
  { value: "acrylic", label: "アクリル（粗いガラス）" },
  { value: "dichroic", label: "ダイクロイックガラス" },
];
const partMaterials = [{ value: "", label: "全体と同じ" }, ...materials];
type ShapeKind = "triangle" | "square" | "cube" | "tetra";
type Shape = { id: string; kind: ShapeKind; size: number; x: number; y: number; z: number };
const shapeNames: Record<ShapeKind, string> = { triangle: "三角形", square: "四角形", cube: "立方体", tetra: "正四面体" };
const maxShapes = 8;
const layouts: { value: LayoutId; label: string }[] = [
  { value: "stack", label: "等間隔（ねじれた帯）" },
  { value: "brick", label: "レンガ（ずらして敷き詰め）" },
  { value: "random", label: "ランダム" },
];
const frameKinds: { value: FrameKind | "mixed"; label: string }[] = [
  { value: "ring", label: "輪" },
  { value: "triangle", label: "三角形（枠）" },
  { value: "square", label: "四角形（枠）" },
  { value: "cube", label: "立方体" },
  { value: "tetra", label: "正四面体" },
  { value: "mixed", label: "ミックス" },
];
const edges = [
  { value: "round", label: "ラウンド" },
  { value: "chamfer", label: "面取り" },
  { value: "step", label: "段" },
];
const defaults = {
  layout: "stack" as LayoutId, kind: "ring" as FrameKind | "mixed", rows: 4, columns: 4, gap: 0.15, seed: 7,
  edge: "round", edgeSize: 0.035, contrast: 1, glassColor: "#f2f7f8", dichroicA: "#ff2f9e", dichroicB: "#20d8c8",
  bg: "solid", bgA: "#232a6e", bgB: "#f2a0c0", bgAngle: 20, fill: false,
  count: 5, twist: 1.3, size: 1,
  material: "metal", color: "#c29268", rough: 0.14, dispersion: 1.75,
  transparency: 100, lighting: 0, glow: 0.27, dof: 0, focus: 0, spin: false, transparent: false,
};
// 高画質レンダリング: 画像の長辺と、画素をずらして描き重ねる回数
const hqSizes = [2048, 4096, 8192].map((value) => ({ value: String(value), label: `長辺 ${value} px` }));
// 負荷: 低いほど、GPU のメモリと使用率を抑える（そのぶん、時間がかかる）
const hqLoads = [
  { value: "low", label: "低（PC を軽く）" },
  { value: "normal", label: "標準" },
  { value: "fast", label: "高（速い）" },
];
const hqQualities = [
  { value: "16", label: "標準（16回）" },
  { value: "64", label: "高画質（64回）" },
  { value: "256", label: "最高（256回）" },
];

export default function ObjectStudyPage() {
  const [settings, setSettings] = createSignal({ ...defaults });
  const [parts, setParts] = createSignal<Record<string, { material?: string }>>({});
  // 追加した図形（三角形・四角形）。番号は、使い回さない。
  const [shapes, setShapes] = createSignal<Shape[]>([]);
  let shapeCounter = 0;
  // パーツの番号は、描画側が輪を作る順（0, 1, 2…）と同じ。反復数から求めるので、描画の結果を書き戻さなくてよい。
  const ringIds = createMemo(() => Array.from({ length: layoutCount(settings()) }, (_, index) => String(index)));
  const targets = createMemo(() => {
    const seen: Record<string, number> = {};
    return [
      ...ringIds().map((value, index) => ({ value, label: "パーツ " + (index + 1) })),
      ...shapes().map((shape) => {
        seen[shape.kind] = (seen[shape.kind] ?? 0) + 1;
        return { value: shape.id, label: `${shapeNames[shape.kind]} ${seen[shape.kind]}` };
      }),
    ];
  });
  const partIds = createMemo(() => targets().map((target) => target.value));
  const selectedShape = () => shapes().find((shape) => shape.id === part());
  // 反復数を減らして、なくなったパーツは、選択からも外れる
  const [picked, setSelection] = createSignal<string[]>([]);
  const selection = createMemo(() => picked().filter((id) => partIds().includes(id)));
  const part = () => selection().at(-1) ?? "";
  /** 全体、または、どれかのパーツが、その素材を使っているか */
  const usesMaterial = (name: string) => settings().material === name || partIds().some((id) => parts()[id]?.material === name);
  const editTarget = () => selection().length > 1 ? "multiple" : part();
  const partMaterialValue = () => part() ? parts()[part()]?.material ?? "" : settings().material;
  const [renderer, setRenderer] = createSignal<Awaited<ReturnType<typeof createObjectStudyRenderer>>>();
  const [reflection, setReflection] = createSignal("");
  const [hqSize, setHqSize] = createSignal("4096");
  const [hqQuality, setHqQuality] = createSignal("64");
  const [hqLoad, setHqLoad] = createSignal("low");
  /** 高画質レンダリングの進み具合（空なら、していない） */
  const [rendering, setRendering] = createSignal("");
  let cancelRendering = false;
  const status = createStatus();
  const { confirm, dialog } = createConfirm();
  const viewport = createPreviewViewport({
    baseBounds: () => ({ x: -1, y: -1, width: 2, height: 2 }),
    initialState: { mode: "light" },
    minZoom: 0.5,
    maxZoom: 3,
  });
  /** 3D の読み込みの状態。キャンセルしたら、読み込みを捨てて、前のツールへ戻る */
  const [loadState, setLoadState] = createSignal<"loading" | "ready" | "failed">("loading");
  let loadCancelled = false;
  function cancelLoading() {
    loadCancelled = true;
    goBack();
  }
  let stage!: HTMLDivElement;
  let fileInput!: HTMLInputElement;
  let reflectionRequest = 0;

  onSettled(() => {
    let disposed = false;
    let active: ReturnType<typeof renderer>;
    createObjectStudyRenderer(stage, () => disposed || loadCancelled, selectPart).then((instance) => {
      if (disposed || loadCancelled) instance?.dispose();
      else {
        active = instance;
        setRenderer(instance);
        setLoadState("ready");
      }
    }).catch(() => {
      if (!disposed && !loadCancelled) setLoadState("failed");
    });
    return () => {
      disposed = true;
      reflectionRequest++;
      active?.dispose();
    };
  });

  createEffect(
    () => [renderer(), settings(), parts(), shapes()] as const,
    ([active, current, overrides, added]) => {
      active?.update(current, overrides, added);
    },
  );

  createEffect(
    () => [renderer(), viewport.mode(), viewport.zoom()] as const,
    ([active, mode, zoom]) => { active?.setView(mode, zoom); },
  );

  createEffect(
    () => [renderer(), selection()] as const,
    ([active, ids]) => { active?.setSelection(ids); },
  );

  function selectPart(id: string, extend = false) {
    if (!id || !extend) {
      setSelection(id ? [id] : []);
      return;
    }
    const current = selection();
    setSelection(current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id]);
  }

  function change<K extends keyof typeof defaults>(key: K, value: (typeof defaults)[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function addShape(kind: ShapeKind) {
    if (shapes().length >= maxShapes) return;
    const id = `s${++shapeCounter}`;
    // 追加するたびに、少しずつ位置をずらす（重ならないように）
    const offset = shapes().length;
    setShapes((current) => [...current, { id, kind, size: 0.8, x: Math.round((-1.6 + 0.5 * offset) * 10) / 10, y: Math.round((1.4 - 0.5 * offset) * 10) / 10, z: 1.6 }]);
    setSelection([id]);
  }

  function changeShape(key: "size" | "x" | "y" | "z", value: number) {
    const id = part();
    setShapes((current) => current.map((shape) => (shape.id === id ? { ...shape, [key]: value } : shape)));
  }

  function removeShape() {
    const id = part();
    setShapes((current) => current.filter((shape) => shape.id !== id));
    setParts((current) => {
      const { [id]: _removed, ...rest } = current;
      return rest;
    });
  }

  /** 素材の種類。全体を選んでいるときは全体の素材、パーツを選んでいるときは、そのパーツだけの素材。 */
  function changeMaterial(value: string) {
    if (part()) {
      changePart("material", value);
      return;
    }
    change("material", value);
  }

  function changePart(key: "material", value: string) {
    const selected = selection();
    if (!selected.length) return;
    setParts((current) => {
      const next = { ...current };
      for (const id of selected) next[id] = { ...current[id], [key]: value };
      return next;
    });
  }

  async function loadReflection(file: File) {
    const active = renderer();
    if (!active) return;
    const request = ++reflectionRequest;
    try {
      await active.loadReflection(file);
      if (request === reflectionRequest) setReflection(file.name);
    } catch {
      if (request === reflectionRequest) status.show("反射画像を読み込めませんでした。", true);
    }
  }

  function resetReflection() {
    reflectionRequest++;
    renderer()?.resetReflection();
    setReflection("");
  }

  async function exportImage(copy: boolean) {
    const active = renderer();
    if (!active) return;
    try {
      if (copy) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": active.exportPng() })]);
      } else {
        saveBlob(await active.exportPng(), "ribbon.png");
      }
      status.show(copy ? "PNGをコピーしました。" : "PNGを保存しました。");
    } catch {
      status.show(copy ? "画像をコピーできませんでした。" : "画像を保存できませんでした。", true);
    }
  }

  async function renderHighQuality() {
    const active = renderer();
    if (!active || rendering()) return;
    cancelRendering = false;
    setRendering("準備中…");
    try {
      const blob = await active.exportHighQuality({
        longSide: Number(hqSize()),
        passes: Number(hqQuality()),
        load: hqLoad(),
        onProgress: (done: number, total: number) => setRendering(`${Math.floor((done / total) * 100)}%`),
        cancelled: () => cancelRendering,
      });
      saveBlob(blob, `ribbon-${hqSize()}px.png`);
      status.show(`高画質の PNG を保存しました（長辺 ${hqSize()} px・${hqQuality()} 回${settings().transparent ? "・透過" : ""}）。`);
    } catch {
      if (cancelRendering) status.show("高画質レンダリングを中止しました。");
      else status.show("高画質レンダリングに失敗しました。大きさを小さくして、お試しください。", true);
    } finally {
      setRendering("");
    }
  }

  async function reset() {
    if (!await confirm({ title: "リセット", description: "設定を初期状態に戻しますか？", confirmText: "リセット" })) return;
    setSettings({ ...defaults });
    setParts({});
    setShapes([]);
    setSelection([]);
    resetReflection();
    viewport.setMode("light");
    viewport.reset();
    renderer()?.resetRotation();
    status.clear();
  }

  const numberRow = (
    key: "count" | "twist" | "size" | "rows" | "columns" | "gap" | "seed" | "edgeSize" | "contrast" | "bgAngle" | "rough" | "dispersion" | "transparency" | "lighting" | "glow" | "dof" | "focus",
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
            <Section title="編集対象">
              <SettingRow label="対象">
                <SelectBox label="編集対象" value={editTarget()}
                  options={[
                    { value: "", label: "全体" },
                    ...(selection().length > 1 ? [{ value: "multiple", label: `${selection().length} パーツを選択中` }] : []),
                    ...targets(),
                  ]}
                  onChange={(value) => { if (value !== "multiple") selectPart(value); }} />
              </SettingRow>
              <div class="image-info">
                <span>{part() ? "選んだパーツだけを変えます" : "画面のパーツをクリックすると、そのパーツだけを変えられます"}</span>
              </div>
            </Section>
            <Show when={!part()}>
              <Section title="レイアウト">
                <SettingRow label="配置">
                  <SelectBox label="レイアウト" value={settings().layout} options={layouts}
                    onChange={(value) => change("layout", value as LayoutId)} />
                </SettingRow>
                <SettingRow label="形">
                  <SelectBox label="並べる形" value={settings().kind} options={frameKinds}
                    onChange={(value) => change("kind", value as FrameKind | "mixed")} />
                </SettingRow>
                <Show when={settings().layout === "stack"}>
                  {numberRow("count", "反復数", 3, 18)}
                  {numberRow("twist", "ねじれ", 0, 3, 0.05)}
                </Show>
                <Show when={settings().layout === "brick"}>
                  {numberRow("columns", "列数", 1, 20)}
                  {numberRow("rows", "段数", 1, 20)}
                  {numberRow("gap", "間隔", 0, 1, 0.05)}
                  <Switch label="壁紙（画面いっぱいに広げる）" checked={settings().fill} onChange={(value) => change("fill", value)} />
                  <div class="image-info"><span>1 段ごとに、半分ずれて、また元に戻ります。壁紙は、列と段を増やすほど、細かい柄になります（多いと重くなります）</span></div>
                </Show>
                <Show when={settings().layout === "random"}>
                  {numberRow("count", "個数", 3, 40)}
                  {numberRow("seed", "種（並び方）", 0, 9999)}
                  <CardRow class="button-row">
                    <Button onClick={() => change("seed", Math.floor(Math.random() * 10000))}>並べ直す</Button>
                  </CardRow>
                </Show>
                {numberRow("size", "全体の大きさ", 0.3, 2, 0.05)}
              </Section>
            </Show>
            <Section title="角の処理">
              <SettingRow label="種類">
                <SelectBox label="角の処理" value={settings().edge} options={edges} onChange={(value) => change("edge", value)} />
              </SettingRow>
              {numberRow("edgeSize", "大きさ", 0, 0.07, 0.005)}
            </Section>
            <Section title="図形を追加">
              <CardRow class="button-row">
                <Button disabled={shapes().length >= maxShapes} onClick={() => addShape("triangle")}>三角形を追加</Button>
                <Button disabled={shapes().length >= maxShapes} onClick={() => addShape("square")}>四角形を追加</Button>
              </CardRow>
              <CardRow class="button-row">
                <Button disabled={shapes().length >= maxShapes} onClick={() => addShape("cube")}>立方体を追加</Button>
                <Button disabled={shapes().length >= maxShapes} onClick={() => addShape("tetra")}>正四面体を追加</Button>
              </CardRow>
              <div class="image-info">
                <span>{shapes().length >= maxShapes ? `図形は ${maxShapes} 個までです` : "追加した図形は、クリックで選んで、大きさと位置を変えられます（ドラッグで回転）"}</span>
              </div>
            </Section>
            <Show when={selectedShape()}>
              {(shape) => (
                <Section title={`図形（${shapeNames[shape().kind]}）`}>
                  <SettingRow label="大きさ">
                    <NumberField label="図形の大きさ" min={0.2} max={3} step={0.05} value={shape().size}
                      onChange={(value) => changeShape("size", value)} />
                  </SettingRow>
                  <SettingRow label="位置 X">
                    <NumberField label="図形の位置 X" min={-4} max={4} step={0.1} value={shape().x}
                      onChange={(value) => changeShape("x", value)} />
                  </SettingRow>
                  <SettingRow label="位置 Y">
                    <NumberField label="図形の位置 Y" min={-4} max={4} step={0.1} value={shape().y}
                      onChange={(value) => changeShape("y", value)} />
                  </SettingRow>
                  <SettingRow label="位置 Z">
                    <NumberField label="図形の位置 Z" min={-4} max={4} step={0.1} value={shape().z}
                      onChange={(value) => changeShape("z", value)} />
                  </SettingRow>
                  <CardRow class="button-row">
                    <Button onClick={removeShape}>この図形を削除</Button>
                  </CardRow>
                </Section>
              )}
            </Show>
            <Section title="素材">
              <SettingRow label="種類">
                <SelectBox label="素材の種類" value={partMaterialValue()} options={part() ? partMaterials : materials}
                  onChange={changeMaterial} />
              </SettingRow>
              <Show when={part()}>
                <div class="image-info"><span>色・粗さ・プリズムの強さは、全体の設定です</span></div>
              </Show>
              <SettingRow label="色">
                <div class="palette-color">
                  <ColorPicker value={settings().color} label="素材色" onChange={(value) => change("color", value)} />
                  <span class="mono">{settings().color}</span>
                </div>
              </SettingRow>
              {numberRow("rough", "粗さ", 0.06, 0.65, 0.01)}
              <Show when={usesMaterial("prism")}>
                {numberRow("dispersion", "プリズムの強さ", 0, 3, 0.05)}
                <SettingRow label="ガラスの色">
                  <div class="palette-color">
                    <ColorPicker value={settings().glassColor} label="ガラスの色" onChange={(value) => change("glassColor", value)} />
                    <span class="mono">{settings().glassColor}</span>
                  </div>
                </SettingRow>
              </Show>
              <Show when={usesMaterial("dichroic")}>
                <SettingRow label="色 A（正面）">
                  <div class="palette-color">
                    <ColorPicker value={settings().dichroicA} label="ダイクロイックの色 A" onChange={(value) => change("dichroicA", value)} />
                    <span class="mono">{settings().dichroicA}</span>
                  </div>
                </SettingRow>
                <SettingRow label="色 B（斜め）">
                  <div class="palette-color">
                    <ColorPicker value={settings().dichroicB} label="ダイクロイックの色 B" onChange={(value) => change("dichroicB", value)} />
                    <span class="mono">{settings().dichroicB}</span>
                  </div>
                </SettingRow>
              </Show>
              <Show when={usesMaterial("prism") || usesMaterial("blackglass") || usesMaterial("acrylic") || usesMaterial("dichroic")}>
                {numberRow("transparency", "奥の透過", 0, 100)}
                {numberRow("contrast", "縁の白黒", 0, 1, 0.05)}
              </Show>
            </Section>
            <Section title="照明">
              {numberRow("lighting", "向き", -180, 180)}
              {numberRow("glow", "光のにじみ", 0, 0.7, 0.01)}
              <SettingRow label="反射画像">
                <input type="file" accept="image/*" hidden ref={fileInput} onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void loadReflection(file);
                  event.currentTarget.value = "";
                }} />
                <Button disabled={!renderer()} onClick={() => fileInput.click()}>画像を選ぶ</Button>
              </SettingRow>
              <Show when={reflection()}>
                <SettingRow label={reflection()}><Button onClick={resetReflection}>照明に戻す</Button></SettingRow>
              </Show>
            </Section>
            <Section title="被写界深度">
              {numberRow("dof", "ぼけの強さ", 0, 100)}
              <Show when={settings().dof > 0}>
                {numberRow("focus", "ピント位置", -3, 3, 0.05)}
                <div class="image-info"><span>0 は物体の中心。＋は奥、−は手前にピントが合います</span></div>
              </Show>
            </Section>
            <Section title="表示">
              <SettingRow label="背景">
                <SelectBox label="背景の種類" value={settings().bg}
                  options={[{ value: "solid", label: "単色（黒・白）" }, { value: "gradient", label: "グラデーション" }]}
                  onChange={(value) => change("bg", value)} />
              </SettingRow>
              <Show when={settings().bg === "gradient"}>
                <SettingRow label="色 1">
                  <div class="palette-color">
                    <ColorPicker value={settings().bgA} label="背景の色 1" onChange={(value) => change("bgA", value)} />
                    <span class="mono">{settings().bgA}</span>
                  </div>
                </SettingRow>
                <SettingRow label="色 2">
                  <div class="palette-color">
                    <ColorPicker value={settings().bgB} label="背景の色 2" onChange={(value) => change("bgB", value)} />
                    <span class="mono">{settings().bgB}</span>
                  </div>
                </SettingRow>
                {numberRow("bgAngle", "角度", -180, 180)}
              </Show>
              <Switch label="自動回転" checked={settings().spin} onChange={(value) => change("spin", value)} />
              <Switch label="背景を透過（PNG）" checked={settings().transparent}
                onChange={(value) => change("transparent", value)} />
            </Section>
            <Section title="高画質レンダリング">
              <SettingRow label="大きさ">
                <SelectBox label="高画質の大きさ" value={hqSize()} options={hqSizes} onChange={setHqSize} />
              </SettingRow>
              <SettingRow label="画質">
                <SelectBox label="高画質の描き重ね回数" value={hqQuality()} options={hqQualities} onChange={setHqQuality} />
              </SettingRow>
              <SettingRow label="負荷">
                <SelectBox label="高画質の負荷" value={hqLoad()} options={hqLoads} onChange={setHqLoad} />
              </SettingRow>
              <div class="image-info">
                <span>縁の滑らかさと、被写界深度のぼけを、描き重ねて仕上げます。書き出しのときだけ、時間をかけて描きます。負荷が低いほど、PC は軽く、時間はかかります</span>
              </div>
              <CardRow class="button-row">
                <Show
                  when={rendering()}
                  fallback={<Button disabled={!renderer()} onClick={() => void renderHighQuality()}>高画質で保存</Button>}
                >
                  <Button onClick={() => { cancelRendering = true; }}>中止（{rendering()}）</Button>
                </Show>
              </CardRow>
            </Section>
          </>
        }
        footer={
          <ActionBar onCopy={() => void exportImage(true)} onSave={() => void exportImage(false)} onReset={reset}
            copyLabel="PNGをコピー" saveLabel="PNGを保存" disabled={!renderer() || Boolean(rendering())}
            status={status.message()} statusError={status.error()}
            message={renderer() ? "PNG" : "3Dレンダラーを読み込み中…"} />
        }
        preview={
          <PreviewPane viewport={viewport} onResetView={() => renderer()?.resetView()}
            help={<span>クリック：選択 / Shift＋クリック：選択を追加・解除 / ドラッグ：パーツまたは全体を回転</span>}>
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
