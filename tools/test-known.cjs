const L = require(__dirname + '/../dist/qr-core.cjs');

let seed = 5; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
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

function buildTiles(text, ec, ms, rows, cols) {
  const q = L.makeQR(text, { ec, quiet: 4 });
  const W = q.M * ms, px = new Uint8Array(W * W);
  for (let r = 0; r < q.M; r++) for (let c = 0; c < q.M; c++) {
    if (!q.mods[r * q.M + c]) continue;
    for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W + c * ms; for (let dx = 0; dx < ms; dx++) px[row + dx] = 1; }
  }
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
  for (let i = tiles.length - 1; i > 0; i--) { const j = ri(i + 1); const s = tiles[i]; tiles[i] = tiles[j]; tiles[j] = s; }
  return { tiles, text, W, px };
}

for (const ec of ['L', 'M', 'Q', 'H']) {
  const text = 'DU-MANH-' + ec + '-abcdef123456';
  const p = buildTiles(text, ec, 3, 3, 3);
  const res = L.solve(p.tiles, {});
  const b = res.results[0];
  check(b.decoded === text, `${ec}: đề đủ mảnh phải giải mã đúng`);
  check(b.errors === 0, `${ec}: đề đủ mảnh phải 0 lỗi`);
  check(b.erasures === 0, `${ec}: đề đủ mảnh phải 0 ô bị xoá`);
  check(b.known instanceof Uint8Array && b.known.length === b.M * b.M, `${ec}: phải có mặt nạ known cỡ M×M`);
  check(b.known.every(v => v === 1), `${ec}: đề đủ mảnh thì mặt nạ phải toàn 1`);
  check(b.margin > 0, `${ec}: đề đủ mảnh margin phải dương`);
  check(b.pxKnown === undefined, `${ec}: không được gắn pxKnown vào lời giải (tốn bộ nhớ, không ai dùng)`);
}

console.log(`Mặt nạ đã biết khi đủ mảnh: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
