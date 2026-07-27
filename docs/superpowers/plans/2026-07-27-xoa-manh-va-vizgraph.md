# Kế hoạch: xoá mảnh trong khay + góc nhìn "Không gian lời giải"

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cho phép xoá từng mảnh trong khay, và thêm góc nhìn cây radial của không gian lời giải — mọc realtime khi đang giải (stream từ worker), tua lại được sau khi xong — dùng chung panel viz hiện có.

**Architecture:** Core `search()` nhận callback `opts.onTrace` phát mọi sự kiện (độc lập với trần 6.000 của bản ghi bàn ghép); `solve()` phát thêm sự kiện `geo` mỗi phương án cỡ ảnh. Worker gom sự kiện thành lô `viztrace`. UI giữ một log duy nhất (trần 100.000) trong module mới `src/ui/vizgraph.js`: phần model + layout radial thuần (test được bằng Node, không DOM), phần vẽ canvas tách riêng. Spec: `docs/superpowers/specs/2026-07-27-xoa-manh-va-vizgraph-design.md`.

**Tech Stack:** Vanilla JS, canvas 2D, không thư viện ngoài. Test bằng Node (`node tools/test-*.cjs`).

## Global Constraints

- **Bundler là regex** (`tools/build.mjs`): import một dòng bắt đầu cột 0 kết thúc `;`; không `export default`; **mọi file gộp chung một scope** — tên top-level không được trùng giữa bất kỳ file core/UI nào (module mới dùng tiền tố `vg`/`vizgraph`); file UI mới **phải thêm vào mảng `UI`**; id phần tử mới thêm vào mảng `REQUIRED`.
- **`WORKER_GLUE` trong `src/ui/solve.js` là bản sao chuỗi của `src/worker.js`** — sửa một là phải sửa cả hai, giống hệt nhau về logic.
- **Test đọc `dist/`** (trừ test VM-load đọc thẳng `src/`) — luôn `node tools/build.mjs` trước khi chạy test.
- UI string + comment bằng **tiếng Việt**.
- Working tree có thể còn sửa đổi chưa commit từ đợt vá trước — mọi commit **`git add` đích danh từng file**, tuyệt đối không `git add -A`/`git add .`.
- Không đổi hành vi: thuật toán search/ranking, bản ghi `res.trace` (bàn ghép, trần 6.000), `tools/test-viz.cjs` phải nguyên kết quả.

---

### Task 1: Nút × xoá mảnh trong khay

**Files:**
- Modify: `src/ui/intake.js` (hàm `renderThumbs()`, thêm `removeTile()`)
- Modify: `css/style.css` (sau khối `.th.solved b`, quanh dòng 70)
- Create: `tools/test-intake.cjs`
- Modify: `package.json` (chuỗi `test`), `CLAUDE.md` (danh sách test)

**Interfaces:**
- Consumes: `$`, `state`, `log` từ `src/ui/state.js` (đã có).
- Produces: không có API mới cho task khác; `renderThumbs()` giữ nguyên chữ ký.

- [ ] **Step 1: Viết test đỏ `tools/test-intake.cjs`**

```js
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
```

- [ ] **Step 2: Chạy để thấy đỏ**

Run: `node tools/test-intake.cjs`
Expected: HỎNG ở "mỗi thumbnail phải có nút ×" (renderThumbs hiện chỉ append canvas + b).

- [ ] **Step 3: Sửa `src/ui/intake.js`**

Trong `renderThumbs()`, thay hai dòng cuối vòng `forEach`:

```js
    const b = document.createElement("b"); b.textContent = i + 1;
    d.append(c, b); box.appendChild(d);
```

bằng:

```js
    const b = document.createElement("b"); b.textContent = i + 1;
    const x = document.createElement("button");
    x.className = "thx"; x.type = "button"; x.textContent = "×"; x.title = `Xoá ${t.name}`;
    x.addEventListener("click", ev => { ev.stopPropagation(); removeTile(i); });
    d.append(c, b, x); box.appendChild(d);
```

Thêm hàm mới (sau `renderThumbs`, trước `initIntake`):

```js
/** xoá một mảnh; index các mảnh sau đó đổi nên kết quả/bản đồ/phát lại cũ phải huỷ */
function removeTile(i) {
  if (!$("cancel").hidden) return;   // đang giải thì thôi
  const [gone] = state.tiles.splice(i, 1);
  state.res = null; state.decoded = [];
  renderThumbs();
  $("count").textContent = state.tiles.length;
  $("run").disabled = state.tiles.length < 2;
  $("mappanel").hidden = true; $("vizpanel").hidden = true;
  $("badge").innerHTML = "";
  $("stage").innerHTML = '<p class="empty">Kết quả ghép sẽ hiện ở đây.</p>';
  log(`Đã xoá ${gone.name} — còn ${state.tiles.length} mảnh.`);
}
```

