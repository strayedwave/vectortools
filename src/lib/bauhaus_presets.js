import { normalizeBauhaus } from "./bauhaus_model.js";
import { isObject } from "./workspace_storage.js";

export const BAUHAUS_PRESET_KEY = "bauhaus-pattern-presets";
export const BAUHAUS_PALETTE_PRESET_KEY = "bauhaus-palette-presets";

const validPalette = (colors) =>
  Array.isArray(colors) && colors.length >= 2 && colors.length <= 5 &&
  colors.every((color) =>
    typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
  ) &&
  new Set(colors.map((color) => color.toLowerCase())).size >= 2;

export function readPalettePresets(storage) {
  try {
    const raw = storage.getItem(BAUHAUS_PALETTE_PRESET_KEY);
    if (!raw) return { presets: [], error: "" };
    const data = JSON.parse(raw);
    if (!isObject(data) || data.version !== 1 || !Array.isArray(data.presets)) {
      throw new Error("Invalid palette presets");
    }
    return {
      presets: data.presets.filter((p) =>
        isObject(p) && typeof p.id === "string" && p.id.length > 0 &&
        typeof p.name === "string" && p.name.trim().length > 0 &&
        validPalette(p.colors)
      ).map((p) => ({
        id: p.id,
        name: p.name.trim(),
        colors: p.colors.map((color) => color.toLowerCase()),
      })),
      error: "",
    };
  } catch {
    return { presets: [], error: "配色プリセットを読み込めませんでした。" };
  }
}

export function writePalettePresets(storage, presets) {
  const entries = presets.map(({ id, name, colors }) => {
    if (
      typeof id !== "string" || !id || typeof name !== "string" ||
      !name.trim() || !validPalette(colors)
    ) {
      throw new Error("Invalid palette preset");
    }
    return {
      id,
      name: name.trim(),
      colors: colors.map((color) => color.toLowerCase()),
    };
  });
  storage.setItem(
    BAUHAUS_PALETTE_PRESET_KEY,
    JSON.stringify({ version: 1, presets: entries }),
  );
}

export function presetSettings(settings) {
  const result = normalizeBauhaus(settings);
  result.selected = null;
  return result;
}

export function readBauhausPresets(storage) {
  try {
    const raw = storage.getItem(BAUHAUS_PRESET_KEY);
    if (!raw) return { presets: [], error: "" };
    const data = JSON.parse(raw);
    if (!isObject(data) || data.version !== 1 || !Array.isArray(data.presets)) {
      throw new Error("Invalid presets");
    }
    return {
      presets: data.presets.filter((p) =>
        isObject(p) &&
        typeof p.id === "string" && typeof p.name === "string" &&
        isObject(p.settings) && p.settings.algorithmVersion === 1
      ).map((p) => ({
        id: p.id,
        name: p.name,
        settings: presetSettings(p.settings),
      })),
      error: "",
    };
  } catch {
    return { presets: [], error: "プリセットを読み込めませんでした。" };
  }
}

export function writeBauhausPresets(storage, presets) {
  storage.setItem(BAUHAUS_PRESET_KEY, JSON.stringify({ version: 1, presets }));
}
