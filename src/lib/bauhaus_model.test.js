import { test } from "vitest";
import {
  BAUHAUS_DEFAULTS,
  cellMarkup,
  createPatternSvg,
  generateCells,
  normalizeBauhaus,
  PALETTES,
  patternBackgroundMarkup,
  patternRasterSize,
  shapeMarkup,
  SHAPES,
} from "./bauhaus_model.js";
import {
  BAUHAUS_PALETTE_PRESET_KEY,
  BAUHAUS_PRESET_KEY,
  presetSettings,
  readBauhausPresets,
  readPalettePresets,
  writeBauhausPresets,
  writePalettePresets,
} from "./bauhaus_presets.js";

function assert(condition, message = "Assertion failed") {
  if (!condition) throw new Error(message);
}
const same = (a, b) => assert(JSON.stringify(a) === JSON.stringify(b));

test("16 motifs render with validated colors and explicit backgrounds", () => {
  assert(SHAPES.length === 16);
  assert(new Set(SHAPES.map((s) => s.id)).size === 16);
  for (const { id } of SHAPES) {
    const markup = shapeMarkup(id, "#123456", "#abcdef");
    assert(markup.includes('fill="#abcdef"'));
    assert(markup.includes('fill="#123456"'));
    assert(!markup.includes("undefined") && !markup.includes("NaN"));
  }
  let rejected = false;
  try {
    shapeMarkup("solid", '" onload="alert(1)', "#abcdef");
  } catch {
    rejected = true;
  }
  assert(rejected);
});

test("seed reproduction and coordinate stability across grid resizing", () => {
  const small = normalizeBauhaus({ ...BAUHAUS_DEFAULTS, rows: 2, columns: 2 });
  const cells = generateCells(small);
  same(
    cells,
    generateCells(normalizeBauhaus(JSON.parse(JSON.stringify(small)))),
  );
  same(
    cells,
    generateCells(normalizeBauhaus({
      ...small,
      shapes: [...small.shapes].reverse(),
    })),
  );
  const larger = generateCells({ ...small, rows: 3, columns: 4 });
  for (const cell of cells) same(cell, larger.find((c) => c.key === cell.key));
  assert(
    JSON.stringify(cells) !==
      JSON.stringify(generateCells({ ...small, seed: "different" })),
  );
});

test("overrides survive restoration and retained coordinates, export matches cells", () => {
  const edit = {
    shape: "diamond",
    rotation: 270,
    foreground: 0,
    background: 1,
  };
  const settings = normalizeBauhaus({
    ...BAUHAUS_DEFAULTS,
    rows: 2,
    columns: 2,
    selected: "1:1",
    overrides: { "0:0": edit, "1:1": edit },
  });
  const restored = normalizeBauhaus(JSON.parse(JSON.stringify(settings)));
  same(settings, restored);
  const cells = generateCells(restored);
  assert(cells[0].shape === "diamond" && cells[0].rotation === 270);
  const svg = createPatternSvg(restored, cells);
  assert(
    svg.includes(
      cellMarkup(cells[0], restored.palette, {
        ...restored,
        includeBackground: false,
      }),
    ),
  );
  assert(svg.includes('width="128" height="128"'));
  assert(
    !svg.includes("aria-pressed") && !svg.includes("tabindex") &&
      !svg.includes("indicator"),
  );
  const cropped = normalizeBauhaus({ ...restored, rows: 1 });
  same(cropped.overrides, { "0:0": edit });
  assert(cropped.selected === null);
});

test("diagonal motifs form matching 2x2 blocks with clockwise quarter turns", () => {
  for (const shape of ["triangle", "quarter", "quarter-rings"]) {
    const settings = normalizeBauhaus({
      ...BAUHAUS_DEFAULTS,
      rows: 4,
      columns: 4,
      shapes: [shape],
    });
    const cells = generateCells(settings);
    for (let row = 0; row < 4; row += 2) {
      for (let col = 0; col < 4; col += 2) {
        const block = [[row, col], [row, col + 1], [row + 1, col + 1], [
          row + 1,
          col,
        ]]
          .map(([r, c]) => cells.find((cell) => cell.key === `${r}:${c}`));
        same(
          block.map((cell) => cell.rotation),
          shape === "quarter-rings" ? [180, 270, 0, 90] : [0, 90, 180, 270],
        );
        assert(block.every((cell) => cell.shape === shape));
        assert(block.every((cell) =>
          cell.foreground === block[0].foreground &&
          cell.background === block[0].background
        ));
      }
    }
    for (const [rows, columns] of [[1, 2], [2, 1], [3, 3]]) {
      const partial = generateCells({ ...settings, rows, columns });
      for (const cell of partial) {
        same(
          cell,
          cells.find((c) => c.key === cell.key),
        );
      }
    }
  }
});

