import { amount, round } from "./cashAccount.js";

const number = value => value !== "" && value != null && Number.isFinite(Number(value)) && Number(value) >= 0;
const trackingPattern = /^(?:[A-Z]+\d+|\d{5,})$/i;

export function invoiceCharge(parcel, rates) {
  if (parcel.manual !== "" && parcel.manual != null) return amount(parcel.manual);
  const increments = Math.max(0, Math.ceil(amount(parcel.weight) - amount(rates.baseKg) - 1e-9));
  return round(amount(rates.base) + increments * amount(rates.extra));
}

export function parseInvoiceParcels(text, defaultWeight) {
  const tokens = text.replace(/(\d+(?:\.\d+)?)\s*kgs?\b/gi, "$1").split(/[\s,;|]+/).filter(Boolean);
  const parcels = [];
  for (let index = 0; index < tokens.length; index++) {
    const tracking = tokens[index].toUpperCase();
    if (!trackingPattern.test(tracking)) continue;
    const next = tokens[index + 1];
    const hasWeight = /^\d+(?:\.\d+)?$/.test(next || "") && !trackingPattern.test(next);
    parcels.push({ tracking, weight: hasWeight ? tokens[++index] : defaultWeight });
  }
  return parcels;
}

export function invoiceTrackingRange(start, end, weight) {
  const pattern = /^([A-Z]*)(\d{1,24})$/i;
  const from = start.trim().toUpperCase().match(pattern);
  const to = end.trim().toUpperCase().match(pattern);
  if (!from || !to || from[1] !== to[1] || from[2].length !== to[2].length ||
    !trackingPattern.test(start.trim()) || !trackingPattern.test(end.trim()) || !number(weight)) {
    throw Error("Enter matching tracking numbers and a valid weight.");
  }
  const first = BigInt(from[2]);
  const count = BigInt(to[2]) - first + 1n;
  if (count < 1n || count > 500n) throw Error("A tracking range must contain 1 to 500 parcels.");
  return Array.from({ length: Number(count) }, (_, index) => ({
    tracking: from[1] + (first + BigInt(index)).toString().padStart(from[2].length, "0"),
    weight,
  }));
}

export function finalizeInvoice(invoice) {
  const { rates, parcels } = invoice;
  if (!invoice.customer.trim() || !invoice.reference.trim()) throw Error("Enter the customer name and invoice number.");
  if (!number(rates.base) || !number(rates.extra) || !number(rates.baseKg) || Number(rates.baseKg) <= 0) {
    throw Error("Enter valid base and additional rates and a base weight above zero.");
  }
  if (!parcels.length || parcels.length > 500) throw Error("Add 1 to 500 parcels.");
  const distinct = new Set();
  const lines = parcels.map(parcel => {
    const tracking = parcel.tracking.trim().toUpperCase();
    if (!trackingPattern.test(tracking) || distinct.has(tracking)) throw Error("Each parcel needs a valid, unique tracking number.");
    if (!number(parcel.weight) || (parcel.manual !== "" && !number(parcel.manual))) throw Error("Enter valid parcel weights and charges.");
    distinct.add(tracking);
    return { tracking, weight: Number(parcel.weight), charge: invoiceCharge(parcel, rates) };
  });
  const total = round(lines.reduce((sum, line) => sum + line.charge, 0));
  if (!Number.isFinite(total)) throw Error("The invoice amount is too large.");
  return { ...invoice, customer: invoice.customer.trim(), reference: invoice.reference.trim(),
    phone: invoice.phone.trim(), parcels: lines, total, issuedAt: new Date().toISOString() };
}
