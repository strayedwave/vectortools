export const SHAPES = [
  ["solid", "正方形"],
  ["triangle", "直角三角形"],
  ["quarter", "四分円"],
  ["semicircles", "半円2個"],
  ["arches", "半円リング2個"],
  ["leaf", "葉・レンズ"],
  ["petals", "四つ葉"],
  ["corner-star", "四隅の四分円"],
  ["circle-star", "円と星形の余白"],
  ["dots", "4個の円"],
  ["hole", "円抜きの正方形"],
  ["frame", "正方形の枠"],
  ["diamond", "菱形の枠と小菱形"],
  ["stripes", "平行ストライプ"],
  ["rings", "同心円"],
  ["quarter-rings", "同心四分円"],
].map(([id, label]) => ({ id, label }));

export const PALETTE_PRESETS = [
  ["bauhaus", "バウハウス", [
    "#e43d30",
    "#2457a7",
    "#f3c744",
    "#080808",
    "#fff6ef",
  ]],
  ["monochrome", "黒とクリーム", ["#080808", "#fff6ef"]],
  ["grayscale", "グレースケール", [
    "#171717",
    "#525252",
    "#999999",
    "#d4d4d4",
    "#ffffff",
  ]],
  ["pastel", "パステル", [
    "#f2b8c6",
    "#b9d9ed",
    "#c5dfc2",
    "#f5dfa0",
    "#fff8f0",
  ]],
  ["pastel-cool", "寒色パステル", [
    "#b6c9ec",
    "#cec1eb",
    "#addbd6",
    "#d6e5f2",
    "#f7f5fc",
  ]],
  ["earth", "アースカラー", [
    "#a75f45",
    "#c69b65",
    "#7a8665",
    "#54483f",
    "#f1e5d1",
  ]],
  ["forest", "フォレスト", [
    "#1f4b3b",
    "#50745b",
    "#90a878",
    "#c8cfa5",
    "#f1efdc",
  ]],
  ["ocean", "ブルー", [
    "#17365d",
    "#28649a",
    "#529fc8",
    "#a5d4e8",
    "#edf7fc",
  ]],
  ["sunset", "夕焼け", ["#713e5a", "#c76572", "#ec9879", "#f5c98a", "#fff0db"]],
  ["lavender", "ラベンダー", [
    "#46345e",
    "#74578d",
    "#a78cbd",
    "#d2c0e0",
    "#f5effa",
  ]],
].map(([id, label, colors]) => ({ id, label, colors }));

export const PALETTES = Object.fromEntries(
  PALETTE_PRESETS.map(({ id, colors }) => [id, colors]),
);
export const BAUHAUS_DEFAULTS = {
  algorithmVersion: 1,
  rows: 8,
  columns: 8,
  cellSize: 64,
  lineWidth: 1,
  interiorLines: 7,
  palette: PALETTES.bauhaus,
  shapes: SHAPES.map(({ id }) => id),
  seed: "bauhaus-1",
  overrides: {},
  selected: null,
};

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const integer = (v, low, high, fallback) =>
  Number.isInteger(v) && v >= low && v <= high ? v : fallback;
const shapeIds = new Set(SHAPES.map(({ id }) => id));
const clusteredShapes = new Set(["triangle", "quarter", "quarter-rings"]);
const color = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