test("neighboring stripes alternate axes across seeds and grid resizing", () => {
  for (const shapes of [["stripes"], BAUHAUS_DEFAULTS.shapes]) {
    for (let seed = 0; seed < 32; seed++) {
      const settings = normalizeBauhaus({
        ...BAUHAUS_DEFAULTS,
        shapes,
        seed: `stripe-axes-${seed}`,
      });
      const cells = generateCells(settings);
      for (const cell of cells) {
        if (cell.shape !== "stripes") continue;
        for (
          const [row, col] of [[cell.row + 1, cell.col], [
            cell.row,
            cell.col + 1,
          ]]
        ) {
          if (row >= settings.rows || col >= settings.columns) continue;
          const neighbor = cells[row * settings.columns + col];
          if (neighbor.shape === "stripes") {
            assert(cell.rotation % 180 !== neighbor.rotation % 180);
          }
        }
      }
      const larger = generateCells({ ...settings, rows: 9, columns: 11 });
      const byKey = new Map(larger.map((cell) => [cell.key, cell]));
      for (const cell of cells) same(cell, byKey.get(cell.key));
    }
  }
});

test("mixed motifs cluster diagonals without introducing disabled shapes", () => {
  const diagonal = new Set(["triangle", "quarter", "quarter-rings"]);
  const settings = normalizeBauhaus({
    ...BAUHAUS_DEFAULTS,
    rows: 32,
    columns: 32,
    shapes: ["triangle", "quarter", "quarter-rings", "solid", "rings"],
  });
  const cells = generateCells(settings);
  assert(cells.some((cell) => diagonal.has(cell.shape)));
  assert(cells.some((cell) => !diagonal.has(cell.shape)));
  for (const cell of cells) {
    assert(settings.shapes.includes(cell.shape));
    if (!diagonal.has(cell.shape)) continue;
    const row = cell.row - cell.row % 2;
    const col = cell.col - cell.col % 2;
    for (
      const [r, c] of [[row, col], [row, col + 1], [row + 1, col], [
        row + 1,
        col + 1,
      ]]
    ) {
      const neighbor = cells.find((other) => other.key === `${r}:${c}`);
      if (neighbor.shape !== cell.shape) continue;
      same([neighbor.foreground, neighbor.background], [
        cell.foreground,
        cell.background,
      ]);
    }
  }
  assert(
    generateCells({ ...settings, shapes: ["solid"] }).every((cell) =>
      cell.shape === "solid"
    ),
  );
});

test("diagonal clusters favor pairs and never generate triples", () => {
  const settings = normalizeBauhaus({
    ...BAUHAUS_DEFAULTS,
    rows: 32,
    columns: 32,
    shapes: ["triangle", "solid"],
  });
  const counts = { 2: 0, 3: 0, 4: 0 };
  for (let seed = 0; seed < 8; seed++) {
    const cells = generateCells({ ...settings, seed: `clusters-${seed}` });
    for (let row = 0; row < 32; row += 2) {
      for (let col = 0; col < 32; col += 2) {
        const block = [
          cells[row * 32 + col],
          cells[row * 32 + col + 1],
          cells[(row + 1) * 32 + col + 1],
          cells[(row + 1) * 32 + col],
        ];
        const members = block.filter((cell) => cell.shape === "triangle");
        if (!members.length) continue;
        assert(members.length === 2 || members.length === 4);
        counts[members.length]++;
        // Pairs must share an edge rather than occupy opposite corners.
        if (members.length === 2) {
          assert(
            Math.abs(members[0].row - members[1].row) +
                Math.abs(members[0].col - members[1].col) === 1,
          );
        }
      }
    }
  }
  const total = counts[2] + counts[3] + counts[4];
  assert(counts[2] > counts[4] && counts[3] === 0);
  assert(counts[4] / total < 0.3);
});

