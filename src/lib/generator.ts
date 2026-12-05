import type * as fontkit from "fontkit";

export type LoadedFont = fontkit.Font;

export type OutputColor = "white" | "black";
export type MarketMark = "none" | "domestic" | "foreign";
export type TextAlign = "left" | "center" | "right";

export interface CopyrightInput {
  notice: string;
  releaseDate: string;
  catalogManagementId: string;
  catalogNumber: string;
  audioSpec: string;
  marketMark: MarketMark;
  rentalProhibited: boolean;
  labelName: string;
  allRightsReserved: boolean;
  fontName: string;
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


const MAX_NOTICE_LENGTH = 4000;
const MAX_FIELD_LENGTH = 100;

export const defaultInput: CopyrightInput = {
  notice:
    "このCDを、著作権法で認められている権利者の許諾を得ずに、(1)賃貸業に使用すること、(2)個人的な範囲を超える使用目的で複製すること、\n(3)ネットワーク等を通じてこのCDに収録された音を送信できる状態にすることを禁じます。",
  releaseDate: "2026.7.28",
  catalogManagementId: "SAMPLE",
  catalogNumber: "001",
  audioSpec: "STEREO",
  marketMark: "none",
  rentalProhibited: false,
  labelName: "Sample Works",
  allRightsReserved: false,
  fontName: "",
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

export function createCopyrightSvg(
  input: CopyrightInput,
  font: LoadedFont,
): string {
  const normalized = normalizeInput(input);
  const fill = normalized.color === "black" ? "#111111" : "#ffffff";
  const padding = 1;
  const lineHeight = normalized.fontSizePt * 1.35;
  const noticeLines = normalized.notice
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
  const lines = noticeLines.length > 0 ? noticeLines : [defaultInput.notice];
  const noticeWidths = lines.map((line) =>
    measureText(
      font,
      line,
      normalized.fontSizePt,
      normalized.letterSpacingPt,
    )
  );
  const noticeWidth = Math.max(...noticeWidths);

  const bottomGap = normalized.fontSizePt * 0.72;
  const bottomY = padding + normalized.fontSizePt +
    (lines.length - 1) * lineHeight + bottomGap + normalized.fontSizePt;
  const baseDateBoxHeight = normalized.fontSizePt + 1.3;
  const baseDateBoxY = bottomY - normalized.fontSizePt - 0.85;
  const baseDateWidth = measureText(
    font,
    normalized.releaseDate,
    normalized.fontSizePt,
    normalized.letterSpacingPt,
  ) + 2.8;
  const dateBoxX = padding + normalized.dateBoxOffsetXPt;
  const dateBoxY = baseDateBoxY + normalized.dateBoxOffsetYPt;
  const dateBoxWidth = Math.max(
    1,
    baseDateWidth + normalized.dateBoxWidthOffsetPt,
  );
  const dateBoxHeight = Math.max(
    1,
    baseDateBoxHeight + normalized.dateBoxHeightOffsetPt,
  );
  const dateTextX = padding + 1.4;
  const rawMarketMark = createMarketMarkPaths(
    font,
    normalized.marketMark,
    dateBoxX + dateBoxWidth + 1.2,
    dateBoxY,
    dateBoxHeight,
    normalized.fontSizePt,
    normalized.outlineStrokeWidthPt,
    fill,
  );
  const rentalMarkX = rawMarketMark.width > 0
    ? rawMarketMark.x + rawMarketMark.width + 1.2
    : dateBoxX + dateBoxWidth + 1.2;
  const rawRentalMark = createRentalProhibitionMarkPath(
    normalized.rentalProhibited,
    rentalMarkX,
    dateBoxY,
    dateBoxHeight,
    normalized.fontSizePt,
    normalized.outlineStrokeWidthPt,
    fill,
  );
  const rawMarkRight = Math.max(
    dateBoxX + dateBoxWidth,
    rawMarketMark.x + rawMarketMark.width,
    rawRentalMark.x + rawRentalMark.width,
  );

  const releaseYear = copyrightYearFromReleaseDate(normalized.releaseDate);
  const metaPrefix = `${
    formatCatalogNumber(normalized)
  } / ${normalized.audioSpec}`;
  const metaSuffix = `${releaseYear} ${normalized.labelName}${
    normalized.allRightsReserved ? " All rights reserved." : ""
  }`;
  const rawMetaX = Math.max(
    padding + baseDateWidth + 2.6,
    rawMarkRight + 2.6,
  );
  const metaPrefixWidth = measureText(
    font,
    metaPrefix,
    normalized.fontSizePt,
    normalized.letterSpacingPt,
  );
  const inlineSpace = measureText(font, " ", normalized.fontSizePt);
  const copyrightSideSpace = inlineSpace * 1.25;
  const rawCopyrightX = rawMetaX + metaPrefixWidth + copyrightSideSpace;
  const copyrightWidth = normalized.fontSizePt * 0.82;
  const rawMetaSuffixX = rawCopyrightX + copyrightWidth + copyrightSideSpace;
  const metaSuffixWidth = measureText(
    font,
    metaSuffix,
    normalized.fontSizePt,
    normalized.letterSpacingPt,
  );
  const bottomLeft = Math.min(dateBoxX, dateTextX);
  const bottomRight = rawMetaSuffixX + metaSuffixWidth;
  const bottomRowWidth = bottomRight - bottomLeft;
  const contentWidth = Math.max(noticeWidth, bottomRowWidth);
  const noticePaths = lines.map((line, index) =>
    textToPaths(
      font,
      line,
      alignedX(
        padding,
        contentWidth,
        noticeWidths[index],
        normalized.textAlign,
      ),
      padding + normalized.fontSizePt + index * lineHeight,
      normalized.fontSizePt,
      fill,
      normalized.letterSpacingPt,
    )
  ).join("\n");
  const bottomOffset = alignedX(
    padding,
    contentWidth,
    bottomRowWidth,
    normalized.textAlign,
  ) - bottomLeft;
  const alignedDateBoxX = dateBoxX + bottomOffset;
  const alignedDateTextX = dateTextX + bottomOffset;
  const dateBox = fillPathElement(
    outlineRectanglePath(
      alignedDateBoxX,
      dateBoxY,
      dateBoxWidth,
      dateBoxHeight,
      normalized.outlineStrokeWidthPt,
    ),
    fill,
  );
  const datePath = textToPaths(
    font,
    normalized.releaseDate,
    alignedDateTextX,
    bottomY,
    normalized.fontSizePt,
    fill,
    normalized.letterSpacingPt,
  );
  const marketMark = createMarketMarkPaths(
    font,
    normalized.marketMark,
    rawMarketMark.x + bottomOffset,
    dateBoxY,
    dateBoxHeight,
    normalized.fontSizePt,
    normalized.outlineStrokeWidthPt,
    fill,
  );
  const rentalMark = createRentalProhibitionMarkPath(
    normalized.rentalProhibited,
    rawRentalMark.x + bottomOffset,
    dateBoxY,
    dateBoxHeight,
    normalized.fontSizePt,
    normalized.outlineStrokeWidthPt,
    fill,
  );
  const markPath = [marketMark.path, rentalMark.path].filter(Boolean).join(
    "\n",
  );
  const metaX = rawMetaX + bottomOffset;
  const metaPrefixPath = textToPaths(
    font,
    metaPrefix,
    metaX,
    bottomY,
    normalized.fontSizePt,
    fill,
    normalized.letterSpacingPt,
  );
  const copyrightX = rawCopyrightX + bottomOffset;
  const copyrightMark = createCopyrightMarkPath(
    font,
    copyrightX,
    bottomY,
    normalized.fontSizePt,
    normalized.outlineStrokeWidthPt,
    fill,
  );
  const metaSuffixX = rawMetaSuffixX + bottomOffset;
  const metaSuffixPath = textToPaths(
    font,
    metaSuffix,
    metaSuffixX,
    bottomY,
    normalized.fontSizePt,
    fill,
    normalized.letterSpacingPt,
  );
  const metaPath = [metaPrefixPath, copyrightMark.path, metaSuffixPath].join(
    "\n",
  );
  const textHeight = bottomY + padding + Math.abs(font.descent) *
      (normalized.fontSizePt / font.unitsPerEm);
  const contentOffsetX = normalized.textOffsetXPt;
  const contentOffsetY = normalized.textOffsetYPt;
  const localMinX = Math.min(0, alignedDateBoxX - 1);
  const localMinY = Math.min(0, dateBoxY - 1);
  const localMaxX = padding + contentWidth + padding;
  const localMaxY = Math.max(textHeight, dateBoxY + dateBoxHeight + 1);
  const minX = localMinX + contentOffsetX;
  const minY = localMinY + contentOffsetY;
  const maxX = localMaxX + contentOffsetX;
  const maxY = localMaxY + contentOffsetY;
  const width = maxX - minX;
  const height = maxY - minY;
  const contentTransform = contentOffsetX || contentOffsetY
    ? ` transform="translate(${fmt(contentOffsetX)} ${fmt(contentOffsetY)})"`
    : "";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}pt" height="${
      fmt(height)
    }pt" viewBox="${fmt(minX)} ${fmt(minY)} ${fmt(width)} ${
      fmt(height)
    }" role="img" aria-label="CDの著作権表示">`,
    `<g fill="${fill}"${contentTransform}>`,
    noticePaths,
    dateBox,
    datePath,
    markPath,
    metaPath,
    `</g>`,
    `</svg>`,
  ].join("\n");
}

