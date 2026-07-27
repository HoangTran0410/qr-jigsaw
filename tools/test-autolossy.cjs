// Tự bật “Đề có thể thiếu/thừa mảnh” rồi giải lại khi bộ giải bó tay mà cờ chưa bật.
// VM-load src/ui/solve.js với DOM giả lập, ép đường giải trên luồng chính (không Worker).
const fs = require('fs'), vm = require('vm'), L = require(__dirname + '/../dist/qr-core.cjs');

const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm, '')
                        .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1')
                        .replace(/\/\*BUNDLE:NULL\*\/[\s\S]*?\/\*:BUNDLE\*\//, 'null');
const solveSrc = strip(fs.readFileSync(__dirname + '/../src/ui/solve.js', 'utf8'));

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

/* ---- DOM giả lập vừa đủ cho runSolve()/initSolve() ---- */
const mkNode = () => ({
  className: '', title: '', textContent: '', innerHTML: '', hidden: false, disabled: false,
  checked: false, value: 0, children: [],
  addEventListener(t, f) { (this.handlers || (this.handlers = {}))[t] = f; }
});
let els = {};
const $ = id => els[id] || (els[id] = mkNode());
const logs = [];
const sandbox = {
  console, Date, performance, setTimeout, window: {},
  solve: L.solve,
  $, state: { tiles: [], res: null, decoded: [], idx: 0, showSeams: false },
  log: m => logs.push(String(m)), resetLog() { },
  render() { }, modsToCanvas() { }, vizSetup() { }
};
vm.createContext(sandbox);
vm.runInContext(solveSrc + '\nglobalThis.__init = initSolve;', sandbox);

/* ---- dựng đề: chép từ tools/test-lossy.cjs ---- */
// seed = 2031: đã dò qua probe riêng (ngoài test) — với seed này ca 1 vẫn giải đúng, và lượt
// chịu lỗi của ca 3 ném lỗi “Không ghép được” do cạn kiệt thật (mọi hình học đều bị loại) trong
// dưới 200 ms dù cho hạn giờ rộng (đã thử timeoutMs: 120000), chứ không phải nhờ chạm hạn 10 s
// của freshRun ở ca 3 bên dưới — khác với seed 2030 cũ, nơi lượt đó chỉ throw vì hết hạn 10 s và
// với hạn giờ dài hơn sẽ trả về một bản ghép “fallback” (không throw).
let seed = 2031; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);

function cutSizes(total, parts, ms) {
  const minSeg = Math.max(ms * 3, Math.floor(total / (parts * 3)));
  for (let a = 0; a < 400; a++) {
    const cuts = new Set(); let guard = 0;
    while (cuts.size < parts - 1 && guard++ < 5000) { const p = minSeg + ri(total - 2 * minSeg); if (ms === 1 || p % ms !== 0) cuts.add(p); }
    const pts = [0, ...[...cuts].sort((x, y) => x - y), total];
    const s = pts.slice(1).map((v, i) => v - pts[i]);
    if (s.length === parts && s.every(v => v >= minSeg)) return s;
  }
  const b = Math.floor(total / parts), s = new Array(parts).fill(b); s[parts - 1] += total - b * parts; return s;
}

function paint(q, ms) {
  const W = q.M * ms, px = new Uint8Array(W * W);
  for (let r = 0; r < q.M; r++) for (let c = 0; c < q.M; c++) {
    if (!q.mods[r * q.M + c]) continue;
    for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W + c * ms; for (let dx = 0; dx < ms; dx++) px[row + dx] = 1; }
  }
  return { W, px };
}

function buildTiles(text, ec, ms, rows, cols) {
  const q = L.makeQR(text, { ec, quiet: 4 });
  const { W, px } = paint(q, ms);
  const colW = cutSizes(W, cols, ms), rowH = cutSizes(W, rows, ms);
  const xs = [0], ys = [0];
  colW.forEach(v => xs.push(xs[xs.length - 1] + v));
  rowH.forEach(v => ys.push(ys[ys.length - 1] + v));
  const tiles = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const w = colW[c], h = rowH[r], b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = px[(ys[r] + y) * W + xs[c] + x];
    const t = ri(8), v = L.applyTransform(b, w, h, t);
    tiles.push({ name: 'm' + tiles.length, w: v.w, h: v.h, bits: v.bits });
  }
  return { tiles, q, W, px, text };
}

