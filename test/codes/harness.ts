/**
 * Runs every fixture through the app's real import path, in the browser:
 *   1. draw the code with the app's writer and put it in a fake phone screenshot (and a forwarded,
 *      shrunk JPEG copy of it),
 *   2. import that file with draftFromFile, exactly as "Choose photos" does,
 *   3. check the format, and what the app reads from the payload,
 *   4. redraw the code the way a saved ticket shows it (an <img> of the styled SVG), scan that, and
 *      check it is the same code, byte for byte, as the one in the screenshot.
 * Open /test/codes/ on the dev server to see it; scripts/codes-test.mjs runs it headless for CI.
 */
import { readBarcodes, writeBarcode, type ReadResult } from "zxing-wasm/full";
import { draftFromFile, type DraftCode } from "../../src/scan/importer";
import { FORMATS } from "../../src/scan/zxing";
import { barcodeInk, codeSvgArt } from "../../src/ui/qr";
import { HOUSE_STYLE } from "../../src/ui/qrart";
import { colours } from "../../src/theme";
import { FIXTURES, type Fixture } from "./fixtures";

export interface Check {
  ok: boolean;
  what: string;
}
export interface Outcome {
  fixture: Fixture;
  variant: "screenshot" | "forwarded" | "no code";
  checks: Check[];
  ok: boolean;
  screenshot?: string;
  redraw?: string;
  label?: string;
  details?: [string, string][];
}

const W = 1179;

async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  await img.decode();
  return img;
}

const canvasBlob = (c: HTMLCanvasElement, type = "image/png", q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), type, q));

/** A phone screenshot: a header bar, the ticket's name, some small print, the code, more small print. */
async function screenshot(f: Fixture | undefined, code?: HTMLImageElement): Promise<HTMLCanvasElement> {
  const h = Math.max(1600, (code?.height ?? 0) + 900);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = h;
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, W, h);
  x.fillStyle = "#111";
  x.fillRect(0, 0, W, 150);
  x.fillStyle = "#fff";
  x.font = "600 44px system-ui, sans-serif";
  x.fillText("Your ticket · Order 2026-118", 48, 96);
  x.fillStyle = "#222";
  x.font = "500 56px system-ui, sans-serif";
  x.fillText(f?.name ?? "Booking confirmation", 48, 260);
  x.font = "36px system-ui, sans-serif";
  x.fillStyle = "#555";
  const lines = ["Booking 4471-0093 · 2 adults · Paid 18.12.2026 09:41", "Show this code at the entrance. Valid once.", "Customer service +49 30 0000 0000 · help@example.com"];
  lines.forEach((l, i) => x.fillText(l, 48, 340 + i * 54));
  let y = 520;
  if (code) {
    x.imageSmoothingEnabled = false;
    x.drawImage(code, Math.round((W - code.width) / 2), y);
    y += code.height + 80;
  }
  x.fillStyle = "#777";
  ["Terms apply. Non-refundable. 1234 5678 9012", "Ref. A-77 B-12 C-90 · VAT DE000000000", "Impressum · Datenschutz · AGB"].forEach((l, i) => x.fillText(l, 48, y + i * 54));
  return c;
}

/** Just the code on white with a margin, as if cropped out of a label. */
async function alone(code: HTMLImageElement): Promise<HTMLCanvasElement> {
  const c = document.createElement("canvas");
  c.width = code.width + 60;
  c.height = code.height + 60;
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(code, 30, 30);
  return c;
}

/** The same screenshot after a trip through a messenger: 70% size, JPEG. */
function forwarded(c: HTMLCanvasElement): Promise<Blob> {
  const s = document.createElement("canvas");
  s.width = Math.round(c.width * 0.7);
  s.height = Math.round(c.height * 0.7);
  const x = s.getContext("2d")!;
  x.imageSmoothingQuality = "high";
  x.drawImage(c, 0, 0, s.width, s.height);
  return canvasBlob(s, "image/jpeg", 0.72);
}

const sameBytes = (a?: Uint8Array, b?: Uint8Array) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const hex = (b: Uint8Array) => Array.from(b.slice(0, 24), (v) => v.toString(16).padStart(2, "0")).join(" ") + (b.length > 24 ? " …" : "");
const read = async (img: Blob | ImageData) => (await readBarcodes(img, { formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 4 })).filter((r) => r.isValid);

/** The code as a saved ticket shows it: the styled SVG, loaded as an <img> (strict XML), on white. */
async function redraw(code: DraftCode): Promise<{ url?: string; result?: ReadResult; error?: string }> {
  const c = colours();
  const ink = barcodeInk(code.format, c.codeFg, c.plainInk);
  const svg = await codeSvgArt({ format: code.format, text: code.text, bytes: code.bytes?.slice().buffer as ArrayBuffer | undefined, gs1: code.gs1 }, HOUSE_STYLE, ink);
  if (!svg) return { error: "nothing drawn" };
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    return { url, error: "the SVG doesn't load as an image" };
  }
  const k = Math.max(3, Math.min(10, 900 / Math.max(img.naturalWidth, img.naturalHeight)));
  const cv = document.createElement("canvas");
  cv.width = Math.round(img.naturalWidth * k) + 80;
  cv.height = Math.round(img.naturalHeight * k) + 80;
  const x = cv.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, cv.width, cv.height);
  x.drawImage(img, 40, 40, cv.width - 80, cv.height - 80);
  const [result] = await read(x.getImageData(0, 0, cv.width, cv.height));
  return { url, result, error: result ? undefined : "the redrawn code doesn't scan" };
}

