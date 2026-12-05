import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import {
  Button,
  SegmentedControl,
  SwatchRow,
  Text,
  TextField,
} from "@strayedwave/tsumiki";
import { ColorPicker } from "../components/ColorPicker";
import { MOTION } from "../components/motion";
import { CardRow, Labeled, NumberField } from "../components/fields";
import { ShapesIcon, ShuffleIcon } from "../components/icons";
import { PresetPanel } from "../components/PresetPanel";
import { PreviewPane } from "../components/PreviewPane";
import { Section } from "../components/Section";
import { ActionBar, ToolShell } from "../components/ToolShell";
import {
  BAUHAUS_DEFAULTS,
  createPatternSvg,
  generateCells,
  normalizeBauhaus,
  patternRasterSize,
  PALETTE_PRESETS,
  shapeMarkup,
  SHAPES,
} from "../lib/bauhaus_model.js";
import { readPalettePresets, writePalettePresets } from "../lib/bauhaus_presets.js";
import { copySvg } from "../lib/clipboard";
import { saveBlob } from "../lib/copyright";
import { normalizeViewport } from "../lib/workspace_storage.js";
import { createConfirm } from "../state/confirm";
import { createStatus } from "../state/status";
import { createPreviewViewport, svgPointFromPointer } from "../state/viewport";
import { createWorkspaceSave, workspace } from "../state/workspace";

interface CellOverride {
  shape: string;
  rotation: number;
  foreground: number;
  background: number;
}
interface Settings {
  algorithmVersion: number;
  rows: number;
  columns: number;
  cellSize: number;
  lineWidth: number;
  interiorLines: number;
  palette: string[];
  shapes: string[];
  seed: string;
  overrides: Record<string, CellOverride>;
  selected: string | null;
}
const normalize = (value: unknown) => normalizeBauhaus(value) as Settings;
type Cell = ReturnType<typeof generateCells>[number];
interface PalettePreset {
  id: string;
  name: string;
  colors: string[];
}

const ROTATIONS = [0, 90, 180, 270];
type ShapeDef = { id: string; label: string };

function ShapeThumb(props: { id: string; settings: Settings }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width="28"
      height="28"
      aria-hidden="true"
      innerHTML={shapeMarkup(props.id, "#080808", "#fff6ef", props.settings)}
    />
  );
}

