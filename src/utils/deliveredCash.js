import { normalizeTrackingNo } from "./deliveredReconciliation.js";

export function isSpecialTrackingNo(value) {
  return /^CS(?:40|80)\d{7}$/i.test(String(value || "").trim());
}

export function parseDeliveredMoney(value) {
  const parsed = parseFloat(String(value || "0").replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getIncludedDeliveredEntries(entries, reconciliation) {
  const excluded = new Set([
    ...(reconciliation?.ignoredExtraDelivered || []),
    ...(reconciliation?.ignoredDeliveredAndRescheduled || []),
  ].map(normalizeTrackingNo));
  return (entries || []).filter(entry => !excluded.has(normalizeTrackingNo(entry.trackingNo)));
}

export function totalDeliveredCash(entries, includeSpecialTracking) {
  return entries.reduce((total, entry) => {
    if (!includeSpecialTracking && isSpecialTrackingNo(entry.trackingNo)) return total;
    return total + parseDeliveredMoney(entry.value);
  }, 0);
}
