import { useEffect, useRef, useState } from "react";
import { FileDown, MessageCircle, Printer } from "lucide-react";
import { fetchWhatsAppGroups, getCurrentWhatsAppAccountKey, sendReportToWhatsAppRecipient } from "../services/whatsappApi.js";
import { getSettings, saveSettings } from "../services/reportStorage.js";
import { captureElementAsPngDataUrl, exportElementsAsPortraitPdf } from "../utils/exportReports.js";
import { financePages } from "../utils/accountDocuments.js";
import printCss from "./AccountPrint.css?raw";
import "./AccountDocuments.css";

function phoneNumber(value) {
  if (!/^[+0-9\s().-]+$/.test(value || "")) return "";
  let digits = value.replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits)) digits = "94" + digits.slice(1);
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : "";
}

function RecipientDialog({ contact, busy, onClose, onSend, message }) {
  const dialog = useRef(null);
  const [mode, setMode] = useState(contact ? "number" : "group");
  const [groups, setGroups] = useState(null);
  const [loadingError, setLoadingError] = useState("");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState("");
  const [number, setNumber] = useState(contact?.phone || "");
  const [name, setName] = useState("");
  const [validation, setValidation] = useState("");
  const [directory, setDirectory] = useState(() => getSettings().accountWhatsAppContacts || []);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  useEffect(() => {
    if (mode !== "group" || groups !== null || loadingError) return;
    let active = true;
    fetchWhatsAppGroups().then(result => {
      if (active) setGroups((result.groups || []).filter(row => /^[\d-]+@g\.us$/.test(row.id || row.jid)));
    }).catch(error => { if (active) setLoadingError(error.message); });
    return () => { active = false; };
  }, [mode, groups, loadingError]);

  const contacts = new Map();
  const riderContacts = Object.entries(getSettings().deliveredRiderWhatsAppNumbers || {})
    .map(([name, value]) => ({ name, phone: typeof value === "string" ? value : value?.phoneNumber || value?.phone || "" }));
  for (const row of [...riderContacts, ...directory, ...(contact ? [contact] : [])]) {
    const phone = phoneNumber(row.phone);
    if (phone) contacts.set(phone, row.name);
  }
  const target = mode === "group" ? group : mode === "contact" ? selected : phoneNumber(number);
  function saveContact() {
    const phone = phoneNumber(number);
    if (!phone || !name.trim()) return setValidation("Enter a contact name and valid WhatsApp number.");
    const next = [...directory.filter(row => phoneNumber(row.phone) !== phone), { id: phone, name: name.trim(), phone }];
    try {
      saveSettings({ accountWhatsAppContacts: next });
      setDirectory(next);
      setSelected(phone);
      setMode("contact");
      setValidation("Contact saved.");
    } catch (error) { setValidation(error.message); }
  }

  return <dialog ref={dialog} className="account-recipient" aria-label="WhatsApp recipient"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={event => { event.preventDefault(); if (target && !busy) onSend(target, getCurrentWhatsAppAccountKey()); }}>
      <h3>Send document on WhatsApp</h3>
      <fieldset disabled={busy}>
        <label className="account-field">Send to<select value={mode} onChange={event => { setMode(event.target.value); setValidation(""); }}>
          <option value="group">Group</option><option value="contact">Contact</option><option value="number">Custom number</option>
        </select></label>
        {mode === "group" && <>
          <label className="account-field">WhatsApp group<select value={group} onChange={event => setGroup(event.target.value)}>
            <option value="">{groups === null && !loadingError ? "Loading groups…" : "Select a group"}</option>
            {(groups || []).map(row => <option key={row.id || row.jid} value={row.id || row.jid}>{row.subject || row.name || row.id || row.jid}</option>)}
          </select></label>
          {loadingError && <p role="status">{loadingError} <button type="button" className="account-button" onClick={() => setLoadingError("")}>Retry</button></p>}
          {groups?.length === 0 && <p>No groups are available on this WhatsApp connection.</p>}
        </>}
        {mode === "contact" && <label className="account-field">Saved contact<select value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Select contact</option>
          {[...contacts].sort((a, b) => a[1].localeCompare(b[1])).map(([phone, label]) => <option key={phone} value={phone}>{label} · +{phone}</option>)}
        </select>{!contacts.size && <small>Save a named contact from Custom number.</small>}</label>}
        {mode === "number" && <>
          <label className="account-field">WhatsApp number<input type="tel" value={number} placeholder="+94 77 123 4567" onChange={event => setNumber(event.target.value)} /></label>
          <label className="account-field">Contact name (optional)<input value={name} onChange={event => setName(event.target.value)} /></label>
          {name.trim() && <button type="button" className="account-button" onClick={saveContact}>Save as contact</button>}
        </>}
      </fieldset>
      {validation && <p role="status">{validation}</p>}
      {message && <p role="status">{message}</p>}
      <div className="account-toolbar">
        <button className="account-button" type="button" disabled={busy} onClick={onClose}>Close</button>
        <button className="account-button primary" type="submit" disabled={busy || !target}>{busy ? "Sending…" : "Send color report"}</button>
      </div>
    </form>
  </dialog>;
}