function matches(v: string | undefined, want: string | RegExp) {
  return v !== undefined && (typeof want === "string" ? v === want : want.test(v));
}

async function runOne(f: Fixture, variant: "screenshot" | "forwarded"): Promise<Outcome> {
  const checks: Check[] = [];
  const check = (ok: boolean, what: string) => checks.push({ ok, what });
  const drawn = await writeBarcode(f.data, { format: f.format as never, options: f.options ?? "", scale: f.scale ?? 4 });
  if (drawn.error || !drawn.image) {
    check(false, `fixture can't be drawn: ${drawn.error}`);
    return { fixture: f, variant, checks, ok: false };
  }
  const page = f.alone ? await alone(await blobToImage(drawn.image)) : await screenshot(f, await blobToImage(drawn.image));
  const file = variant === "screenshot" ? await canvasBlob(page) : await forwarded(page);
  const shot = URL.createObjectURL(file);

  // What's really in the picture, read directly: the reference everything else is compared to.
  const truth = (await read(file))[0];
  if (!truth) {
    check(false, "the screenshot doesn't scan at all");
    return { fixture: f, variant, checks, ok: false, screenshot: shot };
  }
  if (typeof f.data !== "string") check(sameBytes(truth.bytes, f.data), "screenshot holds the fixture's bytes");

  const draft = await draftFromFile(new File([file], `${f.name}.${variant === "screenshot" ? "png" : "jpg"}`, { type: file.type }));
  check(draft.codes.length === 1, `app finds exactly one code (found ${draft.codes.length})`);
  const code = draft.codes[0];
  if (!code) return { fixture: f, variant, checks, ok: false, screenshot: shot };
  const want = f.expect.format ?? f.format;
  check(code.format === want, `format ${want} (got ${code.format})`);

  const p = draft.suggestions.payload;
  check(p?.kind === f.expect.kind, `reads as ${f.expect.kind} (got ${p?.kind})`);
  if (f.expect.label) check(p?.label === f.expect.label, `label "${f.expect.label}" (got "${p?.label}")`);
  if (f.expect.title) check(matches(draft.suggestions.titles[0], f.expect.title), `title ${f.expect.title} (got "${draft.suggestions.titles[0]}")`);
  if (f.expect.category) check(draft.suggestions.category === f.expect.category, `category ${f.expect.category} (got ${draft.suggestions.category})`);
  for (const [k, v] of Object.entries(f.expect.details ?? {})) {
    const got = p?.details.find(([key]) => key === k)?.[1];
    check(matches(got, v), `${k}: ${v} (got ${got ?? "nothing"})`);
  }
  if (f.expect.hidden) check(!p?.details.some(([, v]) => v.includes(f.expect.hidden!)), "secret stays out of the details");

  const r = await redraw(code);
  if (r.error || !r.result) check(false, `redraw: ${r.error}`);
  else {
    check(r.result.format === truth.format, `redraw is ${truth.format} (got ${r.result.format})`);
    check(r.result.symbologyIdentifier === truth.symbologyIdentifier, `redraw keeps ${truth.symbologyIdentifier} (got ${r.result.symbologyIdentifier})`);
    check(sameBytes(r.result.bytes, truth.bytes), sameBytes(r.result.bytes, truth.bytes) ? "redraw is byte for byte the original" : `redraw differs: ${hex(r.result.bytes)} vs ${hex(truth.bytes)}`);
  }
  return { fixture: f, variant, checks, ok: checks.every((c) => c.ok), screenshot: shot, redraw: r.url, label: p?.label, details: p?.details };
}

/** A screenshot full of digits and text, no code: must import as "no code", not a phantom barcode. */
async function noCode(): Promise<Outcome> {
  const page = await screenshot(undefined);
  const file = await canvasBlob(page);
  const draft = await draftFromFile(new File([file], "text.png", { type: "image/png" }));
  const checks = [{ ok: draft.codes.length === 0, what: `no phantom codes in plain text (found ${draft.codes.map((c) => c.format).join(", ") || "none"})` }];
  const fixture: Fixture = { name: "Text only, no code", group: "Everyday", format: "-", data: "", expect: { kind: "text" } };
  return { fixture, variant: "no code", checks, ok: checks[0].ok, screenshot: URL.createObjectURL(file) };
}

export async function runAll(onResult?: (o: Outcome) => void, only?: string): Promise<Outcome[]> {
  const out: Outcome[] = [];
  const push = (o: Outcome) => {
    out.push(o);
    onResult?.(o);
  };
  for (const f of FIXTURES) {
    if (only && !f.name.toLowerCase().includes(only.toLowerCase())) continue;
    push(await runOne(f, "screenshot").catch((e) => ({ fixture: f, variant: "screenshot" as const, checks: [{ ok: false, what: `crashed: ${e}` }], ok: false })));
    if (f.forwarded !== false) push(await runOne(f, "forwarded").catch((e) => ({ fixture: f, variant: "forwarded" as const, checks: [{ ok: false, what: `crashed: ${e}` }], ok: false })));
  }
  if (!only) push(await noCode());
  return out;
}