export function createDiscCircularPreviewSvg(
  input: CopyrightInput,
  font: LoadedFont,
): string {
  const normalized = normalizeInput(input);
  const fill = normalized.color === "black" ? "#111111" : "#ffffff";
  const discDiameter = 120 * 72 / 25.4;
  const discRadius = discDiameter / 2;
  const center = discRadius + 8;
  const textRadius = normalized.discTextRadiusMm * 72 / 25.4;
  const notice = normalized.notice
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
  const meta = `${formatCatalogNumber(normalized)} / ${normalized.audioSpec}`;
  const releaseYear = copyrightYearFromReleaseDate(normalized.releaseDate);
  const size = center * 2;
  const circularPaths = circularInlineToPaths(
    font,
    [
      { type: "text", text: `${notice} ` },
      {
        type: "date",
        text: normalized.releaseDate,
        offsetX: normalized.dateBoxOffsetXPt,
        offsetY: normalized.dateBoxOffsetYPt,
        widthOffset: normalized.dateBoxWidthOffsetPt,
        heightOffset: normalized.dateBoxHeightOffsetPt,
      },
      { type: "text", text: " " },
      { type: "market", value: normalized.marketMark },
      { type: "rental", enabled: normalized.rentalProhibited },
      { type: "text", text: ` ${meta} ` },
      { type: "copyright" },
      {
        type: "text",
        text: ` ${releaseYear} ${normalized.labelName}${
          normalized.allRightsReserved ? " All rights reserved." : ""
        }`,
      },
    ],
    center,
    center,
    textRadius,
    normalized.fontSizePt,
    normalized.outlineStrokeWidthPt,
    fill,
    normalized.letterSpacingPt,
  );

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(size)}pt" height="${
      fmt(size)
    }pt" viewBox="0 0 ${fmt(size)} ${
      fmt(size)
    }" role="img" aria-label="CDの円形著作権表示プレビュー">`,
    `<g fill="${fill}">`,
    circularPaths,
    `</g>`,
    `</svg>`,
  ].join("\n");
}