function DocumentPage({ doc, date, branch, sections, index, length, pageRef, mono }) {
  return <article ref={pageRef} className={"finance-page" + (mono ? " finance-mono" : "")}>
    <header className="finance-heading"><img className="finance-logo" src="/report-assets/domex-logo.png" alt="DOMEX" />
      <div><span>Domestic Express (Pvt) Ltd · {branch}</span><h2>{doc.title}</h2></div>
      <div className="finance-date"><strong>{date}</strong><span>{doc.status}</span></div>
    </header>
    {(doc.reference || doc.subtitle) && <div className="finance-reference"><strong>{doc.reference}</strong><span>{doc.subtitle}</span></div>}
    {index === 0 && doc.metrics && <dl className="finance-metrics">{doc.metrics.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {sections.map(({ title, headings, rows }, section) => <section key={section}>
      <h3>{title}</h3><table><thead><tr>{headings.map((label, col) => <th key={col}>{label}</th>)}</tr></thead>
        <tbody>{rows.length ? rows.map((row, line) => <tr key={line}>{row.map((value, col) => <td key={col}>{value || (value === 0 ? "0" : "—")}</td>)}</tr>)
          : <tr><td colSpan={headings.length}>No entries.</td></tr>}</tbody>
      </table>
    </section>)}
    {doc.note && index === length - 1 && <p className="finance-note">{doc.note}</p>}
    <footer><span>{branch} · {date}</span><span>{index + 1} / {length}</span></footer>
  </article>;
}

function printFinancePages(elements) {
  const documentHtml = "<!doctype html><html><head><meta charset='utf-8'><title>DOMEX Account report</title><style>"
    + printCss + "</style></head><body>" + elements.map(element => element.outerHTML).join("") + "</body></html>";
  if (window.domexDesktop?.printHtml) return window.domexDesktop.printHtml(documentHtml);
  document.querySelector(".account-print-frame")?.remove();
  const frame = document.createElement("iframe");
  frame.title = "Print Account report";
  frame.className = "account-print-frame";
  frame.onload = async () => {
    await Promise.all([...frame.contentDocument.images].map(image => image.decode().catch(() => {})));
    const target = frame.contentWindow;
    target.addEventListener("afterprint", () => frame.remove(), { once: true });
    target.focus();
    target.print();
  };
  frame.srcdoc = documentHtml;
  document.body.appendChild(frame);
}

export default function AccountDocument({ doc, branch, date, canSend = true }) {
  const color = useRef([]);
  const mono = useRef([]);
  const [busy, setBusy] = useState(false);
  const [recipient, setRecipient] = useState(false);
  const [message, setMessage] = useState("");
  const pages = financePages(doc.tables);
  const elements = ref => ref.current.slice(0, pages.length).filter(Boolean);

  async function run(action) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try { await action(); } catch (error) { setMessage(error.message || "Could not prepare the document."); }
    finally { setBusy(false); }
  }

  async function send(target, accountKey) {
    await run(async () => {
      const images = [];
      let size = 0;
      for (const page of elements(color)) {
        const image = await captureElementAsPngDataUrl(page, { scale: 1.4 });
        size += image.length;
        if (size > 23 * 1024 * 1024) throw Error("This report exceeds the WhatsApp attachment limit. Print or download its A4 PDF.");
        images.push(image);
      }
      const caption = [doc.title, doc.reference, branch, date].filter(Boolean).join(" · ");
      const response = await sendReportToWhatsAppRecipient({ phoneNumber: target, imageDataUrls: images, caption, accountKey });
      setMessage(response.queued ? "Queued for WhatsApp delivery." : "Sent on WhatsApp.");
      setRecipient(false);
    });
  }

  return <div className="account-document">
    <div className="account-toolbar">
      <button className="account-button" disabled={busy} onClick={() => run(() => printFinancePages(elements(mono)))}><Printer size={16} /> Print B&W A4</button>
      <button className="account-button" disabled={busy} onClick={() => run(() =>
        exportElementsAsPortraitPdf(elements(mono), doc.title, date))}><FileDown size={16} /> B&W A4 PDF</button>
      {canSend && <button className="account-button primary" disabled={busy} onClick={() => { setMessage(""); setRecipient(true); }}>
        <MessageCircle size={16} /> Send WhatsApp</button>}
    </div>
    {!recipient && message && <p className="account-message" role="status">{message}</p>}
    <div className="finance-preview">{pages.map((sections, index) =>
      <DocumentPage key={index} pageRef={element => { color.current[index] = element; }} doc={doc} branch={branch}
        date={date} sections={sections} index={index} length={pages.length} />)}</div>
    <div className="finance-print-source" aria-hidden="true">{pages.map((sections, index) =>
      <DocumentPage key={index} pageRef={element => { mono.current[index] = element; }} doc={doc} branch={branch}
        date={date} sections={sections} index={index} length={pages.length} mono />)}</div>
    {recipient && <RecipientDialog contact={doc.contact} busy={busy} message={message} onSend={send} onClose={() => setRecipient(false)} />}
  </div>;
}
