import { $, state } from './state.js';
import { applyTransform, TRANSFORM_NAMES } from '../core/index.js';
import { vgLive, vizgraphShow, vizgraphOnRange, vizgraphPlay } from './vizgraph.js';

// Phát lại quá trình tìm kiếm, kết thúc bằng lời giải hoàn chỉnh.

const vz = { trace: [], i: 0, playing: false, cache: new Map(), ctx: null, scale: 1, W: 0, raf: 0 };

export function vizSetup(res) {
  vz.cache.clear();
  const raw = res.trace || [];
  if (!raw.length) { $("vizpanel").hidden = true; return; }
  // kết thúc bằng lời giải hoàn chỉnh, kể cả khi bản ghi bị cắt giữa chừng
  const trace = raw.slice();
  const best = res.results[0];
  vz.truncated = raw.length >= 6000;
  if (best) {
    trace.push({ k: "clear" });
    const idx = new Map(state.tiles.map((tl, i) => [tl.name, i]));
    for (const p of [...best.solution].sort((a, b) => a.y - b.y || a.x - b.x))
      trace.push({ k: "final", i: idx.get(p.name), t: p.t, x: p.x, y: p.y, w: p.w, h: p.h });
  }
  vz.trace = trace;
  vz.W = res.W;
  vz.scale = Math.min(1, 460 / res.W);
  const cv = document.createElement("canvas");
  cv.width = Math.round(res.W * vz.scale); cv.height = cv.width;
  vz.ctx = cv.getContext("2d");
  const st = $("vizstage"); st.innerHTML = ""; st.appendChild(cv);
  $("vizrange").max = vz.trace.length;
  vz.reveal = vz.trace.findIndex(e => e.k === "clear");
  $("vizrange").value = 0;
  vz.i = 0; vizRedraw();
  $("vizpanel").hidden = false;
  const puts = raw.filter(e => e.k === "put").length;
  const backs = raw.filter(e => e.k === "back").length;
  const clash = raw.filter(e => e.k === "clash").length;
  const cc = (res.candCounts || []).slice().sort((a, b) => a - b);
  const ccTxt = cc.length <= 8 ? cc.join(", ")
    : `ít nhất ${cc[0]}, trung vị ${cc[cc.length >> 1]}, nhiều nhất ${cc[cc.length - 1]}`;
  $("vizstate").innerHTML = `<span class="tag">${raw.length} bước tìm kiếm</span>`;
  $("viznote").textContent = `${puts} lần đặt mảnh, ${backs} lần quay lui, ${clash} lần bị từ chối vì module ở mép không khớp. `
    + `Số vị trí hợp lệ mỗi mảnh sau khi lọc bằng khuôn: ${ccTxt}. `
    + `Thuật toán luôn chọn mảnh còn ít lựa chọn nhất để đặt trước. `
    + (vz.truncated ? "Bản ghi đã đạt giới hạn 6000 bước nên phần giữa bị lược; đoạn cuối dựng thẳng lời giải hoàn chỉnh."
                    : "Đoạn cuối dựng lại lời giải hoàn chỉnh.");
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches && vgLive.view === "board") vizPlay(true);
  else vizRedraw();
  setVizView(vgLive.view);   // giữ góc nhìn người dùng đang chọn, đồng bộ lại slider
}

