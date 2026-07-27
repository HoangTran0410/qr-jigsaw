import { $, state, log, resetLog, download } from './state.js';
import { renderThumbs } from './intake.js';
import { showPane } from './tabs.js';
import { makeZip } from './zip.js';
import { makeQR, applyTransform, TRANSFORM_NAMES, decodeQR, STOP_MARGIN } from '../core/index.js';

// Xưởng tạo đề: sinh QR, cắt lưới, xoay/lật, xuất file hoặc nạp thẳng vào bàn ghép.

const forge = { qr: null, tiles: null, seed: 1 };

function rndInt(n) { return Math.floor(Math.random() * n); }

/** kích thước các đoạn khi cắt `total` px thành `parts` phần */
function cutSizes(total, parts, mode, moduleSize) {
  if (parts === 1) return [total];
  const minSeg = Math.max(moduleSize * 3, Math.floor(total / (parts * 3)));
  if (mode === "even") {
    const base = Math.floor(total / parts), rem = total - base * parts;
    const s = new Array(parts).fill(base);
    for (let k = 0; k < rem; k++) s[(rndInt(parts) + k) % parts]++;
    return s;
  }
  const wantOffset = p => mode !== "safe" || moduleSize === 1 || p % moduleSize !== 0;
  for (let attempt = 0; attempt < 400; attempt++) {
    const cuts = new Set();
    while (cuts.size < parts - 1) {
      const p = minSeg + rndInt(total - 2 * minSeg);
      if (wantOffset(p)) cuts.add(p);
      if (cuts.size === 0 && attempt > 200) break;
    }
    const pts = [0, ...[...cuts].sort((a, b) => a - b), total];
    const sizes = pts.slice(1).map((v, i) => v - pts[i]);
    if (sizes.every(s => s >= minSeg)) return sizes;
  }
  // dự phòng: chia đều rồi đẩy lệch 1 px
  const base = Math.floor(total / parts), s = new Array(parts).fill(base);
  s[parts - 1] += total - base * parts;
  return s;
}

function buildPuzzle() {
  const text = $("gtext").value;
  if (!text) throw new Error("Hãy nhập nội dung cần mã hoá.");
  const moduleSize = Math.max(1, +$("gmodule").value);
  const qr = makeQR(text, {
    ec: $("gec").value,
    version: +$("gver").value,
    mask: +$("gmask").value,
    quiet: Math.max(0, +$("gquiet").value)
  });
  // vẽ ra mảng pixel
  const W = qr.M * moduleSize;
  const px = new Uint8Array(W * W);
  for (let r = 0; r < qr.M; r++) for (let c = 0; c < qr.M; c++) {
    if (!qr.mods[r * qr.M + c]) continue;
    for (let dy = 0; dy < moduleSize; dy++) {
      const row = (r * moduleSize + dy) * W + c * moduleSize;
      for (let dx = 0; dx < moduleSize; dx++) px[row + dx] = 1;
    }
  }
  const rows = Math.max(1, +$("grows").value), cols = Math.max(1, +$("gcols").value);
  const mode = $("gcut").value;
  const colW = cutSizes(W, cols, mode, moduleSize);
  const rowH = cutSizes(W, rows, mode, moduleSize);
  const xs = [0], ys = [0];
  colW.forEach(v => xs.push(xs[xs.length - 1] + v));
  rowH.forEach(v => ys.push(ys[ys.length - 1] + v));

  const nT = +$("gxform").value;
  const tiles = [];
  for (let ri = 0; ri < rows; ri++) for (let ci = 0; ci < cols; ci++) {
    const w = colW[ci], h = rowH[ri], b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = px[(ys[ri] + y) * W + xs[ci] + x];
    const t = nT === 1 ? 0 : rndInt(nT);
    const v = applyTransform(b, w, h, t);
    tiles.push({ w: v.w, h: v.h, bits: v.bits, truth: { col: ci + 1, row: ri + 1, t } });
  }

  // mảnh nhiễu: cắt từ một QR khác nhưng cùng cỡ module, nếu khác cỡ thì bàn ghép loại được ngay
  const nNoise = Math.min(Math.max(0, +$("gnoise").value), tiles.length);
  const noise = [];
  if (nNoise > 0) {
    const q2 = makeQR(`NHIEU-${Date.now().toString(36)}`, { ec: "H", quiet: 4 });
    const W2 = q2.M * moduleSize, px2 = new Uint8Array(W2 * W2);
    for (let r = 0; r < q2.M; r++) for (let c = 0; c < q2.M; c++) {
      if (!q2.mods[r * q2.M + c]) continue;
      for (let dy = 0; dy < moduleSize; dy++) {
        const row = (r * moduleSize + dy) * W2 + c * moduleSize;
        for (let dx = 0; dx < moduleSize; dx++) px2[row + dx] = 1;
      }
    }
    for (let k = 0; k < nNoise; k++) {
      const src = tiles[k % tiles.length], w = src.w, h = src.h;
      const b = new Uint8Array(w * h);
      const ox = rndInt(Math.max(1, W2 - w)), oy = rndInt(Math.max(1, W2 - h));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
        b[y * w + x] = px2[((oy + y) % W2) * W2 + ((ox + x) % W2)];
      noise.push({ w, h, bits: b, truth: null });
    }
  }

  // giấu bớt mảnh — chọn sao cho phần mất vẫn nằm trong khả năng sửa lỗi của QR,
  // vì giấu quá tay là đề vô nghiệm từ lúc sinh: ghép đúng hình cũng không đọc được.
  // Đòi margin ≥ STOP_MARGIN để bên bàn ghép còn dừng sớm được ở chế độ chịu lỗi.
  const nHide = Math.min(Math.max(0, +$("ghide").value), tiles.length - 1);
  const half = (moduleSize / 2) | 0;
  const stillDecodable = sel => {
    const mods = qr.mods.slice(), known = new Uint8Array(qr.M * qr.M).fill(1);
    for (const i of sel) {
      const tr = tiles[i].truth;
      const x0 = xs[tr.col - 1], y0 = ys[tr.row - 1], w0 = colW[tr.col - 1], h0 = rowH[tr.row - 1];
      for (let r = 0; r < qr.M; r++) for (let c = 0; c < qr.M; c++) {
        const cx = c * moduleSize + half, cy = r * moduleSize + half;
        if (cx >= x0 && cx < x0 + w0 && cy >= y0 && cy < y0 + h0) { known[r * qr.M + c] = 0; mods[r * qr.M + c] = 0; }
      }
    }
    try { return decodeQR(mods, qr.M, qr.quiet, known).margin >= STOP_MARGIN; }
    catch (e) { return false; }
  };
  let hideSel = [], hiddenSolvable = nHide === 0;
  for (let attempt = 0; attempt < 40 && nHide > 0 && !hiddenSolvable; attempt++) {
    const idx = tiles.map((_, i) => i), sel = [];
    for (let k = 0; k < nHide; k++) sel.push(idx.splice(rndInt(idx.length), 1)[0]);
    hideSel = sel;
    hiddenSolvable = stillDecodable(sel);
  }
  const hidden = hideSel.sort((a, b) => b - a).map(i => tiles.splice(i, 1)[0]);

  const out = tiles.concat(noise);
  if ($("gshuffle").checked)
    for (let i = out.length - 1; i > 0; i--) { const j = rndInt(i + 1);[out[i], out[j]] = [out[j], out[i]]; }
  out.forEach((t, i) => t.name = `manh-${String(i + 1).padStart(2, "0")}.png`);

  const alignedCuts = [...xs.slice(1, -1), ...ys.slice(1, -1)].filter(p => p % moduleSize === 0).length;
  return { qr, px, W, moduleSize, tiles: out, hidden, noise, colW, rowH, alignedCuts, rows, cols, hiddenSolvable };
}

