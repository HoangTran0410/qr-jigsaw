// Luồng nền: chạy toàn bộ việc ghép ngoài luồng giao diện.
import { solve } from './core/index.js';

self.onmessage = e => {
  const d = e.data;
  try {
    const res = solve(d.tiles, Object.assign({}, d.opts, {
      log: m => self.postMessage({ type: 'log', msg: m }),
      onStage: s => self.postMessage({ type: 'stage', s })
    }));
    for (const r of res.results) { delete r.px; delete r.pxKnown; }   // ảnh pixel quá nặng để gửi qua lại
    self.postMessage({ type: 'done', res });
  } catch (err) {
    self.postMessage({ type: 'error', msg: err.message });
  }
};
