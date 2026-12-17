import { prepareZXingModule, readBarcodes, writeBarcode, type ReaderOptions } from "zxing-wasm/full";
import wasmUrl from "zxing-wasm/full/zxing_full.wasm?url";

// Served with the app (and precached), never from a CDN: scanning has to work offline.
prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) } });

export interface Found {
  format: string;
  text: string;
  bytes?: Uint8Array;
  /** A GS1 code (FNC1 inside): GS1-128, GS1 DataMatrix/QR, DataBar. Must be redrawn in GS1 mode. */
  gs1?: boolean;
  /** Bounding box in the image's pixels. */
  box: { x: number; y: number; w: number; h: number };
}

/**
 * Every code you might be handed: QR and its small cousins, Aztec (boarding passes, rail tickets),
 * PDF417, Data Matrix, MaxiCode (UPS), and the barcodes on cards, products, parcels and pharmacy packs.
 * Each family name covers its variants: Code39 includes PZN, DataBar its stacked forms, Aztec runes.
 * Not read: DX film edges and the EAN 2/5 add-ons (magazine issue numbers).
 */
export const FORMATS: ReaderOptions["formats"] = [
  "QRCode", "MicroQRCode", "RMQRCode", "Aztec", "PDF417", "MicroPDF417", "DataMatrix", "MaxiCode",
  "Code128", "Code39", "Code93", "Codabar", "ITF", "EAN13", "EAN8", "UPCA", "UPCE", "DataBar", "DataBarExp", "DataBarLtd",
];

const KEEP_BYTES = new Set(["Binary", "Mixed", "ISO15434"]);

export async function findCodes(image: ImageData, fast = false): Promise<Found[]> {
  let results = await readBarcodes(image, {
    formats: FORMATS,
    tryHarder: !fast,
    tryRotate: !fast,
    tryInvert: !fast,
    tryDownscale: true,
    maxNumberOfSymbols: fast ? 1 : 12,
  });
  // Nothing found: maybe the image is just the code, cropped. MaxiCode (UPS) is only read that way.
  if (!fast && !results.some((r) => r.isValid)) results = await readBarcodes(image, { formats: FORMATS, isPure: true, tryInvert: true });
  const seen = new Set<string>();
  const found: Found[] = [];
  for (const r of results) {
    if (!r.isValid || seen.has(r.text + r.format)) continue;
    seen.add(r.text + r.format);
    const p = r.position;
    const xs = [p.topLeft.x, p.topRight.x, p.bottomLeft.x, p.bottomRight.x];
    const ys = [p.topLeft.y, p.topRight.y, p.bottomLeft.y, p.bottomRight.y];
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    found.push({
      format: r.format,
      text: r.text,
      // Binary payloads (some ticket systems) don't survive a trip through a string. Nor do parcel
      // labels (ISO 15434): the text shows their separators as ␝ and ␞, and their bytes are Latin-1.
      bytes: KEEP_BYTES.has(r.contentType) ? r.bytes : undefined,
      gs1: r.contentType === "GS1" || undefined,
      box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y },
    });
  }
  // Top to bottom, as they appear on the page.
  return found.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}

/** What a code needs to be drawn again exactly as it was read. */
export interface Drawable {
  format: string;
  text: string;
  bytes?: ArrayBuffer | Uint8Array;
  gs1?: boolean;
}

/** DataBar is GS1 by definition; codes saved before `gs1` was kept don't say so. */
const isDataBar = (format: string) => format.startsWith("DataBar");

/**
 * The writer's input for a code, so the redraw is byte for byte the code that was read. The reader's
 * text is made for people, so a few families need it undone: GS1 codes come back as "(01)…" and need
 * GS1 mode (DataBar takes the bare digits instead), PZN comes back as "-1234562" plus its check digit.
 */
export function writeInput(c: Drawable, extra = ""): { input: string | Uint8Array; options: string } {
  const opts = (...o: string[]) => [...o, extra].filter(Boolean).join(",");
  // Plain and Limited DataBar hold one GTIN and take it bare; Expanded takes GS1 text like the rest.
  if (/^DataBar(Omni|Ltd|Stk|StkOmni)?$/.test(c.format)) return { input: c.text.replace(/^\(01\)/, ""), options: opts() };
  if (c.gs1 || isDataBar(c.format)) return { input: c.text, options: opts("gs1") };
  if (c.format === "PZN") return { input: c.text.replace(/^-/, ""), options: opts() };
  return { input: c.bytes ? new Uint8Array(c.bytes) : c.text, options: opts() };
}

const svgCache = new Map<string, Promise<string>>();

/** A crisp SVG of the code, redrawn from its payload: easier to scan than any screenshot. */
export function codeSvg(code: Drawable): Promise<string> {
  const { format, text } = code;
  const key = `${format}:${code.gs1 ? "gs1:" : ""}${text}`;
  let svg = svgCache.get(key);
  if (!svg) {
    const { input, options } = writeInput(code, format === "QRCode" ? "ecLevel=M" : "");
    svg = writeBarcode(input, { format: format as never, options }).then((r) => {
      if (r.error || !r.svg) throw new Error(r.error || "Couldn't draw this code");
      return scalable(r.svg);
    });
    svgCache.set(key, svg);
    svg.catch(() => svgCache.delete(key));
  }
  return svg;
}

export async function codePng(code: Drawable, scale = 12): Promise<Blob> {
  const { input, options } = writeInput(code);
  const r = await writeBarcode(input, { format: code.format as never, options, scale });
  if (r.error || !r.image) throw new Error(r.error || "Couldn't draw this code");
  return r.image;
}

/** Linear barcodes are wide and short; matrix codes are square. */
export const isLinear = (format: string) => /^(Code|EAN|UPC|ITF|Codabar|PZN|Telepen)/.test(format) || (isDataBar(format) && !/Stk/.test(format));
export const isStacked = (format: string) => /PDF417$/.test(format) || /^DataBar.*Stk/.test(format);

/** zxing's SVG has a fixed pixel size and no viewBox; give it one so it scales to any size, crisply. */
function scalable(svg: string): string {
  return svg
    .replace(/<\?xml[^>]*>\s*/, "")
    .replace(/<!DOCTYPE[^>]*>\s*/i, "")
    .replace(/<svg([^>]*?)\swidth="([\d.]+)"\s+height="([\d.]+)"/, '<svg$1 viewBox="0 0 $2 $3" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"');
}
