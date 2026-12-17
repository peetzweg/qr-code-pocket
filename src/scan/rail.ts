import { unzlibSync } from "fflate";
import type { PayloadInfo } from "./payload";

/** Railways by their UIC company code (RICS), as they sign their tickets. */
const RAILWAYS: Record<string, string> = {
  "1080": "Deutsche Bahn",
  "1181": "ÖBB",
  "1185": "SBB",
  "1187": "SNCF",
  "1083": "Trenitalia",
  "1084": "NS",
  "1088": "SNCB",
  "1186": "DSB",
};

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");
const utf8 = (b: Uint8Array) => new TextDecoder().decode(b);

/** "15122026" or "15.12.2026" → "2026-12-15". */
function dmy(s?: string): string | undefined {
  const m = s?.match(/^(\d{2})\.?(\d{2})\.?(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
}

/** The records inside a UIC ticket: 6-char id, 2-char version, 4-digit length (header included), content. */
function records(data: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  let p = 0;
  while (p + 12 <= data.length) {
    const head = latin1(data.subarray(p, p + 12));
    const len = Number(head.slice(8, 12));
    if (!/^[\w ]{6}\d{2}$/.test(head.slice(0, 8)) || !Number.isInteger(len) || len < 12) break;
    out.set(head.slice(0, 6), data.subarray(p + 12, p + len));
    p += len;
  }
  return out;
}

/** Deutsche Bahn's own record: fields as S + 3-digit id + 4-digit length + value, after a few certificates. */
function dbFields(content: Uint8Array): Map<string, string> {
  let s: string;
  try {
    s = new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    s = latin1(content);
  }
  const fields = new Map<string, string>();
  let p = s.search(/S\d{3}\d{4}/);
  while (p >= 0 && p + 8 <= s.length) {
    const m = s.slice(p, p + 8).match(/^S(\d{3})(\d{4})$/);
    if (!m) break;
    const len = Number(m[2]);
    fields.set(`S${m[1]}`, s.slice(p + 8, p + 8 + len).trim());
    p += 8 + len;
  }
  return fields;
}

/** U_TLAY: layout standard (4), field count (4), then per field line, column, height, width (2 each), format (1), length (4), text. */
function layoutText(t: Uint8Array): string[] {
  const n = Number(latin1(t.subarray(4, 8)));
  const out: string[] = [];
  let p = 8;
  for (let i = 0; i < n && p + 13 <= t.length; i++) {
    const len = Number(latin1(t.subarray(p + 9, p + 13)));
    if (!Number.isInteger(len)) break;
    const text = utf8(t.subarray(p + 13, p + 13 + len)).trim();
    if (text) out.push(text);
    p += 13 + len;
  }
  return out;
}

/**
 * UIC 918.3: the Aztec code on Deutsche Bahn, ÖBB, SBB and SNCF tickets. A header ("#UT", version,
 * railway, key), a signature, then zlib-compressed records: U_HEAD (ticket id, issue time), and often
 * 0080BL (DB's own: route, validity, name). Newer tickets add U_FLEX, an ASN.1 record read here only
 * by name. The signature isn't checked: the gate does that.
 */
export function uicTicket(b?: Uint8Array): PayloadInfo | undefined {
  if (!b || b.length < 70 || latin1(b.subarray(0, 3)) !== "#UT") return;
  const head = latin1(b.subarray(0, 14));
  const version = head.slice(3, 5);
  const railway = RAILWAYS[head.slice(5, 9)] ?? `Railway ${head.slice(5, 9)}`;
  const at = 14 + (version === "01" ? 50 : 64);
  const len = Number(latin1(b.subarray(at, at + 4)));
  let recs = new Map<string, Uint8Array>();
  try {
    recs = records(unzlibSync(b.subarray(at + 4, at + 4 + len)));
  } catch {
    /* a ticket we can't unpack still gets named */
  }
  const details: [string, string][] = [["Railway", railway]];
  const info: PayloadInfo = { kind: "rail-ticket", label: "Rail ticket (UIC)", issuer: railway, category: "train", title: `${railway} ticket`, details };

  const u = recs.get("U_HEAD");
  if (u) {
    const h = latin1(u);
    const id = h.slice(4, 24).trim();
    const issued = h.slice(24, 36);
    if (id) {
      info.reference = id;
      details.push(["Ticket", id]);
    }
    const day = dmy(issued);
    if (day) details.push(["Issued", `${day} ${issued.slice(8, 10)}:${issued.slice(10, 12)}`]);
  }

  const bl = recs.get("0080BL");
  if (bl) {
    const f = dbFields(bl);
    const from = f.get("S015");
    const to = f.get("S016");
    const holder = (f.get("S028") ?? f.get("S023"))?.replace("#", " ");
    const valid = [dmy(f.get("S031")), dmy(f.get("S032"))];
    const cls = f.get("S014")?.match(/(\d)$/)?.[1];
    if (f.get("S001")) details.push(["Fare", f.get("S001")!]);
    if (from && to) details.push(["Route", `${from} → ${to}`]);
    if (valid[0]) details.push(["Valid", valid[1] && valid[1] !== valid[0] ? `${valid[0]} to ${valid[1]}` : valid[0]]);
    if (cls) details.push(["Class", cls === "1" ? "1st" : "2nd"]);
    if (holder) details.push(["Passenger", holder]);
    Object.assign(info, { from, to, holder, date: valid[0], title: from && to ? `${from} → ${to}` : info.title, seat: cls ? `Class ${cls}` : undefined });
  }
  if (!u && !bl && recs.size === 0) details.push(["Contents", "Couldn't unpack"]);
  if (recs.has("U_FLEX")) details.push(["Format", "UIC FCB (details not read)"]);
  // Printed layout (U_TLAY): the ticket's own words, for when nothing else names the trip.
  const tlay = recs.get("U_TLAY");
  if (tlay && !bl) {
    const words = layoutText(tlay);
    if (words.length) details.push(["Printed", words.slice(0, 4).join(" · ")]);
  }
  return info;
}

/**
 * VDV-KA: Germany's public transport e-ticket (the Deutschlandticket, many regional passes). The
 * payload is encrypted with the operators' keys, so only its kind can be told.
 */
export function vdvTicket(b?: Uint8Array): PayloadInfo | undefined {
  if (!b || b.length < 100 || b[0] !== 0x9e || (b[1] !== 0x81 && b[1] !== 0x82) || !latin1(b).includes("VDV")) return;
  return {
    kind: "rail-ticket",
    label: "Transit ticket (VDV)",
    category: "transit",
    title: "Transit ticket",
    details: [["Standard", "VDV e-ticket"], ["Contents", "Encrypted, read only by ticket checkers"]],
  };
}
