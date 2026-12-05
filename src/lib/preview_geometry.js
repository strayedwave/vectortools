// SVG coordinates are independent of a generator's units and content.
export function snappedZoom(value, min = 0.25, max = 8) {
  const clamped = Math.min(
    max,
    Math.max(min, Number.isFinite(value) ? value : 1),
  );
  const target = Math.round(clamped * 4) / 4;
  return Math.abs(clamped - target) < 0.04 ? target : clamped;
}

export function zoomedViewBounds(base, zoom, pan) {
  const width = base.width / zoom;
  const height = base.height / zoom;
  return {
    x: base.x + base.width / 2 + pan.x - width / 2,
    y: base.y + base.height / 2 + pan.y - height / 2,
    width,
    height,
  };
}

export function boundsToViewBox(bounds) {
  return [bounds.x, bounds.y, bounds.width, bounds.height]
    .map((value) => Number(value.toFixed(3))).join(" ");
}

export function panForZoomAtPoint(base, current, nextZoom, point) {
  const width = base.width / nextZoom;
  const height = base.height / nextZoom;
  return {
    x: point.x - (point.x - current.x) / current.width * width +
      width / 2 - (base.x + base.width / 2),
    y: point.y - (point.y - current.y) / current.height * height +
      height / 2 - (base.y + base.height / 2),
  };
}

export function svgPointFromPointer(svg, event) {
  if (!svg) return undefined;
  const matrix = svg.getScreenCTM();
  if (!matrix) return undefined;
  try {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(matrix.inverse());
  } catch {
    // Hidden or singular SVG transforms cannot produce usable coordinates.
    return undefined;
  }
}
