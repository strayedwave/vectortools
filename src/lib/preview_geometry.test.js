import { test } from "vitest";
import {
  boundsToViewBox,
  panForZoomAtPoint,
  snappedZoom,
  svgPointFromPointer,
  zoomedViewBounds,
} from "./preview_geometry.js";

function near(actual, expected) {
  if (Math.abs(actual - expected) > 1e-9) {
    throw new Error(`Expected ${expected}, received ${actual}`);
  }
}

test("zoom limits and quarter-step snapping", () => {
  near(snappedZoom(0.01), 0.25);
  near(snappedZoom(100), 8);
  near(snappedZoom(1.23), 1.25);
  near(snappedZoom(1.17), 1.17);
  near(snappedZoom(NaN), 1);
  near(snappedZoom(100, 0.5, 4), 4);
});

test("nonzero origin and pan remain centered when zooming", () => {
  const base = { x: -30, y: 20, width: 400, height: 200 };
  const bounds = zoomedViewBounds(base, 2, { x: 12, y: -8 });
  near(bounds.x, 82);
  near(bounds.y, 62);
  near(bounds.width, 200);
  near(bounds.height, 100);
  if (boundsToViewBox(bounds) !== "82 62 200 100") throw new Error("viewBox");
});

test("wheel zoom keeps the pointer at the same viewport position", () => {
  const base = { x: -40, y: 13, width: 300, height: 120 };
  const current = zoomedViewBounds(base, 1.5, { x: 20, y: -10 });
  for (const ratio of [0, 0.25, 0.5, 1]) {
    const point = {
      x: current.x + current.width * ratio,
      y: current.y + current.height * ratio,
    };
    const pan = panForZoomAtPoint(base, current, 3, point);
    const next = zoomedViewBounds(base, 3, pan);
    near((point.x - next.x) / next.width, ratio);
    near((point.y - next.y) / next.height, ratio);
  }
});

test("pointer conversion uses SVG transform including letterboxing", () => {
  const svg = {
    getScreenCTM: () => ({ inverse: () => ({ scale: 2, x: -80, y: -20 }) }),
    createSVGPoint: () => ({
      matrixTransform(matrix) {
        return {
          x: this.x * matrix.scale + matrix.x,
          y: this.y * matrix.scale + matrix.y,
        };
      },
    }),
  };
  const point = svgPointFromPointer(svg, { clientX: 100, clientY: 50 });
  near(point.x, 120);
  near(point.y, 80);
  if (svgPointFromPointer(null, {}) !== undefined) {
    throw new Error("missing SVG");
  }
  if (svgPointFromPointer({ getScreenCTM: () => null }, {}) !== undefined) {
    throw new Error("hidden SVG");
  }
});