export function bitsToCanvas(bits, w, h, scale) {
  const c = document.createElement("canvas");
  c.width = w * scale; c.height = h * scale;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#000";
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (bits[y * w + x]) ctx.fillRect(x * scale, y * scale, scale, scale);
  return c;
}

function showPuzzle() {
  const f = forge.puzzle;
  $("gpreview").hidden = false;
  const box = $("gwholebox"); box.innerHTML = "";
  box.appendChild(bitsToCanvas(f.px, f.W, f.W, 1));
  const th = $("gthumbs"); th.innerHTML = "";
  f.tiles.forEach((t, i) => {
    const d = document.createElement("div");
    d.className = "th"; d.title = `${t.name} · ${t.w}×${t.h} · ${t.truth ? TRANSFORM_NAMES[t.truth.t] : "mảnh nhiễu, không thuộc đề"}`;
    d.appendChild(bitsToCanvas(t.bits, t.w, t.h, 1));
    const b = document.createElement("b"); b.textContent = i + 1;
    d.appendChild(b); th.appendChild(d);
  });
  $("gcount").textContent = `· ${f.tiles.length} mảnh`;
  const q = f.qr;
  $("forgestate").innerHTML = `<span class="tag good">v${q.version} · ${q.ec} · mặt nạ ${q.mask} · ${f.W}×${f.W}px</span>`;
  const lossyNote = (f.hidden.length || f.noise.length)
    ? ` Đã giấu ${f.hidden.length} mảnh và thêm ${f.noise.length} mảnh nhiễu — bên bàn ghép cần bật “Đề có thể thiếu/thừa mảnh”`
      + (f.noise.length ? ` và đặt “Tối đa mảnh bỏ qua” ít nhất ${f.noise.length}` : "")
      + "; nút “Nạp vào bàn ghép” sẽ tự đặt giúp."
    : "";
  const solvableNote = f.hiddenSolvable ? ""
    : ` <strong>Phần bị giấu vượt khả năng sửa lỗi mức ${f.qr.ec}</strong> — ghép đúng hình cũng không đọc được nội dung; hãy giấu ít mảnh hơn hoặc tăng mức sửa lỗi (Q/H).`;
  $("ghint").innerHTML = (f.alignedCuts === 0
    ? "Mọi đường cắt đều xuyên qua module — bài này giải được chắc chắn."
    : `<strong>${f.alignedCuts}</strong> đường cắt trùng biên module — bài có thể có nhiều lời giải khác nhau.`) + lossyNote + solvableNote;
  ["gfeed", "gzip", "gwhole"].forEach(k => $(k).disabled = false);
}

