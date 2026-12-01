import { amount, banks, countCash, denominations, depositRows, round, settlementDate, sum } from "./cashAccount.js";

const currency = new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" });
export const formatFinanceMoney = value => value == null ? "—" : currency.format(amount(value));
const m = formatFinanceMoney;
const table = (title, headings, rows) => ({ title, headings, rows });
const metrics = (entries) => entries.map(([label, value]) => [label, m(value)]);
const countRows = cash => denominations.filter(note => amount(cash?.[note]) > 0).map(note =>
  [note === "coins" ? "Other coins" : m(note), note === "coins" ? "—" : cash[note], m(amount(cash[note]) * (note === "coins" ? 1 : note))]);
const cashTable = (title, cash) => table(title, ["Denomination", "Quantity", "Amount"], countRows(cash));
const namedRows = (title, rows) => table(title, ["Reference", "Amount"], (rows || []).map(row => [row.name, m(row.amount)]));

export function buildInvoiceDocument(invoice, issued) {
  return {
    title: "Courier Invoice",
    reference: invoice.reference,
    status: issued ? "Issued" : "Draft",
    subtitle: "Bill to " + invoice.customer,
    metrics: [["Parcels", invoice.parcels.length], ["Total weight", invoice.parcels.reduce((total, row) => total + row.weight, 0).toFixed(3) + " kg"], ["Total charges", m(invoice.total)]],
    tables: [table("Parcel charges", ["No.", "Tracking number", "Weight (kg)", "Charge"],
      invoice.parcels.map((row, index) => [index + 1, row.tracking, row.weight.toFixed(3), m(row.charge)]))],
    note: "Base " + m(invoice.rates.base) + " up to " + invoice.rates.baseKg + " kg · " + m(invoice.rates.extra) + " per additional started kg. Manual charges are included where entered.",
    contact: invoice.phone ? { name: invoice.customer, phone: invoice.phone } : null,
  };
}

export function buildFinanceDocuments({ date, end, morning, sameDayMorning, petty, outstanding, pettyFloat }) {
  const result = {};
  if (end.done) {
    const riders = end.riderSnapshot || [];
    result.end = {
      title: "Day End Cash Report", status: "Finalized",
      metrics: metrics([["Physical closing cash", countCash(end.cash)], ["Rider expected", sum(riders, "expected")],
        ["Rider actual", sum(riders, "actual")], ["Rider variance", round(sum(riders, "actual") - sum(riders, "expected"))]]),
      tables: [table("Rider collection reconciliation", ["Rider", "Expected", "Actual", "Variance"],
        riders.map(row => [row.name, m(row.expected), m(row.actual), m(round(amount(row.actual) - amount(row.expected)))])),
      cashTable("Physical closing count", end.cash),
      table("Bank deposits · " + settlementDate(date, end), ["Report type", "Reference", "Amount"],
        depositRows(end).map(row => [banks[row.kind], row.name, m(row.amount)])),
      namedRows("Manual pending customer cash", end.customers), namedRows("Employee advances", end.advances)],
      note: end.note,
    };
  }
  for (const [key, phase] of [["morning", morning], ["sameDayMorning", sameDayMorning]]) {
    if (!phase?.done) continue;
    const rows = phase.settlementSnapshot || [];
    const received = sum(rows.filter(row => !row.isBank), "paidNow");
    const banked = sum(rows.filter(row => row.isBank), "paidNow");
    const expected = round(countCash(phase.opening) + received - banked - sum(phase.paidVouchers || []) - sum(phase.expenses || []));
    result[key] = {
      title: key === "sameDayMorning" ? "Same-day Closing Settlement" : "Morning Cash Settlement", status: "Finalized",
      metrics: metrics([["Opening cash", countCash(phase.opening)], ["Expected cash", expected],
        ["Final recount", countCash(phase.closing)], ["Variance", round(countCash(phase.closing) - expected)]]),
      tables: [table("Receipts and deposits", ["Reference", "Settled", "Remaining", "Bank slip / note"],
        rows.map(row => [row.name, m(row.paidNow), m(row.left), row.payment?.ref])),
      namedRows("Petty cash vouchers paid", phase.paidVouchers), namedRows("Other expenses", phase.expenses),
      cashTable("Opening recount", phase.opening), cashTable("Final recount", phase.closing)],
      note: phase.note,
    };
  }
  if (petty.done) {
    const { floatAmount, pendingTotal } = petty.floatSnapshot || pettyFloat;
    result.petty = {
      title: "Petty Cash Float Report", status: "Finalized",
      metrics: metrics([["Authorized float", floatAmount], ["Physical cash", countCash(petty.cash)], ["Pending vouchers", pendingTotal],
        ["Variance", round(countCash(petty.cash) + amount(pendingTotal) + sum(petty.other || []) - amount(floatAmount))]]),
      tables: [cashTable("Petty cash count", petty.cash), namedRows("Other float items", petty.other)],
    };
  }
  const types = { customer: "Customer cash", advance: "Employee advance", cash: "Cash Report", ecom: "E-com Report", registration: "Registration" };
  result.pending = {
    title: "Pending Cash Report", status: "Outstanding",
    metrics: metrics([["Customer cash", sum(outstanding.filter(row => row.kind === "customer"), "left")],
      ["Employee advances", sum(outstanding.filter(row => row.kind === "advance"), "left")],
      ["Bank deposits", sum(outstanding.filter(row => !["customer", "advance"].includes(row.kind)), "left")]]),
    tables: [table("Outstanding items", ["Reference", "Type", "Origin", "Due", "Outstanding", "Status"],
      outstanding.map(row => [row.name, types[row.kind], row.origin, row.due, m(row.left),
        row.due < date ? "Overdue" : row.held || row.heldNow ? "Held" : row.due === date ? "Due today" : "Upcoming"]))],
  };
  const finalized = [result.end, result.morning, result.sameDayMorning, result.petty].filter(Boolean);
  if (finalized.length) {
    result.finalized = {
      title: "All Finalized Account Reports", status: "Finalized",
      tables: finalized.flatMap(doc => [
        table(doc.title, ["Metric", "Amount"], doc.metrics),
        ...doc.tables,
        ...(doc.note?.trim() ? [table("Notes", ["Details"], [[doc.note]])] : []),
      ]),
    };
  }
  return result;
}

export function financePages(tables, capacity = 16) {
  const pages = [[]];
  let remaining = capacity;
  for (const section of tables) {
    let offset = 0;
    do {
      if (remaining < 4) { pages.push([]); remaining = capacity; }
      const rows = section.rows.slice(offset, offset + remaining - 3);
      pages.at(-1).push({ ...section, title: section.title + (offset ? " (continued)" : ""), rows });
      remaining -= Math.max(1, rows.length) + 3;
      offset += rows.length;
    } while (offset < section.rows.length);
  }
  return pages;
}