function normalizeInput(input: CopyrightInput): CopyrightInput {
  const legacyCatalog = typeof input.catalogManagementId === "string"
    ? undefined
    : splitLegacyCatalogNumber(input.catalogNumber);
  const catalogManagementId = normalizeTextField(
    input.catalogManagementId ?? legacyCatalog?.managementId,
    defaultInput.catalogManagementId,
    { maxLength: MAX_FIELD_LENGTH, fieldName: "catalogManagementId" },
  ).replace(/-+$/, "");
  return {
    notice: normalizeTextField(input.notice, defaultInput.notice, {
      maxLength: MAX_NOTICE_LENGTH,
      multiline: true,
      fieldName: "notice",
    }),
    releaseDate: normalizeTextField(
      input.releaseDate,
      defaultInput.releaseDate,
      {
        maxLength: MAX_FIELD_LENGTH,
        fieldName: "releaseDate",
      },
    ),
    catalogManagementId,
    catalogNumber: normalizeTextField(
      legacyCatalog?.number ?? input.catalogNumber,
      defaultInput.catalogNumber,
      {
        maxLength: MAX_FIELD_LENGTH,
        fieldName: "catalogNumber",
      },
    ),
    audioSpec: normalizeTextField(input.audioSpec, defaultInput.audioSpec, {
      maxLength: MAX_FIELD_LENGTH,
      fieldName: "audioSpec",
    }),
    marketMark: normalizeMarketMark(input.marketMark),
    rentalProhibited: input.rentalProhibited === true,
    labelName: normalizeTextField(input.labelName, defaultInput.labelName, {
      maxLength: MAX_FIELD_LENGTH,
      fieldName: "labelName",
    }),
    allRightsReserved: input.allRightsReserved === true,
    fontName: normalizeTextField(input.fontName, defaultInput.fontName, {
      maxLength: MAX_FIELD_LENGTH,
      fieldName: "fontName",
    }),
    fontSizePt: clampNumber(input.fontSizePt, 3, 24, defaultInput.fontSizePt),
    letterSpacingPt: clampNumber(
      input.letterSpacingPt,
      -2,
      8,
      defaultInput.letterSpacingPt,
    ),
    textAlign: normalizeTextAlign(input.textAlign),
    textOffsetXPt: clampNumber(
      input.textOffsetXPt,
      -1000,
      1000,
      defaultInput.textOffsetXPt,
    ),
    textOffsetYPt: clampNumber(
      input.textOffsetYPt,
      -1000,
      1000,
      defaultInput.textOffsetYPt,
    ),
    dateBoxOffsetXPt: clampNumber(
      input.dateBoxOffsetXPt,
      -20,
      20,
      defaultInput.dateBoxOffsetXPt,
    ),
    dateBoxOffsetYPt: clampNumber(
      input.dateBoxOffsetYPt,
      -20,
      20,
      defaultInput.dateBoxOffsetYPt,
    ),
    dateBoxWidthOffsetPt: clampNumber(
      input.dateBoxWidthOffsetPt,
      -20,
      40,
      defaultInput.dateBoxWidthOffsetPt,
    ),
    dateBoxHeightOffsetPt: clampNumber(
      input.dateBoxHeightOffsetPt,
      -20,
      40,
      defaultInput.dateBoxHeightOffsetPt,
    ),
    outlineStrokeWidthPt: clampNumber(
      input.outlineStrokeWidthPt,
      0.05,
      3,
      defaultInput.outlineStrokeWidthPt,
    ),
    discTextRadiusMm: clampNumber(
      input.discTextRadiusMm ?? defaultInput.discTextRadiusMm,
      18,
      58,
      defaultInput.discTextRadiusMm ?? 47,
    ),
    color: input.color === "black" ? "black" : "white",
  };
}

function formatCatalogNumber(input: CopyrightInput): string {
  return [input.catalogManagementId, input.catalogNumber].filter(Boolean).join(
    "-",
  );
}

function splitLegacyCatalogNumber(
  value: unknown,
): { managementId: string; number: string } | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^(.*?)(\d+)$/.exec(value.trim());
  return match ? { managementId: match[1], number: match[2] } : undefined;
}

function normalizeTextField(
  value: unknown,
  fallback: string,
  options: { maxLength: number; fieldName: string; multiline?: boolean },
): string {
  if (typeof value !== "string") return fallback;
  const withoutControls = value.replace(
    options.multiline
      ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
      : /[\u0000-\u001f\u007f]/g,
    "",
  );
  const normalized = withoutControls.trim();
  if (!normalized) return fallback;
  if (normalized.length > options.maxLength) {
    throw new Error(`${options.fieldName} is too long.`);
  }
  return normalized;
}

function normalizeMarketMark(value: unknown): MarketMark {
  return value === "domestic" || value === "foreign" ? value : "none";
}

function normalizeTextAlign(value: unknown): TextAlign {
  return value === "center" || value === "right" ? value : "left";
}

function alignedX(
  leftX: number,
  blockWidth: number,
  lineWidth: number,
  align: TextAlign,
): number {
  if (align === "right") return leftX + Math.max(0, blockWidth - lineWidth);
  if (align === "center") {
    return leftX + Math.max(0, blockWidth - lineWidth) / 2;
  }
  return leftX;
}

