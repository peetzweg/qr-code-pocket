import type { PayloadInfo } from "./payload";

/** "DE89370400440532013000" → "DE89 3704 0044 0532 0130 00", the way it's printed on invoices. */
const iban = (s: string) => s.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");

const money = (amount: string, currency: string) => {
  const n = Number(amount);
  if (!amount || !Number.isFinite(n)) return;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
  } catch {
    return `${amount} ${currency}`;
  }
};

function transfer(label: string, name: string | undefined, account: string, amount: string | undefined, reference: string | undefined): PayloadInfo {
  const details: [string, string][] = [];
  if (name) details.push(["To", name]);
  details.push(["IBAN", iban(account)]);
  if (amount) details.push(["Amount", amount]);
  if (reference) details.push(["Reference", reference]);
  return { kind: "payment", label, title: name ? `Payment to ${name}` : "Bank transfer", reference, details };
}

/**
 * EPC QR ("GiroCode"): a SEPA transfer, printed on German, Austrian, Dutch and Belgian invoices.
 * Lines: BCD, version, charset, SCT, BIC, name, IBAN, EUR12.34, purpose, structured ref, text, note.
 */
export function epcTransfer(t: string): PayloadInfo | undefined {
  const l = t.split(/\r?\n/);
  if (l[0] !== "BCD" || l[3] !== "SCT" || !l[6]) return;
  const amount = l[7]?.match(/^([A-Z]{3})([\d.]+)$/);
  return transfer("Bank transfer (GiroCode)", l[5]?.trim(), l[6], amount ? money(amount[2], amount[1]) : undefined, (l[9] || l[10])?.trim() || undefined);
}

/**
 * Swiss QR-bill: the QR with the Swiss cross on every Swiss invoice since 2022.
 * Fixed lines: SPC, version, coding, IBAN, creditor (7 lines), ultimate creditor (7), amount, currency,
 * ultimate debtor (7), reference type, reference, message, EPD.
 */
export function swissQrBill(t: string): PayloadInfo | undefined {
  const l = t.split(/\r?\n/);
  if (l[0] !== "SPC" || !/^02\d\d$/.test(l[1] ?? "") || !l[3]) return;
  const reference = l[27] !== "NON" ? l[28]?.trim() || undefined : undefined;
  return transfer("Swiss QR-bill", l[5]?.trim() || undefined, l[3], money(l[18], l[19] || "CHF"), reference ?? (l[29]?.trim() || undefined));
}
