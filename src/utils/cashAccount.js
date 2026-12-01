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

export function nextWorkingDate(date) {
  const next = shiftDate(date);
  return new Date(next + "T00:00:00Z").getUTCDay() === 0 ? shiftDate(next) : next;
}

export function depositRows(end = {}) {
  if (end.depositMode === "rows") return end.deposits || [];
  return Object.entries(banks)
    .filter(([kind]) => end.banks?.[kind] != null && end.banks[kind] !== "")
    .map(([kind, name]) => ({ id: kind, kind, name: end.bankRefs?.[kind] || name, amount: end.banks[kind] }));
}

export function settlementDate(date, end) {
  return end?.settlementDate || (end?.done ? shiftDate(date) : nextWorkingDate(date));
}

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
  const due = settlementDate(date, end);
  return [
    ...(end.customers || []).map(row => ({ ...row, kind: "customer" })),
    ...(end.advances || []).map(row => ({ ...row, kind: "advance" })),
    ...depositRows(end).map(row => ({ ...row, name: row.name || banks[row.kind] })),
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

export function applySettledItems(items, morning, date) {
  if (!morning?.done) return items;
  return settlementRows(items, morning.payments, date).filter(row => row.left > 0).map(row => ({
    id: row.id, kind: row.kind, name: row.name, origin: row.origin, amount: row.amount,
    remaining: row.left, due: row.heldNow ? shiftDate(row.due) : row.due, held: row.held || row.heldNow,
  }));
}

export function previousAccountState(reports, date) {
  let previous = null;
  let nextDue = null;
  let items = [];
  const usedVouchers = new Set();
  for (const report of reports) {
    if (report.date >= date) break;
    const { end, morning, sameDayMorning, invoices } = report.account || {};
    const beforeClosing = morning?.afterSameDayClosing ? null : morning;
    const afterClosing = sameDayMorning || (morning?.afterSameDayClosing ? morning : null);
    items = applySettledItems(items, beforeClosing, report.date);
    if (end?.done) {
      items.push(...closingItems(report.date, end));
      items = applySettledItems(items, afterClosing, report.date);
      previous = { date: report.date, cash: countCash(afterClosing?.done ? afterClosing.closing : end.cash) };
      nextDue = afterClosing?.done ? nextWorkingDate(report.date) : settlementDate(report.date, end);
    }
    for (const phase of [beforeClosing, afterClosing]) {
      if (phase?.done) for (const voucher of phase.paidVouchers || []) usedVouchers.add(voucher.id);
    }
    items.push(...invoiceReceivables(report.date, invoices));
  }
  return { previous, nextDue, items, usedVouchers };
}

export function removeAccountRecord(store, date, section, invoiceId) {
  const record = store[date]?.account;
  if (!record || (section === "invoice" ? !record.invoices?.some(row => row.id === invoiceId) : !record[section])) {
    return { store, linked: [] };
  }
  const linked = [];
  const next = { ...store };
  const replace = (key, account) => {
    next[key] = { ...next[key], account: Object.values(account).some(value => Array.isArray(value) ? value.length : Boolean(value)) ? account : null,
      updatedAt: new Date().toISOString() };
  };
  const account = { ...record };
  if (section === "invoice") account.invoices = account.invoices.filter(row => row.id !== invoiceId);
  else delete account[section];
  replace(date, account);
  if (!["end", "invoice", "morning", "sameDayMorning"].includes(section)) return { store: next, linked };
  const plannedIds = new Set(section === "end" ? closingItems(date, record.end).map(row => row.id)
    : section === "invoice" ? [date + ":invoice-" + invoiceId] : (record[section].payments || []).map(row => row.id));
  for (const key of Object.keys(next).sort()) {
    if (key < date || !next[key].account) continue;
    const later = { ...next[key].account };
    for (const phase of ["morning", "sameDayMorning"]) {
      const morning = later[phase];
      if (!morning) continue;
      const usesClosing = section === "end" && (morning.previousClosing?.date === date || (key === date && (phase === "sameDayMorning" || morning.afterSameDayClosing)));
      const usesEntry = (morning.payments || []).some(row => plannedIds.has(row.id));
      const usesRemovedMorning = phase === "sameDayMorning" && ((key === date && section === "morning") || !later.morning);
      if (usesClosing || usesEntry || usesRemovedMorning) {
        for (const payment of morning.payments || []) plannedIds.add(payment.id);
        delete later[phase];
        replace(key, later);
        if (!linked.includes(key)) linked.push(key);
      }
    }
  }
  return { store: next, linked };
}
