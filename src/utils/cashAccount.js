import { getIncludedDeliveredEntries, totalDeliveredCash } from "./deliveredCash.js";
import { calculatePettyCashFloat, getPettyCashVoucherKey } from "./pettyCash.js";

export const denominations = [5000, 2000, 1000, 500, 100, 50, 20, 10, "coins"];
export const banks = { cash: "Cash Report", ecom: "E-com Report", registration: "Registration" };
export const round = value => Number(value.toFixed(2));
export const amount = value => Number.isFinite(Number(value)) ? Number(value) : 0;
export const sum = (rows, field = "amount") => round(rows.reduce((total, row) => total + amount(row[field]), 0));
export const countCash = cash => round(denominations.reduce((total, note) =>
  total + amount(cash?.[note]) * (note === "coins" ? 1 : note), 0));
export const hasCount = cash => Object.values(cash || {}).some(value => value !== "");
export const shiftDate = date => new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);

export function riderCollections(delivered) {
  return Object.entries(delivered || {}).flatMap(([id, report]) => {
    if (!report.entries?.length) return [];
    const entries = getIncludedDeliveredEntries(report.entries, report.reconciliation);
    return [{ id, name: report.riderName || id, expected: round(totalDeliveredCash(entries, report.includeSpecialTracking)) }];
  });
}

export function pettyCashForDate(reports, date, floatAmount) {
  const vouchers = new Map();
  for (const report of reports) {
    if (report.date > date) continue;
    for (const entry of report.pettyCash?.entries || []) {
      const id = getPettyCashVoucherKey(entry) || entry.id;
      const effectiveDate = entry.paymentDate || report.date;
      if (!id || effectiveDate > date) continue;
      const passed = entry.floatStatus === "passed" &&
        (!entry.passedAt || entry.passedAt.slice(0, 10) <= date);
      vouchers.set(id, { ...entry, id, effectiveDate, floatStatus: passed ? "passed" : "pending" });
    }
  }
  const entries = [...vouchers.values()];
  return { entries, ...calculatePettyCashFloat(entries, floatAmount) };
}

export function closingItems(date, end) {
  const due = shiftDate(date);
  return [
    ...(end.customers || []).map(row => ({ ...row, kind: "customer" })),
    ...(end.advances || []).map(row => ({ ...row, kind: "advance" })),
    ...Object.entries(banks).map(([id, name]) => ({ id, name: end.bankRefs?.[id] || name, kind: id, amount: end.banks?.[id] })),
  ].filter(row => amount(row.amount) > 0).map(row => ({
    ...row, id: date + ":" + row.id, origin: date, due, remaining: amount(row.amount), held: false,
  }));
}

export function invoiceReceivables(date, invoices) {
  return (invoices || []).filter(invoice => amount(invoice.total) > 0).map(invoice => ({
    id: date + ":invoice-" + invoice.id,
    kind: "customer",
    name: invoice.customer + " · " + invoice.reference,
    origin: date,
    due: shiftDate(date),
    amount: invoice.total,
    remaining: invoice.total,
    held: false,
  }));
}

export function settlementRows(items, payments, date) {
  return items.map(item => {
    const payment = (payments || []).find(row => row.id === item.id) || {};
    const isBank = Object.hasOwn(banks, item.kind);
    const canHold = item.kind === "cash" && item.due === date && !item.held;
    const heldNow = canHold && payment.status === "hold" && Boolean(payment.ref?.trim());
    const paidNow = isBank
      ? (payment.status === "banked" && payment.ref?.trim() ? item.remaining : 0)
      : Math.max(0, Math.min(amount(payment.amount), item.remaining));
    return { ...item, payment, isBank, canHold, heldNow, paidNow, left: round(item.remaining - paidNow) };
  });
}

export function previousAccountState(reports, date) {
  let previous = null;
  let items = [];
  const usedVouchers = new Set();
  for (const report of reports) {
    if (report.date >= date) break;
    const { end, morning, invoices } = report.account || {};
    if (morning?.done) {
      for (const voucher of morning.paidVouchers || []) usedVouchers.add(voucher.id);
      items = settlementRows(items, morning.payments, report.date).filter(row => row.left > 0).map(row => ({
        id: row.id, kind: row.kind, name: row.name, origin: row.origin, amount: row.amount,
        remaining: row.left, due: row.heldNow ? shiftDate(row.due) : row.due, held: row.held || row.heldNow,
      }));
    }
    if (end?.done) {
      previous = { date: report.date, cash: countCash(end.cash) };
      items.push(...closingItems(report.date, end));
    }
    items.push(...invoiceReceivables(report.date, invoices));
  }
  return { previous, items, usedVouchers };
}