function createMarketMarkPaths(
  font: fontkit.Font,
  value: MarketMark,
  x: number,
  dateBoxY: number,
  dateBoxHeight: number,
  fontSize: number,
  strokeWidth: number,
  fill: string,
): { path: string; x: number; width: number } {
  const letter = value === "domestic" ? "L" : value === "foreign" ? "Y" : "";
  if (!letter) return { path: "", x, width: 0 };

  const diameter = fontSize * 1.12;
  const y = dateBoxY + (dateBoxHeight - diameter) / 2;
  const letterSize = fontSize * 0.72;
  const letterPlacement = centeredGlyphPlacement(
    font,
    letter,
    x + diameter / 2,
    y + diameter / 2,
    letterSize,
  );
  const circle = fillPathElement(
    outlineCirclePath(
      x + diameter / 2,
      y + diameter / 2,
      diameter / 2,
      strokeWidth,
    ),
    fill,
  );
  const letterPath = textToPaths(
    font,
    letter,
    letterPlacement.x,
    letterPlacement.baselineY,
    letterSize,
    fill,
  );

  return {
    path: [circle, letterPath].join("\n"),
    x,
    width: diameter,
  };
}

function createRentalProhibitionMarkPath(
  enabled: boolean,
  x: number,
  dateBoxY: number,
  dateBoxHeight: number,
  fontSize: number,
  strokeWidth: number,
  stroke: string,
): { path: string; x: number; width: number } {
  if (!enabled) return { path: "", x, width: 0 };

  const diameter = fontSize * 1.12;
  const y = dateBoxY + (dateBoxHeight - diameter) / 2;
  const cx = x + diameter / 2;
  const cy = y + diameter / 2;
  const radius = diameter / 2;
  const crossRadius = radius / Math.SQRT2;
  const cross = [
    `M${fmt(cx - crossRadius)} ${fmt(cy - crossRadius)}`,
    `L${fmt(cx + crossRadius)} ${fmt(cy + crossRadius)}`,
    `M${fmt(cx + crossRadius)} ${fmt(cy - crossRadius)}`,
    `L${fmt(cx - crossRadius)} ${fmt(cy + crossRadius)}`,
  ].join("");
  const circle = fillPathElement(
    outlineCirclePath(cx, cy, radius, strokeWidth),
    stroke,
  );
  const crossPath = fillPathElement(
    filledCrossPath(cx, cy, crossRadius, strokeWidth),
    stroke,
  );

  return {
    path: [circle, crossPath].join("\n"),
    x,
    width: diameter,
  };
}

function createCopyrightMarkPath(
  font: fontkit.Font,
  x: number,
  baselineY: number,
  fontSize: number,
  strokeWidth: number,
  fill: string,
): { path: string; width: number } {
  const diameter = fontSize * 0.82;
  const radius = diameter / 2;
  const cx = x + radius;
  const cy = baselineY - fontSize * 0.36;
  const letterSize = fontSize * 0.5;
  const letterPlacement = centeredGlyphPlacement(
    font,
    "C",
    cx,
    cy,
    letterSize,
  );
  const circle = fillPathElement(
    outlineCirclePath(cx, cy, radius, strokeWidth),
    fill,
  );
  const letter = textToPaths(
    font,
    "C",
    letterPlacement.x,
    letterPlacement.baselineY,
    letterSize,
    fill,
  );

  return {
    path: [circle, letter].join("\n"),
    width: diameter,
  };
}

/**
 * 光学的な中央に使う、重心の効かせ具合（0 = 外接矩形の中心、1 = 面積重心）。
 * 外接矩形の中心だけだと、「C」は開口部のぶん左に、「L」は縦棒のぶん左下に、「Y」は上に、
 * 見た目の重さが寄る。その偏りを、フォントごとの輪郭から求めて、半分だけ打ち消す。
 */
const OPTICAL_WEIGHT_X = 0.2;
const OPTICAL_WEIGHT_Y = 0.5;
/**
 * 「C」だけは横方向を逆向きに補正する。右側が開いていて、終端が丸みの外側まで届かないので、
 * 外接矩形の中心を円の中心に置くと、丸み（見た目の円）が右に寄って見える。
 * そこで、開口部で欠けた分の半分ほど、左へ寄せる（重心と外接矩形の差に、負の重みをかける）。
 */
const OPTICAL_WEIGHT_X_ROUND_OPEN = -0.5;
/** 重心と外接矩形の中心の差の上限（字の幅・高さに対する割合）。 */
const MAX_CENTROID_SHIFT = 0.2;

