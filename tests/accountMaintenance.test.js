import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRequire } from "node:module";
import { closingItems, nextWorkingDate, previousAccountState, removeAccountRecord } from "../src/utils/cashAccount.js";

const { createDeliveredArchive } = createRequire(import.meta.url)("../desktop/electron/deliveredArchive.cjs");

test("repeated deposits use stable IDs and the selected working date, including two settlements on one date", () => {
  const saturday = "2026-11-28", monday = "2026-11-30";
  assert.equal(nextWorkingDate(saturday), monday);
  const first = { done: true, settlementDate: monday, depositMode: "rows", deposits: [
    { id: "cash-1", kind: "cash", name: "Batch 1", amount: 100 },
    { id: "cash-2", kind: "cash", name: "Batch 2", amount: 200 },
    { id: "ecom-1", kind: "ecom", name: "Batch 3", amount: 300 },
  ] };
  const scheduled = closingItems(saturday, first);
  assert.equal(new Set(scheduled.map(row => row.id)).size, 3);
  assert.ok(scheduled.every(row => row.due === monday));
  const second = { done: true, settlementDate: monday, depositMode: "rows", deposits: [
    { id: "new", kind: "cash", name: "Monday batch", amount: 50 },
  ] };
  const morning = { done: true, payments: scheduled.map(row => ({ id: row.id, status: "banked", ref: "SLIP" })) };
  const sameDayMorning = { done: true, afterSameDayClosing: true, closing: { 100: 8 }, payments: [
    { id: monday + ":new", status: "banked", ref: "LATE-SLIP" },
  ] };
  const reports = [
    { date: saturday, account: { end: first } },
    { date: monday, account: { morning, end: second, sameDayMorning } },
  ];
  assert.deepEqual(previousAccountState(reports, "2026-12-01").items, []);
  assert.deepEqual(previousAccountState(reports, "2026-12-01").previous, { date: monday, cash: 800 });
  const removed = removeAccountRecord({
    [saturday]: { account: { end: first }, courierRows: [1] },
    [monday]: { account: { morning, end: second, sameDayMorning }, pettyCash: { entries: [1] } },
  }, saturday, "end");
  assert.deepEqual(removed.linked, [monday]);
  assert.deepEqual(removed.store[monday].account, { end: second });
  assert.deepEqual(removed.store[monday].pettyCash, { entries: [1] });
  assert.deepEqual(removed.store[saturday].courierRows, [1]);
});

test("Delivered PDF archive uses a SQLite index, normalizes report keys and keeps files inside the archive", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "domex-archive-"));
  const archive = createDeliveredArchive(root);
  t.after(() => { archive.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const meta = { branch: "Middeniya", rider: "../QA Rider", date: "2026-12-01" };
  const first = Buffer.from("%PDF-1.7\nFirst");
  assert.throws(() => archive.save({ ...meta, date: "2026-11-31" }, first), /valid report date/);
  assert.throws(() => archive.save(meta, Buffer.from("not a PDF")), /Invalid Delivered PDF/);
  const receipt = archive.save(meta, first);
  assert.match(receipt.filename, /^Delivered_QA_Rider_2026-12-01_/);
  const old = archive.find({ ...meta, rider: "../qa rider" });
  assert.ok(old.startsWith(root + path.sep));
  assert.deepEqual(fs.readFileSync(old), first);
  const replacement = Buffer.from("%PDF-1.7\nRevised");
  archive.save(meta, replacement);
  assert.deepEqual(fs.readFileSync(archive.find(meta)), replacement);
  assert.equal(fs.existsSync(old), false);
  assert.ok(fs.existsSync(path.join(root, "Database", "delivered-reports.sqlite")));
});
