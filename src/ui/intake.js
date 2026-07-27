import { $, state, log, resetLog } from './state.js';

// Nạp ảnh mảnh: nhị phân hoá, dựng ảnh thu nhỏ, xoá hết.

export async function addFiles(files) {
  const imgs = [...files].filter(f => f.type.startsWith("image/"));
  if (!imgs.length) return;
  for (const f of imgs) {
    try { state.tiles.push(await readTile(f)); }
    catch (e) { log(`Không đọc được ${f.name}: ${e.message}`, "err"); }
  }
  state.tiles.sort((a, b) => a.name.localeCompare(b.name));
  renderThumbs();
  $("count").textContent = state.tiles.length;
  $("run").disabled = state.tiles.length < 2;
  resetLog();
  log(`Đã nạp ${state.tiles.length} mảnh.`);
}

async function readTile(file) {
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const n = c.width * c.height;
  const lum = new Float32Array(n);
  let lo = 255, hi = 0;
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    const v = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) * a + 255 * (1 - a);
    lum[i] = v; if (v < lo) lo = v; if (v > hi) hi = v;
  }
  const thr = (lo + hi) / 2;
  const bits = new Uint8Array(n);
  for (let i = 0; i < n; i++) bits[i] = lum[i] < thr ? 1 : 0;
  return { name: file.name, w: c.width, h: c.height, bits };
}

export function renderThumbs() {
  const box = $("thumbs"); box.innerHTML = "";
  state.tiles.forEach((t, i) => {
    const d = document.createElement("div");
    d.className = "th"; d.title = `${t.name} · ${t.w}×${t.h}`;
    const c = document.createElement("canvas");
    c.width = t.w; c.height = t.h;
    const ctx = c.getContext("2d");
    const im = ctx.createImageData(t.w, t.h);
    for (let k = 0; k < t.w * t.h; k++) {
      const v = t.bits[k] ? 0 : 255;
      im.data[k * 4] = im.data[k * 4 + 1] = im.data[k * 4 + 2] = v; im.data[k * 4 + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
    const b = document.createElement("b"); b.textContent = i + 1;
    const x = document.createElement("button");
    x.className = "thx"; x.type = "button"; x.textContent = "×"; x.title = `Xoá ${t.name}`;
    x.addEventListener("click", ev => { ev.stopPropagation(); removeTile(i); });
    d.append(c, b, x); box.appendChild(d);
  });
}

/** xoá một mảnh; index các mảnh sau đó đổi nên kết quả/bản đồ/phát lại cũ phải huỷ */
function removeTile(i) {
  if (!$("cancel").hidden) return;   // đang giải thì thôi
  const [gone] = state.tiles.splice(i, 1);
  state.res = null; state.decoded = [];
  renderThumbs();
  $("count").textContent = state.tiles.length;
  $("run").disabled = state.tiles.length < 2;
  $("mappanel").hidden = true; $("vizpanel").hidden = true;
  $("badge").innerHTML = "";
  $("stage").innerHTML = '<p class="empty">Kết quả ghép sẽ hiện ở đây.</p>';
  // khoá nút tải và ẩn nút lật trang (như clear handler)
  $("dlpng").disabled = $("dlsvg").disabled = true;
  ["prev", "next", "seams"].forEach(k => $(k).hidden = true);
  $("pageinfo").textContent = "";
  log(`Đã xoá ${gone.name} — còn ${state.tiles.length} mảnh.`);
}

export function initIntake() {
  $("clear").addEventListener("click", () => {
    state.tiles = []; state.res = null; state.decoded = [];
    $("thumbs").innerHTML = ""; $("count").textContent = "0";
    $("run").disabled = true; $("mappanel").hidden = true;
    $("stage").innerHTML = '<p class="empty">Kết quả ghép sẽ hiện ở đây.</p>';
    $("payload").value = ""; $("decstate").textContent = ""; $("decnote").textContent = "";
    ["r-ver", "r-mod", "r-size", "r-ec", "r-mask", "r-fmt", "r-err"].forEach(k => $(k).textContent = "—");
    $("dlpng").disabled = $("dlsvg").disabled = true;
    ["prev", "next", "seams"].forEach(k => $(k).hidden = true);
    $("pageinfo").textContent = ""; $("badge").innerHTML = "";
    resetLog(); log("Đã xoá.");
  });
  const drop = $("drop");
  drop.addEventListener("click", () => $("file").click());
  drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } });
  $("file").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
  ["dragenter", "dragover"].forEach(k => document.addEventListener(k, e => { e.preventDefault(); drop.classList.add("hot"); }));
  ["dragleave", "drop"].forEach(k => document.addEventListener(k, e => { e.preventDefault(); if (k === "drop" || e.target === document.documentElement) drop.classList.remove("hot"); }));
  document.addEventListener("drop", e => { e.preventDefault(); addFiles(e.dataTransfer.files); });
  window.addEventListener("paste", e => { if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files); });
}