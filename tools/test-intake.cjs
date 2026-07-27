// Xoá từng mảnh trong khay: đúng mảnh bị loại, panel kết quả cũ phải ẩn,
// đang giải thì nút xoá vô hiệu. VM-load src/ui/intake.js với DOM giả lập.
const fs = require('fs'), vm = require('vm');

const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm, '')
                        .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1');
const intakeSrc = strip(fs.readFileSync(__dirname + '/../src/ui/intake.js', 'utf8'));

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

const mkCtx = () => ({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  putImageData() { }, drawImage() { }, fillRect() { }, fillStyle: ''
});
const mkNode = () => {
  const n = {
    className: '', title: '', textContent: '', hidden: false, disabled: false,
    dataset: {}, value: 0, type: '', width: 0, height: 0, scrollTop: 0, scrollHeight: 0,
    children: [],
    appendChild(x) { this.children.push(x); return x; },
    append(...xs) { this.children.push(...xs); },
    addEventListener(t, f) { (this.handlers || (this.handlers = {}))[t] = f; },
    getContext: () => mkCtx()
  };
  Object.defineProperty(n, 'innerHTML', { get: () => '', set() { n.children.length = 0; } });
  return n;
};
let els = {};
const $ = id => els[id] || (els[id] = mkNode());
const logs = [];
const sandbox = {
  console,
  $, state: { tiles: [], res: null, decoded: [] },
  log: m => logs.push(m), resetLog() { },
  document: { createElement: () => mkNode() }
};
vm.createContext(sandbox);
vm.runInContext(intakeSrc + '\nglobalThis.__render = renderThumbs;', sandbox);

const t = name => ({ name, w: 2, h: 2, bits: new Uint8Array(4) });
const xOf = i => els.thumbs.children[i].children[2];   // [canvas, b, nút ×]

// 1. xoá đúng mảnh giữa danh sách
els = {}; logs.length = 0;
$('cancel').hidden = true;
sandbox.state.tiles = [t('a.png'), t('b.png'), t('c.png')];
sandbox.state.res = { cu: true };
// Tiền điều kiện: các nút tải và lật trang phải được kích hoạt trước khi xoá
$('dlpng').disabled = false;
$('dlsvg').disabled = false;
$('prev').hidden = false;
$('next').hidden = false;
sandbox.__render();
check(els.thumbs.children.length === 3, 'khay phải có 3 thumbnail');
check(!!xOf(1) && xOf(1).handlers && xOf(1).handlers.click, 'mỗi thumbnail phải có nút × bấm được');
xOf(1).handlers.click({ stopPropagation() { } });
check(sandbox.state.tiles.map(x => x.name).join() === 'a.png,c.png', 'phải xoá đúng b.png');
check(els.count.textContent === 2 || els.count.textContent === '2', 'count phải còn 2');
check(els.run.disabled === false, '2 mảnh thì vẫn ghép được');
check(sandbox.state.res === null, 'kết quả cũ phải bị huỷ (index mảnh đã đổi)');
check(els.mappanel.hidden === true && els.vizpanel.hidden === true, 'panel kết quả cũ phải ẩn');
check(logs.some(m => m.includes('Đã xoá b.png')), 'phải log tên mảnh đã xoá');
check($('dlpng').disabled === true && $('dlsvg').disabled === true, 'xoá mảnh phải khoá nút tải');
check($('prev').hidden === true && $('next').hidden === true, 'xoá mảnh phải ẩn nút lật trang');

// 2. đang giải (nút Dừng đang hiện) thì × vô hiệu
els.cancel.hidden = false;
xOf(0).handlers.click({ stopPropagation() { } });
check(sandbox.state.tiles.length === 2, 'đang giải thì không được xoá');

// 3. xoá còn 1 mảnh → nút chạy phải khoá
els.cancel.hidden = true;
xOf(0).handlers.click({ stopPropagation() { } });
check(sandbox.state.tiles.length === 1 && els.run.disabled === true, 'còn 1 mảnh thì khoá nút chạy');

console.log(`Khay mảnh: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