- [ ] **Step 4: CSS trong `css/style.css`** — thêm ngay sau khối `.th.solved b{...}`:

```css
.th .thx{position:absolute;top:2px;right:2px;width:18px;height:18px;padding:0;border:none;border-radius:50%;background:#CE3B2C;color:#fff;font-size:12px;line-height:1;cursor:pointer;opacity:0;transition:opacity .15s}
.th:hover .thx,.th:focus-within .thx{opacity:1}
@media (hover:none){.th .thx{opacity:1}}
```

(`.th` đã có `position:relative` sẵn ở dòng 63.)

- [ ] **Step 5: Chạy lại test → xanh**

Run: `node tools/test-intake.cjs`
Expected: `Khay mảnh: 10 đạt, 0 hỏng` (số đạt có thể lệch ±1 theo số check, quan trọng là 0 hỏng).

- [ ] **Step 6: Nối vào chuỗi test + tài liệu**

`package.json` — trong script `test`, chèn `node tools/test-intake.cjs && ` ngay trước `node tools/test-e2e.cjs`. `CLAUDE.md` — thêm vào khối danh sách test, sau dòng `test-forge.cjs`:

```
node tools/test-intake.cjs       # xoá từng mảnh trong khay (fake DOM)
```

- [ ] **Step 7: Build + toàn bộ test + commit**

Run: `npm test` — Expected: exit 0, `v40 grid5` vẫn FAIL trong 17/18 của test-reassembly (baseline).

```bash
git add src/ui/intake.js css/style.css tools/test-intake.cjs package.json CLAUDE.md
git commit -m "feat(khay): nút × xoá từng mảnh; huỷ kết quả cũ vì index mảnh đổi"
```

---

### Task 2: Core — `opts.onTrace` + sự kiện `geo`

**Files:**
- Modify: `src/core/solver.js` (hàm `search()` — chỗ khai báo `rec`; hàm `solve()` — trong `attempt()`, đầu vòng `for (const opt of geo.options)`)
- Modify: `tools/test-search.cjs` (thêm ca 8, 9)

**Interfaces:**
- Produces: `search(cands, W, ms, opts)` gọi `opts.onTrace(ev)` cho **mọi** sự kiện `{k:"put"|"back"|"clash"|"skip"|"dead"|"sol", ...}` (các trường như sự kiện `rec` hiện có, gồm `d` cho put/back/clash/skip/dead), **không** bị trần `traceCap` chặn. `solve(tiles, opts)` gọi `opts.onTrace({k:"geo", version, quiet, W})` trước các sự kiện search của từng phương án cỡ ảnh (cả đường chặt lẫn chịu lỗi). Task 3, 4, 5 dựa vào đúng các tên trường này.

- [ ] **Step 1: Viết test đỏ — thêm vào cuối `tools/test-search.cjs`** (trước dòng `console.log` tổng kết):

```js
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
```

- [ ] **Step 2: Chạy để thấy đỏ**

Run: `node tools/build.mjs && node tools/test-search.cjs`
Expected: HỎNG ở "onTrace: phải nhận nhiều hơn trần" và "geo: sự kiện đầu tiên".

- [ ] **Step 3: Sửa `src/core/solver.js`** — trong `search()`, dòng destructure opts thêm `onTrace = null`:

```js
  const { maxSolutions = 2000, maxNodes = 20000000, timeoutMs = 20000, trace = null, traceCap = 6000,
          onSolution = null, onStage = null, maxSkip = 0, minCoverage = 0, tplMod = null, onTrace = null } = opts;
```

và thay dòng `rec`:

```js
  // onTrace phát mọi sự kiện cho phần visualize không gian lời giải — không dính trần
  // traceCap (trần đó chỉ dành cho bản ghi phát lại bàn ghép)
  const rec = ev => {
    if (onTrace) onTrace(ev);
    if (trace && trace.length < traceCap) trace.push(ev);
  };
```

Trong `solve()`, hàm `attempt()`, ngay đầu thân vòng `for (const opt of geo.options)` (trước `log(\`Thử QR version ...\`)`):

```js
      if (opts.onTrace) opts.onTrace({ k: "geo", version: opt.version, quiet: opt.quiet, W: opt.W });
```

(`search` nhận `onTrace` tự động vì solve gọi `search(..., Object.assign({}, opts, {...}))`.)

- [ ] **Step 4: Chạy lại → xanh**

Run: `node tools/build.mjs && node tools/test-search.cjs`
Expected: `Tìm kiếm bỏ mảnh: 19 đạt, 0 hỏng` (13 cũ + 6 mới; quan trọng là 0 hỏng).

- [ ] **Step 5: Commit**

```bash
git add src/core/solver.js tools/test-search.cjs
git commit -m "feat(core): opts.onTrace phát mọi sự kiện search + sự kiện geo mỗi phương án cỡ ảnh"
```

