import type { PayloadInfo } from "./payload";

/**
 * GS1: the standard behind product barcodes. A GS1 code carries numbered fields ("application
 * identifiers"): (01) the product's GTIN, (17) expiry, (10) batch, (00) a shipping container code…
 * They come as GS1-128 on parcels and pallets, GS1 DataMatrix on medicine packs, DataBar on fresh
 * food and coupons, and as GS1 Digital Link web addresses in QR codes on newer packaging.
 */

/** The fields worth naming. Dates are YYMMDD; weights carry their decimals in the AI's last digit. */
const AIS: Record<string, string> = {
  "00": "Shipping code (SSCC)",
  "01": "Product (GTIN)",
  "02": "Contents (GTIN)",
  "10": "Batch",
  "11": "Made",
  "13": "Packed",
  "15": "Best before",
  "16": "Sell by",
  "17": "Expires",
  "21": "Serial",
  "30": "Count",
  "37": "Count",
  "400": "Order",
  "401": "Consignment",
  "402": "Shipment",
  "410": "Ship to (GLN)",
  "420": "Ship to postcode",
  "421": "Ship to postcode",
  "8020": "Payment slip",
};
const DATES = new Set(["11", "13", "15", "16", "17"]);

function gs1Date(v: string): string | undefined {
  const m = v.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (!m) return;
  // DD 00 means "end of the month", per the GS1 spec.
  const y = 2000 + Number(m[1]);
  const day = m[3] === "00" ? new Date(y, Number(m[2]), 0).getDate() : Number(m[3]);
  return `${y}-${m[2]}-${String(day).padStart(2, "0")}`;
}

function value(ai: string, v: string): string {
  if (DATES.has(ai)) return gs1Date(v) ?? v;
  // 310n net weight in kg, 320n in lb: n is the number of decimals.
  const w = ai.match(/^3[12]0(\d)$/);
  if (w) return `${(Number(v) / 10 ** Number(w[1])).toString()} ${ai[1] === "1" ? "kg" : "lb"}`;
  if (ai === "421") return v.slice(3);
  return v;
}

const label = (ai: string) => AIS[ai] ?? (/^310\d$/.test(ai) ? "Net weight" : /^320\d$/.test(ai) ? "Net weight" : /^9\d$/.test(ai) ? "Internal" : `AI ${ai}`);

function infoFrom(fields: [string, string][]): PayloadInfo | undefined {
  if (!fields.length) return;
  const get = (ai: string) => fields.find(([k]) => k === ai)?.[1];
  const sscc = get("00");
  const gtin = get("01") ?? get("02");
  const expires = get("17") ?? get("15");
  const details = fields.map(([ai, v]) => [label(ai), value(ai, v)] as [string, string]);
  if (sscc) return { kind: "parcel", label: "Shipping label (GS1)", title: "Parcel", reference: sscc, details };
  return {
    kind: "product",
    label: "Product code (GS1)",
    title: gtin ? `Product ${gtin}` : undefined,
    reference: get("21") ?? get("10") ?? gtin,
    date: expires && DATES.has(get("17") ? "17" : "15") ? gs1Date(expires) : undefined,
    details,
  };
}

/** "(01)09501101530003(17)261231(10)AB12", as the reader prints a GS1 code. */
export function gs1Text(t: string): PayloadInfo | undefined {
  const fields = [...t.matchAll(/\((\d{2,4})\)([^(]*)/g)].map((m) => [m[1], m[2]] as [string, string]);
  if (!fields.length || fields.map((f) => `(${f[0]})${f[1]}`).join("") !== t) return;
  return infoFrom(fields);
}

/** https://id.gs1.org/01/09501101530003/10/AB12?17=261231, or the same path on a brand's own domain. */
export function gs1DigitalLink(url: URL): PayloadInfo | undefined {
  const m = url.pathname.match(/\/(01|00|414|8004)\/(\d{8,18})((?:\/\d{2,4}\/[^/]+)*)\/?$/);
  if (!m) return;
  const fields: [string, string][] = [[m[1], m[2]]];
  for (const [, ai, v] of m[3].matchAll(/\/(\d{2,4})\/([^/]+)/g)) fields.push([ai, decodeURIComponent(v)]);
  for (const [k, v] of url.searchParams) if (/^\d{2,4}$/.test(k)) fields.push([k, v]);
  const info = infoFrom(fields);
  return info && { ...info, label: "Product link (GS1)", issuer: url.hostname.replace(/^www\./, ""), details: [...info.details, ["Link", url.hostname.replace(/^www\./, "")]] };
}

/** ISBN (978/979) and ISSN (977) are EAN-13s with a meaning. */
export function bookNumber(t: string): PayloadInfo | undefined {
  if (!/^97[789]\d{10}$/.test(t)) return;
  if (t.startsWith("977")) return { kind: "product", label: "Magazine (ISSN)", reference: t, details: [["EAN", t]] };
  return { kind: "product", label: "Book (ISBN)", reference: t, details: [["ISBN", t]] };
}
