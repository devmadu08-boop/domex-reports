const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const validDate = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
  && Number.isFinite(Date.parse(date + "T00:00:00Z")) && new Date(date + "T00:00:00Z").toISOString().slice(0, 10) === date;
function identity({ branch, rider, date } = {}) {
  if (!validDate(date) || typeof rider !== "string" || !rider.trim() || rider.length > 160
    || typeof branch !== "string" || !branch.trim() || branch.length > 160) {
    throw Error("A branch, rider and valid report date are required.");
  }
  const normalizedBranch = branch.trim().normalize("NFKC").toLowerCase();
  const normalizedRider = rider.trim().normalize("NFKC").toLowerCase();
  return { branch: normalizedBranch, rider: normalizedRider, date,
    key: crypto.createHash("sha256").update(JSON.stringify([normalizedBranch, normalizedRider, date])).digest("hex") };
}

function slug(value) {
  return value.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 65) || "Rider";
}

function createDeliveredArchive(root) {
  const { DatabaseSync } = require("node:sqlite");
  const base = path.join(root, "Database");
  const files = path.join(base, "Delivered PDFs");
  fs.mkdirSync(files, { recursive: true });
  const db = new DatabaseSync(path.join(base, "delivered-reports.sqlite"));
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS delivered_pdfs (
      report_key TEXT PRIMARY KEY, branch TEXT NOT NULL, rider TEXT NOT NULL, report_date TEXT NOT NULL,
      relative_path TEXT NOT NULL, sha256 TEXT NOT NULL, saved_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS delivered_dates ON delivered_pdfs(branch, report_date);
  `);
  const read = db.prepare("SELECT relative_path, sha256 FROM delivered_pdfs WHERE report_key = ?");
  const save = db.prepare(`
    INSERT INTO delivered_pdfs VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(report_key) DO UPDATE SET relative_path=excluded.relative_path,
      sha256=excluded.sha256, saved_at=excluded.saved_at
  `);
  function resolve(relative) {
    const file = path.resolve(files, relative);
    if (!file.startsWith(files + path.sep) || path.extname(file) !== ".pdf") throw Error("Invalid archive entry.");
    return file;
  }
  return {
    directory: base,
    save(meta, data) {
      const id = identity(meta);
      if (!(data instanceof ArrayBuffer || ArrayBuffer.isView(data)) || data.byteLength > 60 * 1024 * 1024) throw Error("Invalid PDF data.");
      const pdf = Buffer.from(data instanceof ArrayBuffer ? data : data.buffer, data.byteOffset || 0, data.byteLength);
      if (pdf.length < 6 || pdf.subarray(0, 5).toString() !== "%PDF-") throw Error("Invalid Delivered PDF.");
      const sha = crypto.createHash("sha256").update(pdf).digest("hex");
      const branchFolder = slug(id.branch) + "_" + crypto.createHash("sha256").update(id.branch).digest("hex").slice(0, 8);
      const relative = path.join(branchFolder, id.date.slice(0, 7),
        "Delivered_" + slug(meta.rider.trim()) + "_" + id.date + "_" + id.key.slice(0, 8) + "_" + sha.slice(0, 8) + ".pdf");
      const file = resolve(relative);
      const existing = read.get(id.key);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (!fs.existsSync(file)) {
        const temp = file + "." + crypto.randomUUID() + ".tmp";
        try {
          fs.writeFileSync(temp, pdf, { flag: "wx", flush: true });
          fs.renameSync(temp, file);
        } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
      }
      save.run(id.key, id.branch, id.rider, id.date, relative, sha, new Date().toISOString());
      if (existing && existing.relative_path !== relative) {
        try { fs.unlinkSync(resolve(existing.relative_path)); } catch { /* A currently open revision can remain on disk. */ }
      }
      return { filename: path.basename(file) };
    },
    find(meta) {
      const row = read.get(identity(meta).key);
      if (!row) return null;
      const file = resolve(row.relative_path);
      return fs.existsSync(file) ? file : null;
    },
    close() { db.close(); },
  };
}

module.exports = { createDeliveredArchive };
