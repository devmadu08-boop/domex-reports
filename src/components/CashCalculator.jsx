import { useEffect, useId, useRef, useState } from "react";
import { Banknote, Calculator, Coins, RotateCcw, X } from "lucide-react";
import { amount, countCash, denominations, round } from "../utils/cashAccount.js";
import "./CashCalculator.css";

const formatter = new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" });
const colors = ["#966416", "#805487", "#3d7387", "#4e7444", "#984f4b", "#935e2d", "#6d5290", "#426e89"];

function isValid(value, coin) {
  if (value === "" || value == null) return true;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0
    && (coin ? numeric === round(numeric) : Number.isSafeInteger(numeric))
    && numeric <= (coin ? 9999999 : 999999);
}

export default function CashCalculator({ title, cash, onApply, onClose }) {
  const dialog = useRef(null);
  const fields = useRef([]);
  const apply = useRef(null);
  const headingId = useId();
  const [values, setValues] = useState(() => Object.fromEntries(
    denominations.map(note => [note, String(cash?.[note] ?? "")]),
  ));
  const valid = denominations.every(note => isValid(values[note], note === "coins"));
  const pieces = denominations.filter(note => note !== "coins")
    .reduce((total, note) => total + amount(values[note]), 0);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    fields.current[0]?.focus();
    return () => { if (element.open) element.close(); };
  }, []);

  function step(note, direction) {
    setValues(current => {
      const coin = note === "coins";
      const value = coin ? amount(current[note]) : Math.trunc(amount(current[note]));
      const maximum = coin ? 9999999 : 999999;
      return { ...current, [note]: String(round(Math.min(maximum, Math.max(0, value + direction)))) };
    });
  }

  function confirm(event) {
    event.preventDefault();
    if (!valid) return;
    onApply(Object.fromEntries(denominations.map(note => [note, String(amount(values[note]))])));
    onClose();
  }

  return <dialog ref={dialog} className="cash-calculator" aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <form className="cash-calculator-content" onSubmit={confirm}>
      <header className="cash-calculator-header">
        <Calculator aria-hidden="true" />
        <div><h2 id={headingId}>Cash Calculator</h2><p>{title}</p></div>
        <button type="button" className="cash-calculator-close" aria-label="Close cash calculator"
          onClick={onClose}><X size={21} /></button>
      </header>
      <div className="cash-calculator-body">
        <div className="cash-calculator-table">
          <div className="cash-calculator-row cash-calculator-columns" aria-hidden="true">
            <span>Denomination</span><span>Quantity</span><span>Amount</span>
          </div>
          {denominations.map((note, index) => {
            const coin = note === "coins";
            const name = coin ? "Other coins (LKR)" : "LKR " + note.toLocaleString("en-LK");
            const value = values[note];
            const rowValid = isValid(value, coin);
            return <div className="cash-calculator-row" key={note}>
              <label htmlFor={headingId + "-" + note} className="cash-calculator-note">
                <span style={{ backgroundColor: colors[index] || "#84611b" }}>{coin ? <Coins size={16} /> : <Banknote size={16} />}</span>
                {name}
              </label>
              <div className="cash-calculator-step">
                <button type="button" aria-label={"Decrease " + name} onClick={() => step(note, -1)}>−</button>
                <input id={headingId + "-" + note} ref={element => { fields.current[index] = element; }}
                  aria-label={coin ? "Other coins value" : note + " rupee quantity"}
                  aria-invalid={!rowValid} type="number" inputMode={coin ? "decimal" : "numeric"} min="0"
                  max={coin ? 9999999 : 999999} step={coin ? "0.01" : "1"} value={value}
                  onFocus={event => event.target.select()}
                  onChange={event => { const next = event.target.value; setValues(current => ({ ...current, [note]: next })); }}
                  onKeyDown={event => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    (fields.current[index + 1] || apply.current)?.focus();
                  }} />
                <button type="button" aria-label={"Increase " + name} onClick={() => step(note, 1)}>+</button>
              </div>
              <span className="cash-calculator-amount">{rowValid ? formatter.format(amount(value) * (coin ? 1 : note)) : "—"}</span>
            </div>;
          })}
        </div>
        <aside className="cash-calculator-summary" aria-label="Cash summary">
          <div className="cash-calculator-total"><span>Total cash</span>
            <output aria-label="Total cash">{valid ? formatter.format(countCash(values)) : "—"}</output>
          </div>
          <dl>
            <div><dt>Total notes</dt><dd>{valid ? pieces.toLocaleString("en-LK") : "—"}</dd></div>
            <div><dt>Other coins</dt><dd>{isValid(values.coins, true) ? formatter.format(amount(values.coins)) : "—"}</dd></div>
          </dl>
          {!valid && <p role="status">Enter whole note quantities and up to two decimal places for coins.</p>}
          <div className="cash-calculator-actions">
            <button className="account-button" type="button" onClick={() => {
              setValues(Object.fromEntries(denominations.map(note => [note, ""])));
              fields.current[0]?.focus();
            }}><RotateCcw size={16} /> Reset</button>
            <button className="account-button primary" type="submit" disabled={!valid} ref={apply}><Calculator size={16} /> Apply count</button>
          </div>
        </aside>
      </div>
    </form>
  </dialog>;
}
