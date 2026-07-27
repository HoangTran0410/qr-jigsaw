import { $, state, download } from './state.js';
import { TRANSFORM_NAMES } from '../core/index.js';

// Vẽ kết quả, bảng thông số, bản đồ mảnh, và xuất PNG/SVG.

const CONF_KHA_CHAC = 4;   // biên dư tối thiểu để còn đủ chỗ kiểm chứng kết quả

export function modsToCanvas(mods, M, scale, known = null) {
  const c = document.createElement("canvas");
  c.width = c.height = M * scale;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  for (let r = 0; r < M; r++) for (let col = 0; col < M; col++) {
    const x = col * scale, y = r * scale;
    if (known && !known[r * M + col]) {
      // ô chưa biết: caro xám để phân biệt hẳn với module trắng thật
      const half = Math.max(1, scale >> 1);
      ctx.fillStyle = "#C9CFC6"; ctx.fillRect(x, y, scale, scale);
      ctx.fillStyle = "#EDF0EB";
      ctx.fillRect(x, y, half, half);
      ctx.fillRect(x + half, y + half, scale - half, scale - half);
      continue;
    }
    if (mods[r * M + col]) { ctx.fillStyle = "#000"; ctx.fillRect(x, y, scale, scale); }
  }
  return c;
}

const dec0 = b => b && b.decoded !== null && b.decoded !== undefined;

