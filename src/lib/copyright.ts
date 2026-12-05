import type { MarketMark, OutputColor, TextAlign } from "./generator";
import { messages } from "./messages";

export const PT_PER_MM = 72 / 25.4;

/** バックインレイ（ジュエルケース裏面）・CDロゴ・ディスクの実寸（プレビューのガイド用）。 */
export const JEWEL_BACK_INLAY = {
  widthPt: 150 * PT_PER_MM,
  heightPt: 118 * PT_PER_MM,
  obiWidthPt: 30 * PT_PER_MM,
};
export const CD_LOGO_PREVIEW = {
  widthPt: 13 * PT_PER_MM,
  heightPt: 8 * PT_PER_MM,
};
export const DISC_PREVIEW = {
  diameterMm: 120,
  holeRadiusMm: 7.5,
  centerPt: 120 * PT_PER_MM / 2 + 8,
  minTextRadiusMm: 18,
  maxTextRadiusMm: 58,
};

export const NOTICE_TEMPLATES = [
  {
    id: "numbered",
    name: messages.ui.numberedTemplate,
    text:
      "このCDを、著作権法で認められている権利者の許諾を得ずに、(1)賃貸業に使用すること、(2)個人的な範囲を超える使用目的で複製すること、\n(3)ネットワーク等を通じてこのCDに収録された音を送信できる状態にすることを禁じます。",
  },
  {
    id: "ris204-standard",
    name: messages.ui.ris204Template,
    text:
      "このCDは、権利者の許諾なく賃貸業に使用すること、また、個人的な範囲を超える使用目的で複製すること、\nネットワーク等を通じてこのCDに収録された音を送信できる状態にすることは、著作権法で禁じられています。",
  },
  {
    id: "ris204-numbered",
    name: messages.ui.numbered2Template,
    text:
      "このCDを、著作権法で認められている権利者の許諾を得ずに、①賃貸業に使用すること、②個人的な範囲を超える使用目的で複製すること、\n③ネットワーク等を通じてこのCDに収録された音を送信できる状態にすることを禁じます。",
  },
];

export interface CopyrightForm {
  notice: string;
  noticeTemplateId: string;
  releaseDate: string;
  catalogManagementId: string;
  catalogNumber: string;
  audioSpec: string;
  marketMark: MarketMark;
  rentalProhibited: boolean;
  labelName: string;
  allRightsReserved: boolean;
  fontFamily: string | undefined;
  fontName: string | undefined;
  fontSizePt: number;
  letterSpacingPt: number;
  textAlign: TextAlign;
  textOffsetXPt: number;
  textOffsetYPt: number;
  dateBoxOffsetXPt: number;
  dateBoxOffsetYPt: number;
  dateBoxWidthOffsetPt: number;
  dateBoxHeightOffsetPt: number;
  outlineStrokeWidthPt: number;
  discTextRadiusMm: number;
  color: OutputColor;
}

export const COPYRIGHT_DEFAULTS: CopyrightForm = {
  notice: NOTICE_TEMPLATES[0].text,
  noticeTemplateId: "numbered",
  releaseDate: "2026.7.28",
  catalogManagementId: "SAMPLE",
  catalogNumber: "001",
  audioSpec: "STEREO",
  marketMark: "none",
  rentalProhibited: false,
  labelName: "Sample Works",
  allRightsReserved: false,
  fontFamily: undefined,
  fontName: undefined,
  fontSizePt: 5,
  letterSpacingPt: 0,
  textAlign: "left",
  textOffsetXPt: 0,
  textOffsetYPt: 0,
  dateBoxOffsetXPt: 0,
  dateBoxOffsetYPt: 1,
  dateBoxWidthOffsetPt: 0,
  dateBoxHeightOffsetPt: 0,
  outlineStrokeWidthPt: 0.35,
  discTextRadiusMm: 47,
  color: "white",
};

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** パッケージの端・中心に2mm以内で吸着させる。 */
export function snapBoxToPackage(box: Box, packageBox: Box): { x: number; y: number } {
  const snapDistance = 2 * PT_PER_MM;
  const nearest = (candidates: Array<[number, number]>) =>
    candidates
      .map(([source, target]) => ({ shift: target - source, distance: Math.abs(target - source) }))
      .filter((item) => item.distance <= snapDistance)
      .sort((a, b) => a.distance - b.distance)[0]?.shift ?? 0;
  const right = packageBox.x + packageBox.width;
  const bottom = packageBox.y + packageBox.height;
  return {
    x: box.x + nearest([
      [box.x, packageBox.x],
      [box.x + box.width, right],
      [box.x + box.width / 2, packageBox.x + packageBox.width / 2],
    ]),
    y: box.y + nearest([
      [box.y, packageBox.y],
      [box.y + box.height, bottom],
      [box.y + box.height / 2, packageBox.y + packageBox.height / 2],
    ]),
  };
}

export const formatNumber = (value: number, digits = 3): string =>
  Number(value.toFixed(digits)).toString();
export const formatMm = (value: number): string => `${formatNumber(value, 1)}mm`;
const ptToMm = (value: number) => value * 25.4 / 72;

// -------------------------------------------------------------- clipboard

/** Illustrator に貼れるよう、mm単位のサイズ・不要属性なしの SVG 要素にする。 */
function svgElementForIllustrator(svgText: string): string {
  const source = new DOMParser().parseFromString(svgText, "image/svg+xml")
    .querySelector("svg");
  if (!source) return svgText;
  const [, , viewWidth = 0, viewHeight = 0] = (source.getAttribute("viewBox") ?? "")
    .split(/\s+/).map(Number);
  const clone = source.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("id", "a");
  clone.setAttribute("data-name", "Layer 1");
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", `${formatNumber(ptToMm(viewWidth))}mm`);
  clone.setAttribute("height", `${formatNumber(ptToMm(viewHeight))}mm`);
  clone.removeAttribute("role");
  clone.removeAttribute("aria-label");
  return clone.outerHTML;
}

function canWriteClipboardType(type: string): boolean {
  if (!("ClipboardItem" in globalThis)) return false;
  return typeof ClipboardItem.supports !== "function" || ClipboardItem.supports(type);
}

/** SVG をクリップボードへ。書き込めた形式を返す。 */
export async function writeSvgToClipboard(svgText: string): Promise<string> {
  const element = svgElementForIllustrator(svgText);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${element}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${element}</body></html>`;
  const failures: string[] = [];

  if (navigator.clipboard?.write && "ClipboardItem" in globalThis) {
    const rich: Record<string, Blob> = {};
    if (canWriteClipboardType("text/html")) {
      rich["text/html"] = new Blob([html], { type: "text/html" });
    }
    if (canWriteClipboardType("text/plain")) {
      rich["text/plain"] = new Blob([xml], { type: "text/plain" });
    }
    if (Object.keys(rich).length) {
      try {
        await navigator.clipboard.write([new ClipboardItem(rich)]);
        return Object.keys(rich).join(" + ");
      } catch {
        failures.push(`Rich text: ${messages.status.failed}`);
      }
    }
    if (canWriteClipboardType("image/svg+xml")) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            "image/svg+xml": new Blob([xml], { type: "image/svg+xml" }),
          }),
        ]);
        return "image/svg+xml";
      } catch {
        failures.push(`SVG: ${messages.status.failed}`);
      }
    }
  }
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(xml);
      return "text/plain";
    } catch {
      failures.push(`Plain text: ${messages.status.failed}`);
    }
  }
  throw new Error(failures.join(" / ") || messages.status.clipboardUnavailable);
}

/** Blob をファイルとして保存する。 */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
