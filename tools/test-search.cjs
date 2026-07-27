const L = require(__dirname + '/../dist/qr-core.cjs');
let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);
let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

// ảnh QR v1 + viền 4, module 3 px, cắt đều 3×3 nhưng lệch biên module
const q = L.makeQR('TIM-KIEM-BO-MANH', { ec: 'H', quiet: 4 });
const ms = 3, W = q.M * ms;
const px = new Uint8Array(W * W);
for (let r = 0; r < q.M; r++) for (let c = 0; c < q.M; c++) {
  if (!q.mods[r * q.M + c]) continue;
  for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W + c * ms; for (let dx = 0; dx < ms; dx++) px[row + dx] = 1; }
}
const xs = [0, 25, 47, W], ys = [0, 25, 47, W];   // 25 và 47 đều không chia hết cho 3
const tiles = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
  const w = xs[c + 1] - xs[c], h = ys[r + 1] - ys[r], b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = px[(ys[r] + y) * W + xs[c] + x];
  const t = ri(8), v = L.applyTransform(b, w, h, t);
  tiles.push({ name: 'm' + tiles.length, w: v.w, h: v.h, bits: v.bits });
}

// mảnh nhiễu: cắt từ một QR khác, cùng cỡ module, cùng kích thước với mảnh đầu
const q2 = L.makeQR('MANH-NHIEU-KHONG-THUOC-DE', { ec: 'H', quiet: 4 });
const W2 = q2.M * ms, px2 = new Uint8Array(W2 * W2);
for (let r = 0; r < q2.M; r++) for (let c = 0; c < q2.M; c++) {
  if (!q2.mods[r * q2.M + c]) continue;
  for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W2 + c * ms; for (let dx = 0; dx < ms; dx++) px2[row + dx] = 1; }
}
const nw = tiles[0].w, nh = tiles[0].h, nb = new Uint8Array(nw * nh);
for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) nb[y * nw + x] = px2[(y + 12) * W2 + x + 12];
const noise = { name: 'nhieu', w: nw, h: nh, bits: nb };

function run(tileSet, opts) {
  const tpl = L.buildTemplate(q.version, 4, ms);
  const offsets = [0, 25, 47];
  const cands = L.findCandidates(tileSet, tpl, W, offsets, { allowMirror: true, tolerance: 0 });
  return { cands, res: L.search(cands, W, ms, Object.assign({ timeoutMs: 20000, maxSolutions: 200 }, opts)) };
}

// 1. maxSkip = 0 với đề đủ mảnh → vẫn ra lời giải đủ 9 mảnh
{
  const { res } = run(tiles, {});
  check(res.solutions.length > 0, 'maxSkip=0: đề đủ mảnh phải có lời giải');
  check(res.solutions[0].length === 9, 'maxSkip=0: lời giải phải gồm đủ 9 mảnh');
}

// 2. thêm mảnh nhiễu, maxSkip = 0 → không được có lời giải nào
{
  const { res } = run(tiles.concat([noise]), {});
  check(res.solutions.length === 0, 'maxSkip=0: có mảnh nhiễu thì không được ra lời giải');
}

// 3. thêm mảnh nhiễu, maxSkip = 1 → ra lời giải 9 mảnh, mảnh nhiễu bị loại
{
  const { res } = run(tiles.concat([noise]), { maxSkip: 1 });
  check(res.solutions.length > 0, 'maxSkip=1: phải ra được lời giải');
  const s = res.solutions.find(x => x.length === 9);
  check(!!s, 'maxSkip=1: phải có lời giải gồm đúng 9 mảnh');
  check(s && !s.some(p => p.name === 'nhieu'), 'maxSkip=1: mảnh nhiễu không được nằm trong lời giải');
}

// 4. bỏ một mảnh thật: 8 mảnh còn lại vẫn đặt hết được, chỉ chừa một lỗ trống,
//    nên vẫn phải ra lời giải kể cả khi maxSkip = 0 — search không đòi phủ kín
{
  const { res } = run(tiles.slice(0, 8), {});
  check(res.solutions.length > 0, 'thiếu mảnh: 8 mảnh còn lại vẫn đặt hết được nên vẫn có lời giải');
  check(res.solutions[0].length === 8, 'thiếu mảnh: lời giải gồm 8 mảnh');
}