---

### Task 3: Model cây radial — `src/ui/vizgraph.js` (phần thuần) + test

**Files:**
- Create: `src/ui/vizgraph.js` (task này chỉ viết phần model; phần vẽ/glue ở Task 5 **cùng file**)
- Create: `tools/test-vizgraph.cjs`
- Modify: `tools/build.mjs` (mảng `UI`), `package.json`, `CLAUDE.md`

**Interfaces:**
- Produces: `VG_GAP` (khoảng cách vòng, px model), `vgNewModel()` → model, `vgIngest(model, ev)` — ăn một sự kiện (`geo`/`put`/`skip`/`back`/`sol`/`clash`/`dead`). Model: `{ trees: [{label, root, closed, fade}], nodes: [{tree, x, y, depth, parent, kids, dead, sol, kind}], stack: [nodeIdx theo độ sâu], maxDepth, count, solutions, sparks: [{x,y,at}] }`. **Tất định tuyệt đối** (không Date/random) — tua = dựng lại từ đầu log. Task 5 vẽ từ đúng cấu trúc này.

- [ ] **Step 1: Viết test đỏ `tools/test-vizgraph.cjs`**

```js
// Model cây radial của góc nhìn "Không gian lời giải".
// Bất biến then chốt: dựng-từ-đầu-tới-N phải giống hệt ăn-dần-tới-N (tua được).
const fs = require('fs'), vm = require('vm');
const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm, '')
                        .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1');
const src = strip(fs.readFileSync(__dirname + '/../src/ui/vizgraph.js', 'utf8'));
const sb = { console, requestAnimationFrame: () => 0, cancelAnimationFrame: () => 0 };
vm.createContext(sb);
vm.runInContext(src + '\nglobalThis.__m = { vgNewModel, vgIngest, VG_GAP };', sb);
const { vgNewModel, vgIngest, VG_GAP } = sb.__m;

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

const T = [
  { k: 'geo', version: 2, quiet: 4, W: 99 },
  { k: 'put', d: 0 }, { k: 'put', d: 1 }, { k: 'clash' }, { k: 'back', d: 1 },
  { k: 'put', d: 1 }, { k: 'sol', n: 1 }, { k: 'back', d: 1 }, { k: 'back', d: 0 },
  { k: 'geo', version: 1, quiet: 6, W: 99 }, { k: 'put', d: 0 }
];

// 1. cấu trúc sau khi ăn hết
const m = vgNewModel();
for (const e of T) vgIngest(m, e);
check(m.trees.length === 2, `phải có 2 cây (thực tế ${m.trees.length})`);
check(m.trees[0].closed === true && m.trees[1].closed !== true, 'cây cũ phải đóng khi geo mới tới');
check(m.trees[0].label.includes('v2') && m.trees[0].label.includes('99'), `nhãn cây phải nêu version + cỡ (thực tế "${m.trees[0].label}")`);
check(m.nodes.length === 6, `2 gốc + 3 put + 1 put cây hai = 6 nút (thực tế ${m.nodes.length})`);
const d1 = m.nodes.filter(n => n.depth === 1).length, d2 = m.nodes.filter(n => n.depth === 2).length;
check(d1 === 2 && d2 === 2, `độ sâu: 2 nút d1, 2 nút d2 (thực tế ${d1}/${d2})`);
check(m.nodes.filter(n => n.sol).length === 1 && m.nodes.find(n => n.sol).depth === 2, 'đúng một nút lời giải, ở độ sâu 2');
check(m.solutions === 1, 'đếm 1 lời giải');
for (const n of m.nodes) {
  const r = Math.hypot(n.x, n.y);
  check(Number.isFinite(n.x) && Number.isFinite(n.y), 'toạ độ không được NaN');
  check(Math.abs(r - n.depth * VG_GAP) < 1e-9, `bán kính phải = độ sâu × VG_GAP (lệch ${Math.abs(r - n.depth * VG_GAP)})`);
}
check(m.sparks.length === 1, 'clash phải để lại một spark');

// 2. bất biến tua: dựng-từ-đầu ≡ ăn-dần, ở mọi prefix
const proj = x => JSON.stringify({ n: x.nodes, s: x.stack, c: x.count, sol: x.solutions, md: x.maxDepth });
const inc = vgNewModel();
for (let N = 0; N <= T.length; N++) {
  const fresh = vgNewModel();
  for (let i = 0; i < N; i++) vgIngest(fresh, T[i]);
  check(proj(fresh) === proj(inc), `prefix ${N}: dựng-từ-đầu phải ≡ ăn-dần`);
  if (N < T.length) vgIngest(inc, T[N]);
}

// 3. trace không mở đầu bằng geo vẫn không sập (phòng hờ)
const m2 = vgNewModel();
vgIngest(m2, { k: 'put', d: 0 });
check(m2.nodes.length === 2 && m2.trees.length === 1, 'thiếu geo mở đầu: tự tạo cây mặc định');

console.log(`Vizgraph model: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
```

- [ ] **Step 2: Chạy để thấy đỏ**

Run: `node tools/test-vizgraph.cjs`
Expected: lỗi đọc file (`src/ui/vizgraph.js` chưa tồn tại).

- [ ] **Step 3: Tạo `src/ui/vizgraph.js`** với phần model:

```js
// Góc nhìn "Không gian lời giải": cây radial các nhánh DFS mà search() duyệt.
// Phần model + layout thuần (không DOM) nằm trên cùng để tools/test-vizgraph.cjs
// nạp được bằng Node; phần vẽ canvas và ghép nối panel nằm phía dưới (Task 5).

