import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { createStore } from "solid-js";
import {
  Button,
  SearchField,
  SegmentedControl,
  SettingRow,
  Switch,
  TextField,
} from "@strayedwave/tsumiki";
import {
  CdLogoGuide,
  CircularMeasurement,
  DiscGuide,
  JEWEL_BOX,
  JewelGuide,
  LinearMeasurement,
} from "../components/copyright_overlays";
import { CardRow, Labeled, NumberField, SelectBox, TextArea } from "../components/fields";
import {
  CopyIcon,
  CopyrightIcon,
  CloseIcon,
  FolderIcon,
  SearchIcon,
  TypeIcon,
} from "../components/icons";
import { MOTION } from "../components/motion";
import { PreviewPane } from "../components/PreviewPane";
import { PresetPanel } from "../components/PresetPanel";
import { Section } from "../components/Section";
import { ActionBar, ToolShell } from "../components/ToolShell";
import {
  type Box,
  CD_LOGO_PREVIEW,
  COPYRIGHT_DEFAULTS,
  type CopyrightForm,
  DISC_PREVIEW,
  formatNumber,
  NOTICE_TEMPLATES,
  PT_PER_MM,
  saveBlob,
  snapBoxToPackage,
  writeSvgToClipboard,
} from "../lib/copyright";
import {
  familyLabel,
  familyOptions,
  familyWeights,
  findDefaultFont,
  findFont,
  loadFont,
  normalizedSearchText,
  styleLabel,
} from "../lib/fonts";
import {
  type CopyrightInput,
  createCopyrightSvg,
  createDiscCircularPreviewSvg,
} from "../lib/generator";
import { formatMessage, messages } from "../lib/messages";
import {
  canExport,
  formatCatalog,
  normalizeCatalogId,
  persistPresets,
  presetForm,
} from "../lib/settings.js";
import { parseSvgPreview } from "../lib/svg_preview.js";
import { normalizeCopyright } from "../lib/workspace_storage.js";
import { createConfirm } from "../state/confirm";
import { addFontFiles, addLocalFonts, fonts, fontsReady, localFontsSupported, startFonts } from "../state/fonts";
import { createStatus } from "../state/status";
import { createPreviewViewport, createSvgPointerDrag, type Point, svgPointFromPointer } from "../state/viewport";
import { createWorkspaceSave, workspace } from "../state/workspace";

type Layout = "linear" | "circular";
interface Preset {
  version: number;
  id: string;
  name: string;
  form: Partial<CopyrightForm>;
  outputLayout: Layout;
  updatedAt: string;
}
interface Rendered {
  key: string;
  svg: string;
  discSvg: string;
  linear: ReturnType<typeof parseSvgPreview>;
  circular: ReturnType<typeof parseSvgPreview>;
}

const PRESET_STORAGE_KEY = "copyright-generator-presets";
const DEFAULT_CD_LOGO: Point = { x: 8 * PT_PER_MM, y: 8 * PT_PER_MM };

function loadStoredPresets(): Preset[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRESET_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((preset) =>
      typeof preset?.id === "string" && typeof preset?.name === "string" &&
      preset?.form !== null && typeof preset?.form === "object" &&
      !Array.isArray(preset.form)
    );
  } catch {
    return [];
  }
}