function canvasBytes(c) {
  return new Promise(res => c.toBlob(async b => res(new Uint8Array(await b.arrayBuffer())), "image/png"));
}

export function initForge() {
  (function fillVersions() {
    const s = $("gver");
    for (let v = 1; v <= 40; v++) { const o = document.createElement("option"); o.value = o.textContent = v; s.appendChild(o); }
  })();
  $("gmake").addEventListener("click", () => {
    try { forge.puzzle = buildPuzzle(); showPuzzle(); }
    catch (e) { $("forgestate").innerHTML = `<span class="tag bad">${e.message}</span>`; }
  });
  
  $("grandom").addEventListener("click", () => {
    const words = ["ghep", "manh", "qr", "bi-mat", "hoa-tiet", "module", "guong", "xoay", "lat", "khuon"];
    const pick = () => words[rndInt(words.length)];
    $("gtext").value = `PUZZLE-${Date.now().toString(36).toUpperCase()}{${pick()}_${pick()}_${pick()}}`;
    $("gec").value = ["L", "M", "Q", "H"][rndInt(4)];
    $("gver").value = "0";
    $("gmask").value = "-1";
    $("gmodule").value = 2 + rndInt(3);
    $("gquiet").value = 4;
    const n = 2 + rndInt(3);
    $("grows").value = n; $("gcols").value = n;
    $("gcut").value = "safe";
    $("gxform").value = "8";
    $("gshuffle").checked = true;
    $("ghide").value = 0;
    $("gnoise").value = 0;
    $("gmake").click();
  });
  
  $("gfeed").addEventListener("click", () => {
    const f = forge.puzzle; if (!f) return;
    state.tiles = f.tiles.map(t => ({ name: t.name, w: t.w, h: t.h, bits: t.bits }));
    renderThumbs();
    $("count").textContent = state.tiles.length;
    $("run").disabled = state.tiles.length < 2;
    resetLog(); log(`Đã nhận ${state.tiles.length} mảnh từ xưởng tạo đề.`);
    if (f.hidden.length || f.noise.length) {
      $("lossy").checked = true;
      if (+$("skip").value < f.noise.length) $("skip").value = f.noise.length;
      log(`Đề thiếu/thừa mảnh nên đã tự bật “Đề có thể thiếu/thừa mảnh”`
        + (f.noise.length ? ` và đặt “Tối đa mảnh bỏ qua” = ${$("skip").value}` : "") + ".");
    }
    showPane("solve");
  $("run").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  $("gwhole").addEventListener("click", async () => {
    const f = forge.puzzle;
    const bytes = await canvasBytes(bitsToCanvas(f.px, f.W, f.W, 1));
    download(new Blob([bytes], { type: "image/png" }), "qr-goc.png");
  });
  $("gzip").addEventListener("click", async () => {
    const f = forge.puzzle;
    $("gzip").disabled = true;
    const files = [];
    for (const t of f.tiles) files.push({ name: t.name, data: await canvasBytes(bitsToCanvas(t.bits, t.w, t.h, 1)) });
    const info = `Đề ghép mảnh QR
  Nội dung: ${$("gtext").value}
  QR: version ${f.qr.version}, sửa lỗi ${f.qr.ec}, mặt nạ ${f.qr.mask}
  Ảnh gốc: ${f.W}x${f.W} px, ${f.moduleSize} px mỗi module, viền trắng ${f.qr.quiet} module
  Lưới cắt: ${f.rowH.length} hàng x ${f.colW.length} cột
  Số mảnh trong gói: ${f.tiles.length} (${f.tiles.length - f.noise.length} thật + ${f.noise.length} nhiễu)
  Số mảnh đã bị giấu: ${f.hidden.length}${f.hiddenSolvable ? "" : " (vượt khả năng sửa lỗi — đề này không đọc được nội dung)"}
  Chiều rộng các cột: ${f.colW.join(", ")}
  Chiều cao các hàng: ${f.rowH.join(", ")}
  Số đường cắt trùng biên module: ${f.alignedCuts}
  `;
    files.push({ name: "thong-tin.txt", data: new TextEncoder().encode(info) });
    download(new Blob([makeZip(files)], { type: "application/zip" }), "de-ghep-qr.zip");
    $("gzip").disabled = false;
  });
  $("gtoggle").addEventListener("click",()=>{const b=$("fbody");b.hidden=!b.hidden;$("gtoggle").textContent=b.hidden?"hiện":"ẩn";});
}