export function render() {
  const res = state.res; if (!res) return;
  const b = res.results[state.idx];
  const scale = Math.max(2, Math.min(6, Math.floor(720 / b.M)));
  const cv = modsToCanvas(b.mods, b.M, scale, b.known);

  if (state.showSeams) {
    const ctx = cv.getContext("2d");
    const k = scale / res.moduleSize;
    ctx.lineWidth = Math.max(1, scale / 3);
    ctx.strokeStyle = "#CE3B2C";
    ctx.font = `${Math.max(9, scale * 2)}px ui-monospace, monospace`;
    ctx.textBaseline = "top";
    for (const p of b.solution) {
      ctx.strokeRect(p.x * k, p.y * k, p.w * k, p.h * k);
      ctx.fillStyle = "rgba(206,59,44,.88)";
      const label = TRANSFORM_NAMES[p.t];
      const tw = ctx.measureText(label).width + 6;
      ctx.fillRect(p.x * k + 2, p.y * k + 2, tw, scale * 2.4);
      ctx.fillStyle = "#fff";
      ctx.fillText(label, p.x * k + 5, p.y * k + 3);
    }
  }
  const stage = $("stage"); stage.innerHTML = ""; stage.appendChild(cv);

  $("r-ver").textContent = "v" + res.version;
  $("r-mod").textContent = res.moduleSize + " px";
  $("r-size").textContent = res.size + "²";
  $("r-ec").textContent = b.format.ec || "—";
  $("r-mask").textContent = b.format.mask === null ? "—" : b.format.mask;
  $("r-err").textContent = Number.isFinite(b.errors) ? b.errors : "—";
  const unknown = b.known ? b.known.reduce((s, v) => s + (v ? 0 : 1), 0) : 0;
  $("r-unknown").textContent = unknown ? `${unknown} ô` : "0";
  const conf = !dec0(b) ? null
    : (b.errors === 0 && b.erasures === 0) ? "chắc chắn"
    : (b.margin >= CONF_KHA_CHAC) ? "khá chắc" : "mong manh";
  $("r-conf").innerHTML = conf === null ? "—"
    : conf === "chắc chắn" ? '<span class="tag good" title="Không phải sửa ô nào và không có ô nào phải đoán. Nội dung này chắc chắn đúng.">chắc chắn</span>'
    : conf === "khá chắc" ? `<span class="tag" title="Reed–Solomon đã phải bù cho một phần dữ liệu, nhưng vẫn còn ${b.margin} ký hiệu dư để kiểm chứng kết quả.">khá chắc</span>`
    : `<span class="tag bad" title="Reed–Solomon đã dùng gần cạn khả năng sửa lỗi, chỉ còn ${b.margin} ký hiệu dư. Nội dung đọc ra có thể sai.">mong manh</span>`;
  $("r-fmt").innerHTML = b.format.strict
    ? '<span class="tag good">cả hai bản sao</span>'
    : b.format.valid
      ? '<span class="tag">một bản sao</span>'
      : '<span class="tag bad">không khớp</span>';

  const n = res.results.length;
  $("pageinfo").textContent = n > 1 ? `Lời giải ${state.idx + 1} / ${n}` : "Lời giải duy nhất";
  $("prev").hidden = $("next").hidden = n < 2;
  $("prev").disabled = state.idx === 0; $("next").disabled = state.idx === n - 1;
  $("seams").hidden = false;
  $("seams").textContent = state.showSeams ? "Ẩn đường cắt" : "Hiện đường cắt";
  $("dlpng").disabled = $("dlsvg").disabled = false;

  const dec = state.decoded[state.idx];
  $("payload").value = dec || "";
  const errs = b.errors;
  $("decstate").innerHTML = !dec ? '<span class="tag bad">không đọc được</span>'
    : errs === 0 ? '<span class="tag good">đọc được, không cần sửa lỗi</span>'
    : Number.isFinite(errs) ? `<span class="tag">đọc được, đã sửa ${errs} ô</span>`
    : '<span class="tag">đọc được qua trình duyệt</span>';
  if (dec0(b) && Number.isFinite(b.margin) && b.margin < CONF_KHA_CHAC && b.erasures > 0) {
    $("decnote").textContent = `Bản ghép có ${unknown} ô chưa biết, và phần dự phòng để tự kiểm tra kết quả gần như đã dùng hết `
      + `(chỉ còn ${b.margin}). Reed–Solomon đã bù phần thiếu, nhưng ở mức này nội dung đọc ra có thể sai. `
      + "Hãy tìm thêm mảnh còn thiếu.";
  } else if (dec && Number.isFinite(b.errors) && n > 1) {
    const distinct = new Set(state.decoded.filter(Boolean));
    $("decnote").textContent = distinct.size === 1
      ? "Nhiều cách ghép cùng hợp lệ về hình học nhưng đều cho ra một nội dung — nội dung này chắc chắn đúng."
      : "Các lời giải cho ra nội dung khác nhau; hãy xem qua từng lời giải.";
  } else if (dec0(b) && b.erasures > 0) {
    $("decnote").textContent = `Bản ghép có ${unknown} ô chưa biết, được Reed–Solomon bù lại. Còn ${b.margin} ký hiệu dư để kiểm chứng nên nội dung này đáng tin.`;
  } else if (dec && Number.isFinite(errs) && errs > 0) {
    $("decnote").textContent = `Mã đọc được nhờ sửa ${errs} ô sai. Nếu bạn tin các mảnh đều nguyên vẹn thì con số này nên bằng 0 — khác 0 nghĩa là bản ghép có thể chưa chuẩn.`;
  } else $("decnote").textContent = "";

  $("badge").innerHTML = dec && b.errors === 0 && !b.erasures ? '<span class="tag good">đã xác nhận</span>' : "";

  // fragment map
  const tb = $("maptable").querySelector("tbody"); tb.innerHTML = "";
  const xs = [...new Set(b.solution.map(p => p.x))].sort((a, z) => a - z);
  const ys = [...new Set(b.solution.map(p => p.y))].sort((a, z) => a - z);
  [...b.solution].sort((a, z) => a.y - z.y || a.x - z.x).forEach(p => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${p.name}</td><td>C${xs.indexOf(p.x) + 1}, H${ys.indexOf(p.y) + 1}</td>`
      + `<td>${p.x}, ${p.y}</td><td class="t">${TRANSFORM_NAMES[p.t]}</td>`;
    tb.appendChild(tr);
  });
  $("mappanel").hidden = false;
  const order = new Map(b.solution.map(p => [p.name, true]));
  [...$("thumbs").children].forEach((el, i) => el.classList.toggle("solved", order.has(state.tiles[i].name)));
}

export function initRender() {
  $("prev").addEventListener("click", () => { state.idx = Math.max(0, state.idx - 1); render(); });
  $("next").addEventListener("click", () => { state.idx = Math.min(state.res.results.length - 1, state.idx + 1); render(); });
  $("seams").addEventListener("click", () => { state.showSeams = !state.showSeams; render(); });

  // ô "tối đa mảnh bỏ qua" chỉ có tác dụng khi đã bật chế độ chịu lỗi
  const syncSkip = () => { $("skip").disabled = !$("lossy").checked; };
  $("lossy").addEventListener("change", syncSkip);
  syncSkip();

  /* ---------- export ---------- */
  $("dlpng").addEventListener("click", () => {
    const b = state.res.results[state.idx];
    const cv = modsToCanvas(b.mods, b.M, 8, b.known);
    cv.toBlob(bl => download(bl, "qr-da-ghep.png"));
  });
  $("dlsvg").addEventListener("click", () => {
    const b = state.res.results[state.idx], M = b.M;
    let d = "";
    for (let r = 0; r < M; r++) {
      let run = 0;
      for (let c = 0; c <= M; c++) {
        const on = c < M && b.mods[r * M + c];
        if (on) run++;
        else if (run) { d += `M${c - run} ${r}h${run}v1h-${run}z`; run = 0; }
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${M} ${M}" shape-rendering="crispEdges">`
      + `<rect width="${M}" height="${M}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
    download(new Blob([svg], { type: "image/svg+xml" }), "qr-da-ghep.svg");
  });
}