export default function CopyrightPage() {
  const initial = normalizeCopyright(workspace.tools.copyright, COPYRIGHT_DEFAULTS);
  const [form, setForm] = createStore<CopyrightForm>(initial.form);
  const [outputLayout, setOutputLayout] = createSignal<Layout>(initial.outputLayout as Layout);
  const [showGuide, setShowGuide] = createSignal(initial.jewelPreview.enabled);
  const [cdLogo, setCdLogo] = createSignal<Point>({
    x: initial.cdLogoPreview.xPt ?? DEFAULT_CD_LOGO.x,
    y: initial.cdLogoPreview.yPt ?? DEFAULT_CD_LOGO.y,
  });
  const [presets, setPresets] = createSignal<Preset[]>(loadStoredPresets());
  const [selectedPresetId, setSelectedPresetId] = createSignal<string | undefined>(
    initial.selectedPresetId,
  );
  const [presetName, setPresetName] = createSignal(initial.presetName);
  const [fontQuery, setFontQuery] = createSignal("");
  const status = createStatus();
  const { confirm, dialog } = createConfirm();

  const patchForm = (patch: Partial<CopyrightForm>) =>
    setForm((draft) => {
      Object.assign(draft, patch);
    });
  const set = <K extends keyof CopyrightForm>(key: K, value: CopyrightForm[K]) =>
    setForm((draft) => {
      draft[key] = value;
    });

  // ------------------------------------------------------------ fonts
  function useFont(id: string | undefined) {
    const font = findFont(fonts(), id);
    if (font) patchForm({ fontName: font.id, fontFamily: familyLabel(font) });
    return font;
  }
  function ensureFont() {
    if (findFont(fonts(), form.fontName)) {
      if (!form.fontFamily) useFont(form.fontName);
      return;
    }
    const fallback = findDefaultFont(fonts());
    if (fallback) useFont(fallback.id);
  }
  onSettled(() => {
    void startFonts().then(ensureFont);
  });

  const familyChoices = createMemo(() => {
    const choices = familyOptions(fonts(), fontQuery());
    const current = form.fontFamily;
    if (current && !choices.some((choice) => choice.value === current)) {
      choices.unshift({ value: current, label: current });
    }
    return choices;
  });
  const weightChoices = createMemo(() =>
    familyWeights(fonts(), form.fontFamily).map((font) => ({
      value: font.id,
      label: styleLabel(font),
    }))
  );
  function chooseFamily(family: string) {
    const weights = familyWeights(fonts(), family);
    const keep = weights.find((font) =>
      normalizedSearchText(styleLabel(font)) ===
        normalizedSearchText(styleLabel(findFont(fonts(), form.fontName) ?? weights[0]))
    );
    const regular = weights.find((font) =>
      /^(regular|normal|r|標準)$/i.test(styleLabel(font))
    );
    const next = keep ?? regular ?? weights[0];
    patchForm({ fontFamily: family, fontName: next?.id });
  }
  let fileInput: HTMLInputElement | undefined;
  async function importFonts(task: () => Promise<number>) {
    try {
      const count = await task();
      status.show(
        count ? `${count}個のフォントを追加しました。` : "追加できるフォントはありませんでした。",
      );
    } catch (error) {
      status.show(
        error instanceof Error ? error.message : "フォントを追加できませんでした。",
        true,
      );
    }
  }

  // ------------------------------------------------------------ rendering
  const formJson = createMemo(() => JSON.stringify(form));
  const [rendered, setRendered] = createSignal<Rendered>();
  const [renderError, setRenderError] = createSignal("");
  const [retry, setRetry] = createSignal(0);
  let ticket = 0;

  async function renderNow(json: string, mine: number) {
    try {
      const input = JSON.parse(json) as CopyrightForm;
      if (!input.fontName) throw new Error(messages.status.selectAvailableFont);
      const font = await loadFont(input.fontName);
      if (mine !== ticket) return;
      const generatorInput = { ...input, fontName: input.fontName } as CopyrightInput;
      const svg = createCopyrightSvg(generatorInput, font);
      const discSvg = createDiscCircularPreviewSvg(generatorInput, font);
      setRendered({
        key: json,
        svg,
        discSvg,
        linear: parseSvgPreview(svg),
        circular: parseSvgPreview(discSvg),
      });
      setRenderError("");
    } catch (error) {
      if (mine !== ticket) return;
      setRenderError(
        error instanceof Error && error.message
          ? error.message
          : messages.status.generationFailed,
      );
    }
  }
  createEffect(
    () => [formJson(), retry(), fontsReady()] as const,
    ([json, , ready]) => {
      const mine = ++ticket;
      if (!ready) return;
      const timer = setTimeout(() => void renderNow(json, mine), 200);
      return () => {
        clearTimeout(timer);
        ticket++;
      };
    },
  );

  const preview = createMemo(() =>
    outputLayout() === "circular" ? rendered()?.circular : rendered()?.linear
  );
  const svgBox = createMemo<Box>(() => preview()?.viewBox ?? { x: 0, y: 0, width: 0, height: 0 });
  const hasSvg = () => {
    const box = svgBox();
    return Boolean(preview()?.body) && box.width > 0 && box.height > 0;
  };
  const guideVisible = () => outputLayout() === "linear" && showGuide();

  // ---------------------------------------------------------- viewport
  const baseBounds = createMemo<Box>(() => {
    if (!hasSvg()) return { x: 0, y: 0, width: 100, height: 100 };
    const margin = 12;
    const box = guideVisible() ? JEWEL_BOX : svgBox();
    return {
      x: box.x - margin,
      y: box.y - margin,
      width: box.width + margin * 2,
      height: box.height + margin * 2,
    };
  });
  const viewport = createPreviewViewport({
    baseBounds,
    resetKey: outputLayout,
    initialState: initial.viewport,
  });

  const saveError = createWorkspaceSave("copyright", () => ({
    form,
    outputLayout: outputLayout(),
    selectedPresetId: selectedPresetId(),
    presetName: presetName(),
    jewelPreview: { xPt: 0, yPt: 0, enabled: showGuide() },
    cdLogoPreview: { xPt: cdLogo().x, yPt: cdLogo().y },
    viewport: viewport.state(),
  }));

  // -------------------------------------------------------- preview drags
  type Measure = "text" | "cdLogo" | undefined;
  const [measure, setMeasure] = createSignal<Measure>();
  const [textDrag, setTextDrag] = createSignal<Point>();
  const [radiusDragging, setRadiusDragging] = createSignal(false);
  const round = (value: number) => Number(value.toFixed(2));

  const displayBox = createMemo<Box>(() => {
    const box = svgBox();
    const drag = textDrag();
    return drag
      ? { ...box, x: box.x + drag.x - form.textOffsetXPt, y: box.y + drag.y - form.textOffsetYPt }
      : box;
  });
  const cdLogoBox = createMemo<Box>(() => ({
    x: cdLogo().x,
    y: cdLogo().y,
    width: CD_LOGO_PREVIEW.widthPt,
    height: CD_LOGO_PREVIEW.heightPt,
  }));

  const textDragHandlers = createSvgPointerDrag<{ initial: Point; current: Point }>({
    svg: viewport.getSvg,
    onStart() {
      const offset = { x: form.textOffsetXPt, y: form.textOffsetYPt };
      setTextDrag(offset);
      setMeasure("text");
      return { initial: offset, current: offset };
    },
    onMove(_point, delta, drag) {
      const raw = { x: drag.initial.x + delta.x, y: drag.initial.y + delta.y };
      const box = svgBox();
      const rawBox = {
        ...box,
        x: box.x + raw.x - form.textOffsetXPt,
        y: box.y + raw.y - form.textOffsetYPt,
      };
      const snapped = snapBoxToPackage(rawBox, JEWEL_BOX);
      drag.current = { x: raw.x + snapped.x - rawBox.x, y: raw.y + snapped.y - rawBox.y };
      setTextDrag(drag.current);
    },
    onEnd(drag) {
      patchForm({ textOffsetXPt: round(drag.current.x), textOffsetYPt: round(drag.current.y) });
      setTextDrag(undefined);
      setMeasure(undefined);
    },
    onCancel() {
      setTextDrag(undefined);
      setMeasure(undefined);
    },
  });

  const cdLogoHandlers = createSvgPointerDrag<Point>({
    svg: viewport.getSvg,
    onStart() {
      setMeasure("cdLogo");
      return cdLogo();
    },
    onMove(_point, delta, initialPosition) {
      setCdLogo(snapBoxToPackage({
        x: initialPosition.x + delta.x,
        y: initialPosition.y + delta.y,
        width: CD_LOGO_PREVIEW.widthPt,
        height: CD_LOGO_PREVIEW.heightPt,
      }, JEWEL_BOX));
    },
    onEnd: () => setMeasure(undefined),
    onCancel(initialPosition) {
      setCdLogo(initialPosition);
      setMeasure(undefined);
    },
  });

  function radiusFromPointer(event: PointerEvent) {
    const point = svgPointFromPointer(viewport.getSvg(), event);
    if (!point) return;
    const radiusMm = Math.hypot(point.x - DISC_PREVIEW.centerPt, point.y - DISC_PREVIEW.centerPt) / PT_PER_MM;
    set(
      "discTextRadiusMm",
      Number(
        Math.min(DISC_PREVIEW.maxTextRadiusMm, Math.max(DISC_PREVIEW.minTextRadiusMm, radiusMm))
          .toFixed(1),
      ),
    );
  }
  const radiusHandlers = createSvgPointerDrag<number>({
    svg: viewport.getSvg,
    onStart(_point, event) {
      setRadiusDragging(true);
      radiusFromPointer(event);
      return form.discTextRadiusMm;
    },
    onMove: (_point, _delta, _initial, event) => radiusFromPointer(event),
    onEnd: () => setRadiusDragging(false),
    onCancel(initialRadius) {
      set("discTextRadiusMm", initialRadius);
      setRadiusDragging(false);
    },
  });

  // ------------------------------------------------------------- output
  const fontAvailable = () => Boolean(findFont(fonts(), form.fontName));
  const dragging = () => Boolean(textDrag()) || radiusDragging();
  const outputSvg = () => (outputLayout() === "circular" ? rendered()?.discSvg : rendered()?.svg) ?? "";
  const outputReady = () =>
    Boolean(outputSvg()) &&
    canExport(
      rendered()?.key ?? "",
      formJson(),
      renderError() ? "error" : "ready",
      dragging(),
      fontAvailable(),
    );
  const generationMessage = () =>
    renderError() ||
    (!fontsReady()
      ? messages.status.loadingFonts
      : rendered()?.key !== formJson() || dragging()
      ? messages.status.updating
      : messages.status.ready);

  async function copySvg() {
    if (!outputReady()) return status.show(messages.status.selectFont, true);
    try {
      const format = await writeSvgToClipboard(outputSvg());
      status.show(formatMessage(messages.formatted.copied, { format }));
    } catch (error) {
      status.show(
        formatMessage(messages.formatted.copyFailed, {
          error: error instanceof Error ? error.message : "",
        }),
        true,
      );
    }
  }
  function downloadSvg() {
    if (!outputReady()) return status.show(messages.status.selectFont, true);
    const name = formatCatalog(form.catalogManagementId, form.catalogNumber) || "copyright";
    saveBlob(
      new Blob([outputSvg()], { type: "image/svg+xml" }),
      `${name}-${outputLayout() === "circular" ? "disc" : "back-inlay"}.svg`,
    );
    status.show(messages.status.exported);
  }
  async function copyNotice() {
    try {
      await navigator.clipboard.writeText(form.notice);
      status.show("著作権文章をコピーしました。");
    } catch {
      status.show("文章をコピーできませんでした。入力欄から選択してコピーしてください。", true);
    }
  }
  async function reset() {
    const ok = await confirm({
      title: messages.ui.reset,
      description: messages.confirm.resetInputs,
      confirmText: messages.ui.reset,
    });
    if (!ok) return;
    status.clear();
    setFontQuery("");
    setSelectedPresetId(undefined);
    setPresetName("");
    patchForm({ ...COPYRIGHT_DEFAULTS, fontFamily: undefined, fontName: undefined });
    ensureFont();
    setOutputLayout("linear");
  }

  // ------------------------------------------------------------ presets
  const presetChoices = createMemo(() =>
    presets().map((preset) => ({ value: preset.id, label: preset.name }))
  );
  function applyPreset(id: string) {
    setSelectedPresetId(id || undefined);
    const preset = presets().find((item) => item.id === id);
    if (!preset) return setPresetName("");
    patchForm(presetForm(preset.form, COPYRIGHT_DEFAULTS));
    if (preset.outputLayout === "linear" || preset.outputLayout === "circular") {
      setOutputLayout(preset.outputLayout);
    }
    ensureFont();
    setPresetName(preset.name);
    status.show(formatMessage(messages.formatted.presetLoaded, { name: preset.name }));
  }
  async function savePreset() {
    const template = NOTICE_TEMPLATES.find((item) => item.id === form.noticeTemplateId);
    const name = presetName().trim() || template?.name || messages.ui.preset;
    const selected = presets().find((preset) => preset.id === selectedPresetId());
    const existing = selected?.name === name
      ? selected
      : presets().find((preset) => preset.name === name);
    if (
      existing && !await confirm({
        title: messages.ui.save,
        description: messages.confirm.overwritePreset,
        confirmText: messages.ui.save,
      })
    ) return;
    const id = existing?.id ?? crypto.randomUUID();
    const next: Preset = {
      version: 2,
      id,
      name,
      form: presetForm(JSON.parse(formJson()), COPYRIGHT_DEFAULTS),
      outputLayout: outputLayout(),
      updatedAt: new Date().toISOString(),
    };
    const list = presets().some((preset) => preset.id === id)
      ? presets().map((preset) => preset.id === id ? next : preset)
      : [...presets(), next];
    try {
      persistPresets(localStorage, PRESET_STORAGE_KEY, list);
    } catch {
      return status.show(messages.status.savePresetFailed, true);
    }
    setPresets(list);
    setSelectedPresetId(id);
    setPresetName(name);
    status.show(formatMessage(messages.formatted.presetSaved, { name }));
  }
  async function deletePreset() {
    const target = presets().find((preset) => preset.id === selectedPresetId());
    if (!target) return status.show(messages.status.selectPresetToDelete, true);
    const ok = await confirm({
      title: messages.ui.delete,
      description: formatMessage(messages.formatted.deletePreset, { name: target.name }),
      confirmText: messages.ui.delete,
      danger: true,
    });
    if (!ok) return;
    const list = presets().filter((preset) => preset.id !== target.id);
    try {
      persistPresets(localStorage, PRESET_STORAGE_KEY, list);
    } catch {
      return status.show(messages.status.deletePresetFailed, true);
    }
    setPresets(list);
    setSelectedPresetId(undefined);
    setPresetName("");
    status.show(formatMessage(messages.formatted.presetDeleted, { name: target.name }));
  }

  // -------------------------------------------------------------- view
  const noticeOptions = [
    ...NOTICE_TEMPLATES.map((template) => ({ value: template.id, label: template.name })),
    { value: "custom", label: messages.ui.custom, disabled: true },
  ];

  const controls = (
    <>
      <PresetPanel
        title={messages.ui.preset}
        selectLabel={messages.ui.selectPreset}
        nameLabel={messages.ui.presetName}
        emptyLabel={messages.ui.noPresets}
        options={presetChoices()}
        value={selectedPresetId()}
        name={presetName()}
        deleteDisabled={!selectedPresetId()}
        onSelect={applyPreset}
        onNameChange={setPresetName}
        onSave={savePreset}
        onDelete={deletePreset}
      />

      <Section title={messages.ui.copyrightNotice}>
        <CardRow>
          <Labeled label={messages.ui.noticeTemplate}>
            {(id) => (
              <SelectBox
                label={messages.ui.noticeTemplate}
                value={form.noticeTemplateId}
                options={noticeOptions}
                onChange={(value) => {
                  const template = NOTICE_TEMPLATES.find((item) => item.id === value);
                  if (template) patchForm({ notice: template.text, noticeTemplateId: template.id });
                }}
              />
            )}
          </Labeled>
        </CardRow>
        <CardRow>
          <TextArea
            label={messages.ui.copyrightNotice}
            value={form.notice}
            rows={6}
            maxLength={4000}
            onChange={(value) => patchForm({ notice: value, noticeTemplateId: "custom" })}
          />
        </CardRow>
        <CardRow>
          <Button animate={MOTION.copy} icon={<CopyIcon />} disabled={!form.notice.trim()} onClick={copyNotice}>
            文章をコピー
          </Button>
        </CardRow>
      </Section>

      <Section title="作品情報">
        <CardRow>
          <Labeled label={messages.ui.rightsHolder}>
            {(id) => (
              <TextField
                id={id}
                aria-label={messages.ui.rightsHolder}
                value={form.labelName}
                maxlength={100}
                onInput={(event) => set("labelName", event.currentTarget.value)}
              />
            )}
          </Labeled>
        </CardRow>
        <CardRow class="two-columns">
          <Labeled label={messages.ui.catalogId}>
            {(id) => (
              <TextField
                id={id}
                aria-label={messages.ui.catalogId}
                value={form.catalogManagementId}
                maxlength={100}
                onInput={(event) => set("catalogManagementId", event.currentTarget.value)}
                onChange={() => set("catalogManagementId", normalizeCatalogId(form.catalogManagementId))}
              />
            )}
          </Labeled>
          <Labeled label={messages.ui.catalogNumber}>
            {(id) => (
              <TextField
                id={id}
                aria-label={messages.ui.catalogNumber}
                value={form.catalogNumber}
                maxlength={100}
                onInput={(event) => set("catalogNumber", event.currentTarget.value)}
              />
            )}
          </Labeled>
        </CardRow>
        <CardRow class="two-columns">
          <Labeled label={messages.ui.releaseDate}>
            {(id) => (
              <TextField
                id={id}
                aria-label={messages.ui.releaseDate}
                value={form.releaseDate}
                maxlength={100}
                onInput={(event) => set("releaseDate", event.currentTarget.value)}
              />
            )}
          </Labeled>
          <Labeled label={messages.ui.audioFormat}>
            {(id) => (
              <>
                <TextField
                  id={id}
                  list="audio-specs"
                  aria-label={messages.ui.audioFormat}
                  placeholder={messages.ui.audioFormatPlaceholder}
                  value={form.audioSpec}
                  maxlength={100}
                  onInput={(event) => set("audioSpec", event.currentTarget.value)}
                />
                <datalist id="audio-specs">
                  <option value="STEREO">{messages.ui.stereo}</option>
                  <option value="MONO">{messages.ui.mono}</option>
                </datalist>
              </>
            )}
          </Labeled>
        </CardRow>
      </Section>

      <Section title="表記・マーク">
        <CardRow>
          <Labeled label={messages.ui.marketMarking}>
            {() => (
              <SegmentedControl
                ariaLabel={messages.ui.marketMarking}
                value={form.marketMark}
                options={[
                  { value: "none", label: messages.ui.none },
                  { value: "domestic", label: messages.ui.domestic },
                  { value: "foreign", label: messages.ui.foreign },
                ]}
                onChange={(value) => set("marketMark", value)}
              />
            )}
          </Labeled>
        </CardRow>
        <Switch
          label={messages.ui.showRentalSymbol}
          checked={form.rentalProhibited}
          onChange={(value) => set("rentalProhibited", value)}
        />
        <Switch
          label={messages.ui.showAllRightsReserved}
          checked={form.allRightsReserved}
          onChange={(value) => set("allRightsReserved", value)}
        />
      </Section>

      <Section title="文字">
        <CardRow>
          <SearchField
            icon={<SearchIcon />}
            clearIcon={<CloseIcon />}
            clearLabel="検索をクリア"
            label="フォントを検索"
            value={fontQuery()}
            onChange={setFontQuery}
          />
        </CardRow>
        <CardRow>
          <Labeled label={messages.ui.font}>
            {() => (
              <SelectBox
                label={messages.ui.font}
                placeholder={messages.ui.fontPlaceholder}
                value={form.fontFamily ?? ""}
                options={familyChoices()}
                onChange={chooseFamily}
              />
            )}
          </Labeled>
        </CardRow>
        <CardRow>
          <Labeled label={messages.ui.weight}>
            {() => (
              <SelectBox
                label={messages.ui.weight}
                placeholder={messages.ui.weightPlaceholder}
                disabled={!form.fontFamily}
                value={form.fontName ?? ""}
                options={weightChoices()}
                onChange={(value) => set("fontName", value)}
              />
            )}
          </Labeled>
        </CardRow>
        <CardRow class="button-row">
          <Show when={localFontsSupported()}>
            <Button
              animate={MOTION.add}
              icon={<TypeIcon />}
              onClick={() => void importFonts(addLocalFonts)}
            >
              端末のフォントを追加
            </Button>
          </Show>
          <Button animate={MOTION.add} icon={<FolderIcon />} onClick={() => fileInput?.click()}>
            フォントファイルを追加
          </Button>
          <input
            ref={(element) => (fileInput = element)}
            type="file"
            hidden
            multiple
            accept=".ttf,.otf,.ttc,.woff,.woff2"
            onChange={(event) => {
              const files = [...(event.currentTarget.files ?? [])];
              event.currentTarget.value = "";
              if (files.length) void importFonts(() => addFontFiles(files));
            }}
          />
        </CardRow>
        <CardRow>
          <Labeled label={messages.ui.textAlignment}>
            {() => (
              <SegmentedControl
                ariaLabel={messages.ui.textAlignment}
                value={form.textAlign}
                options={[
                  { value: "left", label: messages.ui.left },
                  { value: "center", label: messages.ui.center },
                  { value: "right", label: messages.ui.right },
                ]}
                onChange={(value) => set("textAlign", value)}
              />
            )}
          </Labeled>
        </CardRow>
        <CardRow class="two-columns">
          <Labeled label={messages.ui.fontSize}>
            {() => (
              <NumberField label={messages.ui.fontSize} min={3} max={24} step={0.5}
                value={form.fontSizePt} onChange={(value) => set("fontSizePt", value)} />
            )}
          </Labeled>
          <Labeled label={messages.ui.letterSpacing}>
            {() => (
              <NumberField label={messages.ui.letterSpacing} min={-2} max={8} step={0.1}
                value={form.letterSpacingPt} onChange={(value) => set("letterSpacingPt", value)} />
            )}
          </Labeled>
          <Labeled label={messages.ui.strokeWidth}>
            {() => (
              <NumberField label={messages.ui.strokeWidth} min={0.05} max={3} step={0.05}
                value={form.outlineStrokeWidthPt} onChange={(value) => set("outlineStrokeWidthPt", value)} />
            )}
          </Labeled>
        </CardRow>
        <CardRow>
          <Labeled label="文字色">
            {() => (
              <SegmentedControl
                ariaLabel="文字色"
                value={form.color}
                options={[
                  { value: "white", label: messages.ui.white },
                  { value: "black", label: messages.ui.black },
                ]}
                onChange={(value) => set("color", value)}
              />
            )}
          </Labeled>
        </CardRow>
      </Section>

      <Section title={messages.ui.advancedSettings} collapsible defaultOpen={false}>
          <CardRow>
            <div class="group-title">{messages.ui.textPosition}</div>
          </CardRow>
          <CardRow class="two-columns">
            <Labeled label={messages.ui.x}>
              {() => (
                <NumberField label={`${messages.ui.textPosition} ${messages.ui.x}`} step={0.1}
                  value={form.textOffsetXPt} onChange={(value) => set("textOffsetXPt", value)} />
              )}
            </Labeled>
            <Labeled label={messages.ui.y}>
              {() => (
                <NumberField label={`${messages.ui.textPosition} ${messages.ui.y}`} step={0.1}
                  value={form.textOffsetYPt} onChange={(value) => set("textOffsetYPt", value)} />
              )}
            </Labeled>
          </CardRow>
          <CardRow>
            <div class="group-title">{messages.ui.dateBox}</div>
          </CardRow>
          <CardRow class="two-columns">
            <Labeled label={messages.ui.x}>
              {() => (
                <NumberField label={`${messages.ui.dateBox} ${messages.ui.x}`} step={0.1}
                  value={form.dateBoxOffsetXPt} onChange={(value) => set("dateBoxOffsetXPt", value)} />
              )}
            </Labeled>
            <Labeled label={messages.ui.y}>
              {() => (
                <NumberField label={`${messages.ui.dateBox} ${messages.ui.y}`} step={0.1}
                  value={form.dateBoxOffsetYPt} onChange={(value) => set("dateBoxOffsetYPt", value)} />
              )}
            </Labeled>
            <Labeled label={messages.ui.width}>
              {() => (
                <NumberField label={`${messages.ui.dateBox} ${messages.ui.width}`} step={0.1}
                  value={form.dateBoxWidthOffsetPt} onChange={(value) => set("dateBoxWidthOffsetPt", value)} />
              )}
            </Labeled>
            <Labeled label={messages.ui.height}>
              {() => (
                <NumberField label={`${messages.ui.dateBox} ${messages.ui.height}`} step={0.1}
                  value={form.dateBoxHeightOffsetPt} onChange={(value) => set("dateBoxHeightOffsetPt", value)} />
              )}
            </Labeled>
          </CardRow>
          <CardRow>
            <Labeled label={messages.ui.discTextRadius}>
              {() => (
                <NumberField label={messages.ui.discTextRadius} step={0.1}
                  min={DISC_PREVIEW.minTextRadiusMm} max={DISC_PREVIEW.maxTextRadiusMm}
                  value={form.discTextRadiusMm} onChange={(value) => set("discTextRadiusMm", round(value))} />
              )}
            </Labeled>
          </CardRow>
      </Section>
    </>
  );

  const footer = (
      <ActionBar
        onCopy={copySvg}
        onSave={downloadSvg}
        onReset={reset}
        disabled={!outputReady()}
        status={saveError() || status.message()}
        statusError={Boolean(saveError()) || status.error()}
        message={generationMessage()}
        messageError={Boolean(renderError())}
        onRetry={() => setRetry(retry() + 1)}
      />
  );

  const previewPane = (
    <PreviewPane
      viewport={viewport}
      caption={preview()?.sizeLabel}
      busy={!fontsReady()}
      controls={
        <>
          <Show when={outputLayout() === "linear"}>
            <Switch label={messages.ui.showInlayGuide} checked={showGuide()} onChange={setShowGuide} />
          </Show>
          <Show when={outputLayout() === "circular"}>
            <output class="radius-output">
              {formatMessage(messages.formatted.radius, { radius: formatNumber(form.discTextRadiusMm, 1) })}
            </output>
          </Show>
        </>
      }
      help={
        <>
          <b>{messages.help.title}</b>
          <Show when={outputLayout() === "circular"}>
            <span>{messages.help.discGuide}</span>
          </Show>
          <span>
            {outputLayout() === "circular" ? messages.help.dragRadius : messages.help.dragMove}
          </span>
          <span>{messages.help.scrollZoom}</span>
          <span>{messages.help.pan}</span>
        </>
      }
    >
      <svg
        ref={viewport.setSvg}
        class="preview-svg"
        viewBox={viewport.viewBox()}
        xmlns="http://www.w3.org/2000/svg"
      >
        <Show when={outputLayout() === "circular"}>
          <DiscGuide />
        </Show>
        <Show when={guideVisible()}>
          <JewelGuide />
          <CdLogoGuide box={cdLogoBox()} handlers={cdLogoHandlers} />
        </Show>
        <Show when={hasSvg()}>
          <Show
            when={textDrag() && outputLayout() === "linear"}
            fallback={<g innerHTML={preview()?.body ?? ""} />}
          >
            <rect
              class="text-drag-placeholder"
              x={formatNumber(displayBox().x)}
              y={formatNumber(displayBox().y)}
              width={formatNumber(displayBox().width)}
              height={formatNumber(displayBox().height)}
            />
          </Show>
          <Show when={outputLayout() === "linear"}>
            <rect
              class="drag-hit"
              x={formatNumber(displayBox().x)}
              y={formatNumber(displayBox().y)}
              width={formatNumber(displayBox().width)}
              height={formatNumber(displayBox().height)}
              {...textDragHandlers}
            />
          </Show>
          <Show when={outputLayout() === "circular"}>
            <g class="radius-control" {...radiusHandlers}>
              <circle
                class="radius-hit"
                cx={formatNumber(DISC_PREVIEW.centerPt)}
                cy={formatNumber(DISC_PREVIEW.centerPt)}
                r={formatNumber(form.discTextRadiusMm * PT_PER_MM)}
              />
            </g>
          </Show>
        </Show>
        <Show when={measure() && outputLayout() === "linear" && guideVisible()}>
          <LinearMeasurement box={measure() === "cdLogo" ? cdLogoBox() : displayBox()} />
        </Show>
        <Show when={radiusDragging() && outputLayout() === "circular" && hasSvg()}>
          <CircularMeasurement radiusMm={form.discTextRadiusMm} fontSizePt={form.fontSizePt} />
        </Show>
      </svg>
    </PreviewPane>
  );

  return (
    <>
      {dialog()}
      <ToolShell
        toolbar={
          <div class="tool-fixed">
            <SettingRow label={messages.ui.outputLayout}>
              <SegmentedControl
                ariaLabel={messages.ui.outputLayout}
                value={outputLayout()}
                options={[
                  { value: "linear", label: messages.ui.backInlay },
                  { value: "circular", label: messages.ui.disc },
                ]}
                onChange={setOutputLayout}
              />
            </SettingRow>
          </div>
        }
        busy={!fontsReady()}
        controls={controls}
        footer={footer}
        preview={previewPane}
      />
    </>
  );
}