/** 輪郭から、外接矩形の中心と面積重心を求める（フォント単位、Y は上向き）。 */
export function glyphInkCenters(glyph: fontkit.Glyph): {
  box: { x: number; y: number };
  centroid: { x: number; y: number };
} | undefined {
  const commands = (glyph.path as unknown as {
    commands?: Array<{ command: string; args: number[] }>;
  }).commands;
  if (!commands?.length) return undefined;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let area = 0, sumX = 0, sumY = 0;
  let startX = 0, startY = 0, lastX = 0, lastY = 0;
  const addPoint = (x: number, y: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  // 線分 (last → x, y) の、原点まわりの面積項を足す（符号つきなので、穴は自動で引かれる）。
  const lineTo = (x: number, y: number) => {
    const cross = lastX * y - x * lastY;
    area += cross / 2;
    sumX += (lastX + x) * cross / 6;
    sumY += (lastY + y) * cross / 6;
    addPoint(x, y);
    lastX = x;
    lastY = y;
  };
  const STEPS = 12;
  let open = false; // 開いている輪郭があるか（最初の moveTo の前に、原点を点として数えないため）
  for (const { command, args } of commands) {
    if (command === "moveTo") {
      if (open) lineTo(startX, startY); // 前の輪郭を閉じる
      open = true;
      [startX, startY] = args as [number, number];
      lastX = startX;
      lastY = startY;
      addPoint(startX, startY);
    } else if (command === "lineTo") {
      lineTo(args[0], args[1]);
    } else if (command === "quadraticCurveTo") {
      const [x0, y0] = [lastX, lastY];
      for (let i = 1; i <= STEPS; i++) {
        const t = i / STEPS, u = 1 - t;
        lineTo(
          u * u * x0 + 2 * u * t * args[0] + t * t * args[2],
          u * u * y0 + 2 * u * t * args[1] + t * t * args[3],
        );
      }
    } else if (command === "bezierCurveTo") {
      const [x0, y0] = [lastX, lastY];
      for (let i = 1; i <= STEPS; i++) {
        const t = i / STEPS, u = 1 - t;
        lineTo(
          u ** 3 * x0 + 3 * u * u * t * args[0] + 3 * u * t * t * args[2] + t ** 3 * args[4],
          u ** 3 * y0 + 3 * u * u * t * args[1] + 3 * u * t * t * args[3] + t ** 3 * args[5],
        );
      }
    } else if (command === "closePath") {
      lineTo(startX, startY);
    }
  }
  if (open) lineTo(startX, startY);
  if (!Number.isFinite(minX)) return undefined;

  const width = maxX - minX, height = maxY - minY;
  const box = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  // 輪郭の向きが不揃い・重なりだらけ等で、面積が外接矩形に対して不自然なフォントは、重心を信用しない。
  const coverage = Math.abs(area) / Math.max(1e-6, width * height);
  if (!(coverage > 0.03 && coverage <= 1)) return { box, centroid: box };
  // 極端なフォントでも暴れないよう、重心と中心の差は、字の大きさの一定割合までに抑える。
  const limit = (value: number, size: number) =>
    Math.max(-size * MAX_CENTROID_SHIFT, Math.min(size * MAX_CENTROID_SHIFT, value));
  return {
    box,
    centroid: {
      x: box.x + limit(sumX / area - box.x, width),
      y: box.y + limit(sumY / area - box.y, height),
    },
  };
}

function centeredGlyphPlacement(
  font: fontkit.Font,
  text: string,
  centerX: number,
  centerY: number,
  fontSize: number,
): { x: number; baselineY: number } {
  const scale = fontSize / font.unitsPerEm;
  const run = font.layout(text);
  const glyph = run.glyphs[0];
  const centers = glyph ? glyphInkCenters(glyph) : undefined;
  if (!centers) {
    const width = measureText(font, text, fontSize);
    return {
      x: centerX - width / 2,
      baselineY: centerY + fontSize * 0.36,
    };
  }

  const { box, centroid } = centers;
  // 描画（textToPaths）は GPOS の位置調整も反映するので、中央合わせにも同じ値を足す。
  const position = run.positions[0];
  const weightX = text === "C" ? OPTICAL_WEIGHT_X_ROUND_OPEN : OPTICAL_WEIGHT_X;
  const opticalX = box.x + (centroid.x - box.x) * weightX +
    (position?.xOffset ?? 0);
  const opticalY = box.y + (centroid.y - box.y) * OPTICAL_WEIGHT_Y +
    (position?.yOffset ?? 0);
  return {
    x: centerX - opticalX * scale,
    baselineY: centerY + opticalY * scale,
  };
}

function clampNumber(
  value: number,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function copyrightYearFromReleaseDate(releaseDate: string): string {
  return releaseDate.match(/\d{4}/)?.[0] ?? new Date().getFullYear().toString();
}

function measureText(
  font: fontkit.Font,
  text: string,
  fontSize: number,
  letterSpacingPt = 0,
): number {
  const scale = fontSize / font.unitsPerEm;
  const run = font.layout(text);
  const advance = run.positions.reduce(
    (sum, position) => sum + position.xAdvance,
    0,
  ) * scale;
  return advance + Math.max(0, run.glyphs.length - 1) * letterSpacingPt;
}

function textToPaths(
  font: fontkit.Font,
  text: string,
  x: number,
  baselineY: number,
  fontSize: number,
  fill: string,
  letterSpacingPt = 0,
): string {
  const scale = fontSize / font.unitsPerEm;
  const run = font.layout(text);
  let cursorX = 0;
  let cursorY = 0;
  const paths: string[] = [];

  run.glyphs.forEach((glyph, index) => {
    const position = run.positions[index];
    const d = glyph.path.toSVG();
    if (d) {
      const tx = x + (cursorX + position.xOffset) * scale;
      const ty = baselineY - (cursorY + position.yOffset) * scale;
      paths.push(
        `<path d="${escapeAttribute(d)}" transform="matrix(${fmtScale(scale)} 0 0 ${
          fmtScale(-scale)
        } ${fmt(tx)} ${fmt(ty)})" fill="${fill}"/>`,
      );
    }
    cursorX += position.xAdvance;
    cursorX += letterSpacingPt / scale;
    cursorY += position.yAdvance;
  });

  return paths.join("\n");
}

type CircularInlineSegment =
  | { type: "text"; text: string }
  | {
    type: "date";
    text: string;
    offsetX: number;
    offsetY: number;
    widthOffset: number;
    heightOffset: number;
  }
  | { type: "market"; value: MarketMark }
  | { type: "rental"; enabled: boolean }
  | { type: "copyright" };

function circularInlineToPaths(
  font: fontkit.Font,
  segments: CircularInlineSegment[],
  centerX: number,
  centerY: number,
  radius: number,
  fontSize: number,
  strokeWidth: number,
  fill: string,
  letterSpacingPt = 0,
): string {
  const measuredSegments = segments
    .map((segment) => ({
      segment,
      width: circularSegmentWidth(font, segment, fontSize, letterSpacingPt),
    }))
    .filter((item) => item.width > 0);
  const totalWidth = measuredSegments.reduce(
    (sum, item) => sum + item.width,
    0,
  );
  const startX = -totalWidth / 2;
  const paths: string[] = [];
  let cursorX = 0;

  for (const item of measuredSegments) {
    const segmentX = startX + cursorX;
    if (item.segment.type === "text") {
      paths.push(
        circularTextSegmentToWarpedPaths(
          font,
          item.segment.text,
          segmentX,
          centerX,
          centerY,
          radius,
          fontSize,
          fill,
          letterSpacingPt,
        ),
      );
    } else {
      paths.push(
        item.segment.type === "date"
          ? circularDateToPaths(
            font,
            item.segment,
            segmentX,
            centerX,
            centerY,
            radius,
            fontSize,
            strokeWidth,
            fill,
            letterSpacingPt,
          )
          : circularSymbolToPaths(
            font,
            item.segment,
            segmentX + item.width / 2,
            centerX,
            centerY,
            radius,
            fontSize,
            strokeWidth,
            fill,
            letterSpacingPt,
          ),
      );
    }
    cursorX += item.width;
  }

  return paths.filter(Boolean).join("\n");
}

function circularSegmentWidth(
  font: fontkit.Font,
  segment: CircularInlineSegment,
  fontSize: number,
  letterSpacingPt: number,
): number {
  if (segment.type === "text") {
    return measureText(font, segment.text, fontSize, letterSpacingPt);
  }
  if (segment.type === "date") {
    return measureText(font, segment.text, fontSize, letterSpacingPt) + 2.8 +
      segment.widthOffset +
      Math.abs(segment.offsetX) +
      fontSize * 0.24;
  }
  if (segment.type === "market") {
    return segment.value === "none" ? 0 : fontSize * 1.12 + fontSize * 0.24;
  }
  if (segment.type === "rental") {
    return segment.enabled ? fontSize * 1.12 + fontSize * 0.24 : 0;
  }
  return fontSize * 0.82;
}

function circularTextSegmentToWarpedPaths(
  font: fontkit.Font,
  text: string,
  startX: number,
  centerX: number,
  centerY: number,
  radius: number,
  fontSize: number,
  fill: string,
  letterSpacingPt = 0,
): string {
  const scale = fontSize / font.unitsPerEm;
  const run = font.layout(text);
  let cursorX = 0;
  let cursorY = 0;
  const paths: string[] = [];

  run.glyphs.forEach((glyph, index) => {
    const position = run.positions[index];
    const d = warpedGlyphPath(
      glyph,
      startX + cursorX + position.xOffset * scale,
      -(cursorY + position.yOffset) * scale,
      centerX,
      centerY,
      radius,
      scale,
    );
    if (d) {
      paths.push(`<path d="${escapeAttribute(d)}" fill="${fill}"/>`);
    }
    cursorX += position.xAdvance * scale;
    cursorX += letterSpacingPt;
    cursorY += position.yAdvance * scale;
  });

  return paths.join("\n");
}

function circularDateToPaths(
  font: fontkit.Font,
  segment: Extract<CircularInlineSegment, { type: "date" }>,
  segmentX: number,
  centerX: number,
  centerY: number,
  radius: number,
  fontSize: number,
  strokeWidth: number,
  fill: string,
  letterSpacingPt: number,
): string {
  const dateWidth = Math.max(
    1,
    measureText(font, segment.text, fontSize, letterSpacingPt) + 2.8 +
      segment.widthOffset,
  );
  const boxHeight = Math.max(1, fontSize + 1.3 + segment.heightOffset);
  const boxX = segmentX + segment.offsetX;
  const boxY = -fontSize - 0.85 + segment.offsetY;
  const textX = segmentX + 1.4;
  const textPaths = circularTextSegmentToWarpedPaths(
    font,
    segment.text,
    textX,
    centerX,
    centerY,
    radius,
    fontSize,
    fill,
    letterSpacingPt,
  );

  return [
    fillPathElement(
      outlinePolygonPath(
        warpedRectanglePoints(
          boxX,
          boxY,
          dateWidth,
          boxHeight,
          centerX,
          centerY,
          radius,
        ),
        strokeWidth,
      ),
      fill,
    ),
    textPaths,
  ].join("\n");
}

function warpedRectanglePoints(
  x: number,
  y: number,
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  radius: number,
): Array<{ x: number; y: number }> {
  const steps = Math.max(8, Math.ceil(width / 2));
  const top: Array<{ x: number; y: number }> = [];
  const bottom: Array<{ x: number; y: number }> = [];

  for (let index = 0; index <= steps; index++) {
    const t = index / steps;
    const px = x + width * t;
    top.push(warpTextPoint(px, y, centerX, centerY, radius));
    bottom.push(warpTextPoint(px, y + height, centerX, centerY, radius));
  }

  return [...top, ...bottom.toReversed()];
}

function circularSymbolToPaths(
  font: fontkit.Font,
  segment: Exclude<CircularInlineSegment, { type: "text" }>,
  textX: number,
  centerX: number,
  centerY: number,
  radius: number,
  fontSize: number,
  strokeWidth: number,
  fill: string,
  letterSpacingPt: number,
): string {
  const localPath = circularSymbolLocalPath(
    font,
    segment,
    fontSize,
    strokeWidth,
    fill,
    letterSpacingPt,
  );
  if (!localPath) return "";

  const angle = -Math.PI / 2 + textX / radius;
  const tangent = angle + Math.PI / 2;
  const tangentX = Math.cos(tangent);
  const tangentY = Math.sin(tangent);
  const normalX = Math.cos(angle);
  const normalY = Math.sin(angle);
  const pointX = centerX + normalX * radius;
  const pointY = centerY + normalY * radius;

  return `<g transform="matrix(${fmt(tangentX)} ${fmt(tangentY)} ${
    fmt(-normalX)
  } ${fmt(-normalY)} ${fmt(pointX)} ${fmt(pointY)})">${localPath}</g>`;
}

function circularSymbolLocalPath(
  font: fontkit.Font,
  segment: Exclude<CircularInlineSegment, { type: "text" }>,
  fontSize: number,
  strokeWidth: number,
  fill: string,
  letterSpacingPt: number,
): string {
  if (segment.type === "date") {
    const dateWidth =
      measureText(font, segment.text, fontSize, letterSpacingPt) +
      2.8;
    const boxHeight = fontSize + 1.3;
    const boxX = -dateWidth / 2;
    const boxY = -fontSize - 0.85;
    const dateX = boxX + 1.4;
    const dateY = 0;
    return [
      fillPathElement(
        outlineRectanglePath(boxX, boxY, dateWidth, boxHeight, strokeWidth),
        fill,
      ),
      textToPaths(
        font,
        segment.text,
        dateX,
        dateY,
        fontSize,
        fill,
        letterSpacingPt,
      ),
    ].join("\n");
  }

  if (segment.type === "market") {
    const letter = segment.value === "domestic"
      ? "L"
      : segment.value === "foreign"
      ? "Y"
      : "";
    if (!letter) return "";
    const diameter = fontSize * 1.12;
    const centerY = -fontSize * 0.34;
    const letterSize = fontSize * 0.72;
    const letterPlacement = centeredGlyphPlacement(
      font,
      letter,
      0,
      centerY,
      letterSize,
    );
    return [
      fillPathElement(
        outlineCirclePath(0, centerY, diameter / 2, strokeWidth),
        fill,
      ),
      textToPaths(
        font,
        letter,
        letterPlacement.x,
        letterPlacement.baselineY,
        letterSize,
        fill,
      ),
    ].join("\n");
  }

  if (segment.type === "rental") {
    if (!segment.enabled) return "";
    const diameter = fontSize * 1.12;
    const centerY = -fontSize * 0.34;
    const radius = diameter / 2;
    const crossRadius = radius / Math.SQRT2;
    const cross = [
      `M${fmt(-crossRadius)} ${fmt(centerY - crossRadius)}`,
      `L${fmt(crossRadius)} ${fmt(centerY + crossRadius)}`,
      `M${fmt(crossRadius)} ${fmt(centerY - crossRadius)}`,
      `L${fmt(-crossRadius)} ${fmt(centerY + crossRadius)}`,
    ].join("");
    return [
      fillPathElement(outlineCirclePath(0, centerY, radius, strokeWidth), fill),
      fillPathElement(
        filledCrossPath(0, centerY, crossRadius, strokeWidth),
        fill,
      ),
    ].join("\n");
  }

  const diameter = fontSize * 0.82;
  const centerY = -fontSize * 0.36;
  const letterSize = fontSize * 0.5;
  const letterPlacement = centeredGlyphPlacement(
    font,
    "C",
    0,
    centerY,
    letterSize,
  );
  return [
    fillPathElement(
      outlineCirclePath(0, centerY, diameter / 2, strokeWidth),
      fill,
    ),
    textToPaths(
      font,
      "C",
      letterPlacement.x,
      letterPlacement.baselineY,
      letterSize,
      fill,
    ),
  ].join("\n");
}

function warpedGlyphPath(
  glyph: fontkit.Glyph,
  baseX: number,
  baseY: number,
  centerX: number,
  centerY: number,
  radius: number,
  scale: number,
): string {
  const path = glyph.path as unknown as {
    commands: Array<Record<string, unknown>>;
  };
  const commands = path.commands;
  const parts: string[] = [];

  for (const command of commands) {
    const type = command.command as string | undefined;
    const args = Array.isArray(command.args) ? command.args as number[] : [];
    if (type === "moveTo") {
      const point = warpTextPoint(
        baseX + args[0] * scale,
        baseY - args[1] * scale,
        centerX,
        centerY,
        radius,
      );
      parts.push(`M${fmt(point.x)} ${fmt(point.y)}`);
    } else if (type === "lineTo") {
      const point = warpTextPoint(
        baseX + args[0] * scale,
        baseY - args[1] * scale,
        centerX,
        centerY,
        radius,
      );
      parts.push(`L${fmt(point.x)} ${fmt(point.y)}`);
    } else if (type === "quadraticCurveTo") {
      const control = warpTextPoint(
        baseX + args[0] * scale,
        baseY - args[1] * scale,
        centerX,
        centerY,
        radius,
      );
      const point = warpTextPoint(
        baseX + args[2] * scale,
        baseY - args[3] * scale,
        centerX,
        centerY,
        radius,
      );
      parts.push(
        `Q${fmt(control.x)} ${fmt(control.y)} ${fmt(point.x)} ${fmt(point.y)}`,
      );
    } else if (type === "bezierCurveTo") {
      const control1 = warpTextPoint(
        baseX + args[0] * scale,
        baseY - args[1] * scale,
        centerX,
        centerY,
        radius,
      );
      const control2 = warpTextPoint(
        baseX + args[2] * scale,
        baseY - args[3] * scale,
        centerX,
        centerY,
        radius,
      );
      const point = warpTextPoint(
        baseX + args[4] * scale,
        baseY - args[5] * scale,
        centerX,
        centerY,
        radius,
      );
      parts.push(
        `C${fmt(control1.x)} ${fmt(control1.y)} ${fmt(control2.x)} ${
          fmt(control2.y)
        } ${fmt(point.x)} ${fmt(point.y)}`,
      );
    } else if (type === "closePath") {
      parts.push("Z");
    }
  }

  return parts.join("");
}

function warpTextPoint(
  textX: number,
  textY: number,
  centerX: number,
  centerY: number,
  radius: number,
): { x: number; y: number } {
  const angle = -Math.PI / 2 + textX / radius;
  const warpedRadius = radius - textY;
  return {
    x: centerX + Math.cos(angle) * warpedRadius,
    y: centerY + Math.sin(angle) * warpedRadius,
  };
}

function rectanglePath(
  x: number,
  y: number,
  width: number,
  height: number,
): string {
  return [
    `M${fmt(x)} ${fmt(y)}`,
    `H${fmt(x + width)}`,
    `V${fmt(y + height)}`,
    `H${fmt(x)}`,
    "Z",
  ].join("");
}

function circlePath(cx: number, cy: number, r: number): string {
  return [
    `M${fmt(cx - r)} ${fmt(cy)}`,
    `a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(r * 2)} 0`,
    `a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-r * 2)} 0`,
  ].join("");
}

function outlineRectanglePath(
  x: number,
  y: number,
  width: number,
  height: number,
  strokeWidth: number,
): string {
  const inset = Math.min(strokeWidth / 2, width / 2, height / 2);
  return `${rectanglePath(x, y, width, height)}${
    rectanglePath(
      x + inset,
      y + inset,
      Math.max(0, width - inset * 2),
      Math.max(0, height - inset * 2),
    )
  }`;
}

function outlineCirclePath(
  cx: number,
  cy: number,
  radius: number,
  strokeWidth: number,
): string {
  const innerRadius = Math.max(0, radius - strokeWidth / 2);
  return `${circlePath(cx, cy, radius)}${
    innerRadius > 0 ? circlePath(cx, cy, innerRadius) : ""
  }`;
}

function outlinePolygonPath(
  points: Array<{ x: number; y: number }>,
  strokeWidth: number,
): string {
  if (points.length < 3) return "";
  const halfWidth = strokeWidth / 2;
  return `${polygonPath(offsetPolygon(points, halfWidth))}${
    polygonPath(
      offsetPolygon(points, -halfWidth),
    )
  }`;
}

function offsetPolygon(
  points: Array<{ x: number; y: number }>,
  distance: number,
): Array<{ x: number; y: number }> {
  const area = points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0) / 2;
  const result: Array<{ x: number; y: number }> = [];

  for (let index = 0; index < points.length; index++) {
    const previous = points[(index + points.length - 1) % points.length];
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const previousLine = offsetLine(previous, current, distance, area);
    const nextLine = offsetLine(current, next, distance, area);
    result.push(lineIntersection(previousLine, nextLine) ?? current);
  }
  return result;
}

function offsetLine(
  start: { x: number; y: number },
  end: { x: number; y: number },
  distance: number,
  area: number,
): [{ x: number; y: number }, { x: number; y: number }] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const side = area >= 0 ? 1 : -1;
  const nx = side * dy / length * distance;
  const ny = side * -dx / length * distance;
  return [
    { x: start.x + nx, y: start.y + ny },
    { x: end.x + nx, y: end.y + ny },
  ];
}

