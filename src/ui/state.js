// Trạng thái dùng chung và vài tiện ích DOM.

export const $ = id => document.getElementById(id);
export const state = { tiles: [], res: null, idx: 0, showSeams: false, decoded: [] };

export function log(msg, cls) {
  const el = $("log");
  if (el.dataset.fresh !== "1") { el.textContent = ""; el.dataset.fresh = "1"; }
  const line = document.createElement("span");
  line.className = cls || "step";
  line.textContent = msg + "\n";
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
}
export function resetLog() { $("log").textContent = ""; $("log").dataset.fresh = "1"; }

export function download(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
