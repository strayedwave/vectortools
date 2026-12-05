import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import {
  boundsToViewBox,
  panForZoomAtPoint,
  snappedZoom,
  svgPointFromPointer,
  zoomedViewBounds,
} from "../lib/preview_geometry.js";

export { svgPointFromPointer };

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface ViewportState {
  mode: "light" | "dark";
  zoom: number;
  pan: Point;
}

type DragEvent = PointerEvent & { currentTarget: Element };
export type PointerHandlers = {
  onPointerDown: (event: DragEvent) => void;
  onPointerMove: (event: DragEvent) => void;
  onPointerUp: (event: DragEvent) => void;
  onPointerCancel: (event: DragEvent) => void;
  onLostPointerCapture: (event: DragEvent) => void;
};

interface ActiveDrag<T> {
  pointerId: number;
  target: Element;
  start: Point;
  data: T;
}

function releaseCapture<T>(drag: ActiveDrag<T> | null) {
  if (drag?.target.hasPointerCapture?.(drag.pointerId)) {
    drag.target.releasePointerCapture(drag.pointerId);
  }
}

/**
 * SVG上のポインタードラッグ。座標とデルタだけを渡し、内容・スナップ・確定は呼び出し側が決める。
 * 成功（pointerup）と中断（cancel / 捕捉喪失）は別のコールバックで通知する。
 */
export function createSvgPointerDrag<T>(options: {
  svg: () => SVGSVGElement | undefined;
  canStart?: (event: PointerEvent) => boolean;
  onStart?: (point: Point, event: PointerEvent) => T | false | void;
  onMove?: (point: Point, delta: Point, data: T, event: PointerEvent) => void;
  onEnd?: (data: T, event: PointerEvent) => void;
  onCancel?: (data: T, event: PointerEvent) => void;
}): PointerHandlers {
  let drag: ActiveDrag<T> | null = null;
  const canStart = options.canStart ?? ((event: PointerEvent) => !event.altKey);

  onSettled(() => () => {
    const current = drag;
    drag = null;
    releaseCapture(current);
  });

  function finish(event: PointerEvent, cancelled: boolean) {
    const current = drag;
    if (!current || current.pointerId !== event.pointerId) return;
    drag = null;
    releaseCapture(current);
    (cancelled ? options.onCancel : options.onEnd)?.(current.data, event);
  }

  return {
    onPointerDown(event) {
      if (drag || event.button !== 0 || !canStart(event)) return;
      const point = svgPointFromPointer(options.svg(), event);
      if (!point) return;
      const data = options.onStart?.(point, event);
      if (data === false) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag = {
        pointerId: event.pointerId,
        target: event.currentTarget,
        start: point,
        data: data as T,
      };
    },
    onPointerMove(event) {
      const current = drag;
      if (!current || current.pointerId !== event.pointerId) return;
      const point = svgPointFromPointer(options.svg(), event);
      if (!point) return;
      event.preventDefault();
      options.onMove?.(
        point,
        { x: point.x - current.start.x, y: point.y - current.start.y },
        current.data,
        event,
      );
    },
    onPointerUp: (event) => finish(event, false),
    onPointerCancel: (event) => finish(event, true),
    onLostPointerCapture: (event) => finish(event, true),
  };
}

/**
 * プレビューの表示状態（背景・倍率・パン）。ホイールはカーソル位置を中心にズームし、
 * Alt + 左ドラッグで視点を動かす。
 */
