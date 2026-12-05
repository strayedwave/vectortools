import type { JSX } from "@solidjs/web";
import {
  type Box,
  CD_LOGO_PREVIEW,
  DISC_PREVIEW,
  formatMm,
  formatNumber as n,
  JEWEL_BACK_INLAY,
  PT_PER_MM,
} from "../lib/copyright";
import { formatMessage, messages } from "../lib/messages";
import type { PointerHandlers } from "../state/viewport";

/** ジュエルケース裏面（バックインレイ）の枠。原点に固定。 */
export const JEWEL_BOX: Box = {
  x: 0,
  y: 0,
  width: JEWEL_BACK_INLAY.widthPt,
  height: JEWEL_BACK_INLAY.heightPt,
};

function MeasureLine(props: { x1: number; y1: number; x2: number; y2: number }) {
  return (
    <line
      class="measure-line"
      x1={n(props.x1)}
      y1={n(props.y1)}
      x2={n(props.x2)}
      y2={n(props.y2)}
    />
  );
}

function MeasureLabel(props: {
  x: number;
  y: number;
  anchor?: "start" | "middle";
  children: JSX.Element;
}) {
  return (
    <text class="measure-label" x={n(props.x)} y={n(props.y)} text-anchor={props.anchor ?? "middle"}>
      {props.children}
    </text>
  );
}

/** 対象の枠とバックインレイの上下左右の余白（mm）。 */
export function LinearMeasurement(props: { box: Box }) {
  const m = () => {
    const box = props.box;
    const pack = JEWEL_BOX;
    const right = box.x + box.width;
    const bottom = box.y + box.height;
    return {
      cx: box.x + box.width / 2,
      cy: box.y + box.height / 2,
      right,
      bottom,
      packRight: pack.x + pack.width,
      packBottom: pack.y + pack.height,
      left: (box.x - pack.x) / PT_PER_MM,
      rightMm: (pack.x + pack.width - right) / PT_PER_MM,
      top: (box.y - pack.y) / PT_PER_MM,
      bottomMm: (pack.y + pack.height - bottom) / PT_PER_MM,
    };
  };
  return (
    <g class="measure-overlay" aria-hidden="true">
      <MeasureLine x1={JEWEL_BOX.x} y1={m().cy} x2={props.box.x} y2={m().cy} />
      <MeasureLabel x={(JEWEL_BOX.x + props.box.x) / 2} y={m().cy - 3}>{formatMm(m().left)}</MeasureLabel>
      <MeasureLine x1={m().right} y1={m().cy} x2={m().packRight} y2={m().cy} />
      <MeasureLabel x={(m().right + m().packRight) / 2} y={m().cy - 3}>{formatMm(m().rightMm)}</MeasureLabel>
      <MeasureLine x1={m().cx} y1={JEWEL_BOX.y} x2={m().cx} y2={props.box.y} />
      <MeasureLabel x={m().cx + 3} y={(JEWEL_BOX.y + props.box.y) / 2} anchor="start">{formatMm(m().top)}</MeasureLabel>
      <MeasureLine x1={m().cx} y1={m().bottom} x2={m().cx} y2={m().packBottom} />
      <MeasureLabel x={m().cx + 3} y={(m().bottom + m().packBottom) / 2} anchor="start">{formatMm(m().bottomMm)}</MeasureLabel>
    </g>
  );
}

/** ディスク上の文字の円と、外周・中心穴までの距離（mm）。 */
export function CircularMeasurement(props: { radiusMm: number; fontSizePt: number }) {
  const m = () => {
    const center = DISC_PREVIEW.centerPt;
    const fontMm = props.fontSizePt / PT_PER_MM;
    const outerMm = props.radiusMm + fontMm * 0.75;
    const innerMm = Math.max(0, props.radiusMm - fontMm * 0.25);
    return {
      center,
      discRadius: DISC_PREVIEW.diameterMm * PT_PER_MM / 2,
      holeRadius: DISC_PREVIEW.holeRadiusMm * PT_PER_MM,
      outerPt: outerMm * PT_PER_MM,
      innerPt: innerMm * PT_PER_MM,
      outerGap: DISC_PREVIEW.diameterMm / 2 - outerMm,
      innerGap: innerMm - DISC_PREVIEW.holeRadiusMm,
    };
  };
  return (
    <g class="measure-overlay" aria-hidden="true">
      <circle
        class="measure-line"
        cx={n(m().center)}
        cy={n(m().center)}
        r={n(props.radiusMm * PT_PER_MM)}
      />
      <MeasureLine x1={m().center + m().outerPt} y1={m().center} x2={m().center + m().discRadius} y2={m().center} />
      <MeasureLabel x={m().center + (m().outerPt + m().discRadius) / 2} y={m().center - 4}>
        {formatMessage(messages.formatted.outerDistance, { distance: formatMm(m().outerGap) })}
      </MeasureLabel>
      <MeasureLine x1={m().center + m().holeRadius} y1={m().center + 11} x2={m().center + m().innerPt} y2={m().center + 11} />
      <MeasureLabel x={m().center + (m().holeRadius + m().innerPt) / 2} y={m().center + 8}>
        {formatMessage(messages.formatted.innerDistance, { distance: formatMm(m().innerGap) })}
      </MeasureLabel>
    </g>
  );
}

/** バックインレイと背（帯）のガイド。 */
export function JewelGuide() {
  return (
    <g class="jewel-guide" aria-hidden="true">
      <rect class="jewel-fill" x={0} y={0} width={n(JEWEL_BOX.width)} height={n(JEWEL_BOX.height)} />
      <rect
        class="jewel-obi"
        x={n(JEWEL_BOX.width - JEWEL_BACK_INLAY.obiWidthPt)}
        y={0}
        width={n(JEWEL_BACK_INLAY.obiWidthPt)}
        height={n(JEWEL_BOX.height)}
      />
    </g>
  );
}

/** ドラッグで動かせるCDロゴの枠。 */
export function CdLogoGuide(props: { box: Box; handlers: PointerHandlers }) {
  return (
    <g class="cd-logo-guide" aria-hidden="true" {...props.handlers}>
      <rect
        x={n(props.box.x)}
        y={n(props.box.y)}
        width={n(CD_LOGO_PREVIEW.widthPt)}
        height={n(CD_LOGO_PREVIEW.heightPt)}
      />
    </g>
  );
}

/** ディスクの外形・中心穴・印刷可能領域のガイド。 */
export function DiscGuide() {
  const c = DISC_PREVIEW.centerPt;
  const ring = (radiusMm: number) => {
    const r = radiusMm * PT_PER_MM;
    return `M ${c - r} ${c} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
  };
  return (
    <g class="disc-guide" aria-hidden="true">
      <path class="disc-area" fill-rule="evenodd" d={`${ring(60)} ${ring(DISC_PREVIEW.holeRadiusMm)}`} />
      <circle cx={c} cy={c} r={DISC_PREVIEW.diameterMm * PT_PER_MM / 2} vector-effect="non-scaling-stroke" />
      <circle cx={c} cy={c} r={DISC_PREVIEW.holeRadiusMm * PT_PER_MM} vector-effect="non-scaling-stroke" />
    </g>
  );
}
