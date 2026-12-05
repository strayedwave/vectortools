export const WORKSPACE_KEY = "vector-tools-workspace";
export const WORKSPACE_VERSION = 1;
export const TOOL_IDS = [
  "copyright",
  "bauhaus-pattern",
  "colors",
  "gradient",
  "metamorph",
  "blur",
  "object-study",
  "holo",
];
export const isObject = (value) =>
  value !== null && typeof value === "object" &&
  !Array.isArray(value);

export function normalizeViewport(value) {
  const v = isObject(value) ? value : {};
  return {
    mode: v.mode === "light" ? "light" : "dark",
    zoom: Number.isFinite(v.zoom) && v.zoom >= 0.25 && v.zoom <= 8 ? v.zoom : 1,
    pan: {
      x: Number.isFinite(v.pan?.x) && Math.abs(v.pan.x) <= 1e7 ? v.pan.x : 0,
      y: Number.isFinite(v.pan?.y) && Math.abs(v.pan.y) <= 1e7 ? v.pan.y : 0,
    },
  };
}

export function readWorkspace(storage) {
  const empty = {
    version: WORKSPACE_VERSION,
    activePage: "copyright",
    tools: {},
  };
  try {
    const raw = storage.getItem(WORKSPACE_KEY);
    if (!raw) return { data: empty, error: "" };
    const parsed = JSON.parse(raw);
    if (
      !isObject(parsed) || parsed.version !== WORKSPACE_VERSION ||
      !isObject(parsed.tools)
    ) throw new Error("Invalid workspace");
    return {
      data: {
        version: WORKSPACE_VERSION,
        activePage: TOOL_IDS.includes(parsed.activePage)
          ? parsed.activePage
          : "copyright",
        tools: parsed.tools,
      },
      error: "",
    };
  } catch {
    return {
      data: empty,
      error: "作業状態を読み込めませんでした。初期状態で開いています。",
    };
  }
}

export function writeWorkspace(storage, data) {
  try {
    storage.setItem(WORKSPACE_KEY, JSON.stringify(data));
    return "";
  } catch {
    return "作業状態を自動保存できません。ブラウザーの保存設定や空き容量をご確認ください。";
  }
}

export function normalizeCopyright(value, defaults) {
  const v = isObject(value) ? value : {};
  const source = isObject(v.form) ? v.form : {};
  const form = { ...defaults };
  for (const [key, fallback] of Object.entries(defaults)) {
    const item = source[key];
    if (typeof fallback === "number" && Number.isFinite(item)) form[key] = item;
    if (typeof fallback === "boolean" && typeof item === "boolean") {
      form[key] = item;
    }
    if (
      (typeof fallback === "string" || fallback === undefined) &&
      typeof item === "string" && item.length <= (key === "notice" ? 4000 : 100)
    ) {
      form[key] = item;
    }
  }
  for (
    const [key, choices] of Object.entries({
      color: ["white", "black"],
      marketMark: ["none", "domestic", "foreign"],
      textAlign: ["left", "center", "right"],
    })
  ) {
    if (!choices.includes(form[key])) form[key] = defaults[key];
  }
  if (!(form.fontSizePt > 0 && form.fontSizePt <= 100)) {
    form.fontSizePt = defaults.fontSizePt;
  }
  if (!(form.discTextRadiusMm >= 18 && form.discTextRadiusMm <= 58)) {
    form.discTextRadiusMm = defaults.discTextRadiusMm;
  }
  const position = (p, fallback) => ({
    ...fallback,
    ...Object.fromEntries(
      ["xPt", "yPt"].filter((key) => Number.isFinite(p?.[key]))
        .map((key) => [key, p[key]]),
    ),
  });
  return {
    form,
    outputLayout: v.outputLayout === "circular" ? "circular" : "linear",
    selectedPresetId: typeof v.selectedPresetId === "string"
      ? v.selectedPresetId
      : undefined,
    presetName: typeof v.presetName === "string"
      ? v.presetName.slice(0, 200)
      : "",
    jewelPreview: {
      ...position(v.jewelPreview, { xPt: 0, yPt: 0 }),
      enabled: typeof v.jewelPreview?.enabled === "boolean"
        ? v.jewelPreview.enabled
        : true,
    },
    cdLogoPreview: position(v.cdLogoPreview, {
      xPt: 8 * 72 / 25.4,
      yPt: 8 * 72 / 25.4,
    }),
    viewport: normalizeViewport(v.viewport),
  };
}