// khoảng cách giữa hai vòng độ sâu (đơn vị toạ độ model, chưa scale ra canvas)
export const VG_GAP = 26;

// góc vàng: các con của gốc toả đều mà không cần biết trước tổng số con
const VG_GOLDEN = 2.39996322972865332;

export function vgNewModel() {
  return { trees: [], nodes: [], stack: [], maxDepth: 1, count: 0, solutions: 0, sparks: [] };
}

/** ăn một sự kiện onTrace; tất định tuyệt đối — tua là dựng lại từ đầu log */
export function vgIngest(m, ev) {
  if (ev.k === "geo") {
    m.count++;
    for (const t of m.trees) t.closed = true;
    const root = m.nodes.length;
    m.nodes.push({ tree: m.trees.length, x: 0, y: 0, depth: 0, parent: -1, kids: 0, dead: false, sol: false, kind: "root" });
    m.trees.push({ label: ev.W ? `v${ev.version} + viền ${ev.quiet} (${ev.W}×${ev.W} px)` : "", root, closed: false, fade: 1 });
    m.stack = [root];
    return;
  }
  if (!m.trees.length) vgIngest(m, { k: "geo", version: 0, quiet: 0, W: 0 });   // phòng hờ
  m.count++;
  if (ev.k === "put" || ev.k === "skip") {
    const d = typeof ev.d === "number" ? ev.d : m.stack.length - 1;
    if (m.stack.length > d + 1) m.stack.length = d + 1;
    const p = m.stack[Math.min(d, m.stack.length - 1)];
    const par = m.nodes[p];
    const idx = par.kids++;
    // con đầu đi thẳng hướng cha, các anh em sau xoè đối xứng hai bên, tán hẹp dần theo độ sâu
    const fan = idx === 0 ? 0 : (idx % 2 ? (idx + 1) >> 1 : -(idx >> 1));
    const ang = par.parent < 0
      ? idx * VG_GOLDEN
      : Math.atan2(par.y, par.x) + fan * (0.85 / (par.depth + 1));
    const depth = par.depth + 1, r = depth * VG_GAP;
    m.nodes.push({ tree: par.tree, x: Math.cos(ang) * r, y: Math.sin(ang) * r,
                   depth, parent: p, kids: 0, dead: false, sol: false, kind: ev.k });
    if (depth + 1 > m.maxDepth) m.maxDepth = depth + 1;
    m.stack[d + 1] = m.nodes.length - 1;
    m.stack.length = d + 2;
  } else if (ev.k === "back") {
    const d = typeof ev.d === "number" ? ev.d : m.stack.length - 2;
    const child = m.stack[d + 1];
    if (child !== undefined && m.nodes[child]) m.nodes[child].dead = true;
    m.stack.length = Math.min(m.stack.length, d + 1);
  } else if (ev.k === "sol") {
    m.solutions++;
    const leaf = m.stack[m.stack.length - 1];
    if (leaf !== undefined) m.nodes[leaf].sol = true;
  } else if (ev.k === "clash") {
    const top = m.nodes[m.stack[m.stack.length - 1]];
    if (top) { m.sparks.push({ x: top.x, y: top.y, at: m.count }); if (m.sparks.length > 40) m.sparks.shift(); }
  }
  // "dead": ngõ cụt — không đổi cấu trúc cây
}
```

- [ ] **Step 4: Chạy lại → xanh**

Run: `node tools/test-vizgraph.cjs`
Expected: `Vizgraph model: ... đạt, 0 hỏng`.

- [ ] **Step 5: Nối bundler + chuỗi test + tài liệu**

`tools/build.mjs` — mảng `UI` chèn `'src/ui/vizgraph.js'` **ngay trước** `'src/ui/viz.js'` (viz.js sẽ import từ nó ở Task 5). `package.json` — chèn `node tools/test-vizgraph.cjs && ` ngay trước `node tools/test-reassembly.cjs`. `CLAUDE.md` — sau dòng `test-viz.cjs`:

```
node tools/test-vizgraph.cjs     # model cây radial: bất biến tua, toạ độ, cây theo phương án cỡ ảnh
```

Run: `npm test` — Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/ui/vizgraph.js tools/test-vizgraph.cjs tools/build.mjs package.json CLAUDE.md
git commit -m "feat(vizgraph): model cây radial tất định cho không gian lời giải"
```