test("standard grids contain two complete clusters across seeds and enabled motifs", () => {
  for (
    const shapes of [
      BAUHAUS_DEFAULTS.shapes,
      ["triangle", "solid"],
      ["quarter", "solid"],
      ["quarter-rings", "solid"],
    ]
  ) {
    for (let seed = 0; seed < 64; seed++) {
      const settings = normalizeBauhaus({
        ...BAUHAUS_DEFAULTS,
        shapes,
        seed: seed === 0 ? BAUHAUS_DEFAULTS.seed : `complete-${seed}`,
      });
      const cells = generateCells(settings);
      let complete = 0;
      for (let row = 0; row < 8; row += 2) {
        for (let col = 0; col < 8; col += 2) {
          const block = [
            cells[row * 8 + col],
            cells[row * 8 + col + 1],
            cells[(row + 1) * 8 + col],
            cells[(row + 1) * 8 + col + 1],
          ];
          if (
            ["triangle", "quarter", "quarter-rings"].includes(block[0].shape) &&
            block.every((cell) => cell.shape === block[0].shape)
          ) {
            complete++;
            assert(
              block.every((cell) =>
                cell.foreground === block[0].foreground &&
                cell.background === block[0].background
              ),
            );
          }
        }
      }
      assert(complete === 2, `${settings.seed}: ${complete} complete clusters`);
      const larger = generateCells({ ...settings, rows: 11, columns: 13 });
      const byKey = new Map(larger.map((cell) => [cell.key, cell]));
      for (const cell of cells) same(cell, byKey.get(cell.key));
    }
  }
});

test("line motifs center their widths and distribute lines between inset endpoints", () => {
  const settings = normalizeBauhaus({
    ...BAUHAUS_DEFAULTS,
    lineWidth: 2,
    interiorLines: 3,
    cellSize: 100,
  });
  for (const shape of ["stripes", "rings", "quarter-rings"]) {
    const markup = shapeMarkup(shape, "#080808", "#fff6ef", settings);
    if (shape === "stripes") {
      assert(markup.includes("M0 0 H100 V2 H0 Z"));
      assert(markup.includes("M0 98 H100 V100 H0 Z"));
      for (const y of [24.5, 49, 73.5]) {
        assert(markup.includes(`M0 ${y} H100 V${y + 2} H0 Z`));
      }
    } else {
      const limit = shape === "rings" ? 50 : 100;
      assert(markup.includes(`A${limit} ${limit}`));
      assert(markup.includes(`A${limit - 2} ${limit - 2}`));
      const divisions = shape === "rings" ? 2 : 4;
      for (let i = 1; i < divisions; i++) {
        const inner = (limit - 2) * i / divisions;
        const outer = inner + 2;
        assert(markup.includes(`A${outer} ${outer}`));
        assert(markup.includes(`A${inner} ${inner}`));
      }
    }
    const cell = { ...generateCells(settings)[0], shape };
    assert(
      createPatternSvg(settings, [cell]).includes(
        cellMarkup(cell, settings.palette, {
          ...settings,
          includeBackground: false,
        }),
      ),
    );
    const wider = shapeMarkup(shape, "#080808", "#fff6ef", {
      ...settings,
      lineWidth: 4,
    });
    if (shape === "stripes") {
      assert(wider.includes("M0 24 H100 V28 H0 Z"));
    } else assert(wider.includes(shape === "rings" ? "A27 27" : "A28 28"));
    const endsOnly = shapeMarkup(shape, "#080808", "#fff6ef", {
      ...settings,
      interiorLines: 0,
      includeBackground: false,
    });
    assert(
      (endsOnly.match(/<path /g) ?? [])
        .length === (shape === "rings" ? 1 : 2),
    );
    const extreme = shapeMarkup(shape, "#080808", "#fff6ef", {
      ...settings,
      cellSize: 8,
      lineWidth: 16,
    });
    assert(!extreme.includes("A0 0") && !extreme.includes("NaN"));
  }
  const migrated = normalizeBauhaus({ algorithmVersion: 1 });
  assert(migrated.lineWidth === 1 && migrated.interiorLines === 7);
  assert(
    normalizeBauhaus({ ...BAUHAUS_DEFAULTS, interiorLines: 0 })
      .interiorLines === 0,
  );
});

test("stripe endpoints exactly match quarter ring boundaries with smooth rendering", () => {
  for (const cellSize of [32, 64, 100]) {
    for (const lineWidth of [0.5, 2, 7]) {
      const options = {
        cellSize,
        lineWidth,
        interiorLines: 5,
        includeBackground: false,
      };
      const stripes = shapeMarkup("stripes", "#080808", "#fff6ef", options);
      const curves = shapeMarkup(
        "quarter-rings",
        "#080808",
        "#fff6ef",
        options,
      );
      assert(!stripes.includes("crispEdges"));
      const bands = [...stripes.matchAll(/M0 ([\d.]+) H100 V([\d.]+) H0 Z/g)];
      assert(bands.length === 7);
      const width = lineWidth * 100 / cellSize;
      const gap = (100 - width) / 6 - width;
      const near = (a, b) => assert(Math.abs(a - b) < 1e-10);
      for (let i = 0; i < bands.length; i++) {
        const inner = Number(bands[i][1]);
        const outer = Number(bands[i][2]);
        near(outer - inner, width);
        near(inner + Number(bands[bands.length - 1 - i][2]), 100);
        if (i > 0) near(inner - Number(bands[i - 1][2]), gap);
      }
      assert(Number(bands[0][1]) === 0);
      assert(Number(bands.at(-1)[2]) === 100);
      for (const [, inner, outer] of bands) {
        assert(curves.includes(`M${outer} 0 A${outer} ${outer}`));
        assert(
          curves.includes(
            Number(inner) > 0 ? `L0 ${inner} A${inner} ${inner}` : "L0 0 Z",
          ),
        );
      }
    }
  }
});