function tileCanvas(i, t) {
  const key = i + "|" + t;
  if (vz.cache.has(key)) return vz.cache.get(key);
  const src = state.tiles[i];
  const v = applyTransform(src.bits, src.w, src.h, t);
  const c = document.createElement("canvas");
  c.width = v.w; c.height = v.h;
  const ctx = c.getContext("2d");
  const im = ctx.createImageData(v.w, v.h);
  for (let k = 0; k < v.w * v.h; k++) {
    const val = v.bits[k] ? 20 : 255;
    im.data[k * 4] = im.data[k * 4 + 1] = im.data[k * 4 + 2] = val; im.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  vz.cache.set(key, c);
  return c;
}

function vizRedraw() {
  const ctx = vz.ctx, s = vz.scale, side = Math.round(vz.W * s);
  ctx.fillStyle = "#E8EBE6"; ctx.fillRect(0, 0, side, side);
  const box = e => {
    const x0 = Math.round(e.x * s), y0 = Math.round(e.y * s);
    return [x0, y0, Math.round((e.x + e.w) * s) - x0, Math.round((e.y + e.h) * s) - y0];
  };
  let lastClash = null, lastPut = null;
  for (let k = 0; k < vz.i && k < vz.trace.length; k++) {
    const e = vz.trace[k];
    if (e.k === "put" || e.k === "final") {
      const b = box(e);
      ctx.drawImage(tileCanvas(e.i, e.t), b[0], b[1], b[2], b[3]);
      lastPut = e; lastClash = null;
    } else if (e.k === "back") {
      const b = box(e);
      ctx.fillStyle = "#E8EBE6"; ctx.fillRect(b[0], b[1], b[2], b[3]);
      lastPut = null;
    } else if (e.k === "clear") {
      ctx.fillStyle = "#E8EBE6"; ctx.fillRect(0, 0, side, side);
      lastPut = null; lastClash = null;
    } else if (e.k === "clash") lastClash = e;
  }
  if (lastPut && vz.i < vz.trace.length) {
    const b = box(lastPut);
    ctx.strokeStyle = "#1D6A4F"; ctx.lineWidth = 2;
    ctx.strokeRect(b[0] + 1, b[1] + 1, b[2] - 2, b[3] - 2);
  }
  if (lastClash) {
    const tl = state.tiles[lastClash.i], v = applyTransform(tl.bits, tl.w, tl.h, lastClash.t);
    const b = box({ x: lastClash.x, y: lastClash.y, w: v.w, h: v.h });
    ctx.strokeStyle = "#CE3B2C"; ctx.lineWidth = 2;
    ctx.strokeRect(b[0] + 1, b[1] + 1, b[2] - 2, b[3] - 2);
  }
  const e = vz.trace[Math.max(0, vz.i - 1)];
  const what = !e ? "" :
    e.k === "clear" ? (vz.truncated ? "bản ghi hết chỗ — dựng thẳng lời giải cuối cùng" : "dựng lại lời giải cuối cùng") :
      e.k === "final" ? `lời giải: mảnh #${e.i + 1} (${TRANSFORM_NAMES[e.t]}) tại ${e.x}, ${e.y}` :
        e.k === "put" ? `đặt mảnh #${e.i + 1} (${TRANSFORM_NAMES[e.t]}) tại ${e.x}, ${e.y}` :
      e.k === "back" ? `gỡ mảnh #${e.i + 1} ra, thử hướng khác` :
        e.k === "clash" ? `mảnh #${e.i + 1} bị loại: module ở mép không khớp mảnh đã đặt` :
          e.k === "skip" ? `bỏ qua mảnh #${e.i + 1} — coi như không thuộc đề` :
          e.k === "dead" ? "bí đường, quay lui" :
            e.k === "sol" ? `ghép kín được — lời giải thứ ${e.n}` : "";
  $("vizinfo").textContent = `Bước ${vz.i}/${vz.trace.length}` + (what ? " · " + what : "");
}

function vizPlay(on) {
  vz.playing = on === undefined ? !vz.playing : on;
  $("vizplay").textContent = vz.playing ? "Tạm dừng" : "Phát";
  cancelAnimationFrame(vz.raf);
  if (!vz.playing) return;
  const step = () => {
    // bảo vệ đối xứng với vizgraphPlay — đổi góc nhìn là vòng phát của góc nhìn cũ phải tự dừng
    if (!vz.playing || vgLive.view !== "board") { vz.playing = false; $("vizplay").textContent = "Phát"; return; }
    const sp = +$("vizspeed").value;
    vz.i = Math.min(vz.trace.length, vz.i + sp);
    $("vizrange").value = vz.i;
    vizRedraw();
    if (vz.i >= vz.trace.length) { vizPlay(false); return; }
    vz.raf = requestAnimationFrame(step);
  };
  if (vz.i >= vz.trace.length) vz.i = 0;
  vz.raf = requestAnimationFrame(step);
}

export function setVizView(v) {
  vgLive.view = v;
  $("vizmode-board").classList.toggle("on", v === "board");
  $("vizmode-graph").classList.toggle("on", v === "graph");
  $("vizstage").hidden = v !== "board";
  $("vizgstage").hidden = v !== "graph";
  if (v === "graph") vizgraphShow();
  else { $("vizrange").disabled = false; $("vizrange").max = vz.trace.length; $("vizrange").value = vz.i; vizRedraw(); }
}

export function initViz() {
  $("vizplay").addEventListener("click", () => { if (vgLive.view === "graph") vizgraphPlay(); else vizPlay(); });
  $("vizrange").addEventListener("input", e => {
    if (vgLive.view === "graph") { vizgraphOnRange(+e.target.value); return; }
    vizPlay(false); vz.i = +e.target.value; vizRedraw();
  });
  $("vizmode-board").addEventListener("click", () => setVizView("board"));
  $("vizmode-graph").addEventListener("click", () => setVizView("graph"));
}