---

### Task 4: Worker stream lô `viztrace` (cả hai bản sao)

**Files:**
- Modify: `src/worker.js` (thay toàn bộ)
- Modify: `src/ui/solve.js` (chuỗi `WORKER_GLUE`)
- Modify: `tools/test-worker.cjs`

**Interfaces:**
- Consumes: `opts.onTrace` của core (Task 2). Gate bằng cờ **`opts.trace` sẵn có** (checkbox viz) — không thêm trường mới, opts từ UI vẫn thuần clonable.
- Produces: message `{type:"viztrace", evs:[ev,...]}` — lô ≤ 2.000 sự kiện, flush thêm mỗi ~100 ms (kiểm tra đồng hồ mỗi 256 sự kiện vì solve chạy đồng bộ trong worker), flush chốt trước `done`; **trần phát 100.000 sự kiện** (khớp trần log UI, `VG_LOG_CAP` ở Task 5). Task 5 nhận message này.

- [ ] **Step 1: Viết test đỏ — trong `tools/test-worker.cjs`**, thêm vào cuối thân vòng `for(const viz of [false,true])` (sau check `worker phải gửi log về`):

```js
  const vt = msgs.filter(m => m.type === 'viztrace');
  check(viz ? vt.length > 0 : vt.length === 0,
    `viz=${viz}: ${viz ? 'phải có' : 'không được có'} thông điệp viztrace (thực tế ${vt.length})`);
  if (viz) {
    const evs = vt.flatMap(m => m.evs);
    check(evs.length > 0 && evs[0].k === 'geo', 'viztrace: mở đầu bằng sự kiện geo');
    check(evs.some(ev => ev.k === 'put'), 'viztrace: phải có sự kiện put');
    check(evs.some(ev => ev.k === 'sol'), 'viztrace: phải có sự kiện sol');
    check(evs.length <= 100000, `viztrace: không vượt trần 100k (thực tế ${evs.length})`);
    check(vt.every(m => m.evs.length <= 2000), 'viztrace: mỗi lô tối đa 2000 sự kiện');
  }
```

- [ ] **Step 2: Chạy để thấy đỏ**

Run: `node tools/build.mjs && node tools/test-worker.cjs`
Expected: HỎNG "viz=true: phải có thông điệp viztrace".

- [ ] **Step 3: Thay `src/worker.js`** bằng:

```js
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
```

- [ ] **Step 4: Cập nhật `WORKER_GLUE` trong `src/ui/solve.js`** cho giống hệt (giữ dạng chuỗi template, đổi nháy đơn thành phù hợp — logic phải đồng nhất từng dòng với `src/worker.js`):

```js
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
```

- [ ] **Step 5: Chạy lại → xanh**

Run: `node tools/build.mjs && node tools/test-worker.cjs`
Expected: `Worker (CORE + WORKER_GLUE của bản gộp): ... đạt, 0 hỏng` (test-worker chạy bản GLUE trích từ dist — xanh nghĩa là bản sao đôi khớp).

- [ ] **Step 6: Commit**

```bash
git add src/worker.js src/ui/solve.js tools/test-worker.cjs
git commit -m "feat(worker): stream lô viztrace khi bật viz — cả worker.js lẫn WORKER_GLUE"
```

---

### Task 5: Ghép nối UI — vẽ canvas, nút chuyển góc nhìn, live + tua

**Files:**
- Modify: `src/ui/vizgraph.js` (thêm phần vẽ + glue dưới phần model)
- Modify: `src/ui/viz.js` (`setVizView`, nhánh graph trong handler, cuối `vizSetup`)
- Modify: `src/ui/solve.js` (import, reset/ingest/finish, case `viztrace`, đường main-thread)
- Modify: `index.html` (nút chuyển + `#vizgstage`), `css/style.css`, `tools/build.mjs` (`REQUIRED`), `CLAUDE.md`

**Interfaces:**
- Consumes: model Task 3, message `viztrace` Task 4, `onTrace` Task 2.
- Produces (từ `vizgraph.js`, viz.js/solve.js dùng đúng tên này): `vgLive` (`{view:"board"|"graph", log, capped, model, cursor, solving, playing}`), `vizgraphReset()`, `vizgraphIngest(evs)`, `vizgraphFinish()`, `vizgraphShow()`, `vizgraphOnRange(v)`, `vizgraphPlay()`. Từ `viz.js`: `setVizView(v)`.

- [ ] **Step 1: `index.html`** — trong `#vizpanel`, ngay sau thẻ `<h2>`, thêm:

```html
    <div class="vizmodes">
      <button id="vizmode-board" class="ghost on">Bàn ghép</button>
      <button id="vizmode-graph" class="ghost">Không gian lời giải</button>
    </div>
```

và ngay sau `<div id="vizstage"></div>`:

```html
    <div id="vizgstage" hidden></div>
```

- [ ] **Step 2: `css/style.css`** — thêm cuối file:

```css
.vizmodes{display:flex;gap:6px;margin:4px 0 8px}
.vizmodes button.on{background:var(--ink,#1c2321);color:#fff}
#vizgstage canvas{display:block;width:100%;max-width:460px;border:1px solid var(--rule);background:#10141C}
```

- [ ] **Step 3: `tools/build.mjs`** — mảng `REQUIRED` thêm: `'id="vizmode-board"', 'id="vizmode-graph"', 'id="vizgstage"'`.

- [ ] **Step 4: Phần vẽ + glue trong `src/ui/vizgraph.js`** (nối dưới phần model; import một dòng ở đầu file: `import { $ } from './state.js';`):

```js
/* ---------- phần vẽ + ghép nối panel (không nằm trong test Node) ---------- */

// trần log khớp với trần phát bên worker
const VG_LOG_CAP = 100000;
// mỗi frame ăn bấy nhiêu sự kiện khi đang giải — cho cảm giác "mọc", không phải hiện rụp
const VG_FEED = 600;

export const vgLive = { view: "board", log: [], capped: false, model: null,
                        cursor: 0, solving: false, playing: false, raf: 0, ctx: null };

function vgCanvas() {
  if (vgLive.ctx) return vgLive.ctx;
  const c = document.createElement("canvas");
  c.width = 460; c.height = 460;
  $("vizgstage").appendChild(c);
  vgLive.ctx = c.getContext("2d");
  return vgLive.ctx;
}

export function vizgraphReset() {
  vgLive.log = []; vgLive.capped = false;
  vgLive.model = vgNewModel(); vgLive.cursor = 0;
  vgLive.solving = true; vgLive.playing = false;
  cancelAnimationFrame(vgLive.raf);
  vgCanvas();
  const loop = () => {
    // ăn dần log vào model để cây mọc theo nhịp; reduced-motion thì hiện thẳng
    const feed = matchMedia("(prefers-reduced-motion: reduce)").matches ? Infinity : VG_FEED;
    const to = Math.min(vgLive.log.length, vgLive.cursor + feed);
    while (vgLive.cursor < to) vgIngest(vgLive.model, vgLive.log[vgLive.cursor++]);
    if (vgLive.view === "graph") vgDraw();
    if (vgLive.solving || vgLive.cursor < vgLive.log.length) vgLive.raf = requestAnimationFrame(loop);
    else if (vgLive.view === "graph") vizgraphShow();
  };
  vgLive.raf = requestAnimationFrame(loop);
}

export function vizgraphIngest(evs) {
  for (const e of evs) {
    if (vgLive.log.length >= VG_LOG_CAP) { vgLive.capped = true; return; }
    vgLive.log.push(e);
  }
}

export function vizgraphFinish() { vgLive.solving = false; }

export function vizgraphShow() {
  $("vizrange").max = vgLive.log.length;
  $("vizrange").value = vgLive.cursor;
  $("vizrange").disabled = vgLive.solving;
  vgDraw();
}

export function vizgraphOnRange(v) {
  vgLive.playing = false;
  if (v < vgLive.cursor) { vgLive.model = vgNewModel(); vgLive.cursor = 0; }   // tua lùi: dựng lại
  while (vgLive.cursor < v && vgLive.cursor < vgLive.log.length)
    vgIngest(vgLive.model, vgLive.log[vgLive.cursor++]);
  vgDraw();
}

export function vizgraphPlay() {
  vgLive.playing = !vgLive.playing;
  $("vizplay").textContent = vgLive.playing ? "Tạm dừng" : "Phát";
  if (!vgLive.playing) return;
  if (vgLive.cursor >= vgLive.log.length) vizgraphOnRange(0);
  const step = () => {
    if (!vgLive.playing || vgLive.view !== "graph") { vgLive.playing = false; $("vizplay").textContent = "Phát"; return; }
    const per = { 1: 40, 6: 240, 30: 1200 }[+$("vizspeed").value] || 240;
    const to = Math.min(vgLive.log.length, vgLive.cursor + per);
    while (vgLive.cursor < to) vgIngest(vgLive.model, vgLive.log[vgLive.cursor++]);
    $("vizrange").value = vgLive.cursor;
    vgDraw();
    if (vgLive.cursor >= vgLive.log.length) { vgLive.playing = false; $("vizplay").textContent = "Phát"; return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function vgDraw() {
  const ctx = vgCanvas(), m = vgLive.model, side = 460;
  ctx.fillStyle = "#10141C"; ctx.fillRect(0, 0, side, side);
  if (!m || !m.nodes.length) return;
  const cx = side / 2, cy = side / 2;
  const sc = Math.min(1, (side / 2 - 14) / (m.maxDepth * VG_GAP));
  const X = n => cx + n.x * sc, Y = n => cy + n.y * sc;
  const onStack = new Set(m.stack);
  for (const t of m.trees) if (t.closed && t.fade > 0.02) t.fade *= 0.94;   // cây cũ tan dần
  // cạnh trước, nút sau — duyệt theo chỉ số, tuyệt đối không indexOf (O(n²) với trăm nghìn nút)
  for (let i = 0; i < m.nodes.length; i++) {
    const n = m.nodes[i];
    if (n.parent < 0) continue;
    const a = m.trees[n.tree].closed ? m.trees[n.tree].fade * 0.3 : 1;
    if (a < 0.03) continue;
    const p = m.nodes[n.parent], active = onStack.has(i);
    ctx.strokeStyle = active ? `rgba(55,214,122,${a})`
      : n.dead ? `rgba(115,125,150,${a * 0.22})` : `rgba(70,160,120,${a * 0.5})`;
    ctx.lineWidth = active ? 1.8 : 0.7;
    ctx.beginPath(); ctx.moveTo(X(p), Y(p)); ctx.lineTo(X(n), Y(n)); ctx.stroke();
  }
  for (let i = 0; i < m.nodes.length; i++) {
    const n = m.nodes[i];
    const a = m.trees[n.tree].closed ? m.trees[n.tree].fade * 0.3 : 1;
    if (a < 0.03) continue;
    if (n.sol) { ctx.fillStyle = `rgba(232,185,60,${a})`; ctx.shadowColor = "#E8B93C"; ctx.shadowBlur = 8; }
    else if (n.parent < 0) ctx.fillStyle = `rgba(240,244,250,${a})`;
    else if (onStack.has(i)) ctx.fillStyle = `rgba(55,214,122,${a})`;
    else ctx.fillStyle = n.dead ? `rgba(115,125,150,${a * 0.35})` : `rgba(120,200,160,${a * 0.7})`;
    ctx.beginPath(); ctx.arc(X(n), Y(n), n.sol ? 3 : n.parent < 0 ? 3 : onStack.has(i) ? 2.2 : 1.5, 0, 7);
    ctx.fill(); ctx.shadowBlur = 0;
  }
  for (const s of m.sparks) {                             // clash loé đỏ rồi tắt
    const age = m.count - s.at; if (age > 24) continue;
    ctx.strokeStyle = `rgba(228,87,74,${1 - age / 24})`;
    ctx.beginPath(); ctx.arc(cx + s.x * sc, cy + s.y * sc, 3 + age / 3, 0, 7); ctx.stroke();
  }
  const cur = m.trees[m.trees.length - 1];
  ctx.fillStyle = "rgba(200,210,225,.85)"; ctx.font = "11px system-ui";
  if (cur && cur.label) ctx.fillText(cur.label, 8, 16);
  ctx.fillText(`bước ${vgLive.cursor}/${vgLive.log.length}` +
    ` · ${m.solutions} lời giải` + (vgLive.capped ? " · bản ghi đã đầy" : ""), 8, side - 8);
}
```