/** mảnh nhiễu cùng cỡ module, cùng kích thước với một mảnh thật (dùng ở ca 3, Task 2) */
function makeNoise(ms, w, h, tag) {
  const q2 = L.makeQR('NHIEU-' + tag + '-khong-thuoc-de-nay', { ec: 'H', quiet: 4 });
  const p2 = paint(q2, ms);
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    b[y * w + x] = p2.px[((y + 9) % p2.W) * p2.W + ((x + 9) % p2.W)];
  return { name: 'nhieu-' + tag, w, h, bits: b };
}

/* ---- một lượt bấm Ghép với DOM mới tinh ---- */
function freshRun({ tiles, lossyOn = false, skip = 0, tmo = 30 }) {
  els = {}; logs.length = 0;
  sandbox.state.tiles = tiles; sandbox.state.res = null; sandbox.state.decoded = [];
  $('mirror').checked = true;  $('viz').checked = false;  $('lossy').checked = lossyOn;
  $('tol').value = 0;  $('cap').value = 2000;  $('tmo').value = tmo;
  $('skip').value = skip;  $('mod').value = 0;  $('quiet').value = -1;  $('ver').value = 0;
  sandbox.__init();
  return els.run.handlers.click();     // promise của runSolve()
}

(async () => {
  /* ---- 1. thiếu 1 mảnh, cờ tắt → tự bật rồi giải được ---- */
  {
    const p = buildTiles('TU-BAT-CHIU-LOI', 'H', 3, 3, 3);
    await freshRun({ tiles: p.tiles.slice(0, 8) });      // giấu 1 mảnh → diện tích hết vuông
    await new Promise(r => setImmediate(r));             // xả microtask của finish()
    check(els.lossy.checked === true, 'thiếu mảnh: phải tự bật ô “thiếu/thừa mảnh”');
    check(logs.some(m => m.includes('tự bật')), 'thiếu mảnh: log phải nói rõ đã tự bật rồi thử lại');
    const res = sandbox.state.res;
    check(!!res && res.lossy === true, 'thiếu mảnh: kết quả phải đến từ đường chịu lỗi');
    const b = res && res.results[0];
    check(!!b && b.decoded === p.text, `thiếu mảnh: phải giải đúng nội dung (thực tế ${JSON.stringify(b && b.decoded)})`);
  }

  /* ---- 2. đủ mảnh → đường chặt như cũ, tuyệt đối không retry ---- */
  {
    const p = buildTiles('DU-MANH-KHONG-RETRY', 'M', 3, 3, 3);
    await freshRun({ tiles: p.tiles });
    await new Promise(r => setImmediate(r));
    check(els.lossy.checked === false, 'đủ mảnh: không được tự bật ô “thiếu/thừa mảnh”');
    check(!logs.some(m => m.includes('tự bật')), 'đủ mảnh: không được log dòng tự bật');
    const res = sandbox.state.res;
    check(!!res && res.lossy === false, 'đủ mảnh: phải giải bằng đường chặt');
    const b = res && res.results[0];
    check(!!b && b.decoded === p.text && b.errors === 0, 'đủ mảnh: giải đúng, sạch');
  }

  /* ---- 3. thừa mảnh, skip = 0 → lượt chịu lỗi vẫn thua, phải gợi ý tăng skip ---- */
  {
    const p = buildTiles('THUA-MANH-GOI-Y-SKIP', 'H', 3, 3, 3);
    const withNoise = p.tiles.concat([makeNoise(3, p.tiles[0].w, p.tiles[0].h, 'x')]);
    await freshRun({ tiles: withNoise, skip: 0, tmo: 10 });
    await new Promise(r => setImmediate(r));
    check(els.lossy.checked === true, 'thừa mảnh: vẫn phải tự bật rồi thử lại');
    check(sandbox.state.res === null, 'thừa mảnh skip=0: không được có kết quả');
    check(((els.stage || {}).innerHTML || '').includes('Tối đa mảnh bỏ qua'),
      `thừa mảnh skip=0: thông điệp lỗi phải gợi ý tăng “Tối đa mảnh bỏ qua” (thực tế: ${((els.stage || {}).innerHTML || '')})`);
  }

  console.log(`Tự bật chịu lỗi: ${pass} đạt, ${fail} hỏng`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('LỖI KHÔNG NGỜ:', e); process.exit(1); });
