const L = require(__dirname + '/../dist/qr-core.cjs');
let seed = 2027; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);
let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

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

/** mảnh nhiễu cùng cỡ module, cùng kích thước với một mảnh thật */
function makeNoise(ms, w, h, tag) {
  const q2 = L.makeQR('NHIEU-' + tag + '-khong-thuoc-de-nay', { ec: 'H', quiet: 4 });
  const p2 = paint(q2, ms);
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    b[y * w + x] = p2.px[((y + 9) % p2.W) * p2.W + ((x + 9) % p2.W)];
  return { name: 'nhieu-' + tag, w, h, bits: b };
}

/* ---- 1. không hồi quy: đề đủ mảnh, không bật cờ, phải y như cũ ---- */
{
  const p = buildTiles('DU-MANH-BINH-THUONG', 'M', 3, 3, 3);
  const res = L.solve(p.tiles, {});
  const b = res.results[0];
  check(b.decoded === p.text && b.errors === 0 && b.erasures === 0, 'đủ mảnh: giải đúng, sạch hoàn toàn');
  check(res.lossy === false, 'đủ mảnh: không được rơi xuống đường nới lỏng');
}

/* ---- 2. thiếu mảnh ---- */
for (const ec of ['Q', 'H']) {
  const p = buildTiles('THIEU-MANH-' + ec, ec, 3, 3, 3);
  let maxHidden = 0;
  for (let k = 1; k <= 4; k++) {
    const kept = p.tiles.slice(0, p.tiles.length - k);
    let res = null;
    try { res = L.solve(kept, { lossy: true, timeoutMs: 30000 }); } catch (e) { res = null; }
    const b = res && res.results[0];
    // khẳng định quan trọng nhất: đọc ra cái gì thì cái đó phải đúng
    check(!b || !b.decoded || b.decoded === p.text, `${ec}: giấu ${k} mảnh không được trả nội dung sai`);
    if (b && b.decoded === p.text) {
      maxHidden = k;
      // erasures có thể bằng 0 nếu vùng thiếu toàn module trắng: lấp 0 vào mà syndrome
      // đã bằng 0 thì giá trị đoán chứng minh được là đúng, không tốn ký hiệu dư nào
      check(b.known.some(v => v === 0), `${ec}: giấu ${k} mảnh thì mặt nạ phải có ô chưa biết`);
    }
  }
  check(maxHidden >= 1, `${ec}: phải giải được khi giấu ít nhất 1 mảnh (giải được tới ${maxHidden})`);
  console.log(`  ${ec}: giấu được tối đa ${maxHidden} mảnh trên 9`);
}

/* ---- 3. thừa mảnh nhiễu ---- */
for (const ec of ['Q', 'H']) {
  const p = buildTiles('THUA-MANH-' + ec, ec, 3, 3, 3);
  for (let j = 1; j <= 2; j++) {
    const withNoise = p.tiles.concat(
      Array.from({ length: j }, (_, i) => makeNoise(3, p.tiles[i].w, p.tiles[i].h, ec + i)));
    let res = null;
    try { res = L.solve(withNoise, { lossy: true, maxSkip: j, timeoutMs: 30000 }); } catch (e) { res = null; }
    const b = res && res.results[0];
    check(!b || !b.decoded || b.decoded === p.text, `${ec}: thêm ${j} mảnh nhiễu không được trả nội dung sai`);
    if (b && b.decoded === p.text)
      check(!b.solution.some(s => s.name.startsWith('nhieu-')),
        `${ec}: thêm ${j} mảnh nhiễu thì mảnh nhiễu không được nằm trong lời giải`);
  }
}

/* ---- 4. vừa thiếu vừa thừa ---- */
{
  const p = buildTiles('THIEU-VA-THUA', 'H', 3, 3, 3);
  const mixed = p.tiles.slice(0, 8).concat([makeNoise(3, p.tiles[0].w, p.tiles[0].h, 'x')]);
  let res = null;
  try { res = L.solve(mixed, { lossy: true, maxSkip: 1, timeoutMs: 30000 }); } catch (e) { res = null; }
  const b = res && res.results[0];
  check(!b || !b.decoded || b.decoded === p.text, 'vừa thiếu vừa thừa: không được trả nội dung sai');
  console.log(`  vừa thiếu vừa thừa: ${b && b.decoded === p.text ? 'giải được' : 'chưa giải được'}`);
}

/* ---- 5. hạn giờ phải là ngân sách chung, không phải cấp lại cho từng phương án ---- */
{
  const p = buildTiles('HAN-GIO-CHUNG', 'H', 3, 3, 3);
  const t0 = Date.now();
  try { L.solve(p.tiles.slice(0, 7), { lossy: true, maxSkip: 1, timeoutMs: 3000 }); } catch (e) { /* không giải được cũng được */ }
  const dt = Date.now() - t0;
  // cho dư dả gấp ba để không phụ thuộc tốc độ máy, nhưng vẫn bắt được lỗi nhân 24 lần
  check(dt < 3000 * 3, `hạn giờ chung: đặt 3s thì phải xong dưới 9s (thực tế ${dt}ms)`);
}

console.log(`Chịu lỗi đầu-cuối: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
