import { useState } from "react";
import { invoiceCharge, finalizeInvoice, invoiceTrackingRange, parseInvoiceParcels } from "../utils/accountInvoice.js";

const money = new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" });
const newParcel = (tracking = "", weight = "1") => ({ id: crypto.randomUUID(), tracking, weight, manual: "" });

function Input({ label, value, change, type = "text", step = "0.01" }) {
  return <label className="account-field"><span>{label}</span>
    <input type={type} min={type === "number" ? 0 : undefined} step={step} value={value}
      onChange={event => change(event.target.value)} />
  </label>;
}

export default function AccountInvoiceStudio({ invoices, onIssue, onPreview, onDelete, issueBlocked }) {
  const blank = () => ({ id: crypto.randomUUID(), customer: "", reference: "", phone: "",
    rates: { base: "400", baseKg: "1", extra: "100" }, parcels: [] });
  const [invoice, setInvoice] = useState(blank);
  const [importText, setImportText] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [bulkWeight, setBulkWeight] = useState("1");
  const [message, setMessage] = useState("");
  const total = invoice.parcels.reduce((sum, row) => sum + invoiceCharge(row, invoice.rates), 0);
  const weight = invoice.parcels.reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
  const change = (key, value) => setInvoice(current => ({ ...current, [key]: value }));
  const changeParcel = (id, key, value) => setInvoice(current => ({
    ...current, parcels: current.parcels.map(row => row.id === id ? { ...row, [key]: value } : row),
  }));

  function importParcels(rows, updateExisting) {
    if (!rows.length) throw Error("No tracking numbers found.");
    const parcels = new Map(invoice.parcels.map(row => [row.tracking.trim().toUpperCase() || row.id, row]));
    const existing = new Map(parcels);
    for (const row of rows) {
      const old = parcels.get(row.tracking);
      if (!old) parcels.set(row.tracking, newParcel(row.tracking, row.weight));
      else if (updateExisting) parcels.set(row.tracking, { ...old, weight: row.weight });
    }
    if (parcels.size > 500) throw Error("An invoice can hold up to 500 parcels.");
    change("parcels", [...parcels.values()]);
    setMessage(parcels.size - existing.size + " parcels added.");
  }

  function run(action) {
    try { action(); } catch (error) { setMessage(error.message); }
  }

  return <div className="account-invoice">
    <section className="glass-panel account-panel">
      <h3>Courier Invoice Studio</h3>
      <div className="account-fields">
        <Input label="Customer name" value={invoice.customer} change={value => change("customer", value)} />
        <Input label="Invoice number" value={invoice.reference} change={value => change("reference", value)} />
        <Input label="Customer WhatsApp number" type="tel" value={invoice.phone} change={value => change("phone", value)} />
      </div>
      <div className="account-fields">
        {[["base", "Base charge (LKR)"], ["baseKg", "Base weight (kg)"], ["extra", "Extra per started kg (LKR)"]].map(([key, label]) =>
          <Input key={key} label={label} type="number" step={key === "baseKg" ? "0.001" : "0.01"} value={invoice.rates[key]}
            change={value => change("rates", { ...invoice.rates, [key]: value })} />)}
      </div>
    </section>
    <section className="glass-panel account-panel">
      <h3>Parcel entry</h3>
      <label className="account-field"><span>Paste tracking numbers and weights</span><textarea rows={3} value={importText}
        placeholder="CS402343405 0.227" onChange={event => setImportText(event.target.value)} /></label>
      <div className="account-fields">
        <Input label="Range start" value={start} change={setStart} />
        <Input label="Range end" value={end} change={setEnd} />
        <Input label="Default / range weight (kg)" type="number" step="0.001" value={bulkWeight} change={setBulkWeight} />
      </div>
      <div className="account-tabs">
        <button type="button" onClick={() => run(() => importParcels(parseInvoiceParcels(importText, bulkWeight), true))}>Import pasted parcels</button>
        <button type="button" onClick={() => run(() => importParcels(invoiceTrackingRange(start, end, bulkWeight), false))}>Add tracking range</button>
        <button type="button" disabled={invoice.parcels.length >= 500} onClick={() => change("parcels", [...invoice.parcels, newParcel("", bulkWeight)])}>Add parcel</button>
      </div>
      <div className="account-table"><table><thead><tr><th>Tracking number</th><th>Weight (kg)</th><th>Manual charge</th><th>Charge</th><th>Actions</th></tr></thead>
        <tbody>{invoice.parcels.map((row, index) => <tr key={row.id}>
          <td><Input label={"Tracking " + (index + 1)} value={row.tracking} change={value => changeParcel(row.id, "tracking", value)} /></td>
          <td><Input label={"Weight " + (index + 1)} type="number" step="0.001" value={row.weight} change={value => changeParcel(row.id, "weight", value)} /></td>
          <td><Input label={"Manual charge " + (index + 1)} type="number" value={row.manual} change={value => changeParcel(row.id, "manual", value)} /></td>
          <td>{money.format(invoiceCharge(row, invoice.rates))}</td>
          <td><button className="account-button" onClick={() => change("parcels", invoice.parcels.filter(item => item.id !== row.id))}>Remove</button></td>
        </tr>)}</tbody></table></div>
      <p className="account-total"><span>{invoice.parcels.length} parcels · {weight.toFixed(3)} kg</span><strong>{money.format(total)}</strong></p>
      <div className="account-tabs">
        <button type="button" onClick={() => run(() => onPreview(finalizeInvoice(invoice), false))}>Preview invoice</button>
        <button type="button" disabled={issueBlocked} onClick={() => run(() => {
          const issued = finalizeInvoice(invoice);
          if (!window.confirm("Issue this invoice and add the balance to Pending Customer Cash?")) return;
          if (onIssue(issued)) { setInvoice(blank()); setMessage("Invoice issued."); }
        })}>Issue to Pending Customer Cash</button>
      </div>
      {issueBlocked && <p className="account-muted">Select a current date. A later finalized settlement already exists.</p>}
      {message && <p role="status">{message}</p>}
    </section>
    <section className="glass-panel account-panel"><h3>Issued invoices for this date</h3>
      {invoices.length ? <div className="account-table"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Total</th><th>Document</th></tr></thead>
        <tbody>{invoices.map(row => <tr key={row.id}><td>{row.reference}</td><td>{row.customer}</td><td>{money.format(row.total)}</td>
          <td><button className="account-button" onClick={() => onPreview(row, true)}>View invoice</button> <button className="account-button danger" onClick={() => onDelete(row.id)}>Delete invoice</button></td></tr>)}</tbody></table></div>
        : <p className="account-muted">No issued invoices for this date.</p>}
    </section>
  </div>;
}
