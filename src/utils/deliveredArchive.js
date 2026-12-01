import { offerWebPreview } from "./exportFile.js";

function openArchive() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("domex-report-database", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("delivered-pdfs");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const key = ({ branch, rider, date }) => JSON.stringify([branch, rider].map(value => value.trim().normalize("NFKC").toLowerCase()).concat(date));
const filename = ({ rider, date }) => "Delivered_" + rider.replace(/[^\p{L}\p{N}-]+/gu, "_") + "_" + date + ".pdf";

export async function saveDeliveredPdf(meta, pdf) {
  if (window.domexDesktop?.saveDeliveredPdf) return window.domexDesktop.saveDeliveredPdf(meta, await pdf.arrayBuffer());
  const db = await openArchive();
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("delivered-pdfs", "readwrite");
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error || Error("Could not save the local archive."));
      transaction.objectStore("delivered-pdfs").put({ pdf, filename: filename(meta), savedAt: new Date().toISOString() }, key(meta));
    });
    return { filename: filename(meta) };
  } finally { db.close(); }
}

export async function openDeliveredPdf(meta) {
  if (window.domexDesktop?.openDeliveredPdf) return window.domexDesktop.openDeliveredPdf(meta);
  const db = await openArchive();
  try {
    const item = await new Promise((resolve, reject) => {
      const request = db.transaction("delivered-pdfs").objectStore("delivered-pdfs").get(key(meta));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!item) throw Error("No archived PDF for this rider and date on this browser.");
    offerWebPreview([{ data: item.pdf, filename: item.filename }], { archived: true });
  } finally { db.close(); }
}
