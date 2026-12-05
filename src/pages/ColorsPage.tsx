import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import {
  Button,
  ColorWheel,
  IconButton,
  NumberSlider,
  NumberSliderGroup,
  SegmentedControl,
  SettingRow,
  Swatch,
  SwatchRow,
} from "@strayedwave/tsumiki";
import { createHsv } from "../components/ColorPicker";
import { CardRow, NumberField, SelectBox } from "../components/fields";
import { CloseIcon, FolderIcon, PlusIcon } from "../components/icons";
import { MOTION } from "../components/motion";
import { Section } from "../components/Section";
import { ActionBar, ToolShell } from "../components/ToolShell";
import { hexToHsv, hsvToHex } from "../lib/color";
import { saveBlob } from "../lib/copyright";
import {
  hexToOklch,
  oklchColor,
  paletteAse,
  paletteGpl,
  relatedPalette,
} from "../lib/creative_model.js";
import {
  EXTRACT_RANGES,
  type ExtractOrder,
  extractPalette,
  sampleSize,
  sortColors,
} from "../lib/palette_extract";
import { createConfirm } from "../state/confirm";
import { createStatus } from "../state/status";
import { createWorkspaceSave, workspace } from "../state/workspace";

interface Color {
  /** 基準にあたる色（relatedPalette が付ける） */
  base?: boolean;
  hex: string;
  rgb: number[];
  l: number;
  c: number;
  h: number;
  mapped: boolean;
}
/** 抽出のために開いた画像（画像そのものは保存しない）。 */
interface SourceImage {
  name: string;
  width: number;
  height: number;
  /** 抽出に使う、縮小した画素（RGBA） */
  data: Uint8ClampedArray;
  /** 確認用に見せる画像（クリックした位置の色を読む） */
  canvas: HTMLCanvasElement;
}
interface Settings {
  lightness: number;
  chroma: number;
  hue: number;
  relation: string;
  /** 関連色の彩度の基準: relative = 基準色が最大彩度の何割かを、ほかの色にも適用 / absolute = 同じ C */
  chromaMode: "relative" | "absolute";
  /** 彩度の上限: soft = 出力の色を最大彩度の一定割合までに抑える / none = そのまま（設定値は常に非破壊） */
  chromaLimit: "soft" | "none";
  /** 関連色どうしの間隔の倍率（同系色・分裂補色・単色・フェード） */
  spread: number;
  /** カスタムルール: 基準色からの差の配列（JSON）。{ dh: 色相の差°, dl: 明度の差, dc: 彩度の割合% } */
  custom: string;
  format: "ase" | "gpl";
  swatches: string;
  /** 画像から取り出す色の数、目立つ色の優先度（%）、並び順 */
  extractCount: number;
  extractVivid: number;
  extractOrder: ExtractOrder;
}

const DEFAULTS: Settings = {
  lightness: 0.7,
  chroma: 0.14,
  hue: 280,
  relation: "analogous",
  chromaMode: "relative",
  chromaLimit: "none",
  spread: 1,
  custom: JSON.stringify([{ dh: 30, dl: 0, dc: 100 }, { dh: 0, dl: 0.15, dc: 70 }]),
  format: "ase",
  swatches: "[]",
  extractCount: 6,
  extractVivid: 30,
  extractOrder: "share",
};
/** 抽出のために読み取る画像の長辺（画素数を抑える）と、確認用に見せる画像の長辺 */
const EXTRACT_SAMPLE_SIDE = 192;
const EXTRACT_DISPLAY_SIDE = 640;
const EXTRACT_ORDERS: Array<{ value: ExtractOrder; label: string }> = [
  { value: "share", label: "割合" },
  { value: "lightness", label: "明るさ" },
  { value: "hue", label: "色相" },
];
const MAX_SWATCHES = 100;
const MAX_CUSTOM = 8;
/** 間隔の倍率が効く関係（補色・トライアド・テトラードは、形が決まっているので効かない） */
const SPREAD_RELATIONS = ["analogous", "split", "mono", "fade"];