function lineIntersection(
  first: [{ x: number; y: number }, { x: number; y: number }],
  second: [{ x: number; y: number }, { x: number; y: number }],
): { x: number; y: number } | undefined {
  const [a, b] = first;
  const [c, d] = second;
  const denominator = (a.x - b.x) * (c.y - d.y) -
    (a.y - b.y) * (c.x - d.x);
  if (Math.abs(denominator) < 1e-8) return undefined;
  const factor = a.x * b.y - a.y * b.x;
  const other = c.x * d.y - c.y * d.x;
  return {
    x: (factor * (c.x - d.x) - (a.x - b.x) * other) / denominator,
    y: (factor * (c.y - d.y) - (a.y - b.y) * other) / denominator,
  };
}

function polygonPath(points: Array<{ x: number; y: number }>): string {
  return `${
    points.map((point, index) =>
      `${index === 0 ? "M" : "L"}${fmt(point.x)} ${fmt(point.y)}`
    ).join("")
  }Z`;
}

/**
 * 太さ strokeWidth の「×」を、重ならない 1 つの 12 角形として作る。
 * 棒 2 本を重ねると、evenodd（偶奇）塗りでは、重なる中央が抜けてしまう。
 */
function filledCrossPath(
  cx: number,
  cy: number,
  halfLength: number,
  strokeWidth: number,
): string {
  const half = strokeWidth / 2;
  const points: Array<{ x: number; y: number }> = [];
  for (let arm = 0; arm < 4; arm++) {
    const angle = Math.PI / 4 + arm * Math.PI / 2;
    const [ex, ey] = [Math.cos(angle), Math.sin(angle)]; // 腕の向き
    const [tx, ty] = [-ey, ex]; // 腕に垂直な向き
    // 腕の先端の両角（角度が増える順）。
    points.push({
      x: cx + ex * halfLength - tx * half,
      y: cy + ey * halfLength - ty * half,
    });
    points.push({
      x: cx + ex * halfLength + tx * half,
      y: cy + ey * halfLength + ty * half,
    });
    // 次の腕との間の、内側の角（上下左右の軸の上、中心から half×√2）。
    const inner = angle + Math.PI / 4;
    points.push({
      x: cx + Math.cos(inner) * half * Math.SQRT2,
      y: cy + Math.sin(inner) * half * Math.SQRT2,
    });
  }
  return polygonPath(points);
}

function fillPathElement(d: string, fill: string): string {
  return `<path d="${escapeAttribute(d)}" fill="${fill}" fill-rule="evenodd"/>`;
}

function fmt(value: number): string {
  return Number(value.toFixed(3)).toString();
}

/** フォント単位 → pt の縮尺。0.0025 のような小さい値を 3 桁で丸めると、文字が 2 割も大きくなるので、有効桁で出す。 */
function fmtScale(value: number): string {
  return Number(value.toPrecision(8)).toString();
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
