import * as fontkit from "fontkit";
import type { LoadedFont } from "./generator";

/**
 * ブラウザで使えるフォントの登録と読み込み。
 * - 同梱フォント: `public/fonts` のTTF（可変フォント）。選んだときだけ取得する。
 * - ローカルフォント: Local Font Access API（Chromium系）。選んだときだけ実体を読む。
 * - ファイル追加: ユーザーが選んだ .ttf / .otf / .ttc / .woff / .woff2。
 */

export interface FontOption {
  id: string;
  familyName: string;
  familyDisplayName: string;
  fullName: string;
  displayName: string;
  styleName: string;
  postscriptName?: string;
  subfamilyName?: string;
  origin: "bundled" | "local" | "file";
}

type FontLoader = () => Promise<LoadedFont>;

const loaders = new Map<string, FontLoader>();
const loaded = new Map<string, Promise<LoadedFont>>();
const registered: FontOption[] = [];

const STYLE_SUFFIX_PATTERN =
  /\s+(UltraLight|ExtraLight|SemiBold|DemiBold|Medium|Regular|Normal|Light|Bold|Heavy|Black|Thin|Italic|EL|UL|SB|DB|M|R|L|B|H)$/i;

export const DEFAULT_FONT_CANDIDATES = [
  "AXIS ベーシック ProN R",
  "AxisBasicProN-R",
  "AXIS Basic ProN R",
  "AXIS ベーシック ProN M",
  "AxisBasicProN-M",
  "AXIS Basic ProN M",
  "ＭＳ ゴシック",
  "MS Gothic",
  "MS-Gothic",
];
export const FALLBACK_FONT_ID = "bundled:NotoSansJP:Regular";

/** ウェイト名と数値（CSSの font-weight に相当）。長い名前から照合する。 */
const WEIGHT_VALUES: Array<[string, number]> = [
  ["extralight", 200],
  ["ultralight", 200],
  ["extrelight", 200],
  ["semibold", 600],
  ["demibold", 600],
  ["extrabold", 800],
  ["ultrabold", 800],
  ["regular", 400],
  ["normal", 400],
  ["medium", 500],
  ["light", 300],
  ["heavy", 900],
  ["black", 900],
  ["thin", 100],
  ["bold", 700],
  ["book", 400],
  ["demi", 600],
  ["ultra", 800],
  ["標準", 400],
  ["太字", 700],
  ["細字", 300],
  ["el", 200],
  ["ul", 200],
  ["db", 600],
  ["eb", 800],
  ["ub", 800],
  ["r", 400],
  ["m", 500],
  ["l", 300],
  ["b", 700],
  ["h", 900],
];
const NINE_WEIGHTS = [
  "Thin",
  "ExtraLight",
  "Light",
  "Regular",
  "Medium",
  "SemiBold",
  "Bold",
  "ExtraBold",
  "Black",
];
const BUNDLED_FAMILIES = [
  { key: "NotoSansJP", file: "NotoSansJP.ttf", family: "Noto Sans JP", styles: NINE_WEIGHTS },
  { key: "Geist", file: "Geist.ttf", family: "Geist", styles: NINE_WEIGHTS },
  {
    key: "LibreCaslonCondensed",
    file: "LibreCaslonCondensed.ttf",
    family: "Libre Caslon Condensed",
    styles: ["Regular", "Medium", "SemiBold", "Bold"],
  },
];

function register(option: FontOption, load: FontLoader): FontOption {
  const existing = registered.find((item) => item.id === option.id);
  if (existing) return existing;
  registered.push(option);
  loaders.set(option.id, load);
  return option;
}

export function listFonts(): FontOption[] {
  return [...registered];
}

/** 登録済みフォントを読み込む（結果はキャッシュする）。 */
export function loadFont(id: string): Promise<LoadedFont> {
  const cached = loaded.get(id);
  if (cached) return cached;
  const load = loaders.get(id);
  if (!load) {
    return Promise.reject(new Error(`指定フォントが見つかりません: ${id}`));
  }
  const pending = load().catch((error) => {
    loaded.delete(id);
    throw error;
  });
  loaded.set(id, pending);
  return pending;
}

// ---------------------------------------------------------------- bundled

const bundledFiles = new Map<string, Promise<LoadedFont>>();

