// Luồng nền: chạy toàn bộ việc ghép ngoài luồng giao diện.
import { solve } from './core/index.js';

// WORKER_GLUE trong src/ui/solve.js là bản sao chuỗi của file này — sửa một, sửa cả hai.
self.onmessage = e => {
  const d = e.data;
  try {
    const extra = {
      log: m => self.postMessage({ type: 'log', msg: m }),
      onStage: s => self.postMessage({ type: 'stage', s })
    };
    // bật viz thì stream sự kiện theo lô cho góc nhìn không gian lời giải;
    // solve chạy đồng bộ nên không có timer — tự xem đồng hồ mỗi 256 sự kiện
    let buf = [], last = Date.now(), n = 0, sent = 0;
    const flush = () => { if (buf.length) { self.postMessage({ type: 'viztrace', evs: buf }); buf = []; } last = Date.now(); };
    if (d.opts.trace) extra.onTrace = ev => {
      if (sent >= 100000) return;   // quá trần log bên giao diện — gửi thêm chỉ phí công
      sent++; buf.push(ev);
      if (buf.length >= 2000 || ((++n & 255) === 0 && Date.now() - last > 100)) flush();
    };
    const res = solve(d.tiles, Object.assign({}, d.opts, extra));
    if (d.opts.trace) flush();
    for (const r of res.results) delete r.px;   // ảnh pixel quá nặng để gửi qua lại
    self.postMessage({ type: 'done', res });
  } catch (err) {
    self.postMessage({ type: 'error', msg: err.message });
  }
};
