/**
 * Dummy codes for every kind the app should import. All data is invented (or a standard's own
 * documentation example): no real tickets, people or accounts. Each fixture is drawn by the same
 * writer the app uses, placed in a fake phone screenshot, and imported through the app's own code.
 */
import { zlibSync } from "fflate";
import type { Category } from "../../src/categories";
import type { PayloadInfo } from "../../src/scan/payload";

export interface Fixture {
  name: string;
  group: "Travel" | "Parcels" | "Cards & shopping" | "Payments" | "Everyday" | "Small formats";
  /** Writer format. */
  format: string;
  data: string | Uint8Array;
  /** Writer options, e.g. "gs1". */
  options?: string;
  /** Pixels per module in the screenshot (phones show codes at 3–8). */
  scale?: number;
  /** Also import a forwarded copy (shrunk, JPEG): off only where a real one wouldn't survive either. */
  forwarded?: boolean;
  /** The image is only the code, as if cropped: MaxiCode can't be found inside a larger picture. */
  alone?: boolean;
  expect: {
    /** Format the reader reports, when it isn't the writer's name (UPC-A reads as EAN-13). */
    format?: string;
    kind: PayloadInfo["kind"];
    label?: string;
    title?: string | RegExp;
    category?: Category;
    /** Detail rows that must be shown: exact text, or a pattern. */
    details?: Record<string, string | RegExp>;
    /** Text that must not appear in any detail (a 2FA secret). */
    hidden?: string;
  };
}

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) out.set(p, (o += p.length) - p.length);
  return out;
};

/** GS1 mod-10 check digit, so GTINs and SSCCs pass the writer's validation. */
export function gs1Check(digits: string): string {
  const sum = [...digits].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0);
  return digits + ((10 - (sum % 10)) % 10);
}

/** A UIC 918.3 record: id (6), version (2), length incl. this header (4), content. */
const record = (id: string, version: string, content: string) => {
  const body = new TextEncoder().encode(content);
  return concat(latin1(`${id}${version}${String(12 + body.length).padStart(4, "0")}`), body);
};

/** A UIC 918.3 rail ticket: "#UT01", railway, key id, a (fake) 50-byte signature, then zlib'd records. */
export function uicTicket(railway: string, records: Uint8Array[]): Uint8Array {
  const data = zlibSync(concat(...records));
  const signature = latin1("0,\u0002\u0014".padEnd(50, "\u0000"));
  return concat(latin1(`#UT01${railway}00001`), signature, latin1(String(data.length).padStart(4, "0")), data);
}

const dbFields = (f: [string, string][]) => f.map(([id, v]) => `${id}${String(v.length).padStart(4, "0")}${v}`).join("");

/** U_TLAY field: line, column, height, width (2 each), format (1), length (4), text. */
const layoutField = (line: number, col: number, text: string) =>
  `${String(line).padStart(2, "0")}${String(col).padStart(2, "0")}0120${"0"}${String(new TextEncoder().encode(text).length).padStart(4, "0")}${text}`;

/** A VDV-KA ticket's outer shell: signature tag 9E 81 80, 128 opaque bytes, then the VDV marker. */
function vdvTicket(): Uint8Array {
  const opaque = Uint8Array.from({ length: 128 }, (_, i) => (i * 73 + 41) % 256);
  return concat(Uint8Array.of(0x9e, 0x81, 0x80), opaque, Uint8Array.of(0x9a, 0x05), latin1("VDV"), Uint8Array.of(0x01, 0x6e));
}

const bcbp = (name: string, pnr: string, from: string, to: string, carrier: string, flight: string, day: string, seat: string) =>
  `M1${name.padEnd(20)}E${pnr.padEnd(7)}${from}${to}${carrier.padEnd(3)}${flight.padEnd(5)}${day}Y${seat}0001 100`;

const GTIN = gs1Check("0950110153000"); // GS1's own example company prefix