(Không có hàm `init*` riêng — nút chuyển góc nhìn do `initViz()` bên `viz.js` gắn; `vgDraw` chỉ chạy theo yêu cầu — live theo lô, tua theo input — không có vòng vẽ nền khi đứng yên.)

- [ ] **Step 5: `src/ui/viz.js`** — đầu file thêm import (một dòng, cột 0):

```js
import { vgLive, vizgraphShow, vizgraphOnRange, vizgraphPlay } from './vizgraph.js';
```

Thêm hàm export (trên `initViz`):

```js
export function setVizView(v) {
  vgLive.view = v;
  $("vizmode-board").classList.toggle("on", v === "board");
  $("vizmode-graph").classList.toggle("on", v === "graph");
  $("vizstage").hidden = v !== "board";
  $("vizgstage").hidden = v !== "graph";
  if (v === "graph") vizgraphShow();
  else { $("vizrange").disabled = false; $("vizrange").max = vz.trace.length; $("vizrange").value = vz.i; vizRedraw(); }
}
```

`initViz()` thay thân bằng:

```js
export function initViz() {
  $("vizplay").addEventListener("click", () => { if (vgLive.view === "graph") vizgraphPlay(); else vizPlay(); });
  $("vizrange").addEventListener("input", e => {
    if (vgLive.view === "graph") { vizgraphOnRange(+e.target.value); return; }
    vizPlay(false); vz.i = +e.target.value; vizRedraw();
  });
  $("vizmode-board").addEventListener("click", () => setVizView("board"));
  $("vizmode-graph").addEventListener("click", () => setVizView("graph"));
}
```