test("circle rings have equal clear gaps and fixed outer edges as width changes", () => {
  for (const width of [1, 2, 4]) {
    const markup = shapeMarkup("rings", "#080808", "#fff6ef", {
      cellSize: 100,
      interiorLines: 3,
      lineWidth: width,
    });
    const bands = [...markup.matchAll(/<path fill-rule="evenodd" d="([^"]+)"/g)]
      .map((match) => {
        const radii = [...match[1].matchAll(/A([\d.]+) /g)].map((arc) =>
          Number(arc[1])
        );
        return { outer: radii[0], inner: radii[2] };
      }).sort((a, b) => a.outer - b.outer);
    same(
      bands.map((band) => band.outer),
      [1, 2].map((i) => width + (50 - width) * i / 2),
    );
    for (let i = 0; i < bands.length; i++) {
      assert(bands[i].outer - bands[i].inner === width);
      if (i > 0) {
        assert(
          bands[i].inner - bands[i - 1].outer === (50 - width) / 2 - width,
        );
      }
    }
  }
  for (const interiorLines of [0, 1, 2, 3, 7, 64]) {
    const options = { interiorLines, includeBackground: false };
    const rings = shapeMarkup("rings", "#080808", "#fff6ef", options);
    const quarters = shapeMarkup(
      "quarter-rings",
      "#080808",
      "#fff6ef",
      options,
    );
    const stripes = shapeMarkup("stripes", "#080808", "#fff6ef", options);
    assert(
      (rings.match(/<path /g) ?? []).length ===
        Math.ceil((interiorLines + 1) / 2),
    );
    assert((quarters.match(/<path /g) ?? []).length === interiorLines + 2);
    assert((stripes.match(/<path /g) ?? []).length === interiorLines + 2);
  }
});

test("backgrounds use an opaque underlay without colored overlap strokes", () => {
  const settings = normalizeBauhaus({
    ...BAUHAUS_DEFAULTS,
    rows: 2,
    columns: 2,
  });
  const svg = createPatternSvg(settings);
  assert((svg.match(/<svg\b/g) ?? []).length === 1);
  assert(svg.includes('shape-rendering="crispEdges"'));
  assert(!svg.includes('overflow="hidden"'));
  assert((svg.match(/<clipPath\b/g) ?? []).length === 1);
  const backgrounds = patternBackgroundMarkup(
    settings,
    generateCells(settings),
    "preview-background",
  );
  assert(backgrounds.includes('clip-path="url(#preview-background)"'));
  assert(
    backgrounds.includes(
      '<rect x="0" y="0" width="128" height="128" shape-rendering="crispEdges" fill=',
    ),
  );
  assert(!backgrounds.includes("stroke="));
  assert((backgrounds.match(/<rect\b/g) ?? []).length === 6);
});

test("preview raster uses whole-pixel cells, stable resolution steps and bounded memory", () => {
  const settings = normalizeBauhaus({
    ...BAUHAUS_DEFAULTS,
    rows: 8,
    columns: 8,
  });
  for (const zoom of [0.25, 0.637, 0.7938, 1.25, 1.37, 2.143, 100]) {
    for (const pixelRatio of [1, 1.25, 1.5, 2]) {
      const matrix = { a: zoom, b: 0, c: 0, d: zoom, e: 13.37, f: -4.713 };
      const size = patternRasterSize(settings, matrix, pixelRatio);
      assert(Number.isInteger(size.width / settings.columns));
      assert(size.width / settings.columns === size.height / settings.rows);
      assert(size.width <= 4096 && size.height <= 4096);
      same(
        size,
        patternRasterSize(settings, { ...matrix, e: 0, f: 0 }, pixelRatio),
      );
    }
  }
  same(
    patternRasterSize(settings, { a: 1.1, d: 1.1 }),
    patternRasterSize(settings, { a: 1.2, d: 1.2 }),
  );
  const rectangular = { ...settings, rows: 3, columns: 7 };
  const size = patternRasterSize(rectangular, { a: 100, d: 100 });
  assert(size.width <= 4096 && size.height <= 4096);
  assert(size.width / 7 === size.height / 3);
});