// 5. trace có sự kiện skip khi maxSkip > 0
{
  const trace = [];
  run(tiles.concat([noise]), { maxSkip: 1, trace });
  check(trace.some(e => e.k === 'skip'), 'trace phải ghi nhận sự kiện skip');
}

// 6. cắt tỉa độ phủ phải chặn cả quyết định bỏ mảnh cuối cùng, không chỉ các bước giữa
{
  const bare = [{ tile: { name: 'a', w: 1, h: 1 }, list: [] },
                { tile: { name: 'b', w: 1, h: 3 }, list: [] }];   // tổng diện tích 4
  const r = L.search(bare, 1, 1, { maxSkip: 2, minCoverage: 2, timeoutMs: 5000 });
  check(r.solutions.length === 0,
    'cắt tỉa: bỏ hết mảnh thì độ phủ bằng 0, không được coi là lời giải');

  // ngưỡng vừa đủ thì vẫn phải ra lời giải, để chắc là không cắt tỉa quá tay
  const r2 = L.search(bare, 1, 1, { maxSkip: 2, minCoverage: 0, timeoutMs: 5000 });
  check(r2.solutions.length > 0,
    'cắt tỉa: minCoverage = 0 thì bỏ hết mảnh vẫn là lời giải hợp lệ');
}

// 7. mảnh đối xứng (trắng tuyền): nhiều phép biến đổi cho ra cùng một ảnh — ứng viên
//    không được nhân bản theo biến đổi, kẻo mỗi cách ghép bị đếm trùng theo cấp số nhân
//    và trần maxSolutions bị nuốt sạch trước khi search tới được thế xếp đúng
{
  // template v4, viền 4 → 41 module = 123 px; vùng px 39–80 toàn module dữ liệu (chưa biết)
  const white = { name: 'trang', w: 22, h: 22, bits: new Uint8Array(22 * 22) };
  const tpl4 = L.buildTemplate(4, 4, ms);
  const cands = L.findCandidates([white], tpl4, 41 * ms, [39, 61], { allowMirror: true, tolerance: 0 });
  const spots = new Set();
  let dup = false;
  for (const c of cands[0].list) {
    const k = `${c.x},${c.y},${c.w},${c.h}`;
    if (spots.has(k)) dup = true;
    spots.add(k);
  }
  check(cands[0].list.length > 0, 'mảnh trắng: phải có ít nhất một ứng viên');
  check(!dup, 'mảnh trắng: không được có hai ứng viên cùng vị trí từ hai biến đổi tương đương');
}

// 8. onTrace nhận đủ sự kiện, độc lập với trần traceCap của bản ghi bàn ghép
{
  const seen = [], trace = [];
  run(tiles, { trace, traceCap: 5, onTrace: e => seen.push(e) });
  check(trace.length === 5, `onTrace: bản ghi trace vẫn bị trần cũ chặn (thực tế ${trace.length})`);
  check(seen.length > 5, `onTrace: phải nhận nhiều hơn trần (thực tế ${seen.length})`);
  check(seen.some(e => e.k === 'sol'), 'onTrace: phải thấy sự kiện lời giải');
  check(seen.some(e => e.k === 'put' && typeof e.d === 'number'), 'onTrace: sự kiện put phải mang độ sâu d');
}

// 9. solve() phát sự kiện geo mở đầu mỗi phương án cỡ ảnh
{
  const seen = [];
  L.solve(tiles, { onTrace: e => seen.push(e) });
  check(seen.length > 0 && seen[0].k === 'geo', 'geo: sự kiện đầu tiên phải là geo');
  const g = seen[0] || {};
  check(g.version >= 1 && g.W > 0 && g.quiet >= 0, `geo: phải mang version/quiet/W (thực tế ${JSON.stringify(g)})`);
}

console.log(`Tìm kiếm bỏ mảnh: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
