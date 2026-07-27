// Xưởng tạo đề chạy được với mọi tổ hợp "giấu mảnh" × "thêm mảnh nhiễu".
// Nạp thẳng src/ui/forge.js vào một DOM giả lập, đúng lối tools/test-viz.cjs đã làm.
const fs = require('fs'), vm = require('vm'), L = require(__dirname + '/../dist/qr-core.cjs');

const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm, '')
                        .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1');
const forgeSrc = strip(fs.readFileSync(__dirname + '/../src/ui/forge.js', 'utf8'));

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

/* ---- DOM giả lập: vừa đủ cho buildPuzzle(), showPuzzle() và initForge() ---- */
const mkCanvas = () => ({ width: 0, height: 0, getContext: () => ({ fillStyle: '', fillRect() { } }) });
const mkNode = () => ({
  className: '', title: '', textContent: '', innerHTML: '', hidden: false, disabled: false,
  checked: true, value: 0, children: [], appendChild(x) { this.children.push(x); },
  addEventListener(type, fn) { (this.handlers || (this.handlers = {}))[type] = fn; },
  scrollIntoView() { }
});

// giá trị cố định của các ô nhập; ghide/gnoise đặt riêng cho từng tổ hợp
const FIELDS = {
  gtext: 'XUONG-TAO-DE-KIEM-THU', gec: 'M', gver: '0', gmask: '-1',
  gmodule: '3', gquiet: '4', grows: '3', gcols: '3', gcut: 'safe', gxform: '8'
};
let els = {};
const $ = id => els[id] || (els[id] = Object.assign(mkNode(), { value: FIELDS[id] !== undefined ? FIELDS[id] : 0 }));

const sandbox = {
  console, Date, TextEncoder,
  makeQR: L.makeQR, applyTransform: L.applyTransform, TRANSFORM_NAMES: L.TRANSFORM_NAMES,
  decodeQR: L.decodeQR, STOP_MARGIN: L.STOP_MARGIN,
  // các hàm bên state.js/intake.js/tabs.js mà gfeed gọi tới — chỉ cần vỏ rỗng
  state: { tiles: [] }, renderThumbs() { }, showPane() { }, resetLog() { }, log() { },
  download() { }, makeZip() { return new Uint8Array(0); },
  $, document: { createElement: t => t === 'canvas' ? mkCanvas() : mkNode() }
};
vm.createContext(sandbox);
// bộ sinh ngẫu nhiên tất định để lần chạy nào cũng như nhau
vm.runInContext('globalThis.__s = 20260727;'
  + 'Math.random = function () { __s = (__s * 1103515245 + 12345) & 0x7fffffff; return __s / 0x7fffffff; };',
  sandbox);
vm.runInContext(forgeSrc
  + '\nglobalThis.__forge = forge; globalThis.__build = buildPuzzle; globalThis.__show = showPuzzle;'
  + '\nglobalThis.__init = initForge;',
  sandbox);

/* ---- chạy cả buildPuzzle lẫn showPuzzle cho từng tổ hợp ---- */
const GRID = 9;   // grows × gcols = 3 × 3
for (const [ghide, gnoise] of [[0, 0], [2, 0], [0, 2], [2, 2]]) {
  els = {};
  $('ghide').value = ghide;
  $('gnoise').value = gnoise;
  $('gshuffle').checked = true;
  const tag = `ghide=${ghide} gnoise=${gnoise}`;
  let err = null, f = null;
  try { f = sandbox.__forge.puzzle = sandbox.__build(); sandbox.__show(); }
  catch (e) { err = e; }
  check(!err, `${tag}: không được ném lỗi (${err && err.message})`);
  if (err) continue;
  check(f.tiles.length === GRID - ghide + gnoise, `${tag}: phải có ${GRID - ghide + gnoise} mảnh, thực tế ${f.tiles.length}`);
  check(f.noise.length === gnoise, `${tag}: f.noise phải có ${gnoise} phần tử, thực tế ${f.noise.length}`);
  check(f.hidden.length === ghide, `${tag}: f.hidden phải có ${ghide} phần tử, thực tế ${f.hidden.length}`);
  if (gnoise > 0)
    check(els.ghint.innerHTML.includes('Tối đa mảnh bỏ qua'),
      `${tag}: dòng gợi ý phải nhắc đặt “Tối đa mảnh bỏ qua” (thực tế: ${els.ghint.innerHTML})`);
  console.log(`  ${tag}: ${f.tiles.length} mảnh, ${f.alignedCuts} đường cắt trùng biên module`);
}

