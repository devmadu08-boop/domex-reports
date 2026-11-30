import assert from "node:assert/strict";
import { test } from "node:test";
import { finalizeInvoice, invoiceTrackingRange, parseInvoiceParcels } from "../src/utils/accountInvoice.js";
import { buildFinanceDocuments, financePages } from "../src/utils/accountDocuments.js";
import { invoiceReceivables, previousAccountState } from "../src/utils/cashAccount.js";

const date = "2026-12-01";
function sample() {
  const parcels = parseInvoiceParcels("Tracking Weight\nCS402343405 1.2kg\n004023435 2.1\nCS402343406", "1")
    .map(row => ({ ...row, manual: row.tracking === "CS402343406" ? "0" : "" }));
  return finalizeInvoice({ id: "i1", customer: "Customer", reference: "A-001", phone: "",
    rates: { base: 400, baseKg: 1, extra: 100 }, parcels });
}

test("invoice imports weights and tracking ranges, rounds extra kg up and preserves a zero override", () => {
  const invoice = sample();
  assert.equal(invoice.total, 1100);
  assert.deepEqual(invoice.parcels.map(row => row.charge), [500, 600, 0]);
  assert.deepEqual(invoiceTrackingRange("CS00099", "CS00101", "3").map(row => row.tracking), ["CS00099", "CS00100", "CS00101"]);
  assert.throws(() => invoiceTrackingRange("CS00100", "CS00700", "1"), /500/);
});

test("an issued invoice becomes one customer receivable, and only finalized receipts reduce it", () => {
  const invoice = sample(), [item] = invoiceReceivables(date, [invoice]);
  const reports = [
    { date, account: { invoices: [invoice], end: { done: true } } },
    { date: "2026-12-02", account: { morning: { done: true, payments: [{ id: item.id, amount: 325 }] } } },
    { date: "2026-12-03", account: { morning: { payments: [{ id: item.id, amount: 200 }] } } },
  ];
  const { items } = previousAccountState(reports, "2026-12-04");
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].kind, items[0].due, items[0].remaining], ["customer", "2026-12-02", 775]);
});

test("combined reports include finalized sections only and pagination preserves all records", () => {
  const docs = buildFinanceDocuments({ date, end: { done: true }, morning: { done: false }, petty: {}, outstanding: [], pettyFloat: {} });
  assert.deepEqual(Object.keys(docs), ["end", "pending", "finalized"]);
  const rows = Array.from({ length: 500 }, (_, index) => [index]);
  const pages = financePages([{ title: "Parcel charges", headings: ["Tracking"], rows }]);
  assert.deepEqual(pages.flat().flatMap(page => page.rows), rows);
});
