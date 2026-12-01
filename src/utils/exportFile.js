function objectUrl(data) {
  return typeof data === "string" ? data : URL.createObjectURL(data);
}

export function offerWebPreview(files, { archived = false } = {}) {
  const dialog = document.createElement("dialog");
  dialog.className = "export-open-dialog";
  dialog.setAttribute("aria-label", archived ? "Archived report" : "Open exported files");
  const heading = document.createElement("h2");
  heading.textContent = archived ? "Archived Delivered PDF" : "Export ready";
  const text = document.createElement("p");
  text.textContent = archived ? "Open or download the copy saved on this browser." : "Open the exported file?";
  dialog.append(heading, text);
  const urls = [];
  for (const { data, filename } of files) {
    const url = objectUrl(data);
    if (url.startsWith("blob:")) urls.push(url);
    const row = document.createElement("div");
    row.className = "export-open-file";
    const name = document.createElement("span");
    name.textContent = filename;
    const open = document.createElement("a");
    open.textContent = "Open";
    open.href = url;
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    row.append(name, open);
    if (archived) {
      const download = document.createElement("a");
      download.textContent = "Download";
      download.href = url;
      download.download = filename;
      row.append(download);
    }
    dialog.append(row);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Close";
  close.onclick = () => dialog.close();
  dialog.append(close);
  dialog.addEventListener("close", () => {
    dialog.remove();
    setTimeout(() => urls.forEach(url => URL.revokeObjectURL(url)), 60000);
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

export function exportFiles(files) {
  for (const { data, filename } of files) {
    const url = objectUrl(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  if (!window.domexDesktop) offerWebPreview(files);
}

export function exportFile(data, filename) {
  exportFiles([{ data, filename }]);
}