export const FIXTURES: Fixture[] = [
  // ── Travel ────────────────────────────────────────────────────────────────
  {
    name: "Boarding pass (Aztec)", group: "Travel", format: "Aztec", scale: 6,
    data: bcbp("TANAKA/YUKI", "XK7Q2P", "HND", "FUK", "NH", "0241", "324", "012A"),
    expect: { kind: "boarding-pass", category: "flight", details: { Flight: "NH 241", Route: "HND → FUK", Seat: "12A", Booking: "XK7Q2P" } },
  },
  {
    name: "Boarding pass (PDF417)", group: "Travel", format: "PDF417", scale: 3,
    data: bcbp("MUELLER/JONAS", "B7T2LQ", "FRA", "HND", "LH", "0716", "330", "044K"),
    expect: { kind: "boarding-pass", details: { Flight: "LH 716", Passenger: "Jonas Mueller" } },
  },
  {
    name: "DB ticket (UIC 918.3)", group: "Travel", format: "Aztec", scale: 4,
    data: uicTicket("1080", [
      record("U_HEAD", "01", `1080${"Q7XK2M4P9T".padEnd(20)}151220260842` + "0DEEN"),
      record("0080BL", "03", "100" + dbFields([["S001", "Flexpreis"], ["S014", "S2"], ["S015", "Berlin Hbf"], ["S016", "München Hbf"], ["S023", "Erika Musterfrau"], ["S031", "18.12.2026"], ["S032", "19.12.2026"]])),
    ]),
    expect: { kind: "rail-ticket", category: "train", title: "Berlin Hbf → München Hbf", details: { Railway: "Deutsche Bahn", Ticket: "Q7XK2M4P9T", Route: "Berlin Hbf → München Hbf", Valid: "2026-12-18 to 2026-12-19", Class: "2nd", Passenger: "Erika Musterfrau", Fare: "Flexpreis" } },
  },
  {
    name: "ÖBB ticket (UIC, printed layout)", group: "Travel", format: "Aztec", scale: 4,
    data: uicTicket("1181", [
      record("U_HEAD", "01", `1181${"OEBB-2026-77310".padEnd(20)}020120271015` + "0DEEN"),
      record("U_TLAY", "01", "RCT2" + "0003" + layoutField(1, 1, "Standard-Ticket") + layoutField(6, 1, "Wien Hbf") + layoutField(6, 40, "Salzburg Hbf")),
    ]),
    expect: { kind: "rail-ticket", details: { Railway: "ÖBB", Ticket: "OEBB-2026-77310", Issued: "2027-01-02 10:15", Printed: "Standard-Ticket · Wien Hbf · Salzburg Hbf" } },
  },
  {
    name: "Transit ticket (VDV)", group: "Travel", format: "Aztec", scale: 6,
    data: vdvTicket(),
    expect: { kind: "rail-ticket", label: "Transit ticket (VDV)", category: "transit" },
  },
  {
    name: "Museum voucher (link)", group: "Travel", format: "QRCode", scale: 8,
    data: "https://www.klook.com/voucher/?orderNo=KL93847261&visitDate=20261219",
    expect: { kind: "link", category: "sight", details: { Issuer: "Klook", Reference: "KL93847261", Date: "2026-12-19" } },
  },
  {
    name: "Concert (calendar QR)", group: "Travel", format: "QRCode", scale: 6,
    data: "BEGIN:VEVENT\nSUMMARY:Nightjar Quartet\nLOCATION:Kleiner Saal\nDTSTART:20261220T193000\nEND:VEVENT",
    expect: { kind: "event", title: "Nightjar Quartet", details: { Where: "Kleiner Saal", Starts: "2026-12-20 19:30" } },
  },

  // ── Parcels ───────────────────────────────────────────────────────────────
  {
    name: "DPD drop-off (ISO 15434)", group: "Parcels", format: "Aztec", scale: 4,
    data: latin1("[)>\x1e01\x1d02\x1d10405\x1d276\x1d345\x1d01234567890128\x1dGEOP\x1d90000001234560001\x1d350\x1d\x1d001/001\x1d1.20KG\x1dN\x1dMüllerstraße 12\x1dBerlin\x1d\x1dKiosk am Eck\x1d\x1e07\x1dG03\x1dDPL-S\x1fJonas Beispiel\x1f\x1d\x1e\x04"),
    expect: { kind: "parcel", title: "DPD parcel to Berlin", details: { Tracking: "01234567890128", Carrier: "DPD", "Deliver to": "Kiosk am Eck, Müllerstraße 12, 10405 Berlin", Weight: "1.2 kg" } },
  },
  {
    name: "Parcel label (GS1-128 SSCC)", group: "Parcels", format: "Code128", options: "gs1", scale: 3,
    data: `(00)${gs1Check("34012345000000001")}(420)10405`,
    expect: { kind: "parcel", label: "Shipping label (GS1)", details: { "Shipping code (SSCC)": gs1Check("34012345000000001"), "Ship to postcode": "10405" } },
  },
  {
    name: "Carton (ITF-14)", group: "Parcels", format: "ITF", scale: 4,
    data: gs1Check("1540014128876"),
    expect: { kind: "number" },
  },
  {
    name: "UPS label (MaxiCode, cropped)", group: "Parcels", format: "MaxiCode", scale: 6, alone: true,
    data: "PARCEL 1Z999AA10123456784 TO 10405 BERLIN",
    expect: { kind: "text" },
  },

  // ── Cards & shopping ─────────────────────────────────────────────────────
  {
    name: "Loyalty card (EAN-13)", group: "Cards & shopping", format: "EAN13", scale: 4,
    data: gs1Check("200123456789"),
    expect: { kind: "number", category: "card" },
  },
  {
    name: "Store card (EAN-8)", group: "Cards & shopping", format: "EAN8", scale: 4,
    data: gs1Check("2012345"),
    expect: { kind: "number", category: "card" },
  },
  {
    name: "US card (UPC-A)", group: "Cards & shopping", format: "UPCA", scale: 4,
    data: gs1Check("01234567890"),
    expect: { format: "EAN13", kind: "number", category: "card" },
  },
  {
    name: "Coupon (UPC-E)", group: "Cards & shopping", format: "UPCE", scale: 4,
    data: "01234565",
    expect: { kind: "number", category: "card" },
  },
  {
    name: "Member card (Code 128)", group: "Cards & shopping", format: "Code128", scale: 3,
    data: "MBR-0042-7781",
    expect: { kind: "text", label: "Reference", category: "card" },
  },
  {
    name: "Gym card (Code 39)", group: "Cards & shopping", format: "Code39", scale: 3,
    data: "GYM-20931",
    expect: { kind: "text", label: "Reference", category: "card" },
  },
  {
    name: "Badge (Code 93)", group: "Cards & shopping", format: "Code93", scale: 3,
    data: "STAFF-7731",
    expect: { kind: "text", label: "Reference", category: "card" },
  },
  {
    name: "Library card (Codabar)", group: "Cards & shopping", format: "Codabar", scale: 3,
    data: "A40017782B",
    expect: { kind: "text", category: "card" },
  },
  {
    name: "Book (ISBN)", group: "Cards & shopping", format: "EAN13", scale: 4,
    data: "9783161484100",
    expect: { kind: "product", label: "Book (ISBN)", details: { ISBN: "9783161484100" } },
  },
  {
    name: "Pharmacy pack (PZN)", group: "Cards & shopping", format: "PZN", scale: 3,
    data: "1234562",
    expect: { kind: "product", label: "Medicine (PZN)", details: { PZN: "12345626" } },
  },
  {
    name: "Fresh food (GS1 DataBar)", group: "Cards & shopping", format: "DataBar", scale: 4,
    data: GTIN.slice(0, 13),
    expect: { format: "DataBarOmni", kind: "product", details: { "Product (GTIN)": GTIN } },
  },
  {
    name: "Weighed item (DataBar Expanded)", group: "Cards & shopping", format: "DataBarExp", options: "gs1", scale: 3,
    data: `(01)${gs1Check("9095011015300")}(3103)000750(17)261231`,
    expect: { kind: "product", details: { "Net weight": "0.75 kg", Expires: "2026-12-31" } },
  },
  {
    name: "Small item (DataBar Limited)", group: "Cards & shopping", format: "DataBarLtd", scale: 4,
    data: GTIN.slice(0, 13),
    expect: { kind: "product", details: { "Product (GTIN)": GTIN } },
  },
  {
    name: "Medicine (GS1 DataMatrix)", group: "Cards & shopping", format: "DataMatrix", options: "gs1", scale: 6,
    data: `(01)${GTIN}(17)271130(10)LOT42(21)SN7781`,
    expect: { kind: "product", details: { Expires: "2027-11-30", Batch: "LOT42", Serial: "SN7781" } },
  },
  {
    name: "Product link (GS1 Digital Link)", group: "Cards & shopping", format: "QRCode", scale: 6,
    data: `https://id.gs1.org/01/${GTIN}/10/LOT42?17=271130`,
    expect: { kind: "product", label: "Product link (GS1)", details: { "Product (GTIN)": GTIN, Batch: "LOT42", Expires: "2027-11-30" } },
  },

  // ── Payments ──────────────────────────────────────────────────────────────
  {
    name: "Invoice (GiroCode)", group: "Payments", format: "QRCode", scale: 5,
    data: "BCD\n002\n1\nSCT\n\nMusterverein e.V.\nDE89370400440532013000\nEUR25.00\n\n\nMitgliedsbeitrag 2027\n",
    expect: { kind: "payment", title: "Payment to Musterverein e.V.", details: { To: "Musterverein e.V.", IBAN: "DE89 3704 0044 0532 0130 00", Amount: /25\.00/, Reference: "Mitgliedsbeitrag 2027" } },
  },
  {
    name: "Swiss QR-bill", group: "Payments", format: "QRCode", scale: 4,
    data: ["SPC", "0200", "1", "CH4431999123000889012", "S", "Bergbahn Muster AG", "Talstrasse", "4", "3920", "Zermatt", "CH", "", "", "", "", "", "", "", "84.50", "CHF", "", "", "", "", "", "", "", "QRR", "210000000003139471430009017", "Tageskarte", "EPD"].join("\n"),
    expect: { kind: "payment", label: "Swiss QR-bill", details: { To: "Bergbahn Muster AG", IBAN: "CH44 3199 9123 0008 8901 2", Amount: /84\.50/, Reference: "210000000003139471430009017" } },
  },

  // ── Everyday ──────────────────────────────────────────────────────────────
  {
    name: "Wi-Fi", group: "Everyday", format: "QRCode", scale: 8,
    data: "WIFI:T:WPA;S:Ryokan-Guest;P:sakura-2026;;",
    expect: { kind: "wifi", category: "wifi", details: { Network: "Ryokan-Guest", Password: "sakura-2026", Security: "WPA" } },
  },
  {
    name: "Contact (vCard)", group: "Everyday", format: "QRCode", scale: 5,
    data: "BEGIN:VCARD\nVERSION:3.0\nFN:Mika Example\nORG:Example Tours\nTEL:+81300000000\nEND:VCARD",
    expect: { kind: "contact", details: { Name: "Mika Example", Organisation: "Example Tours" } },
  },
  {
    name: "Text message", group: "Everyday", format: "QRCode", scale: 8,
    data: "SMSTO:+4915100000000:PARK 4711",
    expect: { kind: "sms", details: { To: "+4915100000000", Message: "PARK 4711" } },
  },
  {
    name: "Email", group: "Everyday", format: "QRCode", scale: 8,
    data: "MATMSG:TO:frontdesk@example.com;SUB:Late check-in;BODY:Arriving 23:00;;",
    expect: { kind: "email", details: { To: "frontdesk@example.com", Subject: "Late check-in" } },
  },
  {
    name: "Map pin", group: "Everyday", format: "QRCode", scale: 8,
    data: "geo:35.0116,135.7681",
    expect: { kind: "place", details: { Coordinates: "35.0116, 135.7681" } },
  },
  {
    name: "Authenticator setup", group: "Everyday", format: "QRCode", scale: 6,
    data: "otpauth://totp/Example:erika@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example",
    expect: { kind: "authenticator", title: "Example 2FA", details: { Account: "Example:erika@example.com" }, hidden: "JBSWY3DPEHPK3PXP" },
  },
  {
    name: "Booking reference", group: "Everyday", format: "QRCode", scale: 8,
    data: "EX-7Q2P41",
    expect: { kind: "text", label: "Reference" },
  },

  // ── Small formats ─────────────────────────────────────────────────────────
  {
    name: "Micro QR", group: "Small formats", format: "MicroQRCode", scale: 8,
    data: "88213047",
    expect: { kind: "number" },
  },
  {
    name: "rMQR (rectangular QR)", group: "Small formats", format: "RMQRCode", scale: 8,
    data: "https://example.com/t/41",
    expect: { kind: "link" },
  },
  {
    name: "MicroPDF417", group: "Small formats", format: "MicroPDF417", scale: 4,
    data: "TKT-88213",
    expect: { kind: "text", label: "Reference" },
  },
  {
    name: "Data Matrix", group: "Small formats", format: "DataMatrix", scale: 8,
    data: "ORDER 55102 / TABLE 7",
    expect: { kind: "text" },
  },
];
