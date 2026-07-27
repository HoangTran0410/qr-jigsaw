// Xưởng tạo đề chạy được với mọi tổ hợp "giấu mảnh" × "thêm mảnh nhiễu".
// Nạp thẳng src/ui/forge.js vào một DOM giả lập, đúng lối tools/test-viz.cjs đã làm.
const fs = require('fs'), vm = require('vm'), L = require(__dirname + '/../dist/qr-core.cjs');

const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm, '')
                        .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1');
const forgeSrc = strip(fs.readFileSync(__dirname + '/../src/ui/forge.js', 'utf8'));

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

/* ---- DOM giả lập: vừa đủ cho buildPuzzle() và showPuzzle() ---- */
const mkCanvas = () => ({ width: 0, height: 0, getContext: () => ({ fillStyle: '', fillRect() { } }) });
const mkNode = () => ({
  className: '', title: '', textContent: '', innerHTML: '', hidden: false, disabled: false,
  checked: true, value: 0, children: [], appendChild(x) { this.children.push(x); }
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
  $, document: { createElement: t => t === 'canvas' ? mkCanvas() : mkNode() }
};
vm.createContext(sandbox);
// bộ sinh ngẫu nhiên tất định để lần chạy nào cũng như nhau
vm.runInContext('globalThis.__s = 20260727;'
  + 'Math.random = function () { __s = (__s * 1103515245 + 12345) & 0x7fffffff; return __s / 0x7fffffff; };',
  sandbox);
vm.runInContext(forgeSrc
  + '\nglobalThis.__forge = forge; globalThis.__build = buildPuzzle; globalThis.__show = showPuzzle;',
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

console.log(`Xưởng tạo đề: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
