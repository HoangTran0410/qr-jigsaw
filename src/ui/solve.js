import { $, state, log, resetLog } from './state.js';
import { render, modsToCanvas } from './render.js';
import { vizSetup, setVizView } from './viz.js';
import { vizgraphReset, vizgraphIngest, vizgraphFinish } from './vizgraph.js';
import { solve } from '../core/index.js';

// Điều phối việc ghép: ưu tiên chạy trong Web Worker, có nút dừng và thanh trạng thái.

async function decodeAll() {
  const res = state.res;
  state.decoded = res.results.map(b => b.decoded);
  const readable = state.decoded.filter(Boolean).length;
  if (readable) return;
  // dự phòng: nhờ trình duyệt đọc nếu bộ giải mã nội bộ bó tay
  if (!("BarcodeDetector" in window)) return;
  try {
    const sup = await BarcodeDetector.getSupportedFormats();
    if (!sup.includes("qr_code")) return;
    const det = new BarcodeDetector({ formats: ["qr_code"] });
    for (let i = 0; i < res.results.length && i < 20; i++) {
      const out = await det.detect(modsToCanvas(res.results[i].mods, res.results[i].M, 3));
      if (out && out.length) { state.decoded[i] = out[0].rawValue; res.results[i].viaBrowser = true; }
    }
    if (state.decoded.some(Boolean)) log("Bộ đọc của trình duyệt giải mã được.", "ok");
  } catch (e) { /* bỏ qua */ }
}

const WORKER_GLUE = `
self.onmessage = e => {
  const d = e.data;
  try {
    const extra = {
      log: m => self.postMessage({ type: "log", msg: m }),
      onStage: s => self.postMessage({ type: "stage", s })
    };
    let buf = [], last = Date.now(), n = 0, sent = 0;
    const flush = () => { if (buf.length) { self.postMessage({ type: "viztrace", evs: buf }); buf = []; } last = Date.now(); };
    if (d.opts.trace) extra.onTrace = ev => {
      if (sent >= 100000) return;
      sent++; buf.push(ev);
      if (buf.length >= 2000 || ((++n & 255) === 0 && Date.now() - last > 100)) flush();
    };
    const res = solve(d.tiles, Object.assign({}, d.opts, extra));
    if (d.opts.trace) flush();
    for (const r of res.results) delete r.px;   // ảnh pixel quá nặng để gửi qua lại
    self.postMessage({ type: "done", res: res });
  } catch (err) {
    self.postMessage({ type: "error", msg: err.message });
  }
};`;

// Bản nhiều file dùng worker kiểu module; bản gộp một file không có URL để trỏ tới,
// nên bộ gộp thay đoạn đánh dấu dưới đây bằng null và ta rơi về worker dựng từ Blob.
const WORKER_URL = /*BUNDLE:NULL*/ new URL("../worker.js", import.meta.url) /*:BUNDLE*/;

let solveWorker = null, workerUsable = null;

function spawnWorker() {
  if (workerUsable === false) return null;
  try {
    // Bản gộp một file không có URL để trỏ tới, nên dựng worker từ Blob chứa sẵn mã lõi.
    const w = WORKER_URL
      ? new Worker(WORKER_URL, { type: "module" })
      : new Worker(URL.createObjectURL(new Blob([globalThis.__QR_CORE_SRC__, WORKER_GLUE],
          { type: "application/javascript" })));
    workerUsable = true;
    return w;
  } catch (e) { workerUsable = false; return null; }
}

function setBusy(on, msg) {
  $("run").disabled = on || state.tiles.length < 2;
  $("cancel").hidden = !on;
  $("status").hidden = !msg;
  $("status").textContent = msg || "";
}