interface CustomRow {
  dh: number;
  dl: number;
  dc: number;
}
const clampNumber = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function parseCustom(json: string): CustomRow[] {
  try {
    const value = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value.slice(0, MAX_CUSTOM).map((row) => ({
      dh: clampNumber(Number(row?.dh) || 0, -180, 180),
      dl: clampNumber(Number(row?.dl) || 0, -0.9, 0.9),
      dc: clampNumber(Number.isFinite(Number(row?.dc)) ? Number(row.dc) : 100, 0, 300),
    }));
  } catch {
    return [];
  }
}
/** 「抑える」のとき、どの色も、その明度・色相の最大彩度のこの割合までにする（出力だけ。設定値は変えない）。 */
const SOFT_LIMIT = 0.8;
const RELATIONS = [
  { value: "analogous", label: "同系色" },
  { value: "complementary", label: "補色" },
  { value: "triad", label: "トライアド" },
  { value: "split", label: "分裂補色" },
  { value: "tetrad", label: "テトラード" },
  { value: "mono", label: "単色・明度違い" },
  { value: "fade", label: "ナチュラルフェード" },
  { value: "custom", label: "カスタム" },
];

/** 保存済みの値のうち、型が合うものだけを使う。 */
function loadSettings(): Settings {
  const stored = workspace.tools.colors as Partial<Settings> | undefined;
  const result: Record<string, unknown> = { ...DEFAULTS };
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = stored?.[key as keyof Settings];
    if (
      typeof value === typeof fallback &&
      (typeof value !== "number" || Number.isFinite(value))
    ) result[key] = value;
  }
  if (result.format !== "ase" && result.format !== "gpl") result.format = DEFAULTS.format;
  if (result.chromaLimit !== "soft" && result.chromaLimit !== "none") {
    result.chromaLimit = DEFAULTS.chromaLimit;
  }
  if (result.chromaMode !== "relative" && result.chromaMode !== "absolute") {
    result.chromaMode = DEFAULTS.chromaMode;
  }
  if (!EXTRACT_ORDERS.some((item) => item.value === result.extractOrder)) {
    result.extractOrder = DEFAULTS.extractOrder;
  }
  for (const key of ["extractCount", "extractVivid"] as const) {
    const range = EXTRACT_RANGES[key === "extractCount" ? "count" : "vivid"];
    result[key] = clampNumber(Math.round(result[key] as number), range.min, range.max);
  }
  return result as unknown as Settings;
}

function parseSwatches(json: string): Color[] {
  try {
    const value = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value
      .slice(0, MAX_SWATCHES)
      .filter((v) =>
        v && Number.isFinite(v.l) && v.l >= 0 && v.l <= 1 &&
        Number.isFinite(v.c) && v.c >= 0 && v.c <= 0.4 && Number.isFinite(v.h)
      )
      .map((v) => oklchColor(v.l, v.c, v.h));
  } catch {
    return [];
  }
}

/** スライダーの溝に、その値を動かしたときの実際の色を並べる。 */
function track(colorAt: (t: number) => string, steps = 12) {
  const stops = Array.from({ length: steps + 1 }, (_, i) =>
    `${colorAt(i / steps)} ${(i / steps) * 100}%`);
  return { "--range-track": `linear-gradient(to right, ${stops.join(", ")})` };
}

/** 3桁ぶんの幅を持つ数字（桁数が変わっても幅が変わらない。数字は等幅なので 3ch で足りる）。 */
const Fig = (props: { value: number }) => <span class="fig">{props.value}</span>;

const swatchLabel = (color: Color) =>
  `${color.hex.toUpperCase()}（L ${color.l.toFixed(2)} · C ${color.c.toFixed(3)} · H ${Math.round(color.h)}°）`;

/** 色相環（ステージの中心線＝半径45%）の上での、OKLCH の色相の位置（%）。色相環もOKLCHの色相で描くので、120°ずつ離した色は正三角形になる。 */
const ringPoint = (hue: number): [number, number] => {
  const radians = ((hue - 90) * Math.PI) / 180;
  return [50 + 45 * Math.cos(radians), 50 + 45 * Math.sin(radians)];
};

