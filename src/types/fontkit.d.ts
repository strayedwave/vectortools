declare module "fontkit" {
  export interface GlyphPath {
    toSVG(): string;
    commands: Array<{ command: string; args: number[] }>;
  }

  export interface Glyph {
    id: number;
    path: GlyphPath;
    advanceWidth: number;
  }

  export interface GlyphPosition {
    xAdvance: number;
    yAdvance: number;
    xOffset: number;
    yOffset: number;
  }

  export interface GlyphRun {
    glyphs: Glyph[];
    positions: GlyphPosition[];
  }

  export interface VariationAxis {
    name: string;
    min: number;
    default: number;
    max: number;
  }

  export interface Font {
    familyName: string;
    fullName: string;
    postscriptName?: string;
    subfamilyName?: string;
    name?: {
      records?: {
        fontFamily?: Record<string, string>;
        fontSubfamily?: Record<string, string>;
        fullName?: Record<string, string>;
        preferredFamily?: Record<string, string>;
        preferredSubfamily?: Record<string, string>;
      };
    };
    unitsPerEm: number;
    ascent: number;
    descent: number;
    lineGap: number;
    variationAxes?: Record<string, VariationAxis>;
    namedVariations?: Record<string, Record<string, number>>;
    hasGlyphForCodePoint(codePoint: number): boolean;
    layout(text: string): GlyphRun;
    getVariation(settings: string | Record<string, number>): Font;
  }

  export interface FontCollection {
    fonts: Font[];
  }

  export function create(data: Uint8Array): Font | FontCollection;
}
