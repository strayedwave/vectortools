import { test } from "vitest";
import {
  normalizeCopyright,
  normalizeViewport,
  readWorkspace,
  TOOL_IDS,
  WORKSPACE_KEY,
  WORKSPACE_VERSION,
  writeWorkspace,
} from "./workspace_storage.js";

function assert(condition, message = "Assertion failed") {
  if (!condition) throw new Error(message);
}
function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}
test("all tool pages and settings restore without changing legacy data", () => {
  const storage = memoryStorage();
  const tools = {
    copyright: { form: { notice: "編集中" } },
    "bauhaus-pattern": { seed: "abc" },
    colors: { hue: 120, swatches: "[]" },
  };
  for (const activePage of TOOL_IDS) {
    const data = { version: WORKSPACE_VERSION, activePage, tools };
    assert(writeWorkspace(storage, data) === "");
    assert(
      JSON.stringify(readWorkspace(storage).data) === JSON.stringify(data),
    );
  }
  storage.setItem(
    WORKSPACE_KEY,
    JSON.stringify({ version: 1, activePage: "unknown", tools }),
  );
  assert(readWorkspace(storage).data.activePage === "copyright");
  assert(
    JSON.stringify(readWorkspace(storage).data.tools) === JSON.stringify(tools),
  );
});

test("workspace round-trip preserves both tools and leaves presets untouched", () => {
  const storage = memoryStorage();
  storage.setItem("copyright-generator-presets", "existing-presets");
  const data = {
    version: WORKSPACE_VERSION,
    activePage: "bauhaus-pattern",
    tools: {
      copyright: { form: { notice: "編集中" } },
      "bauhaus-pattern": { seed: "abc" },
    },
  };
  assert(writeWorkspace(storage, data) === "");
  assert(JSON.stringify(readWorkspace(storage).data) === JSON.stringify(data));
  assert(storage.getItem("copyright-generator-presets") === "existing-presets");
});

test("empty, malformed, unsupported and unavailable storage", () => {
  const storage = memoryStorage();
  assert(readWorkspace(storage).error === "");
  for (
    const invalid of [
      "{",
      "null",
      "[]",
      '{"version":999,"tools":{}}',
      '{"version":1,"tools":[]}',
    ]
  ) {
    storage.setItem(WORKSPACE_KEY, invalid);
    const loaded = readWorkspace(storage);
    assert(loaded.error !== "");
    assert(
      loaded.data.activePage === "copyright" &&
        Object.keys(loaded.data.tools).length === 0,
    );
  }
  const blocked = {
    getItem() {
      throw new Error("disabled");
    },
    setItem() {
      throw new Error("quota");
    },
  };
  assert(readWorkspace(blocked).error !== "");
  assert(writeWorkspace(blocked, {}) !== "");
});

test("viewport and copyright restoration validates fields without overwriting a saved font", () => {
  const defaults = {
    notice: "default",
    fontName: undefined,
    fontFamily: undefined,
    fontSizePt: 5,
    color: "white",
    discTextRadiusMm: 47,
    textAlign: "left",
    marketMark: "none",
  };
  const result = normalizeCopyright({
    form: {
      notice: "保存した入力",
      fontName: "SavedFont",
      fontFamily: "SavedFamily",
      fontSizePt: -10,
      color: "invalid",
      discTextRadiusMm: 100,
    },
    outputLayout: "circular",
    presetName: "作業中",
    selectedPresetId: "preset-1",
    cdLogoPreview: { xPt: 12, yPt: 34 },
    jewelPreview: { enabled: false },
    viewport: { mode: "light", zoom: 2, pan: { x: 25, y: -50 } },
  }, defaults);
  assert(
    result.form.fontName === "SavedFont" &&
      result.form.notice === "保存した入力",
  );
  assert(
    result.form.fontSizePt === 5 && result.form.color === "white" &&
      result.form.discTextRadiusMm === 47,
  );
  assert(
    result.cdLogoPreview.xPt === 12 && result.jewelPreview.enabled === false,
  );
  assert(
    result.outputLayout === "circular" &&
      result.selectedPresetId === "preset-1",
  );
  assert(result.viewport.zoom === 2 && result.viewport.pan.y === -50);
  const invalid = normalizeViewport({
    mode: "bad",
    zoom: NaN,
    pan: { x: Infinity, y: "5" },
  });
  assert(
    invalid.mode === "dark" && invalid.zoom === 1 && invalid.pan.x === 0 &&
      invalid.pan.y === 0,
  );
});