export function normalizeBauhaus(value) {
  const v = object(value) && value.algorithmVersion === 1 ? value : {};
  const rows = integer(v.rows, 1, 32, 8);
  const columns = integer(v.columns, 1, 32, 8);
  const palette = Array.isArray(v.palette) && v.palette.length >= 2 &&
      v.palette.length <= 5 && v.palette.every(color) &&
      new Set(v.palette.map((c) => c.toLowerCase())).size >= 2
    ? v.palette.map((c) => c.toLowerCase())
    : [...PALETTES.bauhaus];
  const shapes = Array.isArray(v.shapes)
    ? SHAPES.map(({ id }) => id).filter((id) => v.shapes.includes(id))
    : [];
  const overrides = {};
  if (object(v.overrides)) {
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const key = `${row}:${col}`;
        const cell = v.overrides[key];
        if (
          object(cell) && shapeIds.has(cell.shape) &&
          [0, 90, 180, 270].includes(cell.rotation) &&
          Number.isInteger(cell.foreground) && cell.foreground >= 0 &&
          cell.foreground < palette.length &&
          Number.isInteger(cell.background) && cell.background >= 0 &&
          cell.background < palette.length &&
          palette[cell.foreground] !== palette[cell.background]
        ) {
          overrides[key] = {
            shape: cell.shape,
            rotation: cell.rotation,
            foreground: cell.foreground,
            background: cell.background,
          };
        }
      }
    }
  }
  const [sr, sc] = typeof v.selected === "string"
    ? v.selected.split(":").map(Number)
    : [-1, -1];
  return {
    algorithmVersion: 1,
    rows,
    columns,
    cellSize: integer(v.cellSize, 8, 256, 64),
    lineWidth:
      Number.isFinite(v.lineWidth) && v.lineWidth >= 0.5 && v.lineWidth <= 16
        ? v.lineWidth
        : BAUHAUS_DEFAULTS.lineWidth,
    interiorLines: integer(
      v.interiorLines,
      0,
      64,
      BAUHAUS_DEFAULTS.interiorLines,
    ),
    palette,
    shapes: shapes.length ? shapes : [...BAUHAUS_DEFAULTS.shapes],
    seed: typeof v.seed === "string" && v.seed.length <= 100
      ? v.seed
      : BAUHAUS_DEFAULTS.seed,
    overrides,
    selected: Number.isInteger(sr) && Number.isInteger(sc) && sr >= 0 &&
        sr < rows && sc >= 0 && sc < columns
      ? `${sr}:${sc}`
      : null,
  };
}

