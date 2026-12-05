const ALLOWED_SVG_ELEMENTS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "rect",
  "line",
  "text",
]);

const ALLOWED_SVG_ATTRIBUTES = new Set([
  "aria-label",
  "class",
  "cx",
  "cy",
  "d",
  "fill",
  "fill-rule",
  "height",
  "role",
  "r",
  "rx",
  "stroke",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-width",
  "text-anchor",
  "transform",
  "viewbox",
  "width",
  "x",
  "x1",
  "x2",
  "xmlns",
  "y",
  "y1",
  "y2",
]);

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;

function emptySvgPreview() {
  return {
    body: "",
    viewBox: { x: 0, y: 0, width: 0, height: 0 },
    sizeLabel: "",
  };
}

function hasUnsafeAttributeValue(name, value) {
  const normalized = value.trim().toLowerCase();
  if (name === "xmlns" && normalized === "http://www.w3.org/2000/svg") {
    return false;
  }
  return normalized.includes("javascript:") ||
    normalized.includes("url(") ||
    normalized.includes("http://") ||
    normalized.includes("https://") ||
    normalized.includes("data:");
}

export function isSvgPreviewSourceAllowed(svgText) {
  return !/<\s*(script|foreignobject|image|use)\b/i.test(svgText) &&
    !/\son[a-z]+\s*=/i.test(svgText) &&
    !/(?:href|xlink:href)\s*=\s*["']?\s*javascript:/i.test(svgText) &&
    !/\burl\s*\(/i.test(svgText) &&
    !/\bdata:/i.test(svgText);
}

function isAllowedSvgTree(element) {
  const tagName = element.tagName.toLowerCase();
  if (!ALLOWED_SVG_ELEMENTS.has(tagName)) return false;

  for (const attribute of element.attributes) {
    const name = attribute.name.toLowerCase();
    if (name.startsWith("on")) return false;
    if (name === "href" || name === "xlink:href") return false;
    if (!ALLOWED_SVG_ATTRIBUTES.has(name)) return false;
    if (hasUnsafeAttributeValue(name, attribute.value)) return false;
  }

  for (const child of element.childNodes) {
    if (child.nodeType === ELEMENT_NODE) {
      if (!isAllowedSvgTree(child)) return false;
    } else if (
      child.nodeType !== TEXT_NODE &&
      child.nodeType !== CDATA_SECTION_NODE
    ) {
      return false;
    }
  }

  return true;
}

export function parseSvgPreview(svgText) {
  if (
    !isSvgPreviewSourceAllowed(svgText) ||
    typeof DOMParser !== "function"
  ) {
    return emptySvgPreview();
  }

  const parsed = new DOMParser().parseFromString(svgText, "image/svg+xml");
  if (parsed.querySelector("parsererror")) return emptySvgPreview();

  const svgElement = parsed.querySelector("svg");
  if (!svgElement || !isAllowedSvgTree(svgElement)) {
    return emptySvgPreview();
  }

  const [x, y, width, height] = (svgElement.getAttribute("viewBox") ??
    "0 0 0 0")
    .split(/\s+/)
    .map(Number);

  return {
    body: svgElement.innerHTML,
    viewBox: {
      x: Number.isFinite(x) ? x : 0,
      y: Number.isFinite(y) ? y : 0,
      width: Number.isFinite(width) ? width : 0,
      height: Number.isFinite(height) ? height : 0,
    },
    sizeLabel: `${svgElement.getAttribute("width")} x ${
      svgElement.getAttribute("height")
    }`,
  };
}