export default function ColorsPage() {
  const [settings, setSettings] = createSignal<Settings>(loadSettings());
  const [selectedSaved, setSelectedSaved] = createSignal<number>();
  const status = createStatus();
  const { confirm, dialog } = createConfirm();
  const saveError = createWorkspaceSave("colors", settings);

  const change = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }));

  const l = () => Math.max(0, Math.min(1, settings().lightness));
  const c = () => Math.max(0, Math.min(0.4, settings().chroma));
  const hue = () => ((settings().hue % 360) + 360) % 360;
  const base = createMemo(() => oklchColor(l(), c(), hue()) as Color);
  const customRows = createMemo(() => parseCustom(settings().custom));
  const writeCustom = (rows: CustomRow[]) => change("custom", JSON.stringify(rows.slice(0, MAX_CUSTOM)));
  const setCustomRow = (index: number, patch: Partial<CustomRow>) =>
    writeCustom(customRows().map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const palette = createMemo(() => relatedPalette(l(), c(), hue(), settings().relation, {
      relative: settings().chromaMode === "relative",
      limit: settings().chromaLimit === "soft" ? SOFT_LIMIT : 1,
      spread: settings().spread,
      custom: customRows(),
    }) as Color[]);
  const saved = createMemo(() => parseSwatches(settings().swatches));
  /**
   * 関連色の並びと番号。中央を1とし、そこから左を2、右を3、さらに外側は左を4、右を5…と、
   * 中央から遠ざかっても同じ規則で番号を振る。左右は、基準からの色相の差（単色は明度の差）の符号で決める。
   */
  const arranged = createMemo(() => {
    const colors = palette();
    const found = colors.findIndex((color) => color.base);
    const center = found < 0 ? 0 : found;
    const relation = settings().relation;
    const byLightness = relation === "mono" || relation === "fade";
    const delta = (color: Color) => {
      const hueDiff = ((color.h - colors[center].h + 540) % 360) - 180;
      // カスタムは、色相が動いている色は色相の差、動いていない色は明度の差で左右を決める
      if (byLightness || (relation === "custom" && Math.abs(hueDiff) < 1)) return color.l - colors[center].l;
      return hueDiff;
    };
    const others = colors.filter((_, index) => index !== center);
    // 基準に近い順
    const left = others.filter((color) => delta(color) < 0).sort((a, b) => delta(b) - delta(a));
    const right = others.filter((color) => delta(color) >= 0).sort((a, b) => delta(a) - delta(b));
    const ranks = new Map<Color, number>([[colors[center], 1]]);
    let rank = 2;
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      if (i < left.length) ranks.set(left[i], rank++);
      if (i < right.length) ranks.set(right[i], rank++);
    }
    return {
      // 左端から右端へ: 遠い左 … 近い左、中央、近い右 … 遠い右
      display: [...left].reverse().concat(colors[center], right),
      // 番号順
      ranked: [...ranks.entries()].sort((a, b) => a[1] - b[1]).map(([color]) => color),
      ranks,
    };
  });
  const displayColors = () => arranged().display;
  /** 色相環の色: 現在の L・C のまま、OKLCH の色相を一周させる（等間隔・知覚的に均一な色相環） */
  const ringColors = createMemo(() =>
    Array.from({ length: 73 }, (_, index) => oklchColor(l(), c(), index * 5).hex)
  );
  // 一周してつながる関連色（補色・トライアド・分裂補色・テトラード）は線を閉じる。
  // 同系色と単色は、端から端へ続く線で、一番外側の左右どうしは結ばない。
  const LOOP_RELATIONS = ["complementary", "triad", "split", "tetrad"];
  const linePoints = () => {
    const points = displayColors().map((color) => ringPoint(color.h));
    if (LOOP_RELATIONS.includes(settings().relation) && points.length > 2) points.push(points[0]);
    return points.map((point) => point.join(",")).join(" ");
  };
  const rankOf = (color: Color) => arranged().ranks.get(color) ?? 0;
  const exportColors = () => (saved().length ? saved() : arranged().ranked);

  const writeSwatches = (colors: Array<Pick<Color, "l" | "c" | "h">>) =>
    change("swatches", JSON.stringify(colors.map(({ l, c, h }) => ({ l, c, h }))));

  /**
   * 色をスウォッチへ登録する。すでにある色（同じ HEX）は足さない。上限（MAX_SWATCHES）を超える分も足さない。
   * 1 色だけのときは、追加した（または、すでにあった）スウォッチを選択する。
   */
  function register(colors: Color[], label: string) {
    const have = new Set(saved().map((color) => color.hex));
    const fresh = colors.filter((color, index) =>
      !have.has(color.hex) && colors.findIndex((other) => other.hex === color.hex) === index
    );
    const skipped = colors.length - fresh.length;
    if (!fresh.length) {
      if (colors.length === 1) setSelectedSaved(saved().findIndex((color) => color.hex === colors[0].hex));
      status.show(
        colors.length === 1
          ? `${colors[0].hex.toUpperCase()} は、すでにスウォッチにあります。`
          : `${label}は、すべて登録済みです。`,
      );
      return;
    }
    const room = MAX_SWATCHES - saved().length;
    if (room <= 0) {
      status.show(`スウォッチは ${MAX_SWATCHES} 色までです。`, true);
      return;
    }
    const added = fresh.slice(0, room);
    if (colors.length === 1) setSelectedSaved(saved().length);
    writeSwatches([...saved(), ...added]);
    const note = [
      skipped ? `${skipped}色は登録済み` : "",
      added.length < fresh.length ? `上限のため ${fresh.length - added.length}色は未登録` : "",
    ].filter(Boolean).join("、");
    status.show(
      colors.length === 1
        ? `${added[0].hex.toUpperCase()} をスウォッチに登録しました。`
        : `${label} ${added.length}色をスウォッチに登録しました。${note ? `（${note}）` : ""}`,
      added.length < fresh.length,
    );
  }
  /** まだスウォッチにない関連色の数 */
  const unregistered = createMemo(() => {
    const have = new Set(saved().map((color) => color.hex));
    return new Set(palette().filter((color) => !have.has(color.hex)).map((color) => color.hex)).size;
  });

  // ------------------------------------------------------------- 画像から抽出
  const [source, setSource] = createSignal<SourceImage>();
  // 抽出に関わる設定だけを取り出す（基準色のスライダーを動かしても、抽出し直さない）
  const extractCount = createMemo(() => settings().extractCount);
  const extractVivid = createMemo(() => settings().extractVivid);
  const extractOrder = createMemo(() => settings().extractOrder);
  const extracted = createMemo(() => {
    const image = source();
    if (!image) return [];
    return sortColors(extractPalette(image.data, { count: extractCount(), vivid: extractVivid() }), extractOrder())
      .map((item) => ({ ...(oklchColor(item.l, item.c, item.h) as Color), share: item.share }));
  });

  async function openImage(file: Blob, name: string) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      const draw = (side: number) => {
        const size = sampleSize(bitmap.width, bitmap.height, side);
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.imageSmoothingQuality = "high";
        context.drawImage(bitmap, 0, 0, size.width, size.height);
        return { canvas, context, size };
      };
      const display = draw(EXTRACT_DISPLAY_SIDE);
      const sample = draw(EXTRACT_SAMPLE_SIDE);
      const data = sample.context.getImageData(0, 0, sample.size.width, sample.size.height).data;
      setSource({ name, width: bitmap.width, height: bitmap.height, data, canvas: display.canvas });
      bitmap.close();
      status.show(`${name} から代表色を取り出しました。`);
    } catch {
      status.show("画像を読み込めませんでした。PNG・JPEG・WebP などの画像をお使いください。", true);
    }
  }

  /** 画像の上でクリックした位置の色を、基準色にする。 */
  function pickFromImage(event: MouseEvent) {
    const canvas = source()?.canvas;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * canvas.width)));
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * canvas.height)));
    const [r, g, b, a] = canvas.getContext("2d")!.getImageData(x, y, 1, 1).data;
    if (a < 128) return;
    const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
    useColor(hexToOklch(hex));
    status.show(`画像の ${hex.toUpperCase()} を基準色にしました。`);
  }

  let fileInput: HTMLInputElement | undefined;
  let imageHost: HTMLDivElement | undefined;
  // 確認用の画像を、枠の中へ入れる（画像を開き直したら、差し替える）
  createEffect(
    () => source()?.canvas,
    (canvas) => {
      if (canvas) imageHost?.replaceChildren(canvas);
    },
  );
  // ドラッグ＆ドロップと貼り付けでも、画像を開く。
  onSettled(() => {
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
      removeEventListener("dragover", onDragOver);
      removeEventListener("drop", onDrop);
      removeEventListener("paste", onPaste);
    };
  });

  async function run(action: () => Promise<void> | void, message: string) {
    try {
      await action();
      status.show(message);
    } catch {
      status.show("コピーできませんでした。ファイル保存をご利用ください。", true);
    }
  }
  const copyHex = (hex: string) =>
    run(() => navigator.clipboard.writeText(hex), `${hex}をコピーしました。`);

  // カラーサークル（sRGBのHSV）で選んだ色を、OKLCHの基準色として保存する。
  const wheel = createHsv(() => base().hex, (hex) => {
    const picked = hexToOklch(hex);
    setSettings((current) => ({
      ...current,
      lightness: picked.l,
      chroma: picked.c,
      hue: picked.c === 0 ? current.hue : picked.h,
    }));
  });
  const hsb = () => wheel.hsv();
  const setHsb = (patch: Partial<{ h: number; s: number; v: number }>) =>
    wheel.commit({ ...hsb(), ...patch });

  /** 選んだ色を基準色にする。 */
  const useColor = (color: Pick<Color, "l" | "c" | "h">) =>
    setSettings((current) => ({
      ...current,
      lightness: color.l,
      chroma: color.c,
      hue: color.h,
    }));

  async function reset() {
    const ok = await confirm({
      title: "リセット",
      description: "色の設定を初期状態に戻しますか？（スウォッチは残ります）",
      confirmText: "リセット",
    });
    if (!ok) return;
    setSettings({ ...DEFAULTS, swatches: settings().swatches });
    status.clear();
  }

  const controls = (
    <>
      <Section title="基準色">
        <div class="color-details">
          <span class="color-chip" style={{ background: base().hex }} aria-hidden="true" />
          <strong class="mono">{base().hex.toUpperCase()}</strong>
          <span>
            RGB: <Fig value={base().rgb[0]} />, <Fig value={base().rgb[1]} />, <Fig value={base().rgb[2]} />
          </span>
          <span>
            OKLCH: L {l().toFixed(2)} · C {c().toFixed(3)} · H <Fig value={Math.round(hue())} />°
          </span>
        </div>
        <NumberSliderGroup ariaLabel="HSB">
          <NumberSlider
            heading="H"
            headingTitle="色相"
            label="色相"
            min={0}
            max={359}
            value={Math.round(hsb().h) % 360}
            trackStyle={track((t) => hsvToHex({ h: t * 360, s: 1, v: 1 }), 24)}
            onInput={(h) => setHsb({ h })}
          />
          <NumberSlider
            heading="S"
            headingTitle="彩度"
            label="彩度"
            min={0}
            max={100}
            value={Math.round(hsb().s * 100)}
            trackStyle={track((t) => hsvToHex({ h: hsb().h, s: t, v: hsb().v }))}
            onInput={(s) => setHsb({ s: s / 100 })}
          />
          <NumberSlider
            heading="B"
            headingTitle="明るさ"
            label="明るさ"
            min={0}
            max={100}
            value={Math.round(hsb().v * 100)}
            trackStyle={track((t) => hsvToHex({ h: hsb().h, s: hsb().s, v: t }))}
            onInput={(v) => setHsb({ v: v / 100 })}
          />
        </NumberSliderGroup>
        <NumberSliderGroup ariaLabel="OKLCH">
          <NumberSlider
            heading="L"
            headingTitle="明度 / OKLCH L"
            label="明度 / OKLCH L"
            min={0}
            max={1}
            step={0.01}
            value={Number(l().toFixed(2))}
            trackStyle={track((t) => oklchColor(t, c(), hue()).hex)}
            onInput={(value) => change("lightness", value)}
          />
          <NumberSlider
            heading="C"
            headingTitle="知覚的な彩度 / OKLCH C"
            label="知覚的な彩度 / OKLCH C"
            min={0}
            max={0.4}
            step={0.005}
            value={Number(c().toFixed(3))}
            trackStyle={track((t) => oklchColor(l(), t * 0.4, hue()).hex)}
            onInput={(value) => change("chroma", value)}
          />
          <NumberSlider
            heading="H"
            headingTitle="色相 / OKLCH H"
            label="色相 / OKLCH H"
            min={0}
            max={359}
            value={Math.round(hue())}
            trackStyle={track((t) => oklchColor(l(), c(), t * 360).hex, 24)}
            onInput={(value) => change("hue", value)}
          />
        </NumberSliderGroup>
      </Section>

      <Section title="関連色">
        <CardRow>
          <SelectBox
            label="色の関係"
            value={settings().relation}
            options={RELATIONS}
            onChange={(value) => change("relation", value)}
          />
        </CardRow>
        <SettingRow label="彩度の基準">
          <SegmentedControl
            ariaLabel="彩度の基準"
            value={settings().chromaMode}
            options={[
              { value: "relative", label: "相対" },
              { value: "absolute", label: "絶対" },
            ]}
            onChange={(value) => change("chromaMode", value)}
          />
        </SettingRow>
        <SettingRow label="彩度の上限">
          <SegmentedControl
            ariaLabel="彩度の上限"
            value={settings().chromaLimit}
            options={[
              { value: "none", label: "そのまま" },
              { value: "soft", label: "抑える" },
            ]}
            onChange={(value) => change("chromaLimit", value)}
          />
        </SettingRow>
        <Show when={SPREAD_RELATIONS.includes(settings().relation)}>
          <SettingRow label="間隔">
            <NumberField
              label="関連色の間隔（倍率）"
              min={0.25}
              max={3}
              step={0.05}
              value={settings().spread}
              onChange={(value) => change("spread", Math.round(value * 100) / 100)}
            />
          </SettingRow>
        </Show>
        <SwatchRow
          items={displayColors()}
          slots={displayColors().length}
          itemProps={(color) => ({
            label: `関連色${rankOf(color)} ${swatchLabel(color)}`,
            style: { background: color.hex },
          })}
          onSelect={(color) => register([color], "関連色")}
        />
        <CardRow class="button-row">
          <Button
            animate={MOTION.add}
            icon={<PlusIcon />}
            disabled={unregistered() === 0 || saved().length >= MAX_SWATCHES}
            onClick={() => register(arranged().ranked, "関連色")}
          >
            すべてスウォッチに登録
          </Button>
        </CardRow>
      </Section>

      <Show when={settings().relation === "custom"}>
        <Section title="カスタムルール">
          <div class="card-row custom-row custom-head" aria-hidden="true">
            <span />
            <span>色相の差(°)</span>
            <span>明度の差</span>
            <span>彩度(%)</span>
            <span />
          </div>
          <For each={customRows()} keyed={false}>
            {(row, index) => (
              <div class="card-row custom-row">
                <span class="custom-index">追加{index + 1}</span>
                <NumberField
                  label={`追加${index + 1} 色相の差`}
                  step={1}
                  value={row().dh}
                  onChange={(value) => setCustomRow(index, { dh: clampNumber(value, -180, 180) })}
                />
                <NumberField
                  label={`追加${index + 1} 明度の差`}
                  step={0.01}
                  value={row().dl}
                  onChange={(value) => setCustomRow(index, { dl: clampNumber(value, -0.9, 0.9) })}
                />
                <NumberField
                  label={`追加${index + 1} 彩度の割合`}
                  step={5}
                  value={row().dc}
                  onChange={(value) => setCustomRow(index, { dc: clampNumber(value, 0, 300) })}
                />
                <IconButton
                  label={`追加${index + 1}を削除`}
                  showTitle
                  onClick={() => writeCustom(customRows().filter((_, i) => i !== index))}
                >
                  <CloseIcon />
                </IconButton>
              </div>
            )}
          </For>
          <CardRow class="button-row">
            <Button
              animate={MOTION.add}
              icon={<PlusIcon />}
              disabled={customRows().length >= MAX_CUSTOM}
              onClick={() => writeCustom([...customRows(), { dh: 0, dl: 0, dc: 100 }])}
            >
              色を追加
            </Button>
          </CardRow>
        </Section>
      </Show>

      <Section title="画像から抽出">
        <CardRow class="button-row">
          <Button animate={MOTION.add} icon={<FolderIcon />} onClick={() => fileInput?.click()}>
            画像を開く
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
        <Show
          when={source()}
          fallback={
            <div class="image-info">
              <span>画像を開く・ドロップ・貼り付けで、代表色を取り出します</span>
            </div>
          }
        >
          {(current) => (
            <>
              <div class="image-info" title={current().name}>
                <span class="image-name">{current().name}</span>
                <span class="mono">{current().width} × {current().height} px</span>
              </div>
              <div
                class="extract-image"
                title="クリックした位置の色を、基準色にします"
                ref={(element) => (imageHost = element)}
                onClick={pickFromImage}
              />
              <SettingRow label="色数">
                <NumberField
                  label="取り出す色の数"
                  min={EXTRACT_RANGES.count.min}
                  max={EXTRACT_RANGES.count.max}
                  step={1}
                  value={settings().extractCount}
                  onChange={(value) => change("extractCount", Math.round(value))}
                />
              </SettingRow>
              <SettingRow label="目立つ色">
                <NumberField
                  label="目立つ色の優先（%）"
                  min={EXTRACT_RANGES.vivid.min}
                  max={EXTRACT_RANGES.vivid.max}
                  step={1}
                  value={settings().extractVivid}
                  onChange={(value) => change("extractVivid", Math.round(value))}
                />
              </SettingRow>
              <SettingRow label="並び順">
                <SegmentedControl
                  ariaLabel="抽出した色の並び順"
                  value={settings().extractOrder}
                  options={EXTRACT_ORDERS}
                  onChange={(value) => change("extractOrder", value)}
                />
              </SettingRow>
              <SwatchRow
                items={extracted()}
                slots={extracted().length}
                itemProps={(color) => ({
                  label: `抽出した色 ${swatchLabel(color)} 面積 ${Math.round(color.share * 100)}%`,
                  style: { background: color.hex },
                })}
                onSelect={(color) => register([color], "抽出した色")}
              />
              <div class="share-bar" role="img" aria-label="抽出した色の面積の割合">
                <For each={extracted()}>
                  {(color) => <span style={{ "flex-grow": color.share, background: color.hex }} />}
                </For>
              </div>
              <CardRow class="button-row">
                <Button
                  animate={MOTION.add}
                  icon={<PlusIcon />}
                  disabled={extracted().length === 0 || saved().length >= MAX_SWATCHES}
                  onClick={() => register(extracted(), "抽出した色")}
                >
                  すべてスウォッチに登録
                </Button>
              </CardRow>
            </>
          )}
        </Show>
      </Section>

      <Section title={`スウォッチ（${saved().length}/${MAX_SWATCHES}）`}>
        <SwatchRow
          items={saved()}
          slots={Math.max(10, Math.ceil((saved().length + 1) / 10) * 10 - 1)}
          columns={10}
          itemProps={(color, index) => ({
            label: `スウォッチ${index + 1} ${swatchLabel(color)}`,
            selected: selectedSaved() === index,
            style: { background: color.hex },
          })}
          onSelect={(color, index) => {
            setSelectedSaved(index);
            useColor(color);
          }}
          after={
            <Swatch
              label="基準色をスウォッチに追加"
              disabled={saved().length >= MAX_SWATCHES}
              onClick={() => register([base()], "基準色")}
            >
              <span class="swatch-icon"><PlusIcon /></span>
            </Swatch>
          }
        />
        <CardRow class="button-row">
          <Button
            animate={MOTION.remove}
            variant="danger"
            icon={<CloseIcon />}
            disabled={selectedSaved() === undefined || selectedSaved()! >= saved().length}
            onClick={() => {
              writeSwatches(saved().filter((_, i) => i !== selectedSaved()));
              setSelectedSaved(undefined);
            }}
          >
            選択を削除
          </Button>
        </CardRow>
      </Section>
    </>
  );

  const footer = (
    <ActionBar
      copyLabel="コードをコピー"
      saveLabel={`${settings().format.toUpperCase()}を保存`}
      onCopy={() =>
        run(
          () => navigator.clipboard.writeText(exportColors().map((v) => v.hex).join("\n")),
          "カラーコードをコピーしました。",
        )}
      onSave={() => {
        const ase = settings().format === "ase";
        saveBlob(
          new Blob([ase ? paletteAse(exportColors()) : paletteGpl(exportColors())], {
            type: "application/octet-stream",
          }),
          `vectortools.${ase ? "ase" : "gpl"}`,
        );
        status.show("スウォッチファイルを保存しました。");
      }}
      onReset={reset}
      status={saveError() || status.message()}
      statusError={Boolean(saveError()) || status.error()}
      message={saved().length
        ? `保存した${saved().length}色を書き出します。`
        : "現在の関連色を書き出します。"}
    />
  );

  // 主役のカラーサークル（上）と、関連色の一覧のドロワー（下）。ドロワーは全幅を色の数で等分する
  const preview = (
    <div class="preview-column">
      <section class="preview colors-preview" aria-label="カラーサークル">
        <div class="colors-scroll">
        <div class="wheel-stage">
          <ColorWheel
            hue={hue()}
            planeHue={hsb().h}
            ringColors={ringColors()}
            saturation={hsb().s}
            value={hsb().v}
            planeLabel="彩度と明度"
            onHueChange={(h) => change("hue", Math.round(h * 10) / 10)}
            onPlaneChange={(s, v) => setHsb({ s, v })}
          />
          {/* 関連色を、ホイールの色相環の上に重ねる: 色相の位置を線で結び、番号付きの丸を置く（操作は下のホイールが受ける） */}
          <svg class="wheel-lines" viewBox="0 0 100 100" aria-hidden="true">
            {/* 黒い線の下に、暗い場所でも見えるよう白い縁取りを重ねる */}
            <polyline class="halo" points={linePoints()} />
            <polyline points={linePoints()} />
          </svg>
          <div class="wheel-markers" aria-hidden="true">
            <For each={displayColors()}>
              {(color) => (
                <span
                  class="related-marker"
                  data-base={rankOf(color) === 1 ? "" : undefined}
                  style={{
                    left: `${ringPoint(color.h)[0]}%`,
                    top: `${ringPoint(color.h)[1]}%`,
                    background: color.hex,
                  }}
                >
                  {rankOf(color)}
                </span>
              )}
            </For>
          </div>
        </div>
        </div>
      </section>
      <div class="dock">
        <div class="dock-body" role="region" aria-label="関連色">
          <div class="dock-info">
            <div class="dock-inner">関連色（{palette().length}色）</div>
          </div>
          <ul class="color-cards" style={{ "--count": palette().length }}>
          <For each={displayColors()}>
            {(color) => (
              <li class="color-card">
                <button
                  type="button"
                  class="color-block"
                  style={{ background: color.hex }}
                  aria-label={`関連色${rankOf(color)} ${color.hex.toUpperCase()} をスウォッチに登録`}
                  title="クリックでスウォッチに登録"
                  onClick={() => register([color], "関連色")}
                >
                  <span class="color-rank">{rankOf(color)}</span>
                </button>
                <Button animate={MOTION.confirm} onClick={() => copyHex(color.hex)}>
                    <span class="mono">{color.hex.toUpperCase()}</span>
                  </Button>
                <small>
                  L {color.l.toFixed(2)} · C {color.c.toFixed(3)} · H <Fig value={Math.round(color.h)} />°
                </small>
                <small>{color.mapped ? "sRGB内に調整" : "sRGB"}</small>
                <Button animate={MOTION.confirm} onClick={() => useColor(color)}>基準にする</Button>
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
        bottombar={
          <div class="tool-fixed">
            <SettingRow label="書き出し形式">
              <SegmentedControl
                ariaLabel="スウォッチ形式"
                value={settings().format}
                options={[
                  { value: "ase", label: "ASE（Adobe）" },
                  { value: "gpl", label: "GPL（GIMP）" },
                ]}
                onChange={(value) => change("format", value)}
              />
            </SettingRow>
          </div>
        }
        footer={footer}
        preview={preview}
      />
    </>
  );
}