/* ---- "Nạp vào bàn ghép" phải tự bật chế độ chịu lỗi khi đề thiếu/thừa mảnh ---- */
for (const [ghide, gnoise, wantLossy, wantSkip] of [[0, 0, false, 0], [1, 0, true, 0], [1, 2, true, 2]]) {
  els = {};
  $('ghide').value = ghide; $('gnoise').value = gnoise; $('gshuffle').checked = true;
  $('lossy').checked = false; $('skip').value = 0;
  sandbox.state.tiles = [];
  sandbox.__init();
  els.gmake.handlers.click();
  els.gfeed.handlers.click();
  const tag = `nạp ghide=${ghide} gnoise=${gnoise}`;
  check(els.lossy.checked === wantLossy, `${tag}: ô "thiếu/thừa mảnh" phải ${wantLossy ? 'được bật' : 'giữ nguyên tắt'}`);
  check(+els.skip.value >= wantSkip, `${tag}: "tối đa mảnh bỏ qua" phải ≥ ${wantSkip}, thực tế ${els.skip.value}`);
  check(sandbox.state.tiles.length === GRID - ghide + gnoise,
    `${tag}: bàn ghép phải nhận ${GRID - ghide + gnoise} mảnh, thực tế ${sandbox.state.tiles.length}`);
}

/* ---- giấu mảnh phải chọn sao cho đáp án gốc vẫn giải mã được ---- */
// kiểm chứng độc lập với forge: tự dựng mặt nạ erasure từ vị trí gốc của mảnh giấu
// rồi gọi thẳng decodeQR; đòi margin ≥ 4 (STOP_MARGIN) để chế độ chịu lỗi dừng sớm được
function groundTruthDecodable(f) {
  const ms = f.moduleSize, half = (ms / 2) | 0, M = f.qr.M;
  const xs = [0], ys = [0];
  f.colW.forEach(v => xs.push(xs[xs.length - 1] + v));
  f.rowH.forEach(v => ys.push(ys[ys.length - 1] + v));
  const mods = f.qr.mods.slice(), known = new Uint8Array(M * M).fill(1);
  for (const t of f.hidden) {
    const x0 = xs[t.truth.col - 1], y0 = ys[t.truth.row - 1];
    const w0 = f.colW[t.truth.col - 1], h0 = f.rowH[t.truth.row - 1];
    for (let r = 0; r < M; r++) for (let c = 0; c < M; c++) {
      const cx = c * ms + half, cy = r * ms + half;
      if (cx >= x0 && cx < x0 + w0 && cy >= y0 && cy < y0 + h0) { known[r * M + c] = 0; mods[r * M + c] = 0; }
    }
  }
  try { const d = L.decodeQR(mods, M, f.qr.quiet, known); return d.text === FIELDS.gtext && d.margin >= 4; }
  catch (e) { return false; }
}
let solvable = 0;
for (let i = 0; i < 12; i++) {
  els = {};
  $('ghide').value = 2; $('gnoise').value = 0; $('gshuffle').checked = true;
  const f = sandbox.__build();
  if (f.hiddenSolvable) {
    solvable++;
    check(groundTruthDecodable(f), `lần ${i}: hiddenSolvable=true nhưng đáp án gốc không giải mã được`);
  }
}
check(solvable >= 10, `giấu 2/9 mảnh (EC M): phải chọn được cách giấu còn cứu nổi ở đa số lần (được ${solvable}/12)`);

/* ---- giấu quá tay thì phải bị đánh dấu vô nghiệm và cảnh báo ---- */
{
  els = {};
  $('ghide').value = 8; $('gnoise').value = 0; $('gshuffle').checked = true;
  const f = sandbox.__forge.puzzle = sandbox.__build();
  sandbox.__show();
  check(f.hiddenSolvable === false, 'giấu 8/9 mảnh: phải bị đánh dấu vô nghiệm');
  check(els.ghint.innerHTML.includes('vượt khả năng sửa lỗi'),
    `giấu 8/9 mảnh: ghint phải cảnh báo vượt khả năng sửa lỗi (thực tế: ${els.ghint.innerHTML})`);
}

/* ---- đầu-cuối: đề xưởng 4×4 EC M vừa giấu vừa nhiễu phải giải được ----
   Hồi quy cho lỗi "mảnh trắng trôi nổi": các mảnh trắng vùng lặng trượt tự do
   sinh cả trăm nghìn lời giải trùng module, nuốt sạch trần maxSolutions
   trước khi search tới được thế xếp đúng. */
{
  els = {};
  $('gtext').value = 'TTHL-A05{ghep_manh_qr}';
  $('grows').value = 4; $('gcols').value = 4;
  $('ghide').value = 2; $('gnoise').value = 2; $('gshuffle').checked = true;
  vm.runInContext('globalThis.__s = 15838;', sandbox);   // hạt giống từng làm lộ lỗi
  const f = sandbox.__build();
  check(f.hiddenSolvable === true, 'đề 4×4 giấu 2 + nhiễu 2: cách giấu phải còn cứu nổi');
  const tiles = f.tiles.map(t => ({ name: t.name, w: t.w, h: t.h, bits: t.bits }));
  const t0 = Date.now();
  let res = null;
  try { res = L.solve(tiles, { lossy: true, maxSkip: 2, maxSolutions: 2000, timeoutMs: 20000 }); }
  catch (e) { /* thua thì res = null */ }
  const b = res && res.results[0];
  check(b && b.decoded === 'TTHL-A05{ghep_manh_qr}',
    `đề 4×4 giấu 2 + nhiễu 2: phải giải đúng nội dung (thực tế ${JSON.stringify(b && b.decoded)}, ${Date.now() - t0}ms)`);
}

console.log(`Xưởng tạo đề: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