test("Bauhaus presets retain line settings and edits, exclude transient selection, and isolate copyright presets", () => {
  const data = new Map([["copyright-generator-presets", "untouched"]]);
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const settings = presetSettings({
    ...BAUHAUS_DEFAULTS,
    selected: "0:0",
    lineWidth: 2.5,
    interiorLines: 5,
    overrides: {
      "0:0": { shape: "rings", rotation: 90, foreground: 0, background: 1 },
    },
  });
  writeBauhausPresets(storage, [{ id: "test", name: "モノクロ", settings }]);
  const loaded = readBauhausPresets(storage);
  same(loaded.presets[0].settings, settings);
  assert(loaded.presets[0].settings.selected === null);
  assert(data.get("copyright-generator-presets") === "untouched");
  data.set(BAUHAUS_PRESET_KEY, "{");
  assert(readBauhausPresets(storage).error !== "");
  let failed = false;
  try {
    writeBauhausPresets({
      setItem() {
        throw new Error("quota");
      },
    }, []);
  } catch {
    failed = true;
  }
  assert(failed);
});

test("palette presets persist only colors and isolate existing saved presets", () => {
  const data = new Map([[BAUHAUS_PRESET_KEY, "old presets"], [
    "copyright-generator-presets",
    "copyright",
  ]]);
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  same(readPalettePresets(storage), { presets: [], error: "" });
  const preset = {
    id: "test",
    name: " 春 ",
    colors: ["#AABBCC", "#FFFFFF"],
    settings: BAUHAUS_DEFAULTS,
  };
  writePalettePresets(storage, [preset]);
  const expected = [{ id: "test", name: "春", colors: ["#aabbcc", "#ffffff"] }];
  same(readPalettePresets(storage).presets, expected);
  same(JSON.parse(data.get(BAUHAUS_PALETTE_PRESET_KEY)).presets, expected);
  assert(data.get(BAUHAUS_PRESET_KEY) === "old presets");
  assert(data.get("copyright-generator-presets") === "copyright");
  writePalettePresets(storage, []);
  assert(readPalettePresets(storage).presets.length === 0);
  for (
    const raw of [
      "{",
      '{"version":2,"presets":[]}',
      '{"version":1,"presets":null}',
    ]
  ) {
    data.set(BAUHAUS_PALETTE_PRESET_KEY, raw);
    assert(readPalettePresets(storage).error !== "");
  }
  data.set(
    BAUHAUS_PALETTE_PRESET_KEY,
    JSON.stringify({
      version: 1,
      presets: [
        ...expected,
        { id: "same", name: "same", colors: ["#FFFFFF", "#ffffff"] },
        { id: "invalid", name: "invalid", colors: ["red", "blue"] },
      ],
    }),
  );
  same(readPalettePresets(storage).presets, expected);
  assert(
    readPalettePresets({
      getItem() {
        throw new Error("blocked");
      },
    }).error !== "",
  );
  let failed = false;
  try {
    writePalettePresets({
      setItem() {
        throw new Error("quota");
      },
    }, expected);
  } catch {
    failed = true;
  }
  assert(failed);
});

test("duplicate palette slots never produce equal foreground/background", () => {
  const settings = normalizeBauhaus({
    ...BAUHAUS_DEFAULTS,
    rows: 32,
    columns: 32,
    palette: ["#080808", "#080808", "#fff6ef"],
  });
  for (const cell of generateCells(settings)) {
    assert(
      settings.palette[cell.foreground] !== settings.palette[cell.background],
    );
  }
  const mono = normalizeBauhaus({ ...settings, palette: PALETTES.monochrome });
  assert(generateCells(mono).length === 1024);
});

test("malformed and unsupported settings safely recover", () => {
  const settings = normalizeBauhaus({
    algorithmVersion: 1,
    rows: 999,
    columns: -1,
    cellSize: Infinity,
    shapes: ["<script>"],
    palette: ["red", "blue"],
    seed: {},
    selected: "999:0",
    overrides: { "0:0": { shape: "<script>" } },
  });
  assert(
    settings.rows === 8 && settings.columns === 8 && settings.cellSize === 64,
  );
  same(settings.palette, PALETTES.bauhaus);
  assert(
    settings.selected === null && Object.keys(settings.overrides).length === 0,
  );
  same(
    normalizeBauhaus({ algorithmVersion: 999, rows: 1 }),
    normalizeBauhaus(BAUHAUS_DEFAULTS),
  );
  assert(createPatternSvg(settings).startsWith("<svg"));
});