async function runSolve() {
  resetLog();
  state.res = null; state.decoded = []; state.idx = 0; state.showSeams = false;
  $("badge").innerHTML = ""; $("mappanel").hidden = true; $("vizpanel").hidden = true;
  const opts = {
    allowMirror: $("mirror").checked,
    tolerance: Math.max(0, +$("tol").value) / 100,
    maxSolutions: Math.max(1, +$("cap").value),
    timeoutMs: Math.max(0, +$("tmo").value) * 1000,
    trace: $("viz").checked,
    lossy: $("lossy").checked,
    maxSkip: Math.max(0, +$("skip").value)
  };
  if (+$("mod").value > 0) opts.moduleSize = +$("mod").value;
  if (+$("quiet").value >= 0) opts.preferQuiet = +$("quiet").value;
  if (+$("ver").value > 0) opts.version = +$("ver").value;

  if (opts.trace) {   // xem trực tiếp: mở panel ngay từ lúc bắt đầu, nhảy sang góc nhìn graph
    vizgraphReset();
    $("vizpanel").hidden = false;
    setVizView("graph");
    $("vizrange").disabled = true;
  }

  setBusy(true, "Đang chuẩn bị…");
  const t0 = performance.now();

  const finish = async res => {
    vizgraphFinish();
    if (res.lossy)
      log("Đã phải dùng chế độ chịu lỗi: bản ghép có vùng chưa biết, nội dung đọc ra dựa một phần vào khả năng sửa lỗi của QR. Hãy xem mục Độ chắc chắn.", "err");
    log(`Xong trong ${Math.round(performance.now() - t0)} ms.`, "ok");
    if (res.timedOut)
      log("Đã chạm hạn giờ nên chưa duyệt hết. Nếu kết quả chưa đúng, hãy tăng hạn giờ hoặc số lời giải tối đa.", "err");
    if (res.alignedOffsets > 0)
      log("Cảnh báo: có đường cắt rơi đúng vào biên module. Hai mảnh kề nhau khi đó không chia chung module nào, nên mất ràng buộc mạnh nhất và bài có thể có rất nhiều cách ghép hợp lệ. Nếu chưa ra kết quả, hãy tăng “Số lời giải tối đa”.", "err");
    state.res = res;
    await decodeAll();
    setBusy(false, "");
    render();
    vizSetup(res);
  };
  const fail = msg => {
    vizgraphFinish();
    log(msg, "err");
    setBusy(false, "");
    $("stage").innerHTML = `<p class="empty">${msg}</p>`;
  };

  const w = spawnWorker();
  if (w) {
    solveWorker = w;
    w.onmessage = ev => {
      const d = ev.data;
      if (d.type === "log") log(d.msg);
      else if (d.type === "stage") {
        if (d.s.phase === "geometry") setBusy(true, `Ảnh gốc ${d.s.W}×${d.s.W} px · ${d.s.total} module — đang dò vị trí…`);
        else setBusy(true, `Đang duyệt ${d.s.nodes.toLocaleString("vi-VN")} nhánh · ${d.s.found} lời giải`);
      }
      else if (d.type === "viztrace") vizgraphIngest(d.evs);
      else if (d.type === "done") { w.terminate(); solveWorker = null; finish(d.res); }
      else if (d.type === "error") { w.terminate(); solveWorker = null; fail(d.msg); }
    };
    w.onerror = () => { w.terminate(); solveWorker = null; workerUsable = false; fail("Không chạy được luồng nền, hãy thử lại."); };
    w.postMessage({ tiles: state.tiles, opts });
  } else {
    log("Trình duyệt không cho mở luồng nền khi mở file trực tiếp — chạy trên luồng chính, giao diện sẽ đứng vài giây.", "err");
    setBusy(true, "Đang ghép trên luồng chính…");
    await new Promise(r => setTimeout(r, 60));
    try {
      const local = Object.assign({}, opts, { log });
      if (opts.trace) local.onTrace = ev => vizgraphIngest([ev]);
      finish(solve(state.tiles, local));
    }
    catch (e) { fail(e.message); }
  }
}

export function initSolve() {
  $("run").addEventListener("click", runSolve);
  $("cancel").addEventListener("click", () => {
    vizgraphFinish();   // huỷ giữa chừng cũng phải khép vòng ăn log — không thì rAF quay mãi và slider khoá vĩnh viễn
    if (solveWorker) { solveWorker.terminate(); solveWorker = null; }
    setBusy(false, "");
    log("Đã dừng theo yêu cầu.", "err");
  });
}