export default function BauhausPage() {
  const saved = workspace.tools["bauhaus-pattern"];
  const [settings, setSettings] = createSignal<Settings>(normalize(saved));
  const storedPalettes = readPalettePresets({ getItem: (key: string) => localStorage.getItem(key) });
  const [palettePresets, setPalettePresets] = createSignal<PalettePreset[]>(storedPalettes.presets);
  const [paletteName, setPaletteName] = createSignal("");
  const status = createStatus();
  if (storedPalettes.error) status.show(storedPalettes.error, true);
  const { confirm, dialog } = createConfirm();

  const change = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((current) => normalize({ ...current, [key]: value }));

  // ------------------------------------------------------------ palettes
  const paletteOptions = createMemo(() => [
    ...(PALETTE_PRESETS as unknown as Array<{ id: string; label: string; colors: string[] }>).map((preset) => ({
      id: `builtin:${preset.id}`,
      name: preset.label,
      colors: preset.colors,
      saved: false,
    })),
    ...palettePresets().map((preset) => ({
      id: `saved:${preset.id}`,
      name: preset.name,
      colors: preset.colors,
      saved: true,
    })),
  ]);
  const [selectedPaletteId, setSelectedPaletteId] = createSignal<string | undefined>(
    // 開いた時点の配色に合う標準・保存済みプリセットを選んでおく（以後は操作で更新する）
    untrack(() =>
      paletteOptions().find((preset) =>
        JSON.stringify(preset.colors) === JSON.stringify(settings().palette)
      )?.id
    ),
  );
  const selectedPalette = () => paletteOptions().find((preset) => preset.id === selectedPaletteId());
  const paletteChoices = createMemo(() => {
    const builtin = paletteOptions().filter((preset) => !preset.saved);
    const mine = paletteOptions().filter((preset) => preset.saved);
    return [
      { value: "__builtin", label: "標準", disabled: true },
      ...builtin.map((preset) => ({ value: preset.id, label: preset.name })),
      ...(mine.length
        ? [
          { value: "__saved", label: "保存した配色", disabled: true },
          ...mine.map((preset) => ({ value: preset.id, label: preset.name })),
        ]
        : []),
    ];
  });

  function setPalette(palette: string[]) {
    if (new Set(palette).size < 2) {
      status.show("配色には異なる色を2色以上設定してください。", true);
      return;
    }
    setSelectedPaletteId(undefined);
    setSettings((current) => {
      const overrides = Object.fromEntries(
        Object.entries(current.overrides).map(([key, cell]) => {
          const value = cell;
          const foreground = value.foreground % palette.length;
          let background = value.background % palette.length;
          if (palette[foreground] === palette[background]) {
            background = palette.findIndex((color) => color !== palette[foreground]);
          }
          return [key, { ...value, foreground, background }];
        }),
      );
      return normalize({ ...current, palette, overrides });
    });
    status.clear();
  }
  function applyPalette(id: string) {
    const preset = paletteOptions().find((item) => item.id === id);
    if (preset) setPalette([...preset.colors]);
    setSelectedPaletteId(id || undefined);
    setPaletteName(preset?.saved ? preset.name : "");
  }
  async function savePalette() {
    const name = paletteName().trim();
    if (!name) return status.show("配色プリセット名を入力してください。", true);
    const existing = palettePresets().find((preset) => preset.name === name);
    if (
      existing && !await confirm({
        title: "配色プリセットを保存",
        description: `配色プリセット「${name}」を上書きしますか？`,
        confirmText: "保存",
      })
    ) return;
    const preset = {
      id: existing?.id ?? crypto.randomUUID(),
      name,
      colors: [...settings().palette],
    };
    const list = existing
      ? palettePresets().map((item) => item.id === existing.id ? preset : item)
      : [...palettePresets(), preset];
    try {
      writePalettePresets(localStorage, list);
    } catch {
      return status.show("配色プリセットを保存できません。保存設定や空き容量をご確認ください。", true);
    }
    setPalettePresets(list);
    setSelectedPaletteId(`saved:${preset.id}`);
    setPaletteName(name);
    status.show(`配色プリセット「${name}」を保存しました。`);
  }
  async function deletePalette() {
    const target = selectedPalette();
    if (!target?.saved) return;
    const ok = await confirm({
      title: "配色プリセットを削除",
      description: `配色プリセット「${target.name}」を削除しますか？`,
      confirmText: "削除",
      danger: true,
    });
    if (!ok) return;
    const list = palettePresets().filter((item) => `saved:${item.id}` !== target.id);
    try {
      writePalettePresets(localStorage, list);
    } catch {
      return status.show("配色プリセットを削除できません。保存設定をご確認ください。", true);
    }
    setPalettePresets(list);
    setSelectedPaletteId(undefined);
    setPaletteName("");
    status.show(`配色プリセット「${target.name}」を削除しました。`);
  }

  // ------------------------------------------------------------- pattern
  const cells = createMemo<Cell[]>(() => generateCells(settings()));
  const svg = createMemo(() => createPatternSvg(settings(), cells()));
  const patternBody = () => svg().slice(svg().indexOf(">") + 1, svg().lastIndexOf("</svg>"));
  const width = () => settings().columns * settings().cellSize;
  const height = () => settings().rows * settings().cellSize;
  const selected = createMemo(() => cells().find((cell) => cell.key === settings().selected));

  const viewport = createPreviewViewport({
    baseBounds: () => ({ x: 0, y: 0, width: width(), height: height() }),
    initialState: normalizeViewport(saved?.viewport),
  });
  // 隣り合うセルの境界に細い隙間（アンチエイリアスの継ぎ目）が出ないよう、セルが整数ピクセルになる
  // 大きさでラスタ化した画像を表示する。大きさは2のべきで段階的に変え、ズームのたびには作り直さない。
  const [raster, setRaster] = createSignal<{ svg: string; url: string }>();
  createEffect(
    () => ({ markup: svg(), zoom: viewport.zoom(), current: settings() }),
    ({ markup, current }) => {
      const matrix = viewport.getSvg()?.getScreenCTM() ?? null;
      const target = patternRasterSize(current, matrix, window.devicePixelRatio);
      let cancelled = false;
      const image = new Image();
      image.onload = () => {
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = target.width;
        canvas.height = target.height;
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) return;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        setRaster({ svg: markup, url: canvas.toDataURL("image/png") });
      };
      const source = markup.replace(
        /width="[\d.]+" height="[\d.]+"/,
        `width="${target.width}" height="${target.height}"`,
      );
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
      return () => {
        cancelled = true;
        image.onload = null;
      };
    },
  );

  const saveError = createWorkspaceSave("bauhaus-pattern", () => ({
    ...settings(),
    viewport: viewport.state(),
  }));

  async function regenerate() {
    if (
      Object.keys(settings().overrides).length && !await confirm({
        title: "パターンを再生成",
        description: "セルの編集を消去して再生成しますか？",
        confirmText: "再生成",
      })
    ) return;
    const bytes = crypto.getRandomValues(new Uint32Array(2));
    setSettings((current) => ({ ...current, seed: Array.from(bytes).join("-"), overrides: {} }));
    status.show("新しいパターンを生成しました。");
  }
  async function reset() {
    const ok = await confirm({
      title: "入力をリセット",
      description: "設定とセル編集を初期状態に戻しますか？",
      confirmText: "リセット",
    });
    if (!ok) return;
    setSettings(normalize(BAUHAUS_DEFAULTS));
    setSelectedPaletteId("builtin:bauhaus");
    setPaletteName("");
    status.clear();
  }

  // ------------------------------------------------------- cell selection
  function selectAt(event: MouseEvent) {
    if (event.altKey) return;
    const point = svgPointFromPointer(viewport.getSvg(), event);
    if (!point) return;
    const col = Math.floor(point.x / settings().cellSize);
    const row = Math.floor(point.y / settings().cellSize);
    if (row >= 0 && row < settings().rows && col >= 0 && col < settings().columns) {
      change("selected", `${row}:${col}`);
    }
  }
  function selectByKeyboard(event: KeyboardEvent) {
    const move: Record<string, [number, number]> = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    };
    const delta = move[event.key];
    if (!delta && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    const [row, col] = (settings().selected ?? "0:0").split(":").map(Number);
    if (!delta) return change("selected", settings().selected ?? "0:0");
    const nextRow = Math.max(0, Math.min(settings().rows - 1, row + delta[0]));
    const nextCol = Math.max(0, Math.min(settings().columns - 1, col + delta[1]));
    change("selected", `${nextRow}:${nextCol}`);
  }
  function editCell(patch: Record<string, unknown>) {
    const cell = selected();
    if (!cell) return;
    const { shape, rotation, foreground, background } = cell;
    change("overrides", {
      ...settings().overrides,
      [cell.key]: { shape, rotation, foreground, background, ...patch },
    });
  }
  const selectedBox = () => {
    const cell = selected();
    const size = settings().cellSize;
    return cell ? { x: cell.col * size, y: cell.row * size, size } : undefined;
  };

  // ---------------------------------------------------------------- view
  const palette = () => settings().palette;
  const controls = (
    <>
      <PresetPanel
        title="配色プリセット"
        selectLabel="配色プリセットを選択"
        nameLabel="配色プリセット名"
        options={paletteChoices()}
        value={selectedPaletteId()}
        name={paletteName()}
        deleteDisabled={!selectedPalette()?.saved}
        onSelect={applyPalette}
        onNameChange={setPaletteName}
        onSave={savePalette}
        onDelete={deletePalette}
      />

      <Section title="パターン">
        <CardRow>
          <Button animate={MOTION.regenerate} icon={<ShuffleIcon />} onClick={regenerate}>再生成</Button>
        </CardRow>
        <CardRow class="two-columns">
          <Labeled label="行数">
            {() => (
              <NumberField label="行数" min={1} max={32} value={settings().rows}
                onChange={(value) => change("rows", value)} />
            )}
          </Labeled>
          <Labeled label="列数">
            {() => (
              <NumberField label="列数" min={1} max={32} value={settings().columns}
                onChange={(value) => change("columns", value)} />
            )}
          </Labeled>
          <Labeled label="セルサイズ (px)">
            {() => (
              <NumberField label="セルサイズ (px)" min={8} max={256} value={settings().cellSize}
                onChange={(value) => change("cellSize", value)} />
            )}
          </Labeled>
          <Labeled label="線幅 (px)">
            {() => (
              <NumberField label="線幅 (px)" min={0.5} max={16} step={0.5} value={settings().lineWidth}
                onChange={(value) => change("lineWidth", value)} />
            )}
          </Labeled>
          <Labeled label="線の本数">
            {() => (
              <NumberField label="線の本数" min={0} max={64} value={settings().interiorLines}
                onChange={(value) => change("interiorLines", value)} />
            )}
          </Labeled>
        </CardRow>        <CardRow>
          <Labeled label="乱数シード">
            {(id) => (
              <TextField
                id={id}
                aria-label="乱数シード"
                value={settings().seed}
                maxlength={100}
                onInput={(event) => change("seed", event.currentTarget.value)}
              />
            )}
          </Labeled>
        </CardRow>
      </Section>

      <Section title="配色">
        <CardRow>
          <SegmentedControl
            ariaLabel="パレットの色数"
            value={String(palette().length)}
            options={[{ value: "5", label: "5カラー" }, { value: "2", label: "2カラー" }]}
            onChange={(count) =>
              setPalette(
                count === "2"
                  ? [...new Set(palette())].slice(0, 2)
                  : [
                    ...palette(),
                    ...BAUHAUS_DEFAULTS.palette.filter((color: string) => !palette().includes(color)),
                  ].slice(0, 5),
              )}
          />
        </CardRow>
        <CardRow class="palette-row">
          <For each={palette()}>
            {(color, index) => (
              <div class="palette-color">
                <ColorPicker
                  value={color}
                  label={`パレットの色 ${index() + 1}`}
                  onChange={(hex) => setPalette(palette().map((c, i) => i === index() ? hex : c))}
                />
                <span class="mono">{color}</span>
              </div>
            )}
          </For>
        </CardRow>
      </Section>

      <Section title="使う図形">
        <SwatchRow
          class="shape-row"
          items={SHAPES as ShapeDef[]}
          columns={8}
          itemProps={(shape) => ({
            label: shape.label,
            selected: settings().shapes.includes(shape.id),
            disabled: settings().shapes.length === 1 && settings().shapes.includes(shape.id),
            children: <ShapeThumb id={shape.id} settings={settings()} />,
          })}
          onSelect={(shape) =>
            change(
              "shapes",
              settings().shapes.includes(shape.id)
                ? settings().shapes.filter((id: string) => id !== shape.id)
                : [...settings().shapes, shape.id],
            )}
        />
      </Section>
    </>
  );

  const footer = (
    <ActionBar
      onCopy={async () => {
        try {
          await copySvg(svg());
          status.show("SVGをコピーしました。");
        } catch {
          status.show("SVGをコピーできませんでした。SVG保存をご利用ください。", true);
        }
      }}
      onSave={() => {
        saveBlob(new Blob([svg()], { type: "image/svg+xml" }), "bauhaus-pattern.svg");
        status.show("SVGを保存しました。");
      }}
      onReset={reset}
      status={saveError() || status.message()}
      statusError={Boolean(saveError()) || status.error()}
      message={`${width()} × ${height()} px · ${cells().length}セル`}
    />
  );

  const preview = (
    <PreviewPane
      viewport={viewport}
      caption={`${width()} × ${height()} px`}
      help={
        <>
          <span>クリック・矢印キー：セル選択</span>
          <span>ホイール：ズーム / Alt＋ドラッグ：移動</span>
        </>
      }
    >
      <svg
        ref={viewport.setSvg}
        class="preview-svg"
        viewBox={viewport.viewBox()}
        xmlns="http://www.w3.org/2000/svg"
      >
        <Show
          when={raster()?.svg === svg()}
          fallback={<g pointer-events="none" innerHTML={patternBody()} />}
        >
          <image
            href={raster()!.url}
            x={0}
            y={0}
            width={width()}
            height={height()}
            preserveAspectRatio="none"
            pointer-events="none"
          />
        </Show>
        <rect
          class="cell-hit"
          width={width()}
          height={height()}
          fill="transparent"
          tabindex="0"
          role="application"
          aria-label="バウハウスパターンのセル選択。矢印キーでセルを移動します。"
          onClick={selectAt}
          onKeyDown={selectByKeyboard}
        />
        <Show when={selectedBox()}>
          {(box) => (
            <g
              class="cell-indicator"
              pointer-events="none"
              aria-hidden="true"
              style={{ transform: `translate(${box().x}px, ${box().y}px)` }}
            >
              <rect width={box().size} height={box().size} class="outer" />
              <rect width={box().size} height={box().size} class="inner" />
            </g>
          )}
        </Show>
      </svg>
    </PreviewPane>
  );

  // セル編集: プレビューの下に置く、VS Code のターミナルのようなドック。
  // 関連するものを「図形」「色」「変形」の3グループにまとめ、見出しの高さをそろえて横に並べる。
  const dock = (
    <div class="dock">
      <div class="dock-body" role="region" aria-label="セル編集">
        <div class="dock-info">
          <div class="dock-inner">
            {selected()
              ? `選択中のセル：${selected()!.row + 1}行目・${selected()!.col + 1}列目`
              : "プレビューのセルを選択してください。"}
          </div>
        </div>
        <div class="dock-inner dock-main">
          <Button
            class="dock-reset"
            animate={MOTION.reset}
            disabled={!selected() || !settings().overrides[selected()!.key]}
            onClick={() => {
              const key = selected()?.key;
              if (!key) return;
              const overrides = { ...settings().overrides };
              delete overrides[key];
              change("overrides", overrides);
            }}
          >
            編集を戻す
          </Button>        <Show when={selected()}>
          {(cell) => (
            <>
              <div class="dock-grid">
                <section class="dock-group dock-shapes" aria-label="図形">
                  <div class="group-title">図形</div>
                  <SwatchRow
                    class="shape-row"
                    items={SHAPES as ShapeDef[]}
                    columns={8}
                    itemProps={(shape) => ({
                      label: shape.label,
                      selected: cell().shape === shape.id,
                      children: <ShapeThumb id={shape.id} settings={settings()} />,
                    })}
                    onSelect={(shape) => editCell({ shape: shape.id })}
                  />
                </section>
                <section class="dock-group dock-colors" aria-label="色">
                  <div class="group-title">色</div>
                  <div class="dock-field">
                    <span>前景</span>
                    <SwatchRow
                      items={palette()}
                      columns={5}
                      slots={5}
                      itemProps={(color, index) => ({
                        label: `前景色 ${color}`,
                        selected: cell().foreground === index,
                        disabled: color === palette()[cell().background],
                        style: { background: color },
                      })}
                      onSelect={(_color, index) => editCell({ foreground: index })}
                    />
                  </div>
                  <div class="dock-field">
                    <span>背景</span>
                    <SwatchRow
                      items={palette()}
                      columns={5}
                      slots={5}
                      itemProps={(color, index) => ({
                        label: `背景色 ${color}`,
                        selected: cell().background === index,
                        disabled: color === palette()[cell().foreground],
                        style: { background: color },
                      })}
                      onSelect={(_color, index) => editCell({ background: index })}
                    />
                  </div>
                </section>
                <section class="dock-group dock-transform" aria-label="変形">
                  <div class="group-title">変形</div>
                  <SegmentedControl
                    ariaLabel="セルの回転"
                    value={String(cell().rotation)}
                    options={ROTATIONS.map((value) => ({ value: String(value), label: `${value}°` }))}
                    onChange={(value) => editCell({ rotation: Number(value) })}
                  />
                </section>
              </div>
            </>
          )}
        </Show>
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
        preview={<div class="preview-column">{preview}{dock}</div>}
      />
    </>
  );
}
