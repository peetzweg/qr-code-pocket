import { categoryInfo, isCard, isJourney } from "../categories";
import { isLinear } from "../scan/zxing";
import { readPayload, type PayloadInfo } from "../scan/payload";
import type { Pass } from "../store/db";
import { dayLabel, longDate, parseIso, prettyFormat, todayIso } from "./format";

/** The words printed on a ticket: issuer, kind, when, the line under the title. */
export function ticketText(p: Pick<Pass, "title" | "category" | "date" | "time" | "from" | "to" | "seat" | "place" | "notes" | "codes" | "site">) {
  const code = p.codes[0];
  const info: PayloadInfo | undefined = code ? readPayload(code.text, code.bytes && new Uint8Array(code.bytes), code.gs1) : undefined;
  const cat = categoryInfo(p.category);
  const issuer = info?.issuer ?? cat.label;
  const route = isJourney(p.category) && p.from && p.to && !p.title.includes(p.from) ? `${p.from} → ${p.to}` : undefined;
  const sub = [route, p.seat, p.place].filter(Boolean).join(" · ") || undefined;
  const day = p.date ? dayLabel(p.date) : undefined;
  if (p.category === "wifi") {
    // The password where you can read it off, for a laptop that can't scan.
    const pw = info?.details.find(([k]) => k === "Password")?.[1];
    const sec = info?.details.find(([k]) => k === "Security")?.[1];
    return { info, cat, issuer: cat.label, sub: pw ? `Password · ${pw}` : "Open network", day: sec };
  }
  if (isCard(p.category)) {
    // A card: the member number under the name (what a cashier types when the scanner won't read).
    const number = code && isLinear(code.format) && code.text.length <= 24 ? code.text.replace(/(\d{4})(?=\d)/g, "$1 ") : undefined;
    return { info, cat, issuer: cat.label, sub: [number, p.place].filter(Boolean).join(" · ") || undefined, day: p.site };
  }
  return { info, cat, issuer, sub, day };
}

/** Every fact shown for a ticket (shared between the Details drawer and the shared ticket image). */
export function ticketFacts(pass: Pass, codeIndex = 0): { facts: [string, string][]; link?: string } {
  const code = pass.codes[codeIndex];
  const info = code ? readPayload(code.text, code.bytes && new Uint8Array(code.bytes), code.gs1) : undefined;
  const facts: [string, string][] = [];
  if (pass.date) facts.push(["When", `${longDate(pass.date)}${pass.time ? `, ${pass.time}` : ""}`]);
  else if (pass.time) facts.push(["Time", pass.time]);
  if (isJourney(pass.category) && (pass.from || pass.to)) facts.push(["Route", `${pass.from ?? "?"} → ${pass.to ?? "?"}`]);
  if (pass.seat) facts.push(["Seat", pass.seat]);
  if (pass.place) facts.push(["Where", pass.place]);
  if (pass.site) facts.push(["Website", pass.site]);
  if (pass.notes) facts.push(["Notes", pass.notes]);
  if (pass.usedAt) facts.push(["Used", new Date(pass.usedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })]);
  if (info && code) {
    facts.push(["In code", `${info.kind === "text" ? prettyFormat(code.format) : info.label} · ${code.text.length} characters`]);
    for (const [k, v] of info.details) {
      if (["Text", "Date", "Route", "Seat"].includes(k)) continue;
      if ((k === "Place" || k === "Where") && v === pass.place) continue;
      facts.push([k, v]);
    }
  }
  const link = code && /^https?:\/\//i.test(code.text) ? code.text : undefined;
  return { facts, link };
}

export function countdown(p: Pick<Pass, "date" | "time">, now = Date.now()) {
  if (!p.date) return;
  const [h, m] = (p.time ?? "00:00").split(":").map(Number);
  const at = parseIso(p.date);
  at.setHours(h, m);
  const mins = Math.round((at.getTime() - now) / 60000);
  if (!p.time) return p.date === todayIso() ? "today" : mins > 0 ? `in ${Math.ceil(mins / 1440)} days` : undefined;
  if (mins < -30) return "earlier";
  if (mins < 0) return "now";
  if (mins < 60) return `in ${mins} min`;
  if (mins < 24 * 60) return `in ${Math.floor(mins / 60)} h ${mins % 60} min`;
  const days = Math.round(mins / 1440);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}
