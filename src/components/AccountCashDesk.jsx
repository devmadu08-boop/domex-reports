import { useEffect, useRef, useState } from "react";
import { Banknote, Calculator, Save, Trash2, WalletCards } from "lucide-react";
import { addDataChangeListener, getAllReports, getReportByDate, saveReportType, updateSavedFinanceReports } from "../services/reportStorage.js";
import { buildFinanceDocuments, buildInvoiceDocument } from "../utils/accountDocuments.js";
import AccountDocument from "./AccountDocument.jsx";
import AccountInvoiceStudio from "./AccountInvoiceStudio.jsx";
import {
  amount, applySettledItems, banks, closingItems, countCash, denominations, depositRows, hasCount, invoiceReceivables, pettyCashForDate,
  previousAccountState, removeAccountRecord, riderCollections, round, settlementDate, settlementRows, shiftDate, sum,
} from "../utils/cashAccount.js";
import "./AccountCashDesk.css";
import CashCalculator from "./CashCalculator.jsx";

const money = value => value == null ? "—" : new Intl.NumberFormat("en-LK", {
  style: "currency", currency: "LKR", minimumFractionDigits: 2,
}).format(value);
const present = value => value != null && value !== "";
const validAmount = value => present(value) && Number.isFinite(Number(value)) && Number(value) >= 0;
const validCount = cash => hasCount(cash) && Object.entries(cash).every(([note, value]) =>
  !present(value) || (validAmount(value) && (note === "coins" || Number.isInteger(Number(value)))));
const validRows = rows => (rows || []).every(row => row.name?.trim() && validAmount(row.amount));
const views = [["overview", "Overview"], ["end", "Day End"], ["morning", "Morning Settlement"], ["petty", "Petty Cash"], ["pending", "Pending"], ["invoices", "Invoices"], ["documents", "Reports"], ["history", "History"]];
const isBank = row => Object.hasOwn(banks, row.kind);
const kindLabel = row => banks[row.kind] || (row.kind === "customer" ? "Customer cash" : "Employee advance");

function Field({ label, value, onChange, text = false, integer = false, disabled = false }) {
  return <label className="account-field"><span>{label}</span>
    <input type={text ? "text" : "number"} min={text ? undefined : 0} step={integer ? 1 : "0.01"}
      value={value ?? ""} disabled={disabled} onChange={event => onChange(event.target.value)} />
  </label>;
}

function Panel({ title, children }) {
  return <section className="glass-panel account-panel"><h3>{title}</h3>{children}</section>;
}

function Metrics({ items }) {
  return <dl className="account-metrics">{items.map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{money(value)}</dd></div>)}</dl>;
}

function CashCount({ title, cash = {}, onChange, locked }) {
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const launch = useRef(null);
  function closeCalculator() {
    setCalculatorOpen(false);
    requestAnimationFrame(() => launch.current?.focus());
  }
  return <Panel title={title}><div className="account-fields">{denominations.map(note =>
    <Field key={note} label={note === "coins" ? "Coins (LKR)" : note + " × notes"} integer={note !== "coins"}
      value={cash[note]} disabled={locked} onChange={value => onChange({ ...cash, [note]: value })} />
  )}</div><p className="account-total">Counted cash <strong>{hasCount(cash) ? money(countCash(cash)) : "—"}</strong></p>
    {!locked && <button ref={launch} type="button" className="account-button cash-calculator-launch"
      data-html2canvas-ignore="true" onClick={() => setCalculatorOpen(true)}><Calculator size={16} /> Open cash calculator</button>}
    {!locked && calculatorOpen && <CashCalculator title={title} cash={cash} onApply={onChange} onClose={closeCalculator} />}
  </Panel>;
}

function EntryRows({ title, rows = [], onChange, locked }) {
  const update = (id, key, value) => onChange(rows.map(row => row.id === id ? { ...row, [key]: value } : row));
  return <Panel title={title}>
    {rows.map(row => <div className="account-entry" key={row.id}>
      <Field label="Name / reference" text value={row.name} disabled={locked} onChange={value => update(row.id, "name", value)} />
      <Field label="Amount" value={row.amount} disabled={locked} onChange={value => update(row.id, "amount", value)} />
      {!locked && <button className="account-button" onClick={() => onChange(rows.filter(item => item.id !== row.id))}>Remove</button>}
    </div>)}
    {!rows.length && <p className="account-muted">No entries.</p>}
    {!locked && <button className="account-button" onClick={() => onChange([...rows, { id: crypto.randomUUID(), name: "", amount: "" }])}>Add entry</button>}
  </Panel>;
}

