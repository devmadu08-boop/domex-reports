import assert from "node:assert/strict";
import { test } from "node:test";
import { countCash, pettyCashForDate, previousAccountState, riderCollections, settlementRows } from "../src/utils/cashAccount.js";

test("account totals use saved rider cash, reconciliation exclusions, and the CS40 setting", () => {
  const entries = [
    { trackingNo: "100", value: "1,200.25" },
    { trackingNo: "CS401234567", value: "200" },
    { trackingNo: "102", value: "400" },
    { trackingNo: "103", value: "800" },
  ];
  const base = { entries, reconciliation: { ignoredExtraDelivered: ["102"], ignoredDeliveredAndRescheduled: ["103"] } };
  assert.deepEqual(riderCollections({ Rider: base, Second: { ...base, includeSpecialTracking: true } }).map(row => row.expected), [1200.25, 1400.25]);
  assert.equal(countCash({ 500: "2", coins: "15.50" }), 1015.5);
});

test("only finalized movements carry forward, including part receipts and a one-day hold", () => {
  const reports = [
    { date: "2026-11-26", account: { end: { done: true, cash: { 1000: 2 },
      customers: [{ id: "a", name: "Customer", amount: 500 }], banks: { cash: 600 } } } },
    { date: "2026-11-27", account: { morning: { done: true, paidVouchers: [{ id: "V1" }], payments: [
      { id: "2026-11-26:a", amount: 200 }, { id: "2026-11-26:cash", status: "hold", ref: "Approved" },
    ] } } },
    { date: "2026-11-28", account: { morning: { payments: [{ id: "2026-11-26:a", amount: 300 }] } } },
  ];
  const state = previousAccountState(reports, "2026-11-29");
  assert.deepEqual(state.previous, { date: "2026-11-26", cash: 2000 });
  assert.deepEqual(state.items.map(row => [row.remaining, row.due, row.held]), [[300, "2026-11-27", false], [600, "2026-11-28", true]]);
  assert.equal(state.usedVouchers.has("V1"), true);
  assert.equal(settlementRows(state.items, [{ id: "2026-11-26:cash", status: "hold", ref: "Again" }], "2026-11-29")[1].heldNow, false);
});

test("float reuses saved vouchers once and respects the selected date and clearance", () => {
  const make = (date, entries) => ({ date, pettyCash: { entries } });
  const base = { referenceNo: "v1", value: 300, paymentDate: "2026-11-26" };
  const reports = [
    make("2026-11-26", [base]),
    make("2026-11-27", [{ ...base, floatStatus: "passed", passedAt: "2026-11-30T10:00:00Z" }]),
    make("2026-11-30", [{ referenceNo: "future", value: 500 }]),
  ];
  const historical = pettyCashForDate(reports, "2026-11-28", 25000);
  assert.equal(historical.pendingTotal, 300);
  assert.equal(historical.entries.length, 1);
  assert.equal(historical.cashInHand, 24700);
  assert.equal(pettyCashForDate(reports, "2026-11-30", 25000).pendingTotal, 500);
});