// Coordinate-based random streams keep existing cells stable when the grid grows.
function randomFor(text) {
  let state = 2166136261;
  for (let i = 0; i < text.length; i++) {
    state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  }
  return () => {
    state += 0x6d2b79f5;
    let n = Math.imul(state ^ state >>> 15, state | 1);
    n ^= n + Math.imul(n ^ n >>> 7, n | 61);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}

export function generateCells(settings) {
  const cells = [];
  const independentShapes = settings.shapes.filter((id) =>
    !clusteredShapes.has(id)
  );
  const diagonalShapes = settings.shapes.filter((id) =>
    clusteredShapes.has(id)
  );
  const completeBlocks = new Set();
  // Pick two complete motifs per 8x8 region, including off-grid positions so
  // resizing cannot change the selection or any existing cells.
  for (let row = 0; diagonalShapes.length && row < settings.rows; row += 8) {
    for (let col = 0; col < settings.columns; col += 8) {
      const candidates = Array.from({ length: 16 }, (_, i) => {
        const key = `${row / 2 + Math.floor(i / 4)}:${col / 2 + i % 4}`;
        return { key, rank: randomFor(`${settings.seed}/complete/${key}`)() };
      });
      candidates.sort((a, b) => a.rank - b.rank);
      for (const { key } of candidates.slice(0, 2)) completeBlocks.add(key);
    }
  }
  for (let row = 0; row < settings.rows; row++) {
    for (let col = 0; col < settings.columns; col++) {
      const key = `${row}:${col}`;
      const random = randomFor(`${settings.seed}/${key}`);
      // A block stream makes motifs and colors agree without depending on
      // grid dimensions. Partial blocks retain their cells when expanded.
      const blockKey = `${Math.floor(row / 2)}:${Math.floor(col / 2)}`;
      const blockRandom = randomFor(`${settings.seed}/block/${blockKey}`);
      const completeBlock = completeBlocks.has(blockKey);
      const blockShapes = completeBlock ? diagonalShapes : settings.shapes;
      const blockShape = blockShapes[
        Math.floor(blockRandom() * blockShapes.length)
      ];
      const diagonalBlock = clusteredShapes.has(blockShape);
      blockRandom(); // Preserve the random stream for positions and colors.
      const clusterSize = completeBlock ? 4 : 2;
      const clusterStart = Math.floor(blockRandom() * 4);
      const position = [[0, 1], [3, 2]][row % 2][col % 2];
      const alternatives = independentShapes.length
        ? independentShapes
        : settings.shapes.filter((id) => id !== blockShape);
      // Contiguous positions around the block make edge-sharing pairs.
      // A single enabled motif necessarily fills the entire block.
      const clustered = diagonalBlock &&
        (!alternatives.length ||
          (position - clusterStart + 4) % 4 < clusterSize);
      const shape = clustered ? blockShape : alternatives[
        Math.floor(random() * alternatives.length)
      ];
      // Ring quadrants share the block center so their arcs meet tangentially.
      // Alternate stripe axes by coordinate to avoid parallel neighboring tiles.
      const rotation = shape === "quarter-rings"
        ? [[180, 270], [90, 0]][row % 2][col % 2]
        : clusteredShapes.has(shape)
        ? [[0, 90], [270, 180]][row % 2][col % 2]
        : shape === "stripes"
        ? Math.floor(random() * 2) * 180 + (row + col) % 2 * 90
        : Math.floor(random() * 4) * 90;
      const colorRandom = clustered ? blockRandom : random;
      const foreground = Math.floor(colorRandom() * settings.palette.length);
      const backgrounds = settings.palette.map((_, i) => i).filter((i) =>
        settings.palette[i] !== settings.palette[foreground]
      );
      const background =
        backgrounds[Math.floor(colorRandom() * backgrounds.length)];
      cells.push({
        row,
        col,
        key,
        shape,
        rotation,
        foreground,
        background,
        ...settings.overrides[key],
      });
    }
  }
  return cells;
}

const path = (d) => `<path d="${d}"/>`;
const rect = (x, y, width, height) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" shape-rendering="crispEdges"/>`;
const circle = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const rotations = (markup) =>
  [0, 90, 180, 270].map((r) =>
    `<g transform="rotate(${r} 50 50)">${markup}</g>`
  ).join("");

export function shapeMarkup(
  id,
  foreground = "#080808",
  background = "#fff6ef",
  options = {},
) {
  if (!shapeIds.has(id) || !color(foreground) || !color(background)) {
    throw new Error("図形または色が不正です。");
  }
  const half = path("M0 0 A50 50 0 0 0 100 0 Z");
  const arch = path("M0 0 A50 50 0 0 0 100 0 L82 0 A32 32 0 0 1 18 0 Z");
  const lineWidth = (options.lineWidth ?? BAUHAUS_DEFAULTS.lineWidth) * 100 /
    (options.cellSize ?? BAUHAUS_DEFAULTS.cellSize);
  const interiorLines = integer(
    options.interiorLines,
    0,
    64,
    BAUHAUS_DEFAULTS.interiorLines,
  );
  // All lines share centered bands. Inset the endpoint centers by half the
  // width, then distribute centers evenly so clear gaps are equal as well.
  const lineBands = (limit, count = interiorLines) => {
    const width = Math.min(lineWidth, limit);
    const halfWidth = width / 2;
    const spacing = (limit - width) / (count + 1);
    return Array.from({ length: count + 2 }, (_, i) => {
      const center = halfWidth + spacing * i;
      return {
        inner: i === 0
          ? 0
          : i === count + 1
          ? limit - width
          : Math.max(0, center - halfWidth),
        outer: i === 0
          ? width
          : i === count + 1
          ? limit
          : Math.min(limit, center + halfWidth),
      };
    });
  };
  const roundBand = (inner, outer, quarter) => {
    if (quarter) {
      return path(
        `M${outer} 0 A${outer} ${outer} 0 0 1 0 ${outer}` +
          (inner > 0
            ? ` L0 ${inner} A${inner} ${inner} 0 0 0 ${inner} 0 Z`
            : " L0 0 Z"),
      );
    }
    const contour = (r) =>
      `M${50 + r} 50 A${r} ${r} 0 1 0 ${50 - r} 50 A${r} ${r} 0 1 0 ${
        50 + r
      } 50 Z`;
    return `<path fill-rule="evenodd" d="${contour(outer)}${
      inner > 0 ? " " + contour(inner) : ""
    }"/>`;
  };
  const roundLines = (limit, quarter = false) => {
    // Full circles occupy half the radius of quarter circles. Halve their
    // ring count (rounding up), retaining equal spacing and the outer edge.
    const count = quarter
      ? interiorLines
      : Math.ceil((interiorLines + 1) / 2) - 1;
    const bands = lineBands(limit, count);
    return (quarter ? bands : bands.slice(1)).map(({ inner, outer }) =>
      roundBand(inner, outer, quarter)
    ).join("");
  };
  // Match the curves' antialiasing rather than snapping only the straight
  // segments to pixels, which produced steps at fractional zoom levels.
  const stripe = (top, bottom) => path(`M0 ${top} H100 V${bottom} H0 Z`);
  const artwork = {
    solid: () => rect(0, 0, 100, 100),
    triangle: () => path("M0 0 L100 100 H0 Z"),
    quarter: () => path("M0 0 H100 A100 100 0 0 1 0 100 Z"),
    semicircles: () => half + `<g transform="translate(0 50)">${half}</g>`,
    arches: () => arch + `<g transform="rotate(180 50 50)">${arch}</g>`,
    leaf: () => path("M0 100 A100 100 0 0 1 100 0 A100 100 0 0 1 0 100 Z"),
    petals: () => rotations(path("M0 0 A50 50 0 0 1 50 50 A50 50 0 0 1 0 0 Z")),
    "corner-star": () => rotations(path("M0 0 H50 A50 50 0 0 1 0 50 Z")),
    "circle-star": () =>
      rotations(path("M50 0 A50 50 0 0 0 0 50 A50 50 0 0 0 50 0 Z")),
    dots: () =>
      [25, 75].flatMap((x) => [25, 75].map((y) => circle(x, y, 25))).join(""),
    hole: () =>
      rect(0, 0, 100, 100) +
      `<g fill="${background}">${circle(50, 50, 19)}</g>`,
    frame: () =>
      rect(0, 0, 100, 100) +
      `<g fill="${background}">${rect(19, 19, 62, 62)}</g>`,
    diamond: () =>
      path("M50 0 L100 50 L50 100 L0 50 Z") +
      `<g fill="${background}">${path("M50 19 L81 50 L50 81 L19 50 Z")}</g>` +
      path("M50 40 L60 50 L50 60 L40 50 Z"),
    stripes: () =>
      lineBands(100).map(({ inner, outer }) => stripe(inner, outer)).join(""),
    rings: () => roundLines(50),
    "quarter-rings": () => roundLines(100, true),
  };
  return (options.includeBackground === false
    ? ""
    : rect(0, 0, 100, 100).replace("/>", ` fill="${background}"/>`)) +
    `<g fill="${foreground}">${artwork[id]()}</g>`;
}

export function cellMarkup(cell, palette, options = {}) {
  return `<g transform="rotate(${cell.rotation} 50 50)">${
    shapeMarkup(
      cell.shape,
      palette[cell.foreground],
      palette[cell.background],
      options,
    )
  }</g>`;
}

// Raster cells always occupy whole pixels. Resolution grows in steps to avoid
// rebuilding the image on every wheel event and is bounded to 4096 per axis.
export function patternRasterSize(settings, matrix, pixelRatio = 1) {
  const scale = matrix ? Math.max(Math.abs(matrix.a), Math.abs(matrix.d)) : 1;
  const requested = Math.max(32, settings.cellSize * scale * pixelRatio);
  const cellPixels = Math.min(
    Math.floor(4096 / Math.max(settings.rows, settings.columns)),
    2 ** Math.ceil(Math.log2(requested)),
  );
  return {
    width: settings.columns * cellPixels,
    height: settings.rows * cellPixels,
  };
}

// The opaque underlay covers the pattern, without overlapping colored tiles.
export function patternBackgroundMarkup(
  settings,
  cells,
  clipId = "bauhaus-background-clip",
) {
  const size = settings.cellSize;
  const width = settings.columns * size;
  const height = settings.rows * size;
  const id = clipId.replace(/[^\w-]/g, "") || "bauhaus-background-clip";
  const bounds = rect(0, 0, width, height);
  const base = bounds.replace(
    "/>",
    ` fill="${settings.palette[cells[0]?.background ?? 0]}"/>`,
  );
  return `<defs><clipPath id="${id}" clipPathUnits="userSpaceOnUse">${bounds}</clipPath></defs>` +
    `<g clip-path="url(#${id})" shape-rendering="crispEdges">${base}` +
    cells.map((cell) => {
      const fill = settings.palette[cell.background];
      return rect(cell.col * size, cell.row * size, size, size).replace(
        "/>",
        ` fill="${fill}"/>`,
      );
    }).join("") + "</g>";
}

export function createPatternSvg(settings, cells = generateCells(settings)) {
  const width = settings.columns * settings.cellSize;
  const height = settings.rows * settings.cellSize;
  const body = patternBackgroundMarkup(settings, cells) +
    cells.map((cell) =>
      `<g transform="translate(${cell.col * settings.cellSize} ${
        cell.row * settings.cellSize
      }) scale(${settings.cellSize / 100})">${
        cellMarkup(cell, settings.palette, {
          ...settings,
          includeBackground: false,
        })
      }</g>`
    ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}