function Table({ headings, children }) {
  return <div className="account-table"><table><thead><tr>{headings.map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export default function AccountCashDesk({ date, initialView = "overview", branch, floatAmount, canOpenPettyCash, onOpenPettyCash, onDateChange }) {
  const [view, setView] = useState(initialView);
  const [, setRevision] = useState(0);
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState("");
  const [documentType, setDocumentType] = useState("pending");
  const [invoicePreview, setInvoicePreview] = useState(null);
  const [settlementStage, setSettlementStage] = useState("closing");
  useEffect(() => addDataChangeListener(() => setRevision(value => value + 1)), []);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const reports = getAllReports();
  const saved = reports.find(row => row.date === date)?.account || {};
  const record = draft?.value || saved;
  const { end = {}, morning: regularMorning = {}, sameDayMorning = {}, petty = {} } = record;
  const hasTwoSettlements = end.done && settlementDate(date, end) === date && regularMorning.done && !regularMorning.afterSameDayClosing;
  const morningKey = hasTwoSettlements && settlementStage === "closing" ? "sameDayMorning" : "morning";
  const morning = morningKey === "sameDayMorning" ? sameDayMorning : regularMorning;
  const { previous, nextDue, items, usedVouchers } = previousAccountState(reports, date);
  const liveRiders = riderCollections(getReportByDate(date).delivered);
  const riders = end.done ? end.riderSnapshot || [] : liveRiders.map(rider => ({
    ...rider, actual: (end.riderActual || []).find(row => row.id === rider.id)?.actual,
  }));
  const completeRiders = riders.every(rider => validAmount(rider.actual));
  const riderDifference = completeRiders ? round(sum(riders, "actual") - sum(riders, "expected")) : null;
  const invoices = saved.invoices || [];
  const invoiceItems = invoiceReceivables(date, invoices).map(row => ({ ...row, left: row.remaining }));
  const pendingReceipts = round(sum(end.customers || []) + sum(end.advances || []) + sum(invoiceItems));
  const deposits = depositRows(end);
  const dueDate = settlementDate(date, end);
  const bankDue = sum(deposits);
  const sameDay = Boolean(morningKey === "sameDayMorning" || morning.afterSameDayClosing || (!hasTwoSettlements && !morning.done && end.done && dueDate === date));
  const morningItems = sameDay ? [...applySettledItems(items, hasTwoSettlements ? regularMorning : null, date), ...closingItems(date, end)] : items;
  const openingSource = sameDay ? { date, cash: countCash(end.cash) } : previous;
  const closingCash = countCash(end.cash);
  const settlements = morning.done && morning.settlementSnapshot
    ? morning.settlementSnapshot : settlementRows(morningItems, morning.payments, date);
  const pettySource = pettyCashForDate(reports, date, floatAmount);
  if (morningKey === "sameDayMorning") {
    for (const voucher of regularMorning.paidVouchers || []) usedVouchers.add(voucher.id);
  }
  const voucherChoices = pettySource.entries.filter(voucher => !usedVouchers.has(voucher.id)
    && (voucher.floatStatus !== "passed" || morning.voucherIds?.includes(voucher.id)));
  const paidVouchers = morning.done ? morning.paidVouchers || [] : voucherChoices
    .filter(voucher => morning.voucherIds?.includes(voucher.id))
    .map(voucher => ({ id: voucher.id, name: voucher.referenceNo || voucher.id, amount: amount(voucher.value) }));
  const morningCash = countCash(morning.opening);
  const received = sum(settlements.filter(row => !row.isBank), "paidNow");
  const banked = sum(settlements.filter(row => row.isBank), "paidNow");
  const expected = round(morningCash + received - banked - sum(paidVouchers) - sum(morning.expenses || []));
  const prior = morning.done ? morning.previousClosing || openingSource : openingSource;
  const openingDiff = prior && hasCount(morning.opening) ? round(morningCash - prior.cash) : null;
  const closingDiff = hasCount(morning.closing) ? round(countCash(morning.closing) - expected) : null;
  const floatSnapshot = petty.done ? petty.floatSnapshot : null;
  const pendingVouchers = floatSnapshot?.pendingTotal ?? pettySource.pendingTotal;
  const authorizedFloat = floatSnapshot?.floatAmount ?? amount(floatAmount);
  const floatBalance = round(countCash(petty.cash) + pendingVouchers + sum(petty.other || []) - authorizedFloat);
  function outstandingAfter(rows, closing, includedClosing) {
    return [
      ...rows.filter(row => row.left > 0).map(row => ({ ...row, due: row.heldNow ? shiftDate(row.due) : row.due })),
      ...(closing?.done && !includedClosing ? closingItems(date, closing).map(row => ({ ...row, left: row.remaining })) : []),
      ...invoiceItems,
    ];
  }
  const officialAfterClosing = saved.sameDayMorning?.done ? saved.sameDayMorning : saved.morning?.afterSameDayClosing ? saved.morning : null;
  const officialSameDay = Boolean(officialAfterClosing?.done && saved.end?.done);
  const officialItems = officialSameDay ? [
    ...applySettledItems(items, officialAfterClosing === saved.morning ? null : saved.morning, date),
    ...closingItems(date, saved.end),
  ] : items;
  const officialOutstanding = outstandingAfter(
    settlementRows(officialItems, officialSameDay ? officialAfterClosing.payments : saved.morning?.done ? saved.morning.payments : [], date), saved.end, officialSameDay,
  );
  const documents = buildFinanceDocuments({
    date, end: saved.end || {}, morning: saved.morning || {}, sameDayMorning: saved.sameDayMorning, petty: saved.petty || {},
    outstanding: officialOutstanding, pettyFloat: { floatAmount, pendingTotal: pettySource.pendingTotal },
  });
  const invoiceIssueBlocked = reports.some(row => row.date > date && (row.account?.morning?.done || row.account?.sameDayMorning?.done));
  const laterFinalized = reports.some(row => row.date > date && (row.account?.end?.done || row.account?.morning?.done || row.account?.sameDayMorning?.done));

  function change(section, patch) {
    if (section === "morning") section = morningKey;
    setDraft({ base: draft?.base ?? JSON.stringify(saved), value: { ...record, [section]: { ...record[section], ...patch } } });
    setMessage("");
  }

  function save(next, base = draft?.base ?? JSON.stringify(saved)) {
    if (JSON.stringify(getReportByDate(date).account || {}) !== base) {
      setMessage("This date changed on another device. Reload the saved record before making further changes.");
      return false;
    }
    try {
      saveReportType(date, "account", next);
      setDraft(null);
      setMessage("Saved.");
      return true;
    } catch (error) {
      setMessage(error.message || "Could not save the account record.");
      return false;
    }
  }

  function updatePayment(id, patch) {
    const payments = morning.payments || [];
    const current = payments.find(row => row.id === id);
    change("morning", { payments: [...payments.filter(row => row.id !== id), { ...current, id, ...patch }] });
  }

  function finalize(section) {
    let patch = {};
    let error = "";
    if (section !== "petty" && laterFinalized) error = "A later finalized record depends on this date.";
    else if (section === "end") {
      if (!validCount(end.cash)) error = "Enter a physical cash count. Enter zero if there is no cash.";
      else if (previous && nextDue <= date && !regularMorning.done) error = "Finalize the previous closing’s morning settlement first.";
      else if (dueDate < date) error = "Choose a settlement date on or after the closing date.";
      else if (deposits.some(row => !Object.hasOwn(banks, row.kind) || !validAmount(row.amount))) error = "Complete each deposit amount or remove the unfinished row.";
      else if (!validRows(end.customers) || !validRows(end.advances)) error = "Complete all pending receipt entries.";
      else if (!completeRiders) error = "Enter actual cash collected for every rider.";
      else if (riderDifference && !end.note?.trim()) error = "Explain the rider collection variance in the handover note.";
      patch = { riderSnapshot: riders, riderActual: [], settlementDate: dueDate };
    } else if (section === "morning") {
      if ((!openingSource && !morningItems.length) || (end.done && !sameDay)) error = "Choose the settlement date saved on the closing, or use a date with an open Day End.";
      else if (!sameDay && previous && nextDue > date) error = "This closing is scheduled for settlement on " + nextDue + ".";
      else if (!validCount(morning.opening) || !validCount(morning.closing)) error = "Complete both physical cash counts.";
      else if (!validRows(morning.expenses)) error = "Complete all expense entries.";
      else if ((morning.voucherIds || []).length !== paidVouchers.length) error = "Review vouchers that are unavailable or already recorded as paid.";
      else if (settlements.some(row => !row.isBank && present(row.payment.amount)
        && (!validAmount(row.payment.amount) || amount(row.payment.amount) > row.remaining))) error = "A receipt exceeds its outstanding balance or has an invalid amount.";
      else if (settlements.some(row => row.isBank && row.payment.status === "banked" && !row.payment.ref?.trim())) error = "Enter a bank slip reference for every deposit.";
      else if (settlements.some(row => row.payment.status === "hold" && !row.heldNow)) error = "Enter a reason for the eligible one-day Cash Report hold.";
      else if (settlements.some(row => row.isBank && row.left > 0 && row.due <= date && !row.heldNow)) error = "Settle all due deposits or record an eligible Cash Report hold.";
      else if (expected < 0) error = "Payments exceed the cash available.";
      else if ((openingDiff || closingDiff || settlements.some(row => !row.isBank && row.left > 0 && row.due <= date))
        && !morning.note?.trim()) error = "Explain variances or overdue receipts in the settlement note.";
      patch = { paidVouchers, settlementSnapshot: settlements, previousClosing: openingSource, afterSameDayClosing: sameDay };
    } else {
      if (!validCount(petty.cash) || authorizedFloat <= 0 || !validRows(petty.other)) error = "Set the authorized float in Petty Cash Management and complete the physical count and entries.";
      patch = { floatSnapshot: { floatAmount: authorizedFloat, pendingTotal: pendingVouchers } };
    }
    if (error) return setMessage(error);
    if (!window.confirm("Finalize and lock this record?")) return;
    const key = section === "morning" ? morningKey : section;
    save({ ...record, [key]: { ...record[key], ...patch, done: true, savedAt: new Date().toISOString() } });
  }

  function reopen(section) {
    const futurePayment = section === "end" && reports.some(row => row.date >= date
      && row.account?.morning?.payments?.some(payment => payment.id.startsWith(date + ":")));
    if (section !== "petty" && (laterFinalized || futurePayment || (section === "morning" && end.done && !morning.afterSameDayClosing) || (section === "end" && (regularMorning.afterSameDayClosing && regularMorning.done || sameDayMorning.done)))) {
      return setMessage("A linked record depends on this phase. Clear the linked draft or reopen the later record first.");
    }
    if (!window.confirm("Reopen this record for correction?")) return;
    if (section === "morning") section = morningKey;
    const current = record[section];
    const patch = section === "end" ? { riderActual: (current.riderSnapshot || []).map(({ id, actual }) => ({ id, actual })) } : {};
    save({ ...record, [section]: { ...current, ...patch, done: false } });
  }

  function deleteRecord(section, id) {
    if (draft && !window.confirm("Discard unsaved account edits before deleting a saved record?")) return;
    try {
      let removed = false;
      updateSavedFinanceReports(store => {
        const result = removeAccountRecord(store, date, section, id);
        if (result.store === store) return store;
        const linked = result.linked.length ? " Linked morning settlements will also be cleared: " + result.linked.join(", ") + "." : "";
        const label = section === "invoice" ? "invoice" : views.find(([key]) => key === section)?.[1] || section;
        if (!window.confirm("Delete this " + label + " record for " + date + "?" + linked)) return store;
        removed = true;
        return result.store;
      });
      if (removed) { setDraft(null); setInvoicePreview(null); setMessage("Account record deleted."); }
    } catch (error) { setMessage(error.message || "Could not delete this record."); }
  }

  function clearAccount() {
    const label = view === "history" ? "every date" : date;
    if (!window.confirm("Clear all Account closings, settlements, float counts and invoices for this branch across " + label + "?")) return;
    try {
      let applied = false;
      updateSavedFinanceReports(store => {
        if (view === "history") {
          applied = true;
          return Object.fromEntries(Object.entries(store).map(([key, value]) =>
            [key, value.account ? { ...value, account: null, updatedAt: new Date().toISOString() } : value]));
        }
        let next = store;
        const linked = new Set();
        for (const section of ["end", "morning", "sameDayMorning", "petty", "invoice"]) {
          const ids = section === "invoice" ? (store[date]?.account?.invoices || []).map(invoice => invoice.id) : [undefined];
          for (const id of ids) {
            const result = removeAccountRecord(next, date, section, id);
            next = result.store;
            result.linked.forEach(key => { if (key !== date) linked.add(key); });
          }
        }
        if (linked.size && !window.confirm("Also clear linked morning settlements on " + [...linked].join(", ") + "?")) return store;
        applied = true;
        return next;
      });
      if (applied) { setDraft(null); setInvoicePreview(null); setMessage("Account clear completed."); }
    } catch (error) { setMessage(error.message || "Could not clear the Account records."); }
  }

  function openDocument(type) {
    setDocumentType(type);
    setInvoicePreview(null);
    setView("documents");
  }

  function issueInvoice(invoice) {
    if (invoiceIssueBlocked) { setMessage("An invoice cannot be added before a later finalized settlement."); return false; }
    if (reports.some(row => row.account?.invoices?.some(item => item.reference.toLowerCase() === invoice.reference.toLowerCase()))) {
      setMessage("That invoice number already exists for this branch.");
      return false;
    }
    if (!save({ ...record, invoices: [...invoices, invoice] })) return false;
    setInvoicePreview({ invoice, issued: true });
    setView("invoices");
    return true;
  }

  const activeKey = view === "morning" ? morningKey : view;
  const active = record[activeKey] || {};
  const editable = ["end", "morning", "petty"].includes(view);
  const chooseDate = next => {
    if (!draft || window.confirm("Switch date and discard unsaved changes?")) onDateChange(next);
  };

  return <div className="account-desk">
    <nav className="account-tabs" aria-label="Account views">{views.map(([id, label]) =>
      <button key={id} type="button" aria-pressed={view === id} onClick={() => { setView(id); setInvoicePreview(null); setMessage(""); }}>{label}</button>)}</nav>
    <div className="account-toolbar">
      <label className="account-field"><span>Account date</span><input type="date" value={date} onChange={event => { if (event.target.value) chooseDate(event.target.value); }} /></label>
      {editable && <span className="account-status">{active.done ? "Finalized" : "Draft"}</span>}
      {draft && <><button className="account-button primary" onClick={() => save(record)}><Save size={16} /> Save draft</button>
        <button className="account-button" onClick={() => { setDraft(null); setMessage("Saved data loaded."); }}>Reload saved</button></>}
      {editable && (active.done
        ? <button className="account-button" onClick={() => reopen(view)}>Reopen</button>
        : <button className="account-button primary" onClick={() => finalize(view)}>Finalize</button>)}
      {view === "end" && end.done && <button className="account-button" onClick={() => {
        if (dueDate === date) { setSettlementStage("closing"); setView("morning"); }
        else if (!draft || window.confirm("Switch date and discard unsaved changes?")) onDateChange(dueDate, "morning");
      }}>Open settlement · {dueDate}</button>}
      {editable && saved[activeKey] && <button className="account-button danger" onClick={() => deleteRecord(activeKey)}><Trash2 size={16} /> Delete record</button>}
      {view === "history" && <button className="account-button danger" onClick={clearAccount}><Trash2 size={16} /> Clear all Account records</button>}
      {view !== "history" && Object.keys(saved).length > 0 && <button className="account-button danger" onClick={clearAccount}>Clear this date</button>}
      {editable && documents[activeKey] && <button className="account-button" onClick={() => openDocument(activeKey)}>View finalized report</button>}
      {view === "pending" && <button className="account-button" onClick={() => openDocument("pending")}>View pending cash report</button>}
    </div>
    {message && <p className="account-message" role="status">{message}</p>}
    <div className="account-report">
      <header className="account-banner"><Banknote size={30} /><div><h2>{views.find(([id]) => id === view)?.[1]}</h2><p>DOMEX · {branch} · {date}</p></div></header>

      {view === "overview" && <>
        <div className="account-overview-actions">
          <button className="account-button primary" onClick={() => setView("end")}>Prepare Day End</button>
          <button className="account-button" onClick={() => setView("morning")}>Reconcile cash</button>
          <button className="account-button" onClick={() => setView("invoices")}>Create invoice</button>
          <button className="account-button" onClick={() => openDocument("pending")}>View pending cash</button>
        </div>
        <Metrics items={[["Physical closing cash", hasCount(end.cash) ? closingCash : null],
          ["Morning final recount", hasCount(morning.closing) ? countCash(morning.closing) : null],
          ["Outstanding receipts", sum(officialOutstanding.filter(row => !isBank(row)), "left")],
          ["Unbanked deposits", sum(officialOutstanding.filter(isBank), "left")]]} />
        <div className="account-grid">
          <Panel title="Day End"><p>Count branch cash and reconcile rider collections and deposits.</p><button className="account-button" onClick={() => setView("end")}>Open Day End</button></Panel>
          <Panel title="Morning Settlement"><p>Recount cash, record receipts and deposits, and link paid vouchers.</p><button className="account-button" onClick={() => setView("morning")}>Open Morning</button></Panel>
        </div>
      </>}

      {view === "end" && <>
        <Metrics items={[["Physical cash", hasCount(end.cash) ? closingCash : null], ["Pending receipts", pendingReceipts],
          ["Rider variance", riders.length ? riderDifference : null], ["Scheduled bank deposits", bankDue]]} />
        <div className="account-grid">
          <CashCount title="Physical closing cash" cash={end.cash} onChange={cash => change("end", { cash })} locked={end.done} />
          <Panel title="Bank deposits">
            <label className="account-field"><span>Morning settlement date</span>
              <input type="date" min={date} value={dueDate} disabled={end.done}
                onChange={event => { if (event.target.value) change("end", { settlementDate: event.target.value }); }} />
            </label>
            <p className="account-muted">Choose the working date after a holiday, or select the closing date to settle on the same day.</p>
            {deposits.map((row, index) => {
              const edit = (key, value) => change("end", { depositMode: "rows", deposits: deposits.map(item =>
                item.id === row.id ? { ...item, [key]: value } : item) });
              return <div className="account-deposit-row" key={row.id}>
                <label className="account-field"><span>Deposit {index + 1} type</span>
                  <select aria-label={"Deposit " + (index + 1) + " type"} value={row.kind} disabled={end.done}
                    onChange={event => edit("kind", event.target.value)}>
                    {Object.entries(banks).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
                <Field label={"Deposit " + (index + 1) + " reference"} value={row.name} text disabled={end.done} onChange={value => edit("name", value)} />
                <Field label={"Deposit " + (index + 1) + " amount"} value={row.amount} disabled={end.done} onChange={value => edit("amount", value)} />
                {!end.done && <button type="button" className="account-button"
                  onClick={() => change("end", { depositMode: "rows", deposits: deposits.filter(item => item.id !== row.id) })}>Remove</button>}
              </div>;
            })}
            {!end.done && <button type="button" className="account-button" onClick={() => change("end", {
              depositMode: "rows", deposits: [...deposits, { id: crypto.randomUUID(), kind: "cash", name: "", amount: "" }],
            })}>Add deposit</button>}
            <p className="account-total">Projected cash after deposits <strong>{money(round(closingCash + pendingReceipts - bankDue))}</strong></p>
          </Panel>
          <div className="account-invoice">
            <EntryRows title="Pending customer cash" rows={end.customers} locked={end.done} onChange={customers => change("end", { customers })} />
            {!!invoiceItems.length && <Panel title="From courier invoices"><p>{invoiceItems.length} invoices · {money(sum(invoiceItems))}</p>
              <button className="account-button" onClick={() => setView("invoices")}>View invoices</button></Panel>}
          </div>
          <EntryRows title="Employee advances" rows={end.advances} locked={end.done} onChange={advances => change("end", { advances })} />
        </div>
        <Panel title="Rider collection reconciliation">
          <p className="account-muted">Expected amounts follow saved Delivered Reports for this date. Record actual cash handed over. The physical count already includes rider cash.</p>
          {riders.length ? <Table headings={["Rider", "Delivered Report", "Actual received", "Variance"]}>{riders.map(rider =>
            <tr key={rider.id}><td>{rider.name}</td><td>{money(rider.expected)}</td><td><Field label={"Actual cash · " + rider.name}
              value={rider.actual} disabled={end.done} onChange={actual => change("end", {
                riderActual: [...(end.riderActual || []).filter(row => row.id !== rider.id), { id: rider.id, actual }],
              })} /></td><td>{money(validAmount(rider.actual) ? round(amount(rider.actual) - rider.expected) : null)}</td></tr>)}</Table>
            : <p className="account-muted">No saved Delivered Reports for this date.</p>}
          <Field label="Handover note" value={end.note} text disabled={end.done} onChange={note => change("end", { note })} />
        </Panel>
      </>}

      {view === "morning" && <>
        {hasTwoSettlements && <div className="account-tabs" aria-label="Settlement sessions">
          <button type="button" aria-pressed={settlementStage === "earlier"} onClick={() => setSettlementStage("earlier")}>Earlier morning</button>
          <button type="button" aria-pressed={settlementStage === "closing"} onClick={() => setSettlementStage("closing")}>After today’s closing</button>
        </div>}
        <p className="account-muted">{prior ? "Opening source: finalized Day End on " + prior.date : "Finalize a Day End or issue a customer invoice to start settlement."}</p>
        <Metrics items={[["Previous closing", prior?.cash], ["Opening variance", openingDiff], ["Expected cash in hand", expected], ["Final recount variance", closingDiff]]} />
        <div className="account-grid">
          <CashCount title="Opening recount" cash={morning.opening} onChange={opening => change("morning", { opening })} locked={morning.done} />
          <CashCount title="Final recount" cash={morning.closing} onChange={closing => change("morning", { closing })} locked={morning.done} />
        </div>
        <Panel title="Receipts and deposits">
          {settlements.length ? <Table headings={["Reference / due", "Outstanding", "Record settlement", "Remaining"]}>{settlements.map(row =>
            <tr key={row.id}><td><strong>{row.name}</strong><small>{kindLabel(row)} · {row.due}</small></td><td>{money(row.remaining)}</td><td>
              {row.isBank ? <>
                <label className="account-field"><span>Bank action</span><select disabled={morning.done} value={row.payment.status || "pending"}
                  onChange={event => updatePayment(row.id, { status: event.target.value, ref: "" })}>
                  <option value="pending">Pending</option><option value="banked">Banked</option>
                  {(row.canHold || row.payment.status === "hold") && <option value="hold">Hold one day</option>}
                </select></label>
                {["banked", "hold"].includes(row.payment.status) && <Field label={row.payment.status === "hold" ? "Hold reason" : "Bank slip reference"}
                  text disabled={morning.done} value={row.payment.ref} onChange={ref => updatePayment(row.id, { ref })} />}
              </> : <Field label={"Received · " + row.name} disabled={morning.done} value={row.payment.amount} onChange={value => updatePayment(row.id, { amount: value })} />}
            </td><td>{money(row.left)}{row.heldNow && <small>Held until {shiftDate(row.due)}</small>}</td></tr>)}</Table>
            : <p className="account-muted">No outstanding items from prior closings.</p>}
        </Panel>
        <Panel title="Petty cash vouchers paid from branch cash">
          <p className="account-muted">Select a voucher only when cash was paid from the branch collections in this settlement.</p>
          {morning.done ? (paidVouchers.length ? paidVouchers.map(voucher => <p key={voucher.id}>{voucher.name} · {money(voucher.amount)}</p>) : <p>None recorded.</p>)
            : voucherChoices.map(voucher => <label className="account-voucher" key={voucher.id}>
              <input type="checkbox" checked={morning.voucherIds?.includes(voucher.id) || false} onChange={event => change("morning", {
                voucherIds: event.target.checked ? [...(morning.voucherIds || []), voucher.id] : morning.voucherIds.filter(id => id !== voucher.id),
              })} />
              {voucher.referenceNo || voucher.id} · {voucher.employeeName || voucher.effectiveDate} · {money(voucher.value)}
            </label>)}
          {!morning.done && !voucherChoices.length && <p className="account-muted">No eligible saved vouchers.</p>}
          {canOpenPettyCash && <button className="account-button" onClick={onOpenPettyCash}><WalletCards size={16} /> Open Petty Cash Management</button>}
        </Panel>
        <EntryRows title="Other cash expenses" rows={morning.expenses} locked={morning.done} onChange={expenses => change("morning", { expenses })} />
        <Panel title="Settlement summary">
          <Metrics items={[["Receipts collected", received], ["Deposits banked", banked], ["Vouchers paid", sum(paidVouchers)], ["Other expenses", sum(morning.expenses || [])]]} />
          <Field label="Settlement note" text value={morning.note} disabled={morning.done} onChange={note => change("morning", { note })} />
        </Panel>
      </>}

      {view === "petty" && <>
        <Metrics items={[["Authorized float", authorizedFloat], ["Pending vouchers", pendingVouchers],
          ["Expected cash before other entries", round(authorizedFloat - pendingVouchers)],
          ["Float variance", hasCount(petty.cash) ? floatBalance : null]]} />
        <div className="account-grid">
          <CashCount title="Petty cash count" cash={petty.cash} onChange={cash => change("petty", { cash })} locked={petty.done} />
          <EntryRows title="Other float items (unused vouchers / pending reports)" rows={petty.other}
            locked={petty.done} onChange={other => change("petty", { other })} />
        </div>
        <Panel title="Voucher ledger"><p>Manage the authorized float and voucher statuses in Petty Cash Management. Pending vouchers are included automatically.</p>
          {canOpenPettyCash && <button className="account-button" onClick={onOpenPettyCash}><WalletCards size={16} /> Open Petty Cash Management</button>}
        </Panel>
      </>}

      {view === "pending" && <Panel title="Outstanding receivables and bank deposits">
        {officialOutstanding.length ? <Table headings={["Type / reference", "Origin", "Due", "Outstanding", "Status"]}>{officialOutstanding.map(row =>
          <tr key={row.id}><td><strong>{row.name}</strong><small>{kindLabel(row)}</small></td><td>{row.origin}</td><td>{row.due}</td>
            <td>{money(row.left)}</td><td>{row.due < date ? "Overdue" : row.held || row.heldNow ? "Held" : row.due === date ? "Due today" : "Upcoming"}</td></tr>)}</Table>
          : <p className="account-muted">No outstanding items for this date.</p>}
      </Panel>}

      {view === "invoices" && <>
        <div hidden={Boolean(invoicePreview)}><AccountInvoiceStudio invoices={invoices} onIssue={issueInvoice}
          onPreview={(invoice, issued) => setInvoicePreview({ invoice, issued })} onDelete={id => deleteRecord("invoice", id)} issueBlocked={invoiceIssueBlocked} /></div>
        {invoicePreview && <>
          <button className="account-button" onClick={() => setInvoicePreview(null)}>Back to Invoice Studio</button>
          <AccountDocument key={invoicePreview.invoice.id + String(invoicePreview.issued)} branch={branch} date={date}
            doc={buildInvoiceDocument(invoicePreview.invoice, invoicePreview.issued)} canSend={invoicePreview.issued} />
        </>}
      </>}

      {view === "documents" && <>
        <label className="account-field"><span>Account report</span><select value={documents[documentType] ? documentType : "pending"}
          onChange={event => setDocumentType(event.target.value)}>
          {Object.entries(documents).map(([id, doc]) => <option key={id} value={id}>{doc.title}</option>)}
        </select></label>
        <AccountDocument key={documents[documentType] ? documentType : "pending"} branch={branch} date={date}
          doc={documents[documentType] || documents.pending} />
      </>}

      {view === "history" && <Panel title="Saved account dates">
        <Table headings={["Date", "Day End", "Morning", "Petty Cash"]}>{reports.filter(row => row.account).reverse().map(row =>
          <tr key={row.date}><td><button className="account-button" onClick={() => chooseDate(row.date)}>{row.date}</button></td>
            {["end", "morning", "petty"].map(section => <td key={section}>{row.account[section]?.done ? "Finalized" : row.account[section] ? "Draft" : "—"}</td>)}</tr>)}</Table>
        {!reports.some(row => row.account) && <p className="account-muted">No account records saved yet.</p>}
      </Panel>}
    </div>
  </div>;
}