export function createPreviewViewport(options: {
  baseBounds: () => Bounds;
  /** 値が変わったとき、パンだけを戻す（倍率・背景は維持） */
  resetKey?: () => unknown;
  minZoom?: number;
  maxZoom?: number;
  initialState?: { mode?: string; zoom?: number; pan?: Partial<Point> };
}) {
  const minZoom = options.minZoom ?? 0.25;
  const maxZoom = options.maxZoom ?? 8;
  const initial = options.initialState;
  let svg: SVGSVGElement | undefined;
  let surface: HTMLElement | undefined;

  const [mode, setMode] = createSignal<"light" | "dark">(
    initial?.mode === "light" || initial?.mode === "dark" ? initial.mode : "dark",
  );
  const [view, setView] = createSignal({
    zoom: snappedZoom(
      Number.isFinite(initial?.zoom) ? initial!.zoom! : 1,
      minZoom,
      maxZoom,
    ),
    pan: {
      x: Number.isFinite(initial?.pan?.x) ? initial!.pan!.x! : 0,
      y: Number.isFinite(initial?.pan?.y) ? initial!.pan!.y! : 0,
    },
  });
  const [panning, setPanning] = createSignal(false);

  const state = createMemo<ViewportState>(() => ({
    mode: mode(),
    zoom: view().zoom,
    pan: view().pan,
  }));
  const viewBounds = createMemo(() =>
    zoomedViewBounds(options.baseBounds(), view().zoom, view().pan)
  );

  if (options.resetKey) {
    createEffect(
      () => options.resetKey!(),
      () => {
        setView((current) => ({ ...current, pan: { x: 0, y: 0 } }));
      },
      { defer: true },
    );
  }

  function changeZoom(factor: number) {
    setView((current) => ({
      ...current,
      zoom: snappedZoom(current.zoom * factor, minZoom, maxZoom),
    }));
  }

  const onWheel = (event: WheelEvent) => {
    // 操作欄は、ふだんのスクロール・入力を保つ。
    if ((event.target as Element | null)?.closest?.(".preview-overlays")) return;
    event.preventDefault();
    if (!event.deltaY || panning()) return;
    const point = svgPointFromPointer(svg, event);
    const base = options.baseBounds();
    setView((current) => {
      const zoom = snappedZoom(
        current.zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08),
        minZoom,
        maxZoom,
      );
      return {
        zoom,
        pan: point
          ? panForZoomAtPoint(
            base,
            zoomedViewBounds(base, current.zoom, current.pan),
            zoom,
            point,
          )
          : current.pan,
      };
    });
  };

  const panHandlers = createSvgPointerDrag<
    { pan: Point; start: Point; inverse: DOMMatrix }
  >({
    svg: () => svg,
    canStart: (event) => event.altKey,
    onStart(point) {
      const matrix = svg?.getScreenCTM();
      if (!matrix) return false;
      setPanning(true);
      return { pan: view().pan, start: point, inverse: matrix.inverse() };
    },
    onMove(_point, _delta, data, event) {
      // ドラッグ開始時の変換を固定する（SVGのレターボックスを含む）。
      const screen = svg!.createSVGPoint();
      screen.x = event.clientX;
      screen.y = event.clientY;
      const point = screen.matrixTransform(data.inverse);
      setView((current) => ({
        ...current,
        pan: {
          x: data.pan.x - (point.x - data.start.x),
          y: data.pan.y - (point.y - data.start.y),
        },
      }));
    },
    onEnd: () => setPanning(false),
    onCancel(data) {
      setView((current) => ({ ...current, pan: data.pan }));
      setPanning(false);
    },
  });

  return {
    /** `<svg ref={viewport.setSvg}>` */
    setSvg: (element: SVGSVGElement) => {
      svg = element;
    },
    getSvg: () => svg,
    /** `<div ref={viewport.setSurface}>`。ホイールはここで受ける（passive: false） */
    setSurface: (element: HTMLElement) => {
      surface?.removeEventListener("wheel", onWheel);
      surface = element;
      element.addEventListener("wheel", onWheel, { passive: false });
    },
    state,
    mode,
    setMode,
    zoom: () => view().zoom,
    canZoomIn: () => view().zoom < maxZoom,
    canZoomOut: () => view().zoom > minZoom,
    viewBox: createMemo(() => boundsToViewBox(viewBounds())),
    panning,
    canvasHandlers: panHandlers,
    /** 倍率を直接指定する（視点は中央に戻す）。 */
    setZoom: (value: number) =>
      setView({ zoom: snappedZoom(value, minZoom, maxZoom), pan: { x: 0, y: 0 } }),
    zoomIn: () => changeZoom(1.25),
    zoomOut: () => changeZoom(1 / 1.25),
    reset: () =>
      setView({
        zoom: snappedZoom(1, minZoom, maxZoom),
        pan: { x: 0, y: 0 },
      }),
  };
}

export type PreviewViewport = ReturnType<typeof createPreviewViewport>;