function fetchBundledFile(file: string): Promise<LoadedFont> {
  const cached = bundledFiles.get(file);
  if (cached) return cached;
  const pending = (async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}fonts/${file}`);
    if (!response.ok) throw new Error(`フォントを取得できません: ${file}`);
    const data = new Uint8Array(await response.arrayBuffer());
    return pickFace(fontkit.create(data));
  })().catch((error) => {
    bundledFiles.delete(file);
    throw error;
  });
  bundledFiles.set(file, pending);
  return pending;
}

export function registerBundledFonts(): FontOption[] {
  for (const family of BUNDLED_FAMILIES) {
    for (const style of family.styles) {
      register({
        id: `bundled:${family.key}:${style}`,
        familyName: family.family,
        familyDisplayName: family.family,
        fullName: style === "Regular" ? family.family : `${family.family} ${style}`,
        displayName: style === "Regular" ? family.family : `${family.family} ${style}`,
        styleName: style,
        postscriptName: `${family.key}-${style}`,
        subfamilyName: style,
        origin: "bundled",
      }, async () => {
        const base = await fetchBundledFile(family.file);
        return base.namedVariations?.[style] ? base.getVariation(style) : base;
      });
    }
  }
  return listFonts();
}

// ------------------------------------------------------------ local fonts

interface LocalFontData {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
  blob(): Promise<Blob>;
}
type LocalFontWindow = Window & {
  queryLocalFonts?: () => Promise<LocalFontData[]>;
};

export function localFontsSupported(): boolean {
  return typeof (window as LocalFontWindow).queryLocalFonts === "function";
}

/** 権限が既に許可されているときだけ true（ユーザー操作なしで読み込める）。 */
export async function localFontsGranted(): Promise<boolean> {
  if (!localFontsSupported()) return false;
  try {
    const status = await navigator.permissions.query({
      name: "local-fonts" as PermissionName,
    });
    return status.state === "granted";
  } catch {
    return false;
  }
}

/** この端末にインストールされているフォントを取り込む。許可ダイアログが出る。 */
export async function importLocalFonts(): Promise<FontOption[]> {
  const query = (window as LocalFontWindow).queryLocalFonts;
  if (!query) throw new Error("このブラウザーではローカルフォントを利用できません。");
  const items = await query.call(window);
  const added: FontOption[] = [];
  for (const item of items) {
    const id = `local:${item.postscriptName || item.fullName}`;
    const style = item.style || "Regular";
    const names = splitFamilyStyle(item.family, style);
    added.push(register({
      id,
      familyName: names.family,
      familyDisplayName: names.family,
      fullName: item.fullName,
      displayName: isRegularStyle(names.style)
        ? names.family
        : `${names.family} ${names.style}`,
      styleName: names.style,
      postscriptName: item.postscriptName,
      subfamilyName: style,
      origin: "local",
    }, async () => {
      const data = new Uint8Array(await (await item.blob()).arrayBuffer());
      return pickFace(fontkit.create(data), item.postscriptName);
    }));
  }
  return added;
}

// ------------------------------------------------------------- file import

export async function importFontFiles(files: Iterable<File>): Promise<FontOption[]> {
  const added: FontOption[] = [];
  for (const file of files) {
    const data = new Uint8Array(await file.arrayBuffer());
    const opened = fontkit.create(data);
    const faces = "fonts" in opened ? opened.fonts : [opened];
    faces.forEach((face, index) => {
      const names = localizedFontNames(face);
      added.push(register({
        id: `file:${hashFontSource(`${file.name}#${file.size}#${index}`)}`,
        familyName: names.familyName,
        familyDisplayName: names.familyDisplayName,
        fullName: face.fullName,
        displayName: names.displayName,
        styleName: names.styleName,
        postscriptName: face.postscriptName,
        subfamilyName: face.subfamilyName,
        origin: "file",
      }, () => Promise.resolve(face)));
    });
  }
  return added;
}

function pickFace(
  opened: fontkit.Font | fontkit.FontCollection,
  postscriptName?: string,
): LoadedFont {
  if (!("fonts" in opened)) return opened;
  return opened.fonts.find((face) => face.postscriptName === postscriptName) ??
    opened.fonts[0];
}

// ------------------------------------------------------------ name helpers

function hashFontSource(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function localizedFontStyleName(font: fontkit.Font): string {
  const records = font.name?.records;
  return records?.preferredSubfamily?.ja ??
    records?.fontSubfamily?.ja ??
    font.subfamilyName ??
    "Regular";
}

function localizedRawFamilyName(font: fontkit.Font): string {
  const records = font.name?.records;
  return records?.preferredFamily?.ja ??
    records?.fontFamily?.ja ??
    font.familyName;
}

function localizedFontNames(font: fontkit.Font) {
  const rawStyleName = localizedFontStyleName(font);
  const normalizedEn = splitFamilyStyle(font.familyName, rawStyleName);
  const normalizedJa = splitFamilyStyle(localizedRawFamilyName(font), rawStyleName);
  const styleName = normalizedJa.style;
  return {
    familyName: normalizedEn.family,
    familyDisplayName: normalizedJa.family,
    displayName: isRegularStyle(styleName)
      ? normalizedJa.family
      : `${normalizedJa.family} ${styleName}`,
    styleName,
  };
}

function splitFamilyStyle(
  familyName: string,
  styleName: string,
): { family: string; style: string } {
  const match = familyName.match(STYLE_SUFFIX_PATTERN);
  if (!match) return { family: familyName, style: styleName };
  const suffix = match[1];
  if (!isRegularStyle(styleName) && !/^italic$/i.test(styleName)) {
    return { family: familyName, style: styleName };
  }
  const family = familyName.slice(0, match.index).trim();
  const style = /^italic$/i.test(styleName) ? `${suffix} Italic` : suffix;
  return { family: family || familyName, style };
}

function isRegularStyle(styleName: string): boolean {
  return /^(regular|normal|r)$/i.test(styleName);
}

// --------------------------------------------------------- UI-side helpers

export function normalizedSearchText(value: unknown): string {
  return String(value ?? "").toLowerCase().replace(/[\s　]+/g, "");
}

export function familyLabel(font: FontOption): string {
  return font.familyDisplayName || font.familyName;
}

export function styleLabel(font: FontOption): string {
  return font.styleName || font.subfamilyName || "Regular";
}

function fontSearchText(font: FontOption): string {
  return [
    font.displayName,
    font.fullName,
    font.familyName,
    font.familyDisplayName,
    font.styleName,
    font.subfamilyName,
    font.postscriptName,
  ].filter(Boolean).join(" ");
}

function styleSortScore(font: FontOption): number {
  const normalized = normalizedSearchText(styleLabel(font)).replace(/italic|oblique|イタリック/g, "");
  if (!normalized) return 400;
  const exact = WEIGHT_VALUES.find(([name]) => name === normalized);
  if (exact) return exact[1];
  // 「Bold Condensed」のように別の語が付く名前は、含まれる最長のウェイト名で決める。
  const contained = WEIGHT_VALUES.find(([name]) => name.length > 2 && normalized.includes(name));
  return contained ? contained[1] + 1 : 1000;
}
/** 検索語に合うフォントファミリー（重複なし・五十音/ABC順）。 */
export function familyOptions(
  fonts: readonly FontOption[],
  query: string,
  limit = 600,
): { value: string; label: string }[] {
  const needle = normalizedSearchText(query);
  const families = new Map<string, FontOption[]>();
  for (const font of fonts) {
    const key = familyLabel(font);
    const list = families.get(key);
    if (list) list.push(font);
    else families.set(key, [font]);
  }
  return [...families.entries()]
    .filter(([, list]) =>
      !needle ||
      list.some((font) => normalizedSearchText(fontSearchText(font)).includes(needle))
    )
    .sort(([a], [b]) => a.localeCompare(b, "ja"))
    .slice(0, limit)
    .map(([family]) => ({ value: family, label: family }));
}

/** ファミリー内のウェイト（細い順。同じ名前は先に登録されたものを使う）。 */
export function familyWeights(
  fonts: readonly FontOption[],
  family: string | undefined,
): FontOption[] {
  if (!family) return [];
  const seen = new Set<string>();
  return fonts
    .filter((font) => familyLabel(font) === family)
    .filter((font) => {
      const key = normalizedSearchText(styleLabel(font));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) =>
      styleSortScore(a) - styleSortScore(b) ||
      styleLabel(a).localeCompare(styleLabel(b), "ja")
    );
}

export function findFont(
  fonts: readonly FontOption[],
  name: string | undefined,
): FontOption | undefined {
  if (!name) return undefined;
  const byId = fonts.find((font) => font.id === name);
  if (byId) return byId;
  const needle = normalizedSearchText(name);
  return fonts.find((font) =>
    [font.fullName, font.displayName, font.familyName, font.familyDisplayName, font.postscriptName]
      .filter(Boolean)
      .some((value) => normalizedSearchText(value) === needle)
  );
}

export function findDefaultFont(fonts: readonly FontOption[]): FontOption | undefined {
  for (const name of DEFAULT_FONT_CANDIDATES) {
    const font = findFont(fonts, name);
    if (font) return font;
  }
  return findFont(fonts, FALLBACK_FONT_ID);
}