Cuối `vizSetup(res)` (sau dòng `if (!matchMedia(...)) vizPlay(true); else vizRedraw();`) thêm:

```js
  setVizView(vgLive.view);   // giữ góc nhìn người dùng đang chọn, đồng bộ lại slider
```

Lưu ý: `vizSetup` có nhánh `if (!raw.length) { $("vizpanel").hidden = true; return; }` — giữ nguyên; trace bật thì raw luôn có.

- [ ] **Step 6: `src/ui/solve.js`** — mở rộng import:

```js
import { vizSetup, setVizView } from './viz.js';
import { vizgraphReset, vizgraphIngest, vizgraphFinish } from './vizgraph.js';
```

Trong `runSolve()`, sau khi dựng `opts`, trước `setBusy(true, ...)`:

```js
  if (opts.trace) {   // xem trực tiếp: mở panel ngay từ lúc bắt đầu, nhảy sang góc nhìn graph
    vizgraphReset();
    $("vizpanel").hidden = false;
    setVizView("graph");
    $("vizrange").disabled = true;
  }
```

Trong `w.onmessage`, thêm nhánh sau `else if (d.type === "stage") {...}`:

```js
      else if (d.type === "viztrace") vizgraphIngest(d.evs);
```

Trong `finish`, dòng đầu thân hàm thêm `vizgraphFinish();`. Nhánh main-thread (else cuối), thay lời gọi solve:

```js
    try {
      const local = Object.assign({}, opts, { log });
      if (opts.trace) local.onTrace = ev => vizgraphIngest([ev]);
      finish(solve(state.tiles, local));
    }
    catch (e) { fail(e.message); }
```

Và trong `fail()` thêm dòng `vizgraphFinish();` (giải hỏng thì dừng vòng ăn log).

- [ ] **Step 7: Build + toàn bộ test**

Run: `npm test`
Expected: exit 0. Chú ý ba bẫy bundler: (1) `vizgraph.js` đứng trước `viz.js` trong mảng `UI`; (2) không tên top-level nào trùng (`vg*`, `vizgraph*`, `VG_*` là mới); (3) `REQUIRED` có 3 id mới → build fail nếu quên sửa `index.html`.

- [ ] **Step 8: Kiểm tra tay**

Run: `python3 -m http.server 8000` → mở `http://localhost:8000`:
1. Xưởng tạo đề → giấu 1 + nhiễu 1 → Nạp vào bàn ghép (tự bật lossy) → tick "Ghi vết" → Ghép: panel viz phải hiện **ngay**, ở góc nhìn "Không gian lời giải", cây mọc dần, đổi cỡ ảnh thì cây tan + cây mới, chấm vàng khi có lời giải.
2. Xong: slider mở khoá, tua lùi/tiến mượt; nút Phát chạy lại; chuyển "Bàn ghép" → replay cũ nguyên vẹn; chuyển qua lại không lệch trạng thái.
3. Khay mảnh: hover thumbnail thấy nút ×, xoá giữa danh sách — số thứ tự đánh lại, panel kết quả ẩn.
4. `dist/ban-ghep-qr.html` mở bằng `file://`: giải không worker vẫn có graph sau khi xong (không realtime).

- [ ] **Step 9: Cập nhật `CLAUDE.md`** — cuối mục "Worker has two spawn paths" thêm đoạn:

```
Besides `log`/`stage`/`done`/`error`, the worker also posts `viztrace` batches (the
core's `opts.onTrace` events, gated by `opts.trace`, capped at 100,000 — mirrored by
`VG_LOG_CAP` in `src/ui/vizgraph.js`) feeding the "solution space" radial-tree view.
The model half of `vizgraph.js` is DOM-free and deterministic — scrubbing rebuilds it
by re-ingesting the log — and is tested by `tools/test-vizgraph.cjs`.
```

- [ ] **Step 10: Commit**

```bash
git add src/ui/vizgraph.js src/ui/viz.js src/ui/solve.js index.html css/style.css tools/build.mjs CLAUDE.md dist/ban-ghep-qr.html dist/qr-core.cjs
git commit -m "feat(viz): góc nhìn không gian lời giải — cây radial mọc realtime, tua lại được"
```

---

## Ghi chú tự soát

- Spec coverage: xoá mảnh (Task 1); onTrace + geo (Task 2); model + bất biến tua (Task 3); worker hai bản sao + trần 100k (Task 4); panel chung, live + tua, main-thread không realtime, CLAUDE.md/npm test (Task 1/3/5). Ngoài phạm vi giữ đúng: không đụng thuật toán, không force-directed, trần không cấu hình.
- `dist/` được commit ở Task 5 (repo có lệ commit dist); các task trước không commit dist để diff gọn — dist chỉ đổi thật sự khi npm test chạy build, không sao vì Task 5 chốt